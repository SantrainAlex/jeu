/**
 * L'atelier : ce qu'on peut faire avec ses doublons (sans dépendance au navigateur, donc testable).
 * - recycler des doublons en pièces ;
 * - fabriquer une carte qui manque avec ses pièces ;
 * - échanger plusieurs doublons d'une rareté contre une carte au hasard de la rareté au-dessus ;
 * - passer une carte en finition argent, puis or, puis diamant ;
 * - acheter un booster avec ses pièces.
 * Règle d'or : ton dernier exemplaire d'une carte n'est jamais utilisé.
 */
import { RARITIES, bestRarity, type Card, type Rarity } from "./cards";
import { coins, copies, type Collection, type Finish, type OwnedCard } from "./data";

/** Pièces rapportées par un doublon recyclé, selon sa rareté. */
export const RECYCLE_VALUE: Record<Rarity, number> = {
  commune: 5,
  rare: 20,
  epique: 100,
  legendaire: 400,
  mythique: 2000,
};

/** Prix pour fabriquer une carte : 8 doublons de la même rareté. */
export const CRAFT_PRICE: Record<Rarity, number> = Object.fromEntries(
  Object.entries(RECYCLE_VALUE).map(([r, v]) => [r, v * 8]),
) as Record<Rarity, number>;

/** Prix d'un booster acheté avec ses pièces. */
export const BOOSTER_PRICE = 150;

/**
 * Achète un booster : retire les pièces et ajoute un booster en plus (il s'ajoute à la réserve, sans limite).
 * Renvoie null s'il n'y a pas assez de pièces.
 */
export function buyBooster(c: Collection, count = 1): Collection | null {
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_BUY) return null;
  const price = BOOSTER_PRICE * count;
  if (coins(c) < price) return null;
  return { ...c, coinsSpent: c.coinsSpent + price, extraPacks: (c.extraPacks ?? 0) + count };
}

/** Nombre maximum de boosters qu'on peut acheter en une fois. */
export const MAX_BUY = 50;

/** Combien de boosters on peut s'offrir avec ce nombre de pièces (au plus MAX_BUY d'un coup). */
export const affordableBoosters = (wallet: number): number => Math.min(MAX_BUY, Math.floor(Math.max(0, wallet) / BOOSTER_PRICE));

/** Nombre de doublons d'une rareté à donner pour une carte de la rareté au-dessus. */
export const TRADE_UP_COUNT = 5;

/** Il faut 5 cartes d'une finition pour faire 1 carte de la finition au-dessus (5 cartes = 1 Argent, 5 Argent = 1 Or…). */
export const FINISH_STEP = 5;
/** Ancien nom gardé : cartes Argent qu'il faut réunir pour faire une carte Or. */
export const SILVER_FOR_GOLD = FINISH_STEP;

const LADDER: { id: Finish; label: string }[] = [
  { id: "argent", label: "Argent" },
  { id: "or", label: "Or" },
  { id: "diamant", label: "Diamant" },
];

/**
 * Finitions : exemplaires qu'il faut avoir en main, combien sont utilisés, et combien ça fait depuis le départ.
 * Une carte Argent vaut 5 exemplaires, une Or 25, une Diamant 125. Ta carte compte déjà pour la finition qu'elle a :
 * - Argent : 4 doublons utilisés (5 exemplaires) ;
 * - Or : 4 cartes Argent de plus = 20 doublons (25 en tout) ;
 * - Diamant : 4 cartes Or de plus = 100 doublons (125 en tout).
 */
export const FINISHES: { id: Finish; label: string; need: number; cost: number; total: number; from?: Finish }[] = LADDER.map(
  (f, i) => {
    const total = FINISH_STEP ** (i + 1);
    const cost = total - FINISH_STEP ** i;
    return { ...f, need: cost + 1, cost, total, ...(i ? { from: LADDER[i - 1].id } : {}) };
  },
);

