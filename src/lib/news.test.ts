import { describe, expect, it } from "vitest";
import { EMPTY_COLLECTION, type Collection } from "./data";
import { adventToOpen, badgeText, cardNews, rewardsToClaim, unseenGifts } from "./news";
import { MAX_STOCK } from "./cards";
import { bonusBoard } from "./quests";

// 10 décembre 2026, 12 h à Paris
const DEC10 = Date.parse("2026-12-10T11:00:00Z");
const NOV20 = Date.parse("2026-11-20T11:00:00Z");
// réserve vide à l'instant, aucun booster gagné
const empty: Collection = { ...EMPTY_COLLECTION, stock: 0, stockAt: new Date(DEC10).toISOString(), extraPacks: 0 };

describe("pastilles de nouveautés", () => {
  it("compte les offres reçues et seulement les cadeaux pas encore vus", () => {
    const gifts = ["2026-12-09T10:00:00.123456+00:00", "2026-12-08T10:00:00+00:00", "2026-12-01T10:00:00+00:00"];
    expect(unseenGifts(gifts, null)).toBe(3);
    expect(unseenGifts(gifts, gifts[1])).toBe(1);
    expect(unseenGifts(gifts, gifts[0])).toBe(0);
    const n = cardNews({ collection: empty, ratings: {}, trades: { offers: 2, gifts }, giftsSeen: gifts[1] }, NOV20);
    expect(n.echanges).toBe(3);
  });

  it("pas de pastille Échanges sans réponse du serveur", () => {
    expect(cardNews({ collection: empty, ratings: {}, trades: null, giftsSeen: null }, NOV20).echanges).toBe(0);
  });

  it("compte les cases du calendrier pas encore ouvertes, seulement en décembre", () => {
    expect(adventToOpen(EMPTY_COLLECTION, DEC10)).toBe(10);
    const opened = { ...EMPTY_COLLECTION, advent: { year: 2026, opened: [1, 2, 3].map((day) => ({ day, coins: 10 })) } } as Collection;
    expect(adventToOpen(opened, DEC10)).toBe(7);
    expect(adventToOpen(EMPTY_COLLECTION, NOV20)).toBe(0);
    // les cases de l'an dernier ne comptent pas
    const lastYear = { ...EMPTY_COLLECTION, advent: { year: 2025, opened: [{ day: 1, coins: 10 }] } } as Collection;
    expect(adventToOpen(lastYear, DEC10)).toBe(10);
  });

  it("compte les boosters à ouvrir", () => {
    const full = { ...EMPTY_COLLECTION, extraPacks: 2 };
    expect(cardNews({ collection: full, ratings: {}, trades: null, giftsSeen: null }, NOV20).boosters).toBe(MAX_STOCK + 2);
    expect(cardNews({ collection: empty, ratings: {}, trades: null, giftsSeen: null }, NOV20).boosters).toBe(0);
  });

  it("compte une quête finie pas encore récupérée", () => {
    expect(rewardsToClaim(empty, {}, DEC10)).toBe(0);
    // beaucoup de boosters ouverts aujourd'hui, cette semaine et ce mois : les quêtes « ouvrir des boosters » sont finies
    const busy = {
      ...empty,
      quests: { day: "2026-12-10", counts: { opened: 99, rare: 99, fresh: 99, workshop: 99, recycled: 99 }, claimed: [] },
    } as Collection;
    expect(rewardsToClaim(busy, {}, DEC10)).toBeGreaterThan(0);
    const claimedAll = { ...busy, quests: { ...busy.quests!, claimed: ["opened", "rare", "fresh", "workshop", "recycled", "rated", "all"] } } as Collection;
    // tout le jour récupéré : il ne reste que les quêtes bonus du jour, débloquées par « toutes les quêtes »
    const bonusDone = bonusBoard(claimedAll, 0, DEC10, "day").filter((q) => q.done).length;
    expect(bonusDone).toBeGreaterThan(0);
    expect(rewardsToClaim(claimedAll, {}, DEC10)).toBe(bonusDone);
  });

  it("additionne tout pour le menu", () => {
    const n = cardNews({ collection: { ...empty, extraPacks: 1 }, ratings: {}, trades: { offers: 1, gifts: [] }, giftsSeen: null }, DEC10);
    expect(n.total).toBe(n.boosters + n.echanges + n.avent);
    expect(n).toMatchObject({ boosters: 1, echanges: 1, avent: 10 });
  });

  it("écrit 9+ au-delà de 9", () => {
    expect(badgeText(3)).toBe("3");
    expect(badgeText(12)).toBe("9+");
  });
});
