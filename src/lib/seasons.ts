/**
 * Les saisons du classement : chaque mois (heure de Paris), un classement de saison repart de zéro.
 * Les points de saison = les points de collection gagnés pendant le mois (calculés par la base, voir supabase/schema.sql).
 * Les 3 premiers d'une saison terminée gagnent un trophée et des boosters, donnés une seule fois par le serveur.
 * Ce fichier n'a pas de dépendance au navigateur : il est testable et partagé entre le site et le serveur.
 */
import type { Collection } from "./data";
import type { Reward } from "./quests";
import { msUntilReset, parisDay } from "./quests";

/** Les récompenses des 3 premiers d'une saison. */
export const SEASON_REWARDS: Record<1 | 2 | 3, Required<Reward>> = {
  1: { packs: 5, coins: 500 },
  2: { packs: 3, coins: 300 },
  3: { packs: 2, coins: 150 },
};

/** La saison en cours (AAAA-MM, heure de Paris), comme `current_season()` dans la base. */
export function seasonKey(now: number | Date = Date.now()): string {
  return parisDay(now).slice(0, 7);
}

/** La saison d'avant (« 2026-01 » → « 2025-12 »). */
export function previousSeason(key: string): string {
  const y = +key.slice(0, 4);
  const m = +key.slice(5, 7);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** « 2026-12 » → « décembre 2026 ». */
export function seasonLabel(key: string): string {
  const m = +key.slice(5, 7);
  return MONTHS[m - 1] ? `${MONTHS[m - 1]} ${key.slice(0, 4)}` : key;
}

const SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/** « 2026-12 » → « déc. 26 » : version courte pour les trophées. */
export function seasonShort(key: string): string {
  const name = SHORT[+key.slice(5, 7) - 1];
  return name ? `${name} ${key.slice(2, 4)}` : key;
}

const DAY_MS = 24 * 3600 * 1000;

/** Millisecondes avant la fin de la saison (minuit, heure de Paris, le 1er du mois suivant). */
export function msUntilSeasonEnd(now = Date.now()): number {
  const day = parisDay(now);
  const y = +day.slice(0, 4);
  const m = +day.slice(5, 7);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return msUntilReset(now) + (daysInMonth - +day.slice(8, 10)) * DAY_MS;
}

/** « 22 jours », « 5 h », « 12 min ». */
export function seasonEndLabel(ms: number): string {
  if (ms >= 2 * DAY_MS) return `${Math.floor(ms / DAY_MS)} jours`;
  if (ms >= DAY_MS) return "1 jour";
  const h = Math.floor(ms / 3600000);
  return h >= 1 ? `${h} h` : `${Math.max(1, Math.ceil(ms / 60000))} min`;
}

export const rankLabel = (rank: number) => (rank === 1 ? "1er" : `${rank}e`);

export type SeasonWin = { season: string; rank: number };
export type SeasonPrize = SeasonWin & { reward: Required<Reward> };

/**
 * Donne les récompenses des saisons terminées où le joueur a fini dans les 3 premiers, et pas encore récupérées.
 * Chaque saison est notée dans la collection (`seasonRewards`) : on ne peut la récupérer qu'une fois.
 */
export function claimSeasonRewards(
  c: Collection,
  wins: SeasonWin[],
  now: number | Date = Date.now(),
): { collection: Collection; prizes: SeasonPrize[] } {
  const current = seasonKey(now);
  const done = new Set(c.seasonRewards ?? []);
  const prizes: SeasonPrize[] = [];
  for (const w of [...wins].sort((a, b) => a.season.localeCompare(b.season))) {
    const rank = Math.floor(Number(w.rank));
    if (!/^\d{4}-\d{2}$/.test(w.season) || w.season >= current || done.has(w.season)) continue;
    if (rank !== 1 && rank !== 2 && rank !== 3) continue;
    done.add(w.season);
    prizes.push({ season: w.season, rank, reward: SEASON_REWARDS[rank] });
  }
  if (prizes.length === 0) return { collection: c, prizes };
  const packs = prizes.reduce((s, p) => s + p.reward.packs, 0);
  const coins = prizes.reduce((s, p) => s + p.reward.coins, 0);
  return {
    prizes,
    collection: {
      ...c,
      extraPacks: (c.extraPacks ?? 0) + packs,
      coinsEarned: c.coinsEarned + coins,
      seasonRewards: [...(c.seasonRewards ?? []), ...prizes.map((p) => p.season)],
    },
  };
}
