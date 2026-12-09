import { describe, expect, it } from "vitest";
import { ADVENT_DAYS, ADVENT_PRIZES, adventClock, nextDayIn, openAdventDay, openedThisYear } from "./advent";
import type { Card } from "./cards";
import { EMPTY_COLLECTION, coins } from "./data";

const pool: Card[] = [
  ...[1, 2, 3].map((id): Card => ({ id, name: `Rare ${id}`, image: null, released: null, rarity: "rare" })),
  ...[4, 5].map((id): Card => ({ id, name: `Épique ${id}`, image: null, released: null, rarity: "epique" })),
  { id: 6, name: "Légende", image: null, released: null, rarity: "legendaire" },
];
// 9 décembre 2026, 12 h à Paris
const DEC9 = Date.parse("2026-12-09T11:00:00Z");

describe("calendrier de l'Avent", () => {
  it("a 24 cases avec un contenu", () => {
    expect(ADVENT_PRIZES).toHaveLength(ADVENT_DAYS);
    for (const p of ADVENT_PRIZES) expect(p.card || p.coins).toBeTruthy();
  });

  it("suit l'heure de Paris", () => {
    // 23 h 30 le 9 à Paris = 22 h 30 UTC : encore le 9
    expect(adventClock(Date.parse("2026-12-09T22:30:00Z")).unlocked).toBe(9);
    // 0 h 30 le 10 à Paris = 23 h 30 UTC le 9 : déjà le 10
    expect(adventClock(Date.parse("2026-12-09T23:30:00Z")).unlocked).toBe(10);
    expect(adventClock(Date.parse("2026-11-30T12:00:00Z")).offSeason).toBe(true);
    expect(adventClock(Date.parse("2026-12-28T12:00:00Z")).unlocked).toBe(24);
  });

  it("refuse une case pas encore débloquée ou hors décembre", () => {
    expect(openAdventDay(EMPTY_COLLECTION, 10, pool, DEC9)).toEqual({ error: "Patience : cette case s'ouvre le 10 décembre." });
    expect("error" in openAdventDay(EMPTY_COLLECTION, 1, pool, Date.parse("2026-11-30T12:00:00Z"))).toBe(true);
    expect("error" in openAdventDay(EMPTY_COLLECTION, 1, pool, Date.parse("2027-01-01T12:00:00Z"))).toBe(true);
    expect("error" in openAdventDay(EMPTY_COLLECTION, 0, pool, DEC9)).toBe(true);
    expect("error" in openAdventDay(EMPTY_COLLECTION, 25, pool, DEC9)).toBe(true);
  });

  it("donne des pièces, une seule fois par case", () => {
    const r = openAdventDay(EMPTY_COLLECTION, 1, pool, DEC9);
    if ("error" in r) throw new Error(r.error);
    expect(coins(r.collection)).toBe(50);
    expect(r.opened).toMatchObject({ day: 1, coins: 50 });
    expect(openAdventDay(r.collection, 1, pool, DEC9)).toEqual({ error: "Tu as déjà ouvert cette case." });
  });

  it("donne une carte de la bonne rareté, de préférence une qu'on n'a pas", () => {
    const owned = { ...EMPTY_COLLECTION, cards: { 4: { card: pool[3], count: 1, firstAt: "x" } } };
    const r = openAdventDay(owned, 6, pool, DEC9, () => 0);
    if ("error" in r) throw new Error(r.error);
    expect(r.opened.card?.id).toBe(5);
    expect(r.opened.isNew).toBe(true);
    // il ne reste que des épiques déjà possédées : doublon
    const again = openAdventDay(r.collection, 6 + 6, pool, DEC9 + 3 * 86400000, () => 0);
    if ("error" in again) throw new Error(again.error);
    expect(again.opened.isNew).toBe(false);
    expect(r.collection.cards[5].count).toBe(1);
  });

  it("permet de rattraper les cases passées, et la case 24 donne carte + pièces", () => {
    let c = EMPTY_COLLECTION;
    const dec27 = Date.parse("2026-12-27T10:00:00Z");
    for (let d = 1; d <= ADVENT_DAYS; d++) {
      const r = openAdventDay(c, d, pool, dec27);
      if ("error" in r) throw new Error(r.error);
      c = r.collection;
    }
    expect(openedThisYear(c, dec27)).toHaveLength(24);
    expect(c.advent?.opened.at(-1)).toMatchObject({ day: 24, coins: 300, card: { rarity: "legendaire" } });
    // l'année suivante, tout recommence
    expect(openedThisYear(c, Date.parse("2027-12-01T10:00:00Z"))).toHaveLength(0);
  });

  it("sans carte disponible, refuse sans rien changer", () => {
    expect("error" in openAdventDay(EMPTY_COLLECTION, 2, [], DEC9)).toBe(true);
  });

  it("compte à rebours jusqu'à minuit à Paris", () => {
    expect(nextDayIn(DEC9)).toBe(12 * 3600 * 1000);
    expect(nextDayIn(Date.parse("2026-12-25T10:00:00Z"))).toBeNull();
  });
});