export const nextRarity = (r: Rarity): Rarity | null => {
  const i = RARITIES.findIndex((x) => x.id === r);
  return RARITIES[i + 1]?.id ?? null;
};

/** Doublons d'une carte : tous les exemplaires en main sauf `keep` (au moins 1). */
export const duplicates = (o: OwnedCard, keep = 1) => Math.max(0, copies(o) - Math.max(1, keep));

/** Carte favorite protégée : le joueur n'a pas autorisé l'utilisation des doublons de ses favoris. */
export const isProtected = (c: Collection, o: OwnedCard) => !!o.favorite && !c.favoritesTradable;

/**
 * Cartes mises de côté parce qu'elles sont dans une offre d'échange en attente : numéro de carte → exemplaires.
 * (cartes que tu donnes dans tes offres envoyées, et cartes qu'on te demande dans les offres reçues)
 */
export type Held = Record<number, number>;

/** Exemplaires d'une carte mis de côté pour des échanges en attente. */
export const heldOf = (o: OwnedCard, held?: Held) => Math.max(0, held?.[o.card.id] ?? 0);

/**
 * Doublons qu'on peut vraiment utiliser (atelier, échanges, cadeaux) : 0 pour un favori protégé.
 * Avec `held`, les exemplaires en attente d'échange sont aussi mis de côté.
 */
export const spare = (c: Collection, o: OwnedCard, keep = 1, held?: Held) =>
  isProtected(c, o) ? 0 : Math.max(0, duplicates(o, keep) - heldOf(o, held));

/** Doublons mis de côté par les échanges en attente (pour l'expliquer au joueur), favoris protégés non comptés. */
export function heldDuplicates(c: Collection, held: Held) {
  return Object.values(c.cards)
    .filter((o) => !isProtected(c, o))
    .reduce((s, o) => s + Math.min(duplicates(o), heldOf(o, held)), 0);
}

/** Doublons des favoris protégés (ceux qui restent de côté), pour l'expliquer au joueur. */
export function protectedDuplicates(c: Collection, rarity?: Rarity) {
  return Object.values(c.cards)
    .filter((o) => isProtected(c, o) && (!rarity || o.card.rarity === rarity))
    .reduce((s, o) => s + duplicates(o), 0);
}

/** Met une carte possédée en favori, ou l'en retire. Renvoie null si la carte n'est pas dans l'album. */
export function setFavorite(c: Collection, id: number, on: boolean): Collection | null {
  const o = c.cards[id];
  if (!o || copies(o) < 1) return null;
  if (!!o.favorite === on) return c;
  const next: OwnedCard = { ...o };
  if (on) next.favorite = true;
  else delete next.favorite;
  return { ...c, cards: { ...c.cards, [id]: next } };
}

/** Autorise (true) ou non (false) l'atelier et les échanges à utiliser les doublons des favoris. */
export function setFavoritesTradable(c: Collection, on: boolean): Collection {
  const next = { ...c };
  if (on) next.favoritesTradable = true;
  else delete next.favoritesTradable;
  return next;
}

const spend = (o: OwnedCard, n: number): OwnedCard => ({ ...o, used: (o.used ?? 0) + n });

function receive(c: Collection, card: Card, now: string): Collection {
  const prev = c.cards[card.id];
  return {
    ...c,
    cards: {
      ...c.cards,
      [card.id]: prev ? { ...prev, count: prev.count + 1 } : { card, count: 1, firstAt: now },
    },
  };
}

// ---------- Recyclage ----------

/** Ce que rapporterait le recyclage de tous les doublons en gardant `keep` exemplaires de chaque carte. */
export function recyclePreview(c: Collection, keep = 1, held?: Held) {
  const byRarity = RARITIES.map((r) => ({ ...r, cards: 0, coins: 0 }));
  for (const o of Object.values(c.cards)) {
    const n = spare(c, o, keep, held);
    if (!n) continue;
    const row = byRarity.find((r) => r.id === o.card.rarity)!;
    row.cards += n;
    row.coins += n * RECYCLE_VALUE[o.card.rarity];
  }
  return {
    byRarity,
    cards: byRarity.reduce((s, r) => s + r.cards, 0),
    coins: byRarity.reduce((s, r) => s + r.coins, 0),
  };
}

