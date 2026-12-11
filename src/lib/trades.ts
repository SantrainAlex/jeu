/**
 * Les échanges de cartes entre joueurs (sans dépendance au navigateur ni à la base, donc testable).
 * Un joueur propose « je te donne ces cartes » contre « tu me donnes celles-là » ; l'autre accepte, refuse,
 * ou celui qui propose annule. Seuls les doublons s'échangent : ton dernier exemplaire d'une carte reste toujours à toi.
 * Le serveur revérifie tout au moment d'accepter : si l'un des deux n'a plus les cartes, l'échange est refusé.
 */
import type { Card } from "./cards";
import type { Collection } from "./data";
import { periodKey } from "./quests";
import { findOwnedKey } from "./sameGame";
import { isProtected, spare } from "./workshop";

export const TRADE_LIMITS = {
  /** cartes différentes de chaque côté */
  cardsPerSide: 5,
  /** exemplaires au total de chaque côté */
  copiesPerSide: 10,
  /** offres en attente que tu peux avoir envoyées en même temps */
  openSent: 10,
  /** offres en attente vers le même joueur */
  openToSamePlayer: 3,
  /** offres en attente qu'un joueur peut recevoir (au-delà, il faut qu'il en traite) */
  openReceived: 30,
  /** une offre sans réponse expire au bout de ce nombre de jours */
  expireDays: 7,
} as const;

/**
 * Cadeaux : on offre 1 de ses doublons à un autre joueur, sans rien demander en retour.
 * Au plus 1 par jour, 3 par semaine (depuis lundi) et 10 par mois (depuis le 1er), heure de Paris.
 */
export const GIFT_LIMITS = { day: 1, week: 3, month: 10 } as const;
export type GiftPeriod = keyof typeof GIFT_LIMITS;
const GIFT_PERIODS: GiftPeriod[] = ["day", "week", "month"];

/** Cadeaux déjà offerts pendant le jour, la semaine et le mois en cours (dates d'envoi). */
export function giftsUsed(sentAt: string[], now = Date.now()): Record<GiftPeriod, number> {
  const used = { day: 0, week: 0, month: 0 };
  for (const at of sentAt) {
    for (const p of GIFT_PERIODS) if (periodKey(p, new Date(at)) === periodKey(p, now)) used[p]++;
  }
  return used;
}

/** La limite atteinte (la plus courte d'abord), ou null si on peut encore offrir. */
export function giftBlocked(used: Record<GiftPeriod, number>): GiftPeriod | null {
  return GIFT_PERIODS.find((p) => used[p] >= GIFT_LIMITS[p]) ?? null;
}

export const GIFT_BLOCKED_TEXT: Record<GiftPeriod, string> = {
  day: "Tu as déjà offert une carte aujourd'hui. Tu pourras en offrir une autre demain.",
  week: `Tu as déjà offert ${GIFT_LIMITS.week} cartes cette semaine. Prochain cadeau possible lundi.`,
  month: `Tu as déjà offert ${GIFT_LIMITS.month} cartes ce mois-ci. Prochain cadeau possible le 1er du mois.`,
};

/** Un cadeau est enregistré comme un échange où l'on ne demande rien. */
export const isGift = (t: { want: unknown[] }) => t.want.length === 0;

export const EXPIRE_MS = TRADE_LIMITS.expireDays * 24 * 60 * 60 * 1000;

export type TradeLine = { id: number; n: number };
/** Une ligne d'offre telle qu'on l'affiche : la carte et le nombre d'exemplaires. */
export type TradeItem = TradeLine & { card: Card; /** cadeau : la carte manquait à l'album de celui qui la reçoit */ isNew?: boolean };

export type TradeStatus = "pending" | "accepted" | "refused" | "cancelled" | "expired";

export type TradeAction =
  /** replaces : l'offre reçue de ce joueur à laquelle on répond (contre-offre) ; elle est refusée quand la nouvelle part */
  | { type: "propose"; to: string; give: TradeLine[]; want: TradeLine[]; replaces?: string }
  | { type: "accept" | "refuse" | "cancel"; id: string }
  /** offrir 1 exemplaire d'un de ses doublons */
  | { type: "gift"; to: string; id: number };

// les cartes des jeux venus d'IGDB ont un numéro négatif (ex. -26845), celles de RAWG un numéro positif
const isId = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x !== 0;
const isCount = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 1;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const USERNAME = /^[\p{L}\p{N}_.-]{3,20}$/u;

/** Vérifie une liste de cartes envoyée par le navigateur (et regroupe une même carte écrite deux fois). */
export function parseLines(raw: unknown): TradeLine[] | null {
  if (!Array.isArray(raw) || raw.length > TRADE_LIMITS.cardsPerSide * 2) return null;
  const byId = new Map<number, number>();
  for (const x of raw) {
    if (!x || typeof x !== "object") return null;
    const { id, n } = x as Record<string, unknown>;
    if (!isId(id) || !isCount(n)) return null;
    byId.set(id, (byId.get(id) ?? 0) + n);
  }
  const lines = [...byId].map(([id, n]) => ({ id, n }));
  if (lines.length < 1 || lines.length > TRADE_LIMITS.cardsPerSide) return null;
  if (lines.reduce((s, l) => s + l.n, 0) > TRADE_LIMITS.copiesPerSide) return null;
  return lines;
}

