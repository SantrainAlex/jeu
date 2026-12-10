import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Card } from "@/lib/cards";
import { EMPTY_COLLECTION, type Collection } from "@/lib/data";

// Une fausse base en mémoire à la place de Supabase, pour vérifier les règles du serveur.
const db = vi.hoisted(() => ({
  row: { collection: {} as unknown, version: 0 },
  ratings: { total: 0, rated: { day: 0, week: 0, month: 0 } },
  user: "u1" as string | null,
  /** simule une autre demande qui modifie la collection juste avant l'enregistrement */
  racing: 0,
}));

vi.mock("@/lib/cardPool", () => ({
  getCardPool: async () => ({
    demo: false,
    cards: [1, 2, 3, 4, 5, 6].map((id): Card => ({ id, name: `Jeu ${id}`, image: null, released: null, rarity: id > 5 ? "mythique" : "commune" })),
  }),
}));

vi.mock("@/lib/server/cardsServer", () => ({
  adminClient: () => ({}),
  userFromRequest: async () => db.user,
  loadCards: async () => structuredClone(db.row),
  ratingsInfo: async () => db.ratings,
  vitrailsLeft: async () => 0,
  claimVitrail: async () => null,
  saveCards: async (_sb: unknown, _u: string, row: { version: number }, next: Collection) => {
    if (db.racing > 0) {
      db.racing--;
      db.row = { collection: { ...(db.row.collection as Collection), stock: 0, stockAt: new Date().toISOString() }, version: db.row.version + 1 };
    }
    if (row.version !== db.row.version) return false;
    db.row = { collection: next, version: row.version + 1 };
    return true;
  },
}));

const { POST } = await import("./route");
const call = (body: unknown) => POST(new Request("http://x/api/cartes/action", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  db.row = { collection: EMPTY_COLLECTION, version: 0 };
  db.ratings = { total: 0, rated: { day: 0, week: 0, month: 0 } };
  db.user = "u1";
  db.racing = 0;
});

