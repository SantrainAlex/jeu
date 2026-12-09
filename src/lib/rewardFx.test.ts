import { describe, expect, it } from "vitest";
import { EMPTY_COLLECTION, type Collection } from "./data";
import { gainBetween } from "./rewardFx";

const now = Date.now();
const base: Collection = { ...EMPTY_COLLECTION, coinsEarned: 200, coinsSpent: 50, extraPacks: 0, stock: 0, stockAt: new Date(now).toISOString() } as Collection;

describe("gainBetween", () => {
  it("compte les pièces et les boosters gagnés", () => {
    const after = { ...base, coinsEarned: 300, extraPacks: 2 };
    expect(gainBetween(base, after, 0, now)).toEqual({ coins: 100, packs: 2, coinsTotal: 250 });
  });
  it("ne fête rien quand on dépense seulement", () => {
    expect(gainBetween(base, { ...base, coinsSpent: 200 }, 0, now)).toBeNull();
  });
  it("un booster acheté : seulement le booster", () => {
    const after = { ...base, coinsSpent: 200, extraPacks: 1 };
    expect(gainBetween(base, after, 0, now)).toEqual({ coins: 0, packs: 1, coinsTotal: 0 });
  });
});
