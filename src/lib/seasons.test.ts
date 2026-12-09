import { describe, expect, it } from "vitest";
import { EMPTY_COLLECTION } from "./data";
import {
  SEASON_REWARDS,
  claimSeasonRewards,
  msUntilSeasonEnd,
  previousSeason,
  seasonEndLabel,
  seasonKey,
  seasonLabel,
  seasonShort,
} from "./seasons";

const DEC = Date.parse("2026-12-09T15:00:00Z");

describe("saisons", () => {
  it("suit le mois à l'heure de Paris", () => {
    expect(seasonKey(DEC)).toBe("2026-12");
    // 31 décembre 23h30 UTC = 1er janvier 0h30 à Paris
    expect(seasonKey(Date.parse("2026-12-31T23:30:00Z"))).toBe("2027-01");
    expect(seasonKey(Date.parse("2026-11-30T22:30:00Z"))).toBe("2026-11");
  });

  it("trouve la saison d'avant", () => {
    expect(previousSeason("2026-12")).toBe("2026-11");
    expect(previousSeason("2027-01")).toBe("2026-12");
  });

  it("écrit les noms des saisons", () => {
    expect(seasonLabel("2026-12")).toBe("décembre 2026");
    expect(seasonShort("2026-07")).toBe("juil. 26");
    expect(seasonShort("2026-05")).toBe("mai 26");
  });

  it("compte le temps avant la fin de la saison", () => {
    // le 9 décembre à 16h (Paris) : il reste 22 jours et 8 heures
    expect(msUntilSeasonEnd(DEC)).toBe((22 * 24 + 8) * 3600 * 1000);
    expect(seasonEndLabel(msUntilSeasonEnd(DEC))).toBe("22 jours");
    expect(seasonEndLabel(5 * 3600 * 1000 + 1)).toBe("5 h");
    expect(seasonEndLabel(30_000)).toBe("1 min");
  });
});

describe("récompenses du podium", () => {
  const c = { ...EMPTY_COLLECTION, extraPacks: 1, coinsEarned: 50 };

  it("donne la récompense d'une saison terminée une seule fois", () => {
    const first = claimSeasonRewards(c, [{ season: "2026-11", rank: 2 }], DEC);
    expect(first.prizes).toEqual([{ season: "2026-11", rank: 2, reward: SEASON_REWARDS[2] }]);
    expect(first.collection.extraPacks).toBe(1 + SEASON_REWARDS[2].packs);
    expect(first.collection.coinsEarned).toBe(50 + SEASON_REWARDS[2].coins);
    expect(first.collection.seasonRewards).toEqual(["2026-11"]);

    const again = claimSeasonRewards(first.collection, [{ season: "2026-11", rank: 2 }], DEC);
    expect(again.prizes).toEqual([]);
    expect(again.collection).toBe(first.collection);
  });

  it("additionne plusieurs saisons", () => {
    const r = claimSeasonRewards(c, [{ season: "2026-10", rank: 1 }, { season: "2026-11", rank: 3 }], DEC);
    expect(r.prizes.map((p) => p.season)).toEqual(["2026-10", "2026-11"]);
    expect(r.collection.extraPacks).toBe(1 + SEASON_REWARDS[1].packs + SEASON_REWARDS[3].packs);
  });

  it("ne donne rien pour la saison en cours ni hors du podium", () => {
    const r = claimSeasonRewards(c, [{ season: "2026-12", rank: 1 }, { season: "2026-11", rank: 4 }, { season: "abc", rank: 1 }], DEC);
    expect(r.prizes).toEqual([]);
  });
});
