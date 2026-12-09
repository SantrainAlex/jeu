import { describe, expect, it } from "vitest";
import type { Card } from "./cards";
import { EMPTY_COLLECTION, copies, type Collection } from "./data";
import { GIFT_LIMITS, applyTrade, giftBlocked, giftsUsed, isGift, itemsFrom, parseLines, parseTradeAction, tradableCards } from "./trades";

const card = (id: number, rarity: Card["rarity"] = "commune"): Card => ({ id, name: `Jeu ${id}`, image: null, rarity, released: null });
const coll = (cards: [number, number, number?][]): Collection => ({
  ...EMPTY_COLLECTION,
  cards: Object.fromEntries(cards.map(([id, count, used]) => [id, { card: card(id), count, used, firstAt: "2026-01-01" }])),
});

describe("parseTradeAction", () => {
  it("accepte une offre valide et regroupe une carte écrite deux fois", () => {
    const a = parseTradeAction({ type: "propose", to: " Alex_1 ", give: [{ id: 1, n: 1 }, { id: 1, n: 1 }], want: [{ id: 2, n: 1 }] });
    expect(a).toEqual({ type: "propose", to: "Alex_1", give: [{ id: 1, n: 2 }], want: [{ id: 2, n: 1 }] });
  });
  it("refuse les offres vides, trop grosses ou mal formées", () => {
    expect(parseTradeAction({ type: "propose", to: "bob", give: [], want: [{ id: 2, n: 1 }] })).toBeNull();
    expect(parseTradeAction({ type: "propose", to: "bob", give: [{ id: 1, n: 0 }], want: [{ id: 2, n: 1 }] })).toBeNull();
    expect(parseTradeAction({ type: "propose", to: "bob", give: [{ id: 1, n: 11 }], want: [{ id: 2, n: 1 }] })).toBeNull();
    expect(parseLines([1, 2, 3, 4, 5, 6].map((id) => ({ id, n: 1 })))).toBeNull();
    expect(parseTradeAction({ type: "propose", to: "a", give: [{ id: 1, n: 1 }], want: [{ id: 2, n: 1 }] })).toBeNull();
    expect(parseTradeAction({ type: "accept", id: "pas-un-id" })).toBeNull();
    expect(parseTradeAction({ type: "propose", to: "bob", give: [{ id: 0, n: 1 }], want: [{ id: 2, n: 1 }] })).toBeNull();
    expect(parseTradeAction({ type: "propose", to: "bob", give: [{ id: 1.5, n: 1 }], want: [{ id: 2, n: 1 }] })).toBeNull();
    expect(parseTradeAction({ type: "accept", id: "0b6c3c1e-1f7e-4d55-9a57-2b7a52d3c8f1" })).not.toBeNull();
  });
});

describe("contre-offre", () => {
  it("accepte replaces seulement si c'est un identifiant d'offre", () => {
    const base = { type: "propose", to: "bob", give: [{ id: 1, n: 1 }], want: [{ id: 2, n: 1 }] };
    expect(parseTradeAction({ ...base, replaces: "0b6c3c1e-1f7e-4d55-9a57-2b7a52d3c8f1" })).toMatchObject({ replaces: "0b6c3c1e-1f7e-4d55-9a57-2b7a52d3c8f1" });
    expect(parseTradeAction({ ...base, replaces: "pas-un-id" })).toBeNull();
    expect(parseTradeAction(base)).not.toHaveProperty("replaces");
  });
});

describe("cartes des jeux IGDB (numéro négatif)", () => {
  it("accepte une offre avec des cartes IGDB", () => {
    const a = parseTradeAction({ type: "propose", to: "DaftBoy", give: [{ id: -26845, n: 1 }], want: [{ id: -539, n: 1 }] });
    expect(a).toEqual({ type: "propose", to: "DaftBoy", give: [{ id: -26845, n: 1 }], want: [{ id: -539, n: 1 }] });
  });
  it("échange bien des cartes IGDB", () => {
    const r = applyTrade(coll([[-26845, 2]]), coll([[-539, 2]]), { give: [{ id: -26845, n: 1 }], want: [{ id: -539, n: 1 }] })!;
    expect(r.from.cards[-539].count).toBe(1);
    expect(r.to.cards[-26845].count).toBe(1);
  });
});

