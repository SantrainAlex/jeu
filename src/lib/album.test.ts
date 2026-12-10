import { describe, expect, it } from "vitest";
import { albumStats } from "./album";
import type { Card } from "./cards";
import type { OwnedCard } from "./data";

const card = (id: number, rarity: Card["rarity"] = "commune"): Card => ({ id, name: `Jeu ${id}`, image: null, rarity, released: null });
const own = (c: Card, count = 1, used = 0): OwnedCard => ({ card: c, count, used, firstAt: "2026-01-01" });

describe("albumStats", () => {
  const pool = [card(1), card(2), card(-3), card(4, "rare")];

  it("ne compte jamais plus de cartes que le catalogue", () => {
    // 5 communes en main, mais seules 2 sont encore dans le catalogue (qui en a 3)
    const owned = [own(card(1)), own(card(-3)), own(card(10)), own(card(11)), own(card(12))];
    const s = albumStats(owned, pool);
    expect(s.rarity("commune")).toEqual({ owned: 2, total: 3 });
    expect(s.held).toBe(5);
    expect(s.inPool).toBe(2);
    expect(s.old).toBe(3);
  });

  it("range une carte avec la rareté actuelle du catalogue", () => {
    const s = albumStats([own(card(4, "commune"))], pool);
    expect(s.rarity("rare")).toEqual({ owned: 1, total: 1 });
    expect(s.rarity("commune").owned).toBe(0);
  });

  it("ignore les cartes dont il ne reste aucun exemplaire et compte les doublons", () => {
    const s = albumStats([own(card(1), 3), own(card(2), 2, 2)], pool);
    expect(s.held).toBe(1);
    expect(s.duplicates).toBe(2);
  });

  it("sans catalogue, garde la rareté de la carte", () => {
    const s = albumStats([own(card(1)), own(card(9, "rare"))], null);
    expect(s.rarity("rare").owned).toBe(1);
    expect(s.old).toBe(0);
  });
});
