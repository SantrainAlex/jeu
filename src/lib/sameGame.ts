import type { Card } from "./cards";
import type { Collection, Finish, OwnedCard } from "./data";
import { normalizeTitle } from "./merge";

/**
 * Un même jeu peut changer d'identifiant de carte : il porte l'identifiant RAWG (positif) quand il est dans
 * le haut du classement RAWG, sinon l'identifiant IGDB (négatif). Quand sa popularité bouge, sa carte change
 * donc de numéro, et sans précaution il apparaissait « Nouvelle » alors qu'on l'avait déjà.
 * Ici on reconnaît le jeu à son titre (et son année de sortie), comme pour fusionner RAWG et IGDB.
 */

const year = (c: Pick<Card, "released">) => (c.released ? Number(c.released.slice(0, 4)) : null);

/** Deux cartes du même jeu : même titre normalisé et année de sortie proche (±1 an, ou inconnue). */
export function sameCardGame(a: Pick<Card, "name" | "released">, b: Pick<Card, "name" | "released">): boolean {
  if (normalizeTitle(a.name) !== normalizeTitle(b.name)) return false;
  const ya = year(a);
  const yb = year(b);
  return ya === null || yb === null || Math.abs(ya - yb) <= 1;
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
  };
}

/**
 * Range sous le numéro actuel des boosters chaque carte de l'album dont le jeu a changé de numéro.
 * Si l'album contenait le même jeu en deux exemplaires séparés, ils sont réunis (exemplaires additionnés).
 * Renvoie la collection telle quelle si rien ne change.
 */
export function unifyWithPool(c: Collection, pool: Card[]): Collection {
  const poolIds = new Set(pool.map((p) => String(p.id)));
  const byTitle = new Map<string, Card[]>();
  for (const p of pool) {
    const key = normalizeTitle(p.name);
    byTitle.set(key, [...(byTitle.get(key) ?? []), p]);
  }

  let cards: Collection["cards"] | null = null;
  for (const [key, o] of Object.entries(c.cards)) {
    if (poolIds.has(key)) continue;
    const match = byTitle.get(normalizeTitle(o.card.name))?.find((p) => sameCardGame(p, o.card));
    if (!match) continue;
    cards ??= { ...c.cards };
    const target = String(match.id);
    const there = cards[target];
    cards[target] = there ? mergeOwned(there, o, there.card) : { ...o, card: match };
    delete cards[key];
  }
  return cards ? { ...c, cards } : c;
}
