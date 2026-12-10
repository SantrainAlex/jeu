/**
 * Les pastilles de nouveautés (« 2 », « 5 »…) sur les onglets de la partie Cartes et sur « Cartes » dans le menu.
 * Ce qui compte, c'est ce qui attend le joueur : des boosters à ouvrir, des récompenses à récupérer, des cases du
 * calendrier à ouvrir, des offres d'échange auxquelles répondre et des cadeaux pas encore vus.
 * (Sans dépendance au navigateur ni à la base, donc testable.)
 */
import { adventClock, openedThisYear } from "./advent";
import { availablePacks } from "./cards";
import { challengeBoard } from "./challenges";
import type { Collection } from "./data";
import { PERIODS, bonusBoard, bonusUnlocked, questBoard, ratedCounts, withLegacyBonus } from "./quests";

/** Ce que le serveur dit des échanges : offres reçues en attente, et date d'envoi des cadeaux reçus (30 derniers jours). */
export type TradeNews = { offers: number; gifts: string[] };

export type CardNews = {
  /** onglet Boosters : boosters à ouvrir + quêtes et défis finis dont la récompense attend */
  boosters: number;
  /** onglet Échanges : offres reçues à traiter + cadeaux reçus pas encore vus */
  echanges: number;
  /** onglet Calendrier de l'Avent : cases débloquées pas encore ouvertes */
  avent: number;
  /** pastille de « Cartes » dans le menu : tout additionné */
  total: number;
};

export const NO_NEWS: CardNews = { boosters: 0, echanges: 0, avent: 0, total: 0 };

type RatingLike = { ratedAt?: string };

/** Quêtes (jour, semaine, mois, bonus débloquées) et défis finis dont la récompense n'est pas encore récupérée. */
export function rewardsToClaim(c: Collection, ratings: Record<string, RatingLike>, now = Date.now()): number {
  const rated = ratedCounts(ratings, now);
  let n = 0;
  for (const p of PERIODS) {
    n += questBoard(c, rated[p.id], now, p.id).filter((q) => q.done && !q.claimed).length;
    if (bonusUnlocked(c, p.id, now)) n += bonusBoard(c, rated[p.id], now, p.id).filter((q) => q.done && !q.claimed).length;
  }
  n += challengeBoard(c).filter((ch) => ch.done && !ch.finished).length;
  return n;
}

/** Cases du calendrier qu'on peut ouvrir maintenant (0 hors décembre). */
export function adventToOpen(c: Collection, now = Date.now()): number {
  const clock = adventClock(now);
  if (clock.offSeason) return 0;
  return Math.max(0, clock.unlocked - openedThisYear(c, now).length);
}

/** Cadeaux reçus après la dernière visite de l'onglet Échanges (`seen` = date du plus récent déjà vu). */
export function unseenGifts(gifts: string[], seen: string | null): number {
  return gifts.filter((at) => at > (seen ?? "")).length;
}

export function cardNews(
  input: { collection: Collection; ratings: Record<string, RatingLike>; trades: TradeNews | null; giftsSeen: string | null },
  now = Date.now(),
): CardNews {
  const c = withLegacyBonus(input.collection, Object.keys(input.ratings).length);
  const boosters = availablePacks(c, now).total + rewardsToClaim(c, input.ratings, now);
  const echanges = input.trades ? input.trades.offers + unseenGifts(input.trades.gifts, input.giftsSeen) : 0;
  const avent = adventToOpen(c, now);
  return { boosters, echanges, avent, total: boosters + echanges + avent };
}

/** Le texte de la pastille : « 9+ » au-delà de 9 pour qu'elle reste petite. */
export const badgeText = (n: number) => (n > 9 ? "9+" : String(n));

/** Dans le navigateur : date du cadeau reçu le plus récent déjà vu dans l'onglet Échanges. */
export const GIFTS_SEEN_KEY = "raidly-cadeaux-vus";