describe("POST /api/cartes/action", () => {
  it("refuse sans connexion", async () => {
    db.user = null;
    expect((await call({ type: "booster" })).status).toBe(401);
  });

  it("ouvre au plus 5 boosters, puis refuse", async () => {
    for (let i = 0; i < 5; i++) {
      const res = await call({ type: "booster" });
      expect(res.status).toBe(200);
      expect((await res.json()).pulled).toHaveLength(5);
    }
    expect((await call({ type: "booster" })).status).toBe(409);
    expect((db.row.collection as Collection).packsOpened).toBe(5);
  });

  it("ignore les cartes envoyées par le navigateur", async () => {
    const res = await call({ type: "booster", pulled: [{ id: 6, rarity: "mythique" }] });
    const body = await res.json();
    expect(body.pulled).toHaveLength(5);
  });

  it("deux demandes en même temps ne donnent pas deux boosters de trop", async () => {
    // la réserve tombe à 0 pendant la demande : le serveur revérifie et refuse
    db.racing = 1;
    expect((await call({ type: "booster" })).status).toBe(409);
  });

  it("refuse une fabrication sans assez de pièces", async () => {
    expect((await call({ type: "craft", id: 6 })).status).toBe(409);
  });

  it("achète un booster avec 150 pièces, et refuse quand il en manque", async () => {
    db.row = { collection: { ...EMPTY_COLLECTION, coinsEarned: 320 }, version: 0 };
    expect((await call({ type: "buyBooster" })).status).toBe(200);
    expect((await call({ type: "buyBooster" })).status).toBe(200);
    // il reste 20 pièces : pas assez pour un 3e
    expect((await call({ type: "buyBooster" })).status).toBe(409);
    const c = db.row.collection as Collection;
    expect(c.coinsSpent).toBe(300);
    expect(c.extraPacks).toBe(2);
    // 5 boosters de la réserve + les 2 achetés
    for (let i = 0; i < 7; i++) expect((await call({ type: "booster" })).status).toBe(200);
    expect((await call({ type: "booster" })).status).toBe(409);
  });

  it("achète plusieurs boosters d'un coup, en vérifiant le solde", async () => {
    db.row = { collection: { ...EMPTY_COLLECTION, coinsEarned: 500 }, version: 0 };
    // 4 boosters = 600 pièces : refusé, rien ne change
    expect((await call({ type: "buyBooster", count: 4 })).status).toBe(409);
    expect((db.row.collection as Collection).coinsSpent ?? 0).toBe(0);
    expect((await call({ type: "buyBooster", count: -3 })).status).toBe(400);
    expect((await call({ type: "buyBooster", count: 3 })).status).toBe(200);
    const c = db.row.collection as Collection;
    expect(c.coinsSpent).toBe(450);
    expect(c.extraPacks).toBe(3);
  });

  it("deux achats en même temps ne retirent pas les pièces deux fois de travers", async () => {
    db.row = { collection: { ...EMPTY_COLLECTION, coinsEarned: 150 }, version: 0 };
    db.racing = 1;
    expect((await call({ type: "buyBooster" })).status).toBe(200);
    expect((db.row.collection as Collection).coinsSpent).toBe(150);
  });

  it("donne la récompense d'une quête finie une seule fois", async () => {
    // 3 boosters ouverts + les autres quêtes du jour finies grâce aux compteurs du serveur
    const { questBoard } = await import("@/lib/quests");
    db.ratings = { total: 5, rated: { day: 5, week: 5, month: 5 } };
    for (let i = 0; i < 4; i++) await call({ type: "booster" });
    const opened = questBoard(db.row.collection as Collection, 5).find((q) => q.id === "opened");
    if (opened) {
      const res = await call({ type: "claimQuest", id: "opened" });
      expect(res.status).toBe(200);
      expect((await res.json()).reward).toEqual(opened.reward);
      expect((await call({ type: "claimQuest", id: "opened" })).status).toBe(409);
    }
    const rated = questBoard(db.row.collection as Collection, 5).find((q) => q.id === "rated");
    if (rated) expect((await call({ type: "claimQuest", id: "rated" })).status).toBe(200);
  });

  it("refuse une quête pas finie ou inconnue", async () => {
    expect((await call({ type: "claimQuest", id: "all" })).status).toBe(409);
    expect((await call({ type: "claimQuest", id: "triche" })).status).toBe(400);
    expect((await call({ type: "claimQuest", id: "all", period: "annee" })).status).toBe(400);
    expect((await call({ type: "claimQuest", id: "all", period: "week" })).status).toBe(409);
  });

  it("refuse une quête bonus tant que les quêtes de la période ne sont pas finies", async () => {
    expect((await call({ type: "claimQuest", id: "bonus-all" })).status).toBe(409);
    expect((await call({ type: "claimQuest", id: "bonus-opened", period: "month" })).status).toBe(409);
  });

  it("donne un palier de défi atteint une seule fois", async () => {
    db.row = { collection: { ...EMPTY_COLLECTION, packsOpened: 60 }, version: 0 };
    const res = await call({ type: "claimChallenge", id: "boosters" });
    expect(res.status).toBe(200);
    expect((await res.json()).reward).toEqual({ packs: 1, coins: 50 });
    // palier suivant : 100 boosters, pas encore
    expect((await call({ type: "claimChallenge", id: "boosters" })).status).toBe(409);
    // plus de défi sur les notes
    expect((await call({ type: "claimChallenge", id: "notes" })).status).toBe(400);
    expect((await call({ type: "claimChallenge", id: "album" })).status).toBe(409);
    expect((await call({ type: "claimChallenge", id: "triche" })).status).toBe(400);
  });

  it("garde au plus 3 boosters de l'ancien système « tous les 3 jeux notés »", async () => {
    db.ratings = { total: 60, rated: { day: 0, week: 0, month: 0 } };
    for (let i = 0; i < 8; i++) expect((await call({ type: "booster" })).status).toBe(200);
    expect((await call({ type: "booster" })).status).toBe(409);
  });

  it("calendrier de l'Avent : ouvre une case passée une seule fois, refuse les cases à venir", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-09T11:00:00Z"));
    try {
      const res = await call({ type: "advent", day: 2 });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.advent.day).toBe(2);
      expect(body.card).toBeTruthy();
      expect(body.collection.cards[body.card.id].count).toBe(1);
      expect((await call({ type: "advent", day: 2 })).status).toBe(409);
      expect((await call({ type: "advent", day: 10 })).status).toBe(409);
      expect((await call({ type: "advent", day: 99 })).status).toBe(400);
    } finally {
      vi.useRealTimers();
    }
  });

  it("range l'album : un jeu sous un ancien numéro rejoint son numéro actuel", async () => {
    const old: Card = { id: -99, name: "Jeu 2", image: null, released: null, rarity: "rare" };
    const jeu2: Card = { id: 2, name: "Jeu 2", image: null, released: null, rarity: "commune" };
    db.row = {
      collection: { ...EMPTY_COLLECTION, cards: { "-99": { card: old, count: 2, firstAt: "a" }, "2": { card: jeu2, count: 1, firstAt: "b" } } },
      version: 0,
    };
    const res = await call({ type: "tidy" });
    expect(res.status).toBe(200);
    const saved = db.row.collection as Collection;
    expect(Object.keys(saved.cards)).toEqual(["2"]);
    expect(saved.cards["2"].count).toBe(3);
    // rien à ranger : rien n'est réécrit
    const version = db.row.version;
    expect((await call({ type: "tidy" })).status).toBe(200);
    expect(db.row.version).toBe(version);
  });
});
