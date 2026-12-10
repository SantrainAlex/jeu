import { describe, expect, it, vi } from "vitest";
import type { CardAction } from "./cardRules";

// faux serveur : chaque demande met un peu de temps, et on note l'ordre de début et de fin
const log = vi.hoisted(() => [] as string[]);
vi.mock("./cloud", () => ({
  cloudEnabled: true,
  serverCardAction: async (a: CardAction) => {
    log.push(`début ${a.type}`);
    await new Promise((r) => setTimeout(r, 10));
    log.push(`fin ${a.type}`);
    return { collection: {} };
  },
}));
vi.mock("./rewardFx", () => ({ celebrate: () => {}, gainBetween: () => null }));
vi.mock("./store", () => ({ read: () => ({ collection: {}, ratings: {} }) }));

const { runCardAction } = await import("./cardClient");

describe("runCardAction", () => {
  it("fait attendre une quête validée pendant l'ouverture d'un booster, sans rien annuler", async () => {
    const booster = runCardAction({ type: "booster" }, []);
    const quest = runCardAction({ type: "claimQuest", id: "all", period: "day" } as CardAction, []);
    const [b, q] = await Promise.all([booster, quest]);
    expect("error" in b).toBe(false);
    expect("error" in q).toBe(false);
    expect(log).toEqual(["début booster", "fin booster", "début claimQuest", "fin claimQuest"]);
  });
});