describe("échanges", () => {
  it("seuls les doublons sont échangeables", () => {
    const c = coll([[1, 3], [2, 1], [3, 4, 2]]);
    expect(tradableCards(c).map((x) => [x.id, x.n])).toEqual([[1, 2], [3, 1]]);
    expect(itemsFrom(c, [{ id: 2, n: 1 }])).toBeNull();
    expect(itemsFrom(c, [{ id: 1, n: 3 }])).toBeNull();
    expect(itemsFrom(c, [{ id: 1, n: 2 }])).not.toBeNull();
  });

  it("échange les cartes des deux côtés sans en créer ni en perdre", () => {
    const a = coll([[1, 3]]);
    const b = coll([[2, 2], [1, 1]]);
    const r = applyTrade(a, b, { give: [{ id: 1, n: 2 }], want: [{ id: 2, n: 1 }] })!;
    expect(copies(r.from.cards[1])).toBe(1);
    expect(copies(r.from.cards[2])).toBe(1);
    expect(copies(r.to.cards[1])).toBe(3);
    expect(copies(r.to.cards[2])).toBe(1);
    const sum = (id: number) => [r.from, r.to].reduce((s, c) => s + (c.cards[id] ? copies(c.cards[id]) : 0), 0);
    expect(sum(1)).toBe(4);
    expect(sum(2)).toBe(2);
  });

  it("refuse si l'un des deux n'a plus ses doublons", () => {
    const a = coll([[1, 2]]);
    const b = coll([[2, 1]]);
    expect(applyTrade(a, b, { give: [{ id: 1, n: 1 }], want: [{ id: 2, n: 1 }] })).toBeNull();
  });

  it("la finition reste chez celui qui donne", () => {
    const a = coll([[1, 8, 4]]);
    a.cards[1].finish = "argent";
    const r = applyTrade(a, coll([[2, 2]]), { give: [{ id: 1, n: 1 }], want: [{ id: 2, n: 1 }] })!;
    expect(r.from.cards[1].finish).toBe("argent");
    expect(r.to.cards[1].finish).toBeUndefined();
  });
});

describe("cadeaux", () => {
  // mercredi 9 décembre 2026, 15 h à Paris
  const now = Date.parse("2026-12-09T14:00:00Z");

  it("compte les cadeaux du jour, de la semaine (depuis lundi) et du mois, heure de Paris", () => {
    const used = giftsUsed(
      [
        "2026-12-09T08:00:00Z", // aujourd'hui
        "2026-12-08T23:30:00Z", // 0 h 30 le 9 à Paris : aujourd'hui
        "2026-12-07T10:00:00Z", // lundi : cette semaine
        "2026-12-06T10:00:00Z", // dimanche : semaine d'avant, même mois
        "2026-11-30T10:00:00Z", // mois d'avant
      ],
      now,
    );
    expect(used).toEqual({ day: 2, week: 3, month: 4 });
  });

  it("bloque à 1 par jour, 3 par semaine, 10 par mois", () => {
    expect(giftBlocked({ day: 0, week: 0, month: 0 })).toBeNull();
    expect(giftBlocked({ day: 1, week: 1, month: 1 })).toBe("day");
    expect(giftBlocked({ day: 0, week: 3, month: 3 })).toBe("week");
    expect(giftBlocked({ day: 0, week: 2, month: 10 })).toBe("month");
    expect(GIFT_LIMITS).toEqual({ day: 1, week: 3, month: 10 });
  });

  it("accepte une demande de cadeau bien formée (ids négatifs compris) et refuse le reste", () => {
    expect(parseTradeAction({ type: "gift", to: " DaftBoy ", id: -26845 })).toEqual({ type: "gift", to: "DaftBoy", id: -26845 });
    expect(parseTradeAction({ type: "gift", to: "DaftBoy", id: 0 })).toBeNull();
    expect(parseTradeAction({ type: "gift", to: "x", id: 3 })).toBeNull();
    expect(parseTradeAction({ type: "gift", to: "DaftBoy", id: "3" })).toBeNull();
  });

  it("un cadeau est un échange sans contrepartie", () => {
    expect(isGift({ want: [] })).toBe(true);
    expect(isGift({ want: [{ id: 1, n: 1 }] })).toBe(false);
  });
});
