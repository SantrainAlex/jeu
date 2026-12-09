/**
 * Le calendrier de l'Avent : 24 cases, du 1er au 24 décembre (heure de Paris).
 * Chaque case s'ouvre à partir de son jour, une seule fois par compte, et donne une carte ou des pièces.
 * Les cases oubliées peuvent être rattrapées jusqu'au 31 décembre.
 * Les règles sont ici, sans dépendance au navigateur ; avec les comptes, c'est le serveur (/api/cartes/action) qui les applique.
 */
import { RARITIES, type Card, type Rarity } from "./cards";
import type { Collection } from "./data";
import { msUntilReset, parisDay } from "./quests";

export const ADVENT_DAYS = 24;

/** Ce que contient une case : des pièces, une carte d'une rareté donnée, ou les deux (la case 24). */
export type AdventPrize = { coins?: number; card?: Rarity };

/** Le contenu des 24 cases (case 1 = 1er décembre). Le contenu reste caché tant que la case n'est pas ouverte. */
export const ADVENT_PRIZES: AdventPrize[] = [
  { coins: 50 }, // 1
  { card: "rare" },
  { coins: 75 },
  { card: "rare" },
  { coins: 100 }, // 5
  { card: "epique" }, // Saint-Nicolas
  { coins: 75 },
  { card: "rare" },
  { coins: 100 },
  { card: "rare" }, // 10
  { coins: 125 },
  { card: "epique" },
  { coins: 100 },
  { card: "rare" },
  { coins: 150 }, // 15
  { card: "rare" },
  { coins: 125 },
  { card: "epique" },
  { coins: 150 },
  { card: "rare" }, // 20
  { coins: 200 },
  { card: "epique" },
  { coins: 250 },
  { card: "legendaire", coins: 300 }, // 24 : le gros cadeau
];

/** Une case ouverte : ce qu'elle a donné. */
export type AdventOpened = { day: number; at: string; coins?: number; card?: Card; /** la carte était nouvelle (pas un doublon) */ isNew?: boolean };

/** Les cases ouvertes cette année (une nouvelle année repart de zéro). */
export type AdventState = { year: number; opened: AdventOpened[] };

/** Où on en est dans le calendrier à l'heure de Paris. */
export function adventClock(now: number | Date = Date.now()) {
  const [year, month, day] = parisDay(now).split("-").map(Number);
  const december = month === 12;
  return {
    year,
    /** dernière case qu'on peut ouvrir aujourd'hui (0 = aucune : on n'est pas en décembre) */
    unlocked: december ? Math.min(day, ADVENT_DAYS) : 0,
    /** jour de décembre (0 hors décembre) */
    today: december ? day : 0,
    /** hors décembre (de janvier à novembre, on attend le prochain décembre) */
    offSeason: !december,
  };
}

/** Les cases ouvertes cette année. */
export function openedThisYear(c: Pick<Collection, "advent">, now: number | Date = Date.now()): AdventOpened[] {
  const { year } = adventClock(now);
  return c.advent?.year === year ? c.advent.opened : [];
}

export type AdventResult = { collection: Collection; opened: AdventOpened } | { error: string };

/**
 * Tire une carte de la rareté voulue dans la liste officielle, en préférant une carte que tu n'as pas encore.
 * S'il n'y a aucune carte de cette rareté (petit catalogue), on prend la rareté la plus proche en dessous, puis au-dessus.
 */
export function pickPrizeCard(pool: Card[], rarity: Rarity, owned: Collection["cards"], random: () => number = Math.random): Card | null {
  const order = RARITIES.map((r) => r.id);
  const start = order.indexOf(rarity);
  const tries = [...order.slice(0, start + 1).reverse(), ...order.slice(start + 1)];
  for (const r of tries) {
    const list = pool.filter((c) => c.rarity === r);
    if (!list.length) continue;
    const fresh = list.filter((c) => !owned[c.id]);
    const from = fresh.length ? fresh : list;
    return from[Math.floor(random() * from.length)];
  }
  return null;
}

/**
 * Ouvre la case `day` : refusée si ce n'est pas encore son jour, si on n'est pas en décembre ou si elle est déjà ouverte.
 * La carte vient toujours de `pool` (la liste officielle), jamais de ce qu'envoie le navigateur.
 */
export function openAdventDay(c: Collection, day: number, pool: Card[], now = Date.now(), random: () => number = Math.random): AdventResult {
  if (!Number.isInteger(day) || day < 1 || day > ADVENT_DAYS) return { error: "Cette case n'existe pas." };
  const clock = adventClock(now);
  if (clock.offSeason) return { error: "Le calendrier de l'Avent ouvre le 1er décembre." };
  if (day > clock.unlocked) return { error: `Patience : cette case s'ouvre le ${day} décembre.` };
  const opened = openedThisYear(c, now);
  if (opened.some((o) => o.day === day)) return { error: "Tu as déjà ouvert cette case." };

  const prize = ADVENT_PRIZES[day - 1];
  const at = new Date(now).toISOString();
  const entry: AdventOpened = { day, at };
  let next: Collection = { ...c };

  if (prize.card) {
    const card = pickPrizeCard(pool, prize.card, c.cards, random);
    if (!card) return { error: "Les cartes ne sont pas disponibles pour le moment, réessaie plus tard." };
    const prev = c.cards[card.id];
    next = {
      ...next,
      cards: { ...c.cards, [card.id]: prev ? { ...prev, count: prev.count + 1 } : { card, count: 1, firstAt: at } },
    };
    entry.card = card;
    entry.isNew = !prev;
  }
  if (prize.coins) {
    next = { ...next, coinsEarned: c.coinsEarned + prize.coins };
    entry.coins = prize.coins;
  }

  next.advent = { year: clock.year, opened: [...opened, entry] };
  return { collection: next, opened: entry };
}

/** Temps avant la prochaine case (minuit à Paris), ou null s'il n'y a pas de case à venir avant demain. */
export function nextDayIn(now = Date.now()): number | null {
  const { offSeason, today } = adventClock(now);
  return offSeason || today >= ADVENT_DAYS ? null : msUntilReset(now);
}

/** « 50 pièces », « une carte Épique », « une carte Légendaire + 300 pièces ». */
export function openedLabel(o: Pick<AdventOpened, "coins" | "card">) {
  const parts: string[] = [];
  if (o.card) parts.push(`la carte ${o.card.name}`);
  if (o.coins) parts.push(`${o.coins} pièces`);
  return parts.join(" + ");
}
