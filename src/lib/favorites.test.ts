import { describe, expect, it } from "vitest";
import type { Card, Rarity } from "./cards";
import { EMPTY_COLLECTION, copies, type Collection } from "./data";
import { applyFavorite, parseAction } from "./cardRules";
import { applyTrade, itemsFrom, tradableCards } from "./trades";
import { unifyWithPool } from "./sameGame";
import {
  protectedDuplicates,
  recycleAll,
  recycleOne,
  recyclePreview,
  recycleSome,
  setFavorite,
  setFavoritesTradable,
  tradeUp,
  tradeUpAvailable,
  upgrade,
} from "./workshop";

const card = (id: number, rarity: Rarity = "commune"): Card => ({ id, name: `Jeu ${id}`, image: null, released: null, rarity });

function withCards(list: [Card, number, boolean?][], extra: Partial<Collection> = {}): Collection {
  return {
    ...EMPTY_COLLECTION,
    ...extra,
    cards: Object.fromEntries(
      list.map(([c, n, fav]) => [c.id, { card: c, count: n, firstAt: "t", ...(fav ? { favorite: true } : {}) }]),
    ),
  };
}

describe("cartes favorites", () => {
  it("met et retire une carte en favori, seulement si elle est dans l'album", () => {
    const c = withCards([[card(1), 2]]);
    const on = setFavorite(c, 1, true)!;
    expect(on.cards[1].favorite).toBe(true);
    const off = setFavorite(on, 1, false)!;
    expect(off.cards[1].favorite).toBeUndefined();
    expect(setFavorite(c, 99, true)).toBeNull();
  });

  it("protège les doublons des favoris au recyclage", () => {
    const c = withCards([[card(1), 4, true], [card(2), 3]]);
    expect(recyclePreview(c).cards).toBe(2);
    expect(protectedDuplicates(c)).toBe(3);
    const r = recycleAll(c);
    expect(r.cards).toBe(2);
    expect(copies(r.collection.cards[1])).toBe(4);
    expect(recycleOne(c, 1)).toBeNull();
    expect(recycleSome(c, [{ id: 1, n: 1 }])).toBeNull();
  });

  it("protège les doublons des favoris pour monter en rareté", () => {
    const c = withCards([[card(1), 6, true], [card(2), 3]]);
    const pool = [card(10, "rare")];
    expect(tradeUpAvailable(c, "commune")).toBe(2);
    expect(tradeUp(c, "commune", pool)).toBeNull();
    expect(tradeUp(c, "commune", pool, Math.random, "t", [{ id: 1, n: 5 }])).toBeNull();
  });

  it("la case de l'atelier lève la protection", () => {
    const c = setFavoritesTradable(withCards([[card(1), 4, true]]), true);
    expect(recycleAll(c).cards).toBe(3);
    expect(protectedDuplicates(c)).toBe(0);
    expect(setFavoritesTradable(c, false).favoritesTradable).toBeUndefined();
  });

  it("les finitions restent possibles sur un favori", () => {
    const c = withCards([[card(1), 5, true]]);
    expect(upgrade(c, 1)?.cards[1].finish).toBe("argent");
  });

  it("un favori peut être échangé (avec son étoile), même protégé dans l'atelier", () => {
    const me = withCards([[card(1), 3, true], [card(2), 2]]);
    const other = withCards([[card(3), 2]]);
    const list = tradableCards(me);
    expect(list.map((t) => [t.id, t.n, !!t.favorite])).toEqual([[1, 2, true], [2, 1, false]]);
    // l'offre enregistrée ne garde pas l'étoile
    expect(itemsFrom(me, [{ id: 1, n: 1 }])).toEqual([{ id: 1, n: 1, card: card(1) }]);
    expect(itemsFrom(me, [{ id: 1, n: 3 }])).toBeNull();
    const done = applyTrade(other, me, { give: [{ id: 3, n: 1 }], want: [{ id: 1, n: 1 }] })!;
    expect(copies(done.to.cards[1])).toBe(2);
    expect(done.to.cards[1].favorite).toBe(true);
    // l'atelier, lui, garde la protection
    expect(recycleOne(me, 1)).toBeNull();
  });

  it("garde l'étoile quand on range l'album (même jeu sous deux numéros)", () => {
    const a = { ...card(1), name: "Zelda", released: "2017-03-03" };
    const b = { ...card(2), name: "Zelda", released: "2017-03-03" };
    const c = withCards([[a, 1], [b, 2, true]]);
    const tidy = unifyWithPool(c, [a]);
    expect(Object.keys(tidy.cards)).toEqual(["1"]);
    expect(tidy.cards[1].favorite).toBe(true);
    expect(tidy.cards[1].count).toBe(3);
  });

  it("vérifie les demandes venues du navigateur", () => {
    expect(parseAction({ type: "favorite", id: 3, on: true })).toEqual({ type: "favorite", id: 3, on: true });
    expect(parseAction({ type: "favorite", id: 3 })).toBeNull();
    expect(parseAction({ type: "favorite", id: "3", on: true })).toBeNull();
    expect(parseAction({ type: "favoritesTradable", on: false })).toEqual({ type: "favoritesTradable", on: false });
    expect(parseAction({ type: "favoritesTradable", on: "oui" })).toBeNull();
    const c = withCards([[card(1), 1]]);
    expect(applyFavorite(c, { type: "favorite", id: 1, on: true })?.collection.cards[1].favorite).toBe(true);
    expect(applyFavorite(c, { type: "favorite", id: 2, on: true })).toBeNull();
    // ce n'est pas une action de l'atelier : les quêtes ne bougent pas
    expect(applyFavorite(c, { type: "favoritesTradable", on: true })?.collection.quests).toBeUndefined();
  });
});