/**
 * Recycle tous les doublons (en gardant `keep` exemplaires), seulement pour les raretés choisies si `rarities` est donné.
 * Avec `held`, les cartes en attente d'échange restent dans l'album.
 */
export function recycleAll(
  c: Collection,
  keep = 1,
  rarities?: Rarity[],
  held?: Held,
): { collection: Collection; coins: number; cards: number } {
  const cards = { ...c.cards };
  let gained = 0;
  let count = 0;
  for (const [id, o] of Object.entries(cards)) {
    if (rarities && !rarities.includes(o.card.rarity)) continue;
    const n = spare(c, o, keep, held);
    if (!n) continue;
    cards[id] = spend(o, n);
    gained += n * RECYCLE_VALUE[o.card.rarity];
    count += n;
  }
  return { collection: { ...c, cards, coinsEarned: c.coinsEarned + gained }, coins: gained, cards: count };
}

/** Un choix de doublons : combien d'exemplaires de chaque carte le joueur accepte de donner. */
export type Pick = { id: number; n: number };

/** Nombre maximum de cartes différentes dans un choix (limite les demandes énormes). */
export const MAX_PICKS = 500;

/**
 * Vérifie un choix de doublons fait par le joueur : chaque carte doit être à lui, sans dépasser ses doublons
 * (le dernier exemplaire reste toujours), sans carte en double dans la liste. Renvoie null si le choix est invalide.
 */
function checkPicks(c: Collection, picks: Pick[], rarity?: Rarity, held?: Held) {
  if (!picks.length || picks.length > MAX_PICKS) return null;
  const seen = new Set<number>();
  const list: { id: number; n: number; o: OwnedCard }[] = [];
  for (const { id, n } of picks) {
    const o = c.cards[id];
    if (seen.has(id) || !o || !Number.isSafeInteger(n) || n < 1 || n > spare(c, o, 1, held)) return null;
    if (rarity && o.card.rarity !== rarity) return null;
    seen.add(id);
    list.push({ id, n, o });
  }
  return list;
}

/**
 * Recycle exactement les doublons choisis par le joueur. Renvoie null si le choix n'est pas possible
 * (avec `held` : aussi si le choix touche des cartes en attente d'échange).
 */
export function recycleSome(c: Collection, picks: Pick[], held?: Held): { collection: Collection; coins: number; cards: number } | null {
  const list = checkPicks(c, picks, undefined, held);
  if (!list) return null;
  const cards = { ...c.cards };
  let gained = 0;
  let count = 0;
  for (const { id, n, o } of list) {
    cards[id] = spend(o, n);
    gained += n * RECYCLE_VALUE[o.card.rarity];
    count += n;
  }
  return { collection: { ...c, cards, coinsEarned: c.coinsEarned + gained }, coins: gained, cards: count };
}

/** Recycle un seul doublon d'une carte précise. */
export function recycleOne(c: Collection, id: number): Collection | null {
  const o = c.cards[id];
  if (!o || spare(c, o) < 1) return null;
  return { ...c, cards: { ...c.cards, [id]: spend(o, 1) }, coinsEarned: c.coinsEarned + RECYCLE_VALUE[o.card.rarity] };
}

// ---------- Fabrication ----------

/**
 * Prix pour fabriquer `card` : selon sa rareté, ou celle de ton exemplaire s'il est plus rare (une carte
 * possédée garde sa rareté d'origine). On peut fabriquer une carte qu'on a déjà, pour avoir des doublons
 * (finitions Argent / Or / Diamant).
 */