/** Vérifie une demande venue de l'extérieur : tout ce qui n'a pas la forme attendue est refusé. */
export function parseTradeAction(raw: unknown): TradeAction | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  if (a.type === "propose") {
    if (typeof a.to !== "string" || !USERNAME.test(a.to.trim())) return null;
    const give = parseLines(a.give);
    const want = parseLines(a.want);
    if (!give || !want) return null;
    if (a.replaces === undefined) return { type: "propose", to: a.to.trim(), give, want };
    if (typeof a.replaces !== "string" || !UUID.test(a.replaces)) return null;
    return { type: "propose", to: a.to.trim(), give, want, replaces: a.replaces };
  }
  if (a.type === "gift") {
    if (typeof a.to !== "string" || !USERNAME.test(a.to.trim()) || !isId(a.id)) return null;
    return { type: "gift", to: a.to.trim(), id: a.id };
  }
  if (a.type === "accept" || a.type === "refuse" || a.type === "cancel") {
    return typeof a.id === "string" && UUID.test(a.id) ? { type: a.type, id: a.id } : null;
  }
  return null;
}

/** Les doublons d'une collection qu'on peut proposer à l'échange, les plus rares d'abord. */
export function tradableCards(c: Collection): TradeItem[] {
  const order = ["mythique", "legendaire", "epique", "rare", "commune"];
  return Object.values(c.cards)
    .map((o) => ({ id: o.card.id, n: spare(c, o), card: o.card }))
    .filter((x) => x.n > 0)
    .sort((a, b) => order.indexOf(a.card.rarity) - order.indexOf(b.card.rarity) || a.card.name.localeCompare(b.card.name, "fr"));
}

/** Les cartes d'une offre, avec leurs infos, si le joueur les a bien en doublon ; sinon null. */
export function itemsFrom(c: Collection, lines: TradeLine[]): TradeItem[] | null {
  const items: TradeItem[] = [];
  for (const l of lines) {
    const o = c.cards[l.id];
    if (!o || spare(c, o) < l.n) return null;
    // la carte reçue est une carte normale : la finition argent ou or reste chez celui qui la donne
    items.push({ ...l, card: o.card });
  }
  return items;
}

/** Le nom de la première carte de ces lignes qui est un favori protégé de ce joueur (pour un message clair), sinon null. */
export function protectedFavorite(c: Collection, lines: TradeLine[]): string | null {
  for (const l of lines) {
    const o = c.cards[l.id];
    if (o && isProtected(c, o)) return o.card.name;
  }
  return null;
}

/** Message affiché quand on essaie de donner un favori protégé. */
export const favoriteBlockedText = (name: string) =>
  `« ${name} » est dans tes favoris protégés : ses doublons ne peuvent pas être échangés ni offerts. Pour le faire quand même, coche « Autoriser l'utilisation de mes favoris » dans l'atelier, ou retire l'étoile dans Mon album.`;

function take(c: Collection, items: TradeItem[]): Collection {
  const cards = { ...c.cards };
  for (const it of items) {
    const o = cards[it.id];
    cards[it.id] = { ...o, count: o.count - it.n };
  }
  return { ...c, cards };
}

function give(c: Collection, items: TradeItem[], at: string): Collection {
  const cards = { ...c.cards };
  for (const it of items) {
    // le même jeu peut être rangé chez toi sous un autre numéro de carte : on ajoute l'exemplaire à celui-là
    const key = findOwnedKey(cards, it.card) ?? String(it.id);
    const prev = cards[key];
    const { id, name, image, cover, rarity, released } = it.card;
    cards[key] = prev
      ? { ...prev, count: prev.count + it.n }
      : { card: { id, name, image, cover, rarity, released }, count: it.n, firstAt: at };
  }
  return { ...c, cards };
}

/**
 * Fait l'échange : `from` donne `give` à `to`, et `to` donne `want` à `from`.
 * Revérifie que chacun a encore les doublons (sinon null, et rien ne change).
 */
export function applyTrade(
  from: Collection,
  to: Collection,
  lines: { give: TradeLine[]; want: TradeLine[] },
  now = Date.now(),
): { from: Collection; to: Collection } | null {
  const given = itemsFrom(from, lines.give);
  const wanted = itemsFrom(to, lines.want);
  if (!given || !wanted) return null;
  const at = new Date(now).toISOString();
  return {
    from: give(take(from, given), wanted, at),
    to: give(take(to, wanted), given, at),
  };
}

/** Une offre telle que le navigateur l'affiche (jamais l'identifiant ni l'e-mail des joueurs, seulement leur nom). */
export type TradeView = {
  id: string;
  /** true = c'est toi qui as proposé */
  sent: boolean;
  /** le nom de l'autre joueur */
  other: string;
  /** ce que donne celui qui propose */
  give: TradeItem[];
  /** ce qu'il demande en échange */
  want: TradeItem[];
  status: TradeStatus;
  createdAt: string;
  resolvedAt: string | null;
  expiresAt: string;
};

/** Des cartes reçues d'un autre joueur (cadeau, ou ton offre qu'il a acceptée), pour l'animation d'arrivée. */
export type Arrival = { id: string; kind: "gift" | "trade"; from: string; cards: TradeItem[]; at: string };

export type TradesList = {
  username: string | null;
  received: TradeView[];
  sent: TradeView[];
  history: TradeView[];
  /** cadeaux reçus ces 30 derniers jours (les plus récents d'abord) */
  giftsReceived?: TradeView[];
  /** cadeaux que tu as offerts ce jour / cette semaine / ce mois */
  giftsUsed?: Record<GiftPeriod, number>;
};

/** Une offre en attente depuis trop longtemps est expirée. */
export const isExpired = (createdAt: string, now = Date.now()) => now - Date.parse(createdAt) > EXPIRE_MS;
