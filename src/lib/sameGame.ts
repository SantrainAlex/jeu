import { bestRarity, raiseRarities, type Card } from "./cards";
import type { Collection, Finish, OwnedCard } from "./data";
import { SAME_GAME_YEARS, normalizeTitle } from "./merge";

/**
 * Un même jeu peut changer d'identifiant de carte : il porte l'identifiant RAWG (positif) quand il est dans
 * le haut du classement RAWG, sinon l'identifiant IGDB (négatif). Quand sa popularité bouge, sa carte change
 * donc de numéro, et sans précaution il apparaissait « Nouvelle » alors qu'on l'avait déjà.
 * Ici on reconnaît le jeu à son titre (et son année de sortie), comme pour fusionner RAWG et IGDB.
 */

const year = (c: Pick<Card, "released">) => (c.released ? Number(c.released.slice(0, 4)) : null);

/** Deux cartes du même jeu : même titre normalisé et année de sortie proche (±2 ans, ou inconnue). */
export function sameCardGame(a: Pick<Card, "name" | "released">, b: Pick<Card, "name" | "released">): boolean {
  if (normalizeTitle(a.name) !== normalizeTitle(b.name)) return false;
  const ya = year(a);
  const yb = year(b);
  return ya === null || yb === null || Math.abs(ya - yb) <= SAME_GAME_YEARS;
}

/** La clé de l'album où se trouve ce jeu (même numéro, sinon même jeu sous un autre numéro), ou undefined. */
export function findOwnedKey(cards: Collection["cards"], card: Pick<Card, "id" | "name" | "released">): string | undefined {
  if (cards[card.id]) return String(card.id);
  const title = normalizeTitle(card.name);
  for (const [key, o] of Object.entries(cards)) {
    if (normalizeTitle(o.card.name) === title && sameCardGame(o.card, card)) return key;
  }
  return undefined;
}

/** Tu as déjà ce jeu dans ton album (même s'il a changé de numéro de carte). */
export const ownsGame = (cards: Collection["cards"], card: Pick<Card, "id" | "name" | "released">) =>
  findOwnedKey(cards, card) !== undefined;

const FINISH_ORDER: (Finish | undefined)[] = [undefined, "argent", "or"];
const bestFinish = (a?: Finish, b?: Finish) => (FINISH_ORDER.indexOf(a) >= FINISH_ORDER.indexOf(b) ? a : b);

function mergeOwned(a: OwnedCard, b: OwnedCard, card: Card): OwnedCard {
  const used = (a.used ?? 0) + (b.used ?? 0);
  const finish = bestFinish(a.finish, b.finish);
  return {
    card,
    count: a.count + b.count,
    firstAt: a.firstAt <= b.firstAt ? a.firstAt : b.firstAt,
    ...(used ? { used } : {}),
    ...(finish ? { finish } : {}),
    // un favori le reste quand on réunit deux exemplaires du même jeu
    ...(a.favorite || b.favorite ? { favorite: true } : {}),
  };
}

/**
 * Range sous un seul numéro chaque jeu de l'album : celui des boosters actuels si le jeu y est, sinon le premier
 * trouvé dans l'album. Si l'album contenait le même jeu en plusieurs exemplaires séparés, ils sont réunis
 * (exemplaires additionnés). La rareté enregistrée ne baisse jamais ; elle monte si le jeu est monté dans le
 * catalogue. Renvoie la collection telle quelle si rien ne change.
 */
export function unifyWithPool(c: Collection, pool: Card[]): Collection {
  const byTitle = new Map<string, Card[]>();
  for (const p of pool) {
    const key = normalizeTitle(p.name);
    byTitle.set(key, [...(byTitle.get(key) ?? []), p]);
  }
  const poolIds = new Set(pool.map((p) => String(p.id)));

  // d'abord les cartes déjà sous un numéro des boosters : ce sont elles qui gardent leur place
  const entries = Object.entries(c.cards).sort(([a], [b]) => Number(poolIds.has(b)) - Number(poolIds.has(a)));
  const cards: Collection["cards"] = {};
  let changed = false;
  for (const [key, o] of entries) {
    const match = poolIds.has(key) ? undefined : byTitle.get(normalizeTitle(o.card.name))?.find((p) => sameCardGame(p, o.card));
    const target = match ? String(match.id) : (findOwnedKey(cards, o.card) ?? key);
    const there = cards[target];
    if (target !== key) changed = true;
    // la rareté ne baisse jamais : on garde la plus haute entre la carte possédée et celle du catalogue
    cards[target] = there
      ? mergeOwned(there, o, { ...there.card, rarity: bestRarity(there.card.rarity, o.card.rarity) })
      : match
        ? { ...o, card: { ...match, rarity: bestRarity(o.card.rarity, match.rarity) } }
        : o;
  }
  // un jeu monté en rareté dans le catalogue fait monter la carte possédée (mais jamais l'inverse)
  return raiseRarities(changed ? { ...c, cards } : c, pool);
}
