import { describe, expect, it } from "vitest";
import type { Card, Rarity } from "./cards";
import { parseAction } from "./cardRules";
import { EMPTY_COLLECTION, copies, type Collection } from "./data";
import { EXPIRE_MS, heldCards } from "./trades";
import { heldDuplicates, recycleAll, recyclePreview, recycleSome } from "./workshop";

const card = (id: number, rarity: Rarity = "commune"): Card => ({ id, name: `Jeu ${id}`, image: null, released: null, rarity });
const withCards = (list: [Card, number][]): Collection => ({
  ...EMPTY_COLLECTION,
  cards: Object.fromEntries(list.map(([c, n]) => [c.id, { card: c, count: n, firstAt: "t" }])),
});

describe("cartes en attente d'échange", () => {
  const now = Date.parse("2026-12-19T08:00:00Z");
  const at = new Date(now - 60_000).toISOString();

  it("compte ce que je donne (offres envoyées) et ce qu'on me demande (offres reçues), sans cadeaux ni offres expirées", () => {
    const rows = [
      { from_user: "moi", to_user: "a", give: [{ id: 1, n: 2 }], want: [{ id: 9, n: 1 }], created_at: at },
      { from_user: "b", to_user: "moi", give: [{ id: 8, n: 1 }], want: [{ id: 1, n: 1 }, { id: -5, n: 3 }], created_at: at },
      { from_user: "moi", to_user: "c", give: [{ id: 2, n: 1 }], want: [], created_at: at },
      { from_user: "moi", to_user: "d", give: [{ id: 3, n: 1 }], want: [{ id: 9, n: 1 }], created_at: new Date(now - EXPIRE_MS - 1).toISOString() },
    ];
    expect(heldCards(rows, "moi", now)).toEqual({ 1: 3, [-5]: 3 });
  });

  it("le recyclage garde les cartes en échange quand on le demande", () => {
    const c = withCards([[card(1), 5], [card(2, "rare"), 3]]);
    const held = { 1: 3, 2: 9 };
    expect(heldDuplicates(c, held)).toBe(3 + 2);
    expect(recyclePreview(c, 1, held).cards).toBe(1);
    const r = recycleAll(c, 1, undefined, held);
    expect(r.cards).toBe(1);
    expect(copies(r.collection.cards[1])).toBe(4);
    expect(copies(r.collection.cards[2])).toBe(3);
    // sans `held`, tout part comme avant
    expect(recycleAll(c).cards).toBe(6);
    // choisir plus que ce qui est libre est refusé
    expect(recycleSome(c, [{ id: 1, n: 2 }], held)).toBeNull();
    expect(recycleSome(c, [{ id: 1, n: 1 }], held)?.cards).toBe(1);
    expect(recycleSome(c, [{ id: 1, n: 2 }])?.cards).toBe(2);
  });

  it("l'action accepte keepTrades: true seulement", () => {
    expect(parseAction({ type: "recycleAll", keep: 1, keepTrades: true })).toEqual({ type: "recycleAll", keep: 1, keepTrades: true });
    expect(parseAction({ type: "recycleAll", keep: 1, keepTrades: "oui" })).toBeNull();
    expect(parseAction({ type: "recycleSome", picks: [{ id: 1, n: 1 }], keepTrades: true })).toEqual({
      type: "recycleSome",
      picks: [{ id: 1, n: 1 }],
      keepTrades: true,
    });
    expect(parseAction({ type: "recycleAll", keep: 1 })).toEqual({ type: "recycleAll", keep: 1 });
  });
});
