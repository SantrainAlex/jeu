import { describe, expect, it } from "vitest";
import { albumGroup, albumStats } from "./album";
import { bestRarity, raiseRarities, withPoolArt, type Card } from "./cards";
import { EMPTY_COLLECTION, type Collection, type OwnedCard } from "./data";
import { unifyWithPool } from "./sameGame";

const card = (id: number, name: string, rarity: Card["rarity"]): Card => ({ id, name, image: null, released: "2011-05-17", rarity });
const owned = (c: Card, count = 1): OwnedCard => ({ card: c, count, firstAt: "2026-12-01T00:00:00Z" });
const coll = (...os: OwnedCard[]): Collection => ({ ...EMPTY_COLLECTION, cards: Object.fromEntries(os.map((o) => [String(o.card.id), o])) });

describe("une carte possédée ne baisse jamais de rareté", () => {
  it("bestRarity garde la plus haute", () => {
    expect(bestRarity("legendaire", "epique")).toBe("legendaire");
    expect(bestRarity("rare", "epique")).toBe("epique");
  });

  it("album : L.A. Noire obtenue légendaire reste légendaire même si le catalogue la met épique", () => {
    const pool = new Map([[1, card(1, "L.A. Noire", "epique")]]);
    const mine = card(1, "L.A. Noire", "legendaire");
    expect(withPoolArt(mine, pool).rarity).toBe("legendaire");
    expect(albumGroup(mine, pool)).toBe("legendaire");
  });

  it("album : une carte montée dans le catalogue monte aussi (Persona 5 rare → épique)", () => {
    const pool = new Map([[2, card(2, "Persona 5", "epique")]]);
    expect(withPoolArt(card(2, "Persona 5", "rare"), pool).rarity).toBe("epique");
  });

  it("compteurs : jamais plus de cartes possédées que le total", () => {
    const pool = [card(1, "L.A. Noire", "epique"), card(3, "Autre", "legendaire")];
    const s = albumStats([owned(card(1, "L.A. Noire", "legendaire"))], pool);
    expect(s.rarity("legendaire")).toEqual({ owned: 1, total: 2 });
    expect(s.rarity("epique")).toEqual({ owned: 0, total: 0 });
  });

  it("rangement serveur : le changement de numéro garde la rareté la plus haute", () => {
    const pool = [card(-50, "L.A. Noire", "epique")];
    const out = unifyWithPool(coll(owned(card(7, "L.A. Noire", "legendaire"), 2)), pool);
    expect(Object.keys(out.cards)).toEqual(["-50"]);
    expect(out.cards["-50"].card.rarity).toBe("legendaire");
    expect(out.cards["-50"].count).toBe(2);
  });

  it("rangement serveur : deux exemplaires réunis gardent la plus haute rareté", () => {
    const pool = [card(-50, "L.A. Noire", "epique")];
    const out = unifyWithPool(coll(owned(card(-50, "L.A. Noire", "epique")), owned(card(7, "L.A. Noire", "legendaire"))), pool);
    expect(out.cards["-50"].card.rarity).toBe("legendaire");
    expect(out.cards["-50"].count).toBe(2);
  });

  it("rangement serveur : monte la rareté enregistrée si le jeu est monté, ne touche à rien sinon", () => {
    const pool = [card(2, "Persona 5", "epique"), card(1, "L.A. Noire", "epique")];
    const c = coll(owned(card(2, "Persona 5", "rare")), owned(card(1, "L.A. Noire", "legendaire")));
    const out = unifyWithPool(c, pool);
    expect(out.cards["2"].card.rarity).toBe("epique");
    expect(out.cards["1"].card.rarity).toBe("legendaire");
    const same = coll(owned(card(1, "L.A. Noire", "legendaire")));
    expect(unifyWithPool(same, pool)).toBe(same);
    expect(raiseRarities(same, pool)).toBe(same);
  });
});
