import { describe, expect, it } from "vitest";
import type { Card } from "./cards";
import { EMPTY_COLLECTION, type Collection, type OwnedCard } from "./data";
import { CHALLENGES, challengeBoard, claimChallenge } from "./challenges";

const owned = (id: number, rarity: Card["rarity"] = "commune", finish?: OwnedCard["finish"]): OwnedCard => ({
  card: { id, name: `Jeu ${id}`, image: null, released: null, rarity },
  count: 1,
  firstAt: "2026-12-01T00:00:00Z",
  finish,
});
const withCards = (list: OwnedCard[]): Collection => ({
  ...EMPTY_COLLECTION,
  extraPacks: 0,
  cards: Object.fromEntries(list.map((o) => [o.card.id, o])),
});

describe("défis", () => {
  it("les paliers montent toujours", () => {
    for (const c of CHALLENGES) for (let i = 1; i < c.tiers.length; i++) expect(c.tiers[i].goal).toBeGreaterThan(c.tiers[i - 1].goal);
  });

  it("donne chaque palier une seule fois, puis passe au suivant", () => {
    let c = withCards([owned(1, "commune", "or"), owned(2, "legendaire", "or"), owned(3, "epique", "or")]);
    const or = challengeBoard(c).find((x) => x.id === "or")!;
    expect(or).toMatchObject({ goal: 1, progress: 1, done: true, tier: 1 });
    const r = claimChallenge(c, "or")!;
    expect(r.reward).toEqual({ packs: 1, coins: 100 });
    c = r.collection;
    expect(c.extraPacks).toBe(1);
    expect(c.coinsEarned).toBe(100);
    // palier 2 : 3 cartes Or, c'est bon aussi
    expect(challengeBoard(c).find((x) => x.id === "or")).toMatchObject({ goal: 3, tier: 2, done: true });
    c = claimChallenge(c, "or")!.collection;
    // palier 3 : 5 cartes Or, pas encore
    expect(challengeBoard(c).find((x) => x.id === "or")).toMatchObject({ goal: 5, progress: 3, done: false });
    expect(claimChallenge(c, "or")).toBeNull();
  });

  it("compte les boosters et les vitraux, pas les notes", () => {
    const c: Collection = { ...withCards([]), packsOpened: 60, vitraux: [{ card: owned(9).card, number: 7, at: "" }] };
    const board = challengeBoard(c);
    expect(board.some((x) => (x.id as string) === "notes")).toBe(false);
    expect(board.find((x) => x.id === "boosters")!.done).toBe(true);
    expect(board.find((x) => x.id === "vitrail")!.done).toBe(true);
    expect(board.find((x) => x.id === "album")!.done).toBe(false);
  });

  it("s'arrête au dernier palier", () => {
    let c: Collection = { ...withCards([]), vitraux: [{ card: owned(9).card, number: 7, at: "" }] };
    c = claimChallenge(c, "vitrail")!.collection;
    expect(challengeBoard(c).find((x) => x.id === "vitrail")).toMatchObject({ finished: true, tier: 1, tiers: 1 });
    expect(claimChallenge(c, "vitrail")).toBeNull();
  });

  it("défis Argent : une carte Or compte aussi, et l'Épique ne compte que les Épiques ou mieux", () => {
    let c = withCards([owned(1, "commune", "argent"), owned(2, "epique", "or"), owned(3, "rare"), owned(4, "legendaire", "argent")]);
    const board = challengeBoard(c);
    expect(board.find((x) => x.id === "argent")).toMatchObject({ goal: 1, progress: 1, done: true });
    expect(board.find((x) => x.id === "argent-epique")).toMatchObject({ goal: 1, done: true });
    const r = claimChallenge(c, "argent")!;
    expect(r.reward).toEqual({ packs: 1, coins: 50 });
    c = r.collection;
    // palier 2 : 3 cartes Argent ou Or (1, 2, 4) : c'est bon
    expect(challengeBoard(c).find((x) => x.id === "argent")).toMatchObject({ goal: 3, progress: 3, done: true, tier: 2 });
    c = claimChallenge(c, "argent")!.collection;
    expect(challengeBoard(c).find((x) => x.id === "argent")).toMatchObject({ goal: 5, progress: 3, done: false });
    expect(claimChallenge(c, "argent")).toBeNull();
    // Épiques ou mieux en Argent/Or : 2 et 4 seulement
    c = claimChallenge(c, "argent-epique")!.collection;
    expect(challengeBoard(c).find((x) => x.id === "argent-epique")).toMatchObject({ goal: 3, progress: 2, done: false });
  });
});
