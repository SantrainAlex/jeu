import { describe, expect, it } from "vitest";
import { addPack } from "./cardRules";
import type { Card } from "./cards";
import { EMPTY_COLLECTION, type Collection } from "./data";
import { applyTrade } from "./trades";
import { findOwnedKey, ownsGame, sameCardGame, unifyWithPool } from "./sameGame";

const T0 = Date.parse("2026-12-10T08:00:00Z");
// le même jeu : numéro RAWG (positif) avant, numéro IGDB (négatif) maintenant
const zeldaRawg: Card = { id: 22511, name: "The Legend of Zelda: Breath of the Wild", image: null, released: "2017-03-03", rarity: "rare" };
const zeldaIgdb: Card = { ...zeldaRawg, id: -7346, name: "The Legend of Zelda: Breath of the Wild", rarity: "epique" };
const other: Card = { id: 5, name: "Celeste", image: null, released: "2018-01-25", rarity: "commune" };

const withCards = (cards: Collection["cards"]): Collection => ({ ...EMPTY_COLLECTION, cards });

describe("même jeu sous deux numéros de carte", () => {
  it("reconnaît le même jeu par son titre et son année", () => {
    expect(sameCardGame(zeldaRawg, zeldaIgdb)).toBe(true);
    expect(sameCardGame(zeldaRawg, { ...zeldaIgdb, released: "2023-05-12" })).toBe(false);
    // accès anticipé puis sortie finale : les bases ne donnent pas la même année (Ark : 2015 / 2017)
    expect(sameCardGame({ name: "ARK: Survival Evolved", released: "2015-06-02" }, { name: "Ark: Survival Evolved", released: "2017-08-29" })).toBe(true);
    expect(sameCardGame(zeldaRawg, other)).toBe(false);
    const cards = withCards({ [zeldaRawg.id]: { card: zeldaRawg, count: 3, firstAt: "x" } }).cards;
    expect(findOwnedKey(cards, zeldaIgdb)).toBe(String(zeldaRawg.id));
    expect(ownsGame(cards, other)).toBe(false);
  });

  it("range l'ancienne carte sous le numéro actuel et réunit les exemplaires", () => {
    const c = withCards({
      [zeldaRawg.id]: { card: zeldaRawg, count: 3, used: 1, firstAt: "2026-11-01", finish: "argent" },
      [zeldaIgdb.id]: { card: zeldaIgdb, count: 1, firstAt: "2026-12-01" },
      [other.id]: { card: other, count: 1, firstAt: "2026-11-02" },
    });
    const u = unifyWithPool(c, [zeldaIgdb, other]);
    expect(Object.keys(u.cards).sort()).toEqual([String(zeldaIgdb.id), String(other.id)].sort());
    expect(u.cards[zeldaIgdb.id]).toEqual({ card: zeldaIgdb, count: 4, used: 1, firstAt: "2026-11-01", finish: "argent" });
    // même jeu deux fois dans l'album, absent des boosters : réuni sous un seul numéro
    const twice = withCards({
      "1": { card: { ...other, id: 1, name: "Alan Wake's American Nightmare", released: "2012-02-22" }, count: 3, firstAt: "a" },
      "-2": { card: { ...other, id: -2, name: "Alan Wake's American Nightmare", released: "2012-02-22" }, count: 1, firstAt: "b" },
    });
    expect(Object.values(unifyWithPool(twice, [other]).cards).map((o) => o.count)).toEqual([4]);
    // rien à changer : même objet
    expect(unifyWithPool(u, [zeldaIgdb, other])).toBe(u);
  });

  it("un booster ne dit plus « Nouvelle » pour un jeu déjà possédé sous un autre numéro", () => {
    const c = unifyWithPool(withCards({ [zeldaRawg.id]: { card: zeldaRawg, count: 2, firstAt: "2026-11-01" } }), [zeldaIgdb]);
    const r = addPack({ ...c, stock: 5, stockAt: new Date(T0).toISOString() }, [zeldaIgdb], T0)!;
    expect(r.pulled[0].isNew).toBe(false);
    expect(r.collection.cards[zeldaIgdb.id].count).toBe(3);
    expect(r.collection.cards[zeldaRawg.id]).toBeUndefined();
  });

  it("une carte reçue d'un autre joueur s'ajoute au même jeu", () => {
    const from = withCards({ [zeldaIgdb.id]: { card: zeldaIgdb, count: 2, firstAt: "x" } });
    const to = withCards({ [zeldaRawg.id]: { card: zeldaRawg, count: 1, firstAt: "x" } });
    const done = applyTrade(from, to, { give: [{ id: zeldaIgdb.id, n: 1 }], want: [] }, T0)!;
    expect(done.to.cards[zeldaRawg.id].count).toBe(2);
    expect(done.to.cards[zeldaIgdb.id]).toBeUndefined();
  });
});
