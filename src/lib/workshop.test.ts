import { describe, expect, it } from "vitest";
import type { Card, Rarity } from "./cards";
import { EMPTY_COLLECTION, coins, copies, type Collection } from "./data";
import { BOOSTER_PRICE, CRAFT_PRICE, MAX_CRAFT, affordableCrafts, craftPrice, MAX_BUY, affordableBoosters, RECYCLE_VALUE, buyBooster, craft, recycleAll, recycleOne, recyclePreview, recycleSome, tradeUp, upgrade } from "./workshop";

const card = (id: number, rarity: Rarity = "commune"): Card => ({ id, name: `Jeu ${id}`, image: null, released: null, rarity });

function withCards(list: [Card, number][], extra: Partial<Collection> = {}): Collection {
  return {
    ...EMPTY_COLLECTION,
    ...extra,
    cards: Object.fromEntries(list.map(([c, n]) => [c.id, { card: c, count: n, firstAt: "t" }])),
  };
}

describe("atelier", () => {
  it("recycle les doublons et garde toujours le dernier exemplaire", () => {
    const c = withCards([[card(1), 4], [card(2, "rare"), 2], [card(3), 1]]);
    expect(recyclePreview(c).cards).toBe(4);
    const r = recycleAll(c);
    expect(r.coins).toBe(3 * RECYCLE_VALUE.commune + RECYCLE_VALUE.rare);
    expect(Object.values(r.collection.cards).map(copies)).toEqual([1, 1, 1]);
    expect(coins(r.collection)).toBe(r.coins);
    // plus rien à recycler
    expect(recycleAll(r.collection).cards).toBe(0);
    expect(recycleOne(r.collection, 1)).toBeNull();
  });

  it("ne recycle que les raretés choisies", () => {
    const c = withCards([[card(1), 4], [card(2, "rare"), 3], [card(3, "epique"), 2]]);
    const r = recycleAll(c, 1, ["commune"]);
    expect(r.cards).toBe(3);
    expect(r.coins).toBe(3 * RECYCLE_VALUE.commune);
    expect(copies(r.collection.cards[2])).toBe(3);
    expect(copies(r.collection.cards[3])).toBe(2);
    expect(recycleAll(c, 1, []).cards).toBe(0);
  });

  it("peut garder plusieurs exemplaires de chaque carte", () => {
    const c = withCards([[card(1), 7], [card(2), 3]]);
    expect(recyclePreview(c, 5).cards).toBe(2);
    expect(recyclePreview(c, 2).cards).toBe(6);
  });

  it("fabrique une carte seulement avec assez de pièces", () => {
    const c = withCards([], { coinsEarned: CRAFT_PRICE.rare - 1 });
    expect(craft(c, card(5, "rare"))).toBeNull();
    const rich = { ...c, coinsEarned: CRAFT_PRICE.rare };
    const after = craft(rich, card(5, "rare"))!;
    expect(coins(after)).toBe(0);
    expect(copies(after.cards[5])).toBe(1);
  });

  it("fabrique plusieurs exemplaires d'un coup, en payant chacun", () => {
    const c = withCards([], { coinsEarned: CRAFT_PRICE.rare * 3 + 10 });
    expect(craft(c, card(5, "rare"), undefined, 4)).toBeNull(); // pas assez pour 4
    expect(craft(c, card(5, "rare"), undefined, 0)).toBeNull();
    expect(craft(c, card(5, "rare"), undefined, MAX_CRAFT + 1)).toBeNull();
    const after = craft(c, card(5, "rare"), undefined, 3)!;
    expect(copies(after.cards[5])).toBe(3);
    expect(coins(after)).toBe(10);
    // sur une carte déjà possédée : les exemplaires s'ajoutent
    const again = craft({ ...after, coinsEarned: after.coinsEarned + CRAFT_PRICE.rare * 2 }, card(5, "rare"), undefined, 2)!;
    expect(copies(again.cards[5])).toBe(5);
    expect(affordableCrafts(CRAFT_PRICE.rare * 3 + 10, CRAFT_PRICE.rare)).toBe(3);
    expect(affordableCrafts(1e9, 40)).toBe(MAX_CRAFT);
  });

  it("fabrique un doublon d'une carte déjà possédée, au prix de la rareté de ton exemplaire", () => {
    const c = withCards([[card(5, "epique"), 2]], { coinsEarned: 1e6 });
    // le catalogue l'a fait redescendre en rare : on paie quand même le prix épique (sinon on gagnerait au recyclage)
    expect(craftPrice(c, card(5, "rare"))).toBe(CRAFT_PRICE.epique);
    const after = craft(c, card(5, "rare"))!;
    expect(copies(after.cards[5])).toBe(3);
    expect(after.cards[5].card.rarity).toBe("epique");
    expect(after.coinsSpent).toBe(CRAFT_PRICE.epique);
    // carte remontée en légendaire dans le catalogue : prix légendaire
    expect(craftPrice(c, card(5, "legendaire"))).toBe(CRAFT_PRICE.legendaire);
  });

  it("échange 5 doublons contre une carte de la rareté au-dessus, les plus nombreux d'abord", () => {
    const c = withCards([[card(1), 5], [card(2), 2], [card(3), 1]]);
    const pool = [card(10, "rare"), card(11, "rare"), card(20, "epique")];
    const r = tradeUp(c, "commune", pool, () => 0.6)!;
    expect(r.card.id).toBe(11);
    expect(copies(r.collection.cards[1])).toBe(1); // 4 doublons donnés
    expect(copies(r.collection.cards[2])).toBe(1); // 1 doublon donné
    expect(copies(r.collection.cards[3])).toBe(1);
    expect(copies(r.collection.cards[11])).toBe(1);
    // plus assez de doublons
    expect(tradeUp(r.collection, "commune", pool)).toBeNull();
  });

  it("passe une carte en argent (5 exemplaires) puis en or (5 cartes Argent = 25 exemplaires)", () => {
    let c = withCards([[card(1), 4]]);
    expect(upgrade(c, 1)).toBeNull();
    c = withCards([[card(1), 24]]);
    c = upgrade(c, 1)!;
    expect(c.cards[1].finish).toBe("argent");
    expect(copies(c.cards[1])).toBe(20);
    // il manque 1 exemplaire pour l'Or
    expect(upgrade(c, 1)).toBeNull();
    c = withCards([[card(1), 25]]);
    c = upgrade(c, 1)!;
    expect(copies(c.cards[1])).toBe(21);
    c = upgrade(c, 1)!;
    expect(c.cards[1].finish).toBe("or");
    expect(copies(c.cards[1])).toBe(1);
    expect(upgrade(c, 1)).toBeNull();
  });

  it("passe une carte Or en Diamant avec 5 cartes Or (125 exemplaires en tout)", () => {
    let c = withCards([[card(1), 125]]);
    c = upgrade(c, 1)!; // Argent : 4 utilisés
    c = upgrade(c, 1)!; // Or : 20 utilisés
    expect(copies(c.cards[1])).toBe(101);
    c = upgrade(c, 1)!;
    expect(c.cards[1].finish).toBe("diamant");
    expect(copies(c.cards[1])).toBe(1);
    expect(upgrade(c, 1)).toBeNull();
    // il manque un exemplaire
    c = upgrade(upgrade(withCards([[card(1), 124]]), 1)!, 1)!;
    expect(upgrade(c, 1)).toBeNull();
  });
});