export function craftPrice(c: Collection, card: Card) {
  const prev = c.cards[card.id];
  return CRAFT_PRICE[prev ? bestRarity(prev.card.rarity, card.rarity) : card.rarity];
}

/** Nombre maximum d'exemplaires fabriqués en une fois. */
export const MAX_CRAFT = 50;

/** Combien d'exemplaires on peut fabriquer avec ce nombre de pièces (au plus MAX_CRAFT d'un coup). */
export const affordableCrafts = (wallet: number, price: number): number =>
  price > 0 ? Math.min(MAX_CRAFT, Math.floor(Math.max(0, wallet) / price)) : 0;

/** Fabrique `count` exemplaires de `card` (1 par défaut) : le prix est payé pour chacun. */
export function craft(c: Collection, card: Card, now = new Date().toISOString(), count = 1): Collection | null {
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_CRAFT) return null;
  const price = craftPrice(c, card) * count;
  if (coins(c) < price) return null;
  let next = receive(c, card, now);
  if (count > 1) next = { ...next, cards: { ...next.cards, [card.id]: { ...next.cards[card.id], count: next.cards[card.id].count + count - 1 } } };
  return { ...next, coinsSpent: c.coinsSpent + price };
}

// ---------- Échange de rareté ----------

/** Doublons disponibles pour un échange, par rareté (on garde toujours 1 exemplaire). */
export function tradeUpAvailable(c: Collection, rarity: Rarity) {
  return Object.values(c.cards)
    .filter((o) => o.card.rarity === rarity)
    .reduce((s, o) => s + spare(c, o), 0);
}

/**
 * Donne TRADE_UP_COUNT doublons de `rarity` et reçoit une carte au hasard de la rareté au-dessus.
 * Sans `picks`, ceux dont tu as le plus d'exemplaires partent en premier ; avec `picks`, ce sont exactement
 * les doublons choisis (il en faut TRADE_UP_COUNT, tous de cette rareté).
 */
export function tradeUp(
  c: Collection,
  rarity: Rarity,
  pool: Card[],
  random: () => number = Math.random,
  now = new Date().toISOString(),
  picks?: Pick[],
): { collection: Collection; card: Card } | null {
  const target = nextRarity(rarity);
  if (!target || tradeUpAvailable(c, rarity) < TRADE_UP_COUNT) return null;
  const candidates = pool.filter((p) => p.rarity === target);
  if (!candidates.length) return null;

  const cards = { ...c.cards };
  if (picks) {
    const list = checkPicks(c, picks, rarity);
    if (!list || list.reduce((s, p) => s + p.n, 0) !== TRADE_UP_COUNT) return null;
    for (const { id, n, o } of list) cards[id] = spend(o, n);
  } else for (let left = TRADE_UP_COUNT; left > 0; left--) {
    // la carte avec le plus de doublons donne un exemplaire, puis on recommence
    const [id, o] = Object.entries(cards)
      .filter(([, o]) => o.card.rarity === rarity && spare(c, o) > 0)
      .sort(([, a], [, b]) => duplicates(b) - duplicates(a) || a.card.name.localeCompare(b.card.name))[0];
    cards[id] = spend(o, 1);
  }
  const card = candidates[Math.floor(random() * candidates.length)];
  return { collection: receive({ ...c, cards }, card, now), card };
}

// ---------- Finitions ----------

/** La prochaine finition possible pour cette carte (même si tu n'as pas encore assez d'exemplaires). */
export function nextFinish(o: OwnedCard) {
  return FINISHES.find((f) => (f.from ?? undefined) === o.finish) ?? null;
}

export function upgrade(c: Collection, id: number): Collection | null {
  const o = c.cards[id];
  const f = o && nextFinish(o);
  if (!o || !f || copies(o) < f.need) return null;
  return { ...c, cards: { ...c.cards, [id]: { ...spend(o, f.cost), finish: f.id } } };
}