describe("acheter un booster", () => {
  it("refuse s'il manque des pièces", () => {
    expect(buyBooster(withCards([], { coinsEarned: BOOSTER_PRICE - 1 }))).toBeNull();
  });
  it("retire 150 pièces et ajoute un booster en plus", () => {
    const next = buyBooster(withCards([], { coinsEarned: BOOSTER_PRICE + 10, extraPacks: 2 }))!;
    expect(coins(next)).toBe(10);
    expect(next.extraPacks).toBe(3);
    expect(buyBooster(next)).toBeNull();
  });
  it("achète plusieurs boosters d'un coup : avec 500 pièces, 3 (450) et pas 4", () => {
    const c = withCards([], { coinsEarned: 500 });
    expect(affordableBoosters(coins(c))).toBe(3);
    expect(buyBooster(c, 4)).toBeNull();
    const next = buyBooster(c, 3)!;
    expect(coins(next)).toBe(50);
    expect(next.extraPacks).toBe(3);
  });
  it("refuse une quantité impossible", () => {
    const c = withCards([], { coinsEarned: 1_000_000 });
    expect(buyBooster(c, 0)).toBeNull();
    expect(buyBooster(c, -1)).toBeNull();
    expect(buyBooster(c, 2.5)).toBeNull();
    expect(buyBooster(c, MAX_BUY + 1)).toBeNull();
    expect(affordableBoosters(coins(c))).toBe(MAX_BUY);
  });
});

describe("atelier : doublons choisis", () => {
  it("recycle seulement les doublons choisis", () => {
    const c = withCards([[card(1), 6], [card(2, "rare"), 3], [card(3), 1]]);
    const r = recycleSome(c, [{ id: 1, n: 2 }, { id: 2, n: 1 }])!;
    expect(r.cards).toBe(3);
    expect(r.coins).toBe(2 * RECYCLE_VALUE.commune + RECYCLE_VALUE.rare);
    expect(copies(r.collection.cards[1])).toBe(4);
    expect(copies(r.collection.cards[2])).toBe(2);
    expect(coins(r.collection)).toBe(r.coins);
  });

  it("refuse un choix impossible (dernier exemplaire, carte absente, liste en double)", () => {
    const c = withCards([[card(1), 3], [card(3), 1]]);
    expect(recycleSome(c, [{ id: 1, n: 3 }])).toBeNull();
    expect(recycleSome(c, [{ id: 3, n: 1 }])).toBeNull();
    expect(recycleSome(c, [{ id: 99, n: 1 }])).toBeNull();
    expect(recycleSome(c, [{ id: 1, n: 1 }, { id: 1, n: 1 }])).toBeNull();
    expect(recycleSome(c, [{ id: 1, n: 0 }])).toBeNull();
    expect(recycleSome(c, [])).toBeNull();
  });

  it("monte en rareté avec exactement les doublons choisis", () => {
    const pool = [card(10, "rare")];
    const c = withCards([[card(1), 8], [card(2), 4], [card(4, "rare"), 3]]);
    const r = tradeUp(c, "commune", pool, () => 0, "t", [{ id: 2, n: 3 }, { id: 1, n: 2 }])!;
    expect(copies(r.collection.cards[1])).toBe(6);
    expect(copies(r.collection.cards[2])).toBe(1);
    expect(r.card.id).toBe(10);
    // il en faut exactement 5, tous de la bonne rareté
    expect(tradeUp(c, "commune", pool, () => 0, "t", [{ id: 1, n: 4 }])).toBeNull();
    expect(tradeUp(c, "commune", pool, () => 0, "t", [{ id: 1, n: 6 }])).toBeNull();
    expect(tradeUp(c, "commune", pool, () => 0, "t", [{ id: 1, n: 3 }, { id: 4, n: 2 }])).toBeNull();
  });
});
