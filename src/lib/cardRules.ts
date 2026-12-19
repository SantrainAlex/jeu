/**
 * Les actions sur la collection de cartes (ouvrir un booster, atelier), sans dépendance au navigateur.
 * Quand les comptes sont activés, elles sont exécutées UNIQUEMENT par le serveur (/api/cartes/action) :
 * le navigateur ne fait que les demander, il ne peut pas écrire sa collection lui-même.
 */
import { claimChallenge, isChallengeId, type ChallengeId } from "./challenges";
import { ADVENT_DAYS, openAdventDay, type AdventOpened } from "./advent";
import { RARITIES, consumePack, type Card, type PulledCard, type Rarity } from "./cards";
import type { Collection } from "./data";
import { QUEST_IDS, claimQuest, isPeriod, recordBooster, recordWorkshop, type Period, type QuestId, type RatedCounts, type Reward } from "./quests";
import { MAX_BUY, MAX_CRAFT, MAX_PICKS, buyBooster, craft, recycleAll, recycleOne, recycleSome, setFavorite, setFavoritesTradable, tradeUp, upgrade, type Held, type Pick } from "./workshop";

export type CardAction =
  | { type: "booster" }
  /** count : nombre de boosters achetés d'un coup (1 par défaut) */
  | { type: "buyBooster"; count: number }
  /** keepTrades : garder les cartes en attente d'échange (le serveur relit lui-même les offres en attente) */
  | { type: "recycleAll"; keep: number; rarities?: Rarity[]; keepTrades?: true }
  | { type: "recycleOne"; id: number }
  | { type: "recycleSome"; picks: Pick[]; keepTrades?: true }
  /** count : nombre d'exemplaires fabriqués d'un coup (1 par défaut) */
  | { type: "craft"; id: number; count: number }
  | { type: "tradeUp"; rarity: Rarity; picks?: Pick[] }
  | { type: "upgrade"; id: number }
  | { type: "claimQuest"; id: QuestId; period: Period }
  | { type: "advent"; day: number }
  | { type: "claimChallenge"; id: ChallengeId }
  /** range l'album : un même jeu sous plusieurs numéros de carte est réuni (voir sameGame.ts) */
  | { type: "tidy" }
  /** étoile de Mon album : mettre une carte en favori (on = true) ou l'en retirer */
  | { type: "favorite"; id: number; on: boolean }
  /** case de l'atelier : autoriser (on = true) l'atelier et les échanges à utiliser les doublons des favoris */
  | { type: "favoritesTradable"; on: boolean };

export type WorkshopAction = Exclude<
  CardAction,
  { type: "booster" } | { type: "buyBooster" } | { type: "claimQuest" } | { type: "advent" } | { type: "claimChallenge" } | { type: "tidy" } | FavoriteAction
>;

/** Les réglages des favoris : ce ne sont pas des actions de l'atelier (elles ne comptent pas pour les quêtes). */
export type FavoriteAction = Extract<CardAction, { type: "favorite" } | { type: "favoritesTradable" }>;

/** Résultat renvoyé au navigateur après une action. */
export type CardActionResult = {
  collection: Collection;
  /** cartes du booster ouvert */
  pulled?: PulledCard[];
  /** carte reçue (échange de rareté, fabrication) */
  card?: Card;
  /** recyclage : pièces gagnées et cartes recyclées */
  coins?: number;
  cards?: number;
  /** quête : récompense reçue */
  reward?: Reward;
  /** calendrier de l'Avent : ce que la case a donné */
  advent?: AdventOpened;
};

const isId = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x);

/** Liste de doublons choisis : [{ id, n }], n entre 1 et 1000. Le reste (cartes à soi, doublons dispo) est vérifié à l'atelier. */
function parsePicks(raw: unknown): Pick[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_PICKS) return null;
  const picks: Pick[] = [];
  for (const p of raw) {
    if (!p || typeof p !== "object") return null;
    const { id, n } = p as Record<string, unknown>;
    if (!isId(id) || !isId(n) || n < 1 || n > 1000) return null;
    picks.push({ id, n });
  }
  return picks;
}

/** Vérifie une demande venue de l'extérieur : tout ce qui n'a pas la forme attendue est refusé. */
export function parseAction(raw: unknown): CardAction | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  switch (a.type) {
    case "booster":
      return { type: "booster" };
    case "buyBooster":
      // sans quantité précisée : un seul booster
      if (a.count === undefined) return { type: "buyBooster", count: 1 };
      return isId(a.count) && a.count >= 1 && a.count <= MAX_BUY ? { type: "buyBooster", count: a.count } : null;
    case "tidy":
      return { type: "tidy" };
    case "favorite":
      return isId(a.id) && typeof a.on === "boolean" ? { type: "favorite", id: a.id, on: a.on } : null;
    case "favoritesTradable":
      return typeof a.on === "boolean" ? { type: "favoritesTradable", on: a.on } : null;
    case "advent":
      return isId(a.day) && a.day >= 1 && a.day <= ADVENT_DAYS ? { type: "advent", day: a.day } : null;
    case "recycleAll": {
      if (!isId(a.keep) || a.keep < 1 || a.keep > 100) return null;
      if (a.keepTrades !== undefined && a.keepTrades !== true) return null;
      const kt = a.keepTrades ? ({ keepTrades: true } as const) : {};
      if (a.rarities === undefined) return { type: "recycleAll", keep: a.keep, ...kt };
      // raretés choisies par le joueur : liste non vide de raretés connues, sans doublon
      const list = a.rarities;
      if (
        !Array.isArray(list) ||
        !list.length ||
        list.length > RARITIES.length ||
        new Set(list).size !== list.length ||
        !list.every((r) => RARITIES.some((x) => x.id === r))
      )
        return null;
      return { type: "recycleAll", keep: a.keep, rarities: list as Rarity[], ...kt };
    }
    case "craft":
      if (!isId(a.id)) return null;
      // sans quantité précisée : un seul exemplaire
      if (a.count === undefined) return { type: "craft", id: a.id, count: 1 };
      return isId(a.count) && a.count >= 1 && a.count <= MAX_CRAFT ? { type: "craft", id: a.id, count: a.count } : null;
    case "recycleOne":
    case "upgrade":
      return isId(a.id) ? { type: a.type, id: a.id } : null;
    case "claimQuest":
      if (!QUEST_IDS.includes(a.id as QuestId)) return null;
      // sans période précisée : quête du jour
      if (a.period !== undefined && !isPeriod(a.period)) return null;
      return { type: "claimQuest", id: a.id as QuestId, period: (a.period as Period | undefined) ?? "day" };
    case "claimChallenge":
      return isChallengeId(a.id) ? { type: "claimChallenge", id: a.id } : null;
    case "recycleSome": {
      if (a.keepTrades !== undefined && a.keepTrades !== true) return null;
      const picks = parsePicks(a.picks);
      return picks && { type: "recycleSome", picks, ...(a.keepTrades ? { keepTrades: true as const } : {}) };
    }
    case "tradeUp": {
      if (!RARITIES.some((r) => r.id === a.rarity)) return null;
      if (a.picks === undefined) return { type: "tradeUp", rarity: a.rarity as Rarity };
      const picks = parsePicks(a.picks);
      return picks && { type: "tradeUp", rarity: a.rarity as Rarity, picks };
    }
    default:
      return null;
  }
}

/**
 * Range les cartes d'un booster dans la collection et retire un booster de la réserve.
 * Compte aussi le booster pour les quêtes du jour.
 * Renvoie null s'il n'y a pas de booster disponible (dans ce cas rien ne change).
 */
export function addPack(
  c: Collection,
  pulled: PulledCard[],
  now = Date.now(),
  opts: { countLocalVitrail?: boolean } = {},
): { collection: Collection; pulled: PulledCard[] } | null {
  const packs = consumePack(c, now);
  if (!packs) return null;
  const at = new Date(now).toISOString();
  const owned = { ...c.cards };
  const vitraux = [...c.vitraux];
  const cards = pulled.map((card) => {
    const { vitrail, isNew: _ignored, ...base } = card;
    void _ignored;
    if (vitrail) {
      vitraux.push({ card: base, number: vitrail, at });
      return { ...card, isNew: true };
    }
    const prev = owned[base.id];
    // « Nouvelle ! » si tu ne l'avais pas avant ce booster (la 2e du même booster est un doublon)
    owned[base.id] = prev ? { ...prev, count: prev.count + 1 } : { card: base, count: 1, firstAt: at };
    return { ...card, isNew: !prev };
  });
  const gotVitrail = cards.some((x) => x.vitrail);
  const collection: Collection = {
    ...c,
    cards: owned,
    vitraux,
    stock: packs.stock,
    stockAt: packs.stockAt,
    extraPacks: packs.extraPacks,
    packsOpened: c.packsOpened + 1,
    vitrailsGiven: c.vitrailsGiven + (opts.countLocalVitrail && gotVitrail ? 1 : 0),
  };
  return { pulled: cards, collection: recordBooster(collection, cards, now) };
}

/** Récupère la récompense d'une quête (`rated` = jeux différents notés aujourd'hui, cette semaine, ce mois). */
export function applyClaim(
  c: Collection,
  action: { id: QuestId; period: Period },
  rated: RatedCounts,
  now = Date.now(),
): CardActionResult | null {
  const r = claimQuest(c, action.id, rated[action.period], now, action.period);
  return r && { collection: r.collection, reward: r.reward };
}

/** Récupère le palier en cours d'un défi. */
export function applyChallenge(c: Collection, id: ChallengeId): CardActionResult | null {
  const r = claimChallenge(c, id);
  return r && { collection: r.collection, reward: r.reward };
}

/** Ouvre une case du calendrier de l'Avent (la carte vient de `pool`, la liste officielle). */
export function applyAdvent(c: Collection, day: number, pool: Card[], now = Date.now(), random: () => number = Math.random) {
  const r = openAdventDay(c, day, pool, now, random);
  return "error" in r ? r : { collection: r.collection, advent: r.opened, card: r.opened.card };
}

/**
 * Achète un ou plusieurs boosters avec ses pièces (il rejoint les boosters à ouvrir). Renvoie null s'il manque des pièces.
 * L'achat se fait aussi depuis l'atelier : il compte comme une action pour la quête « Fais une action à l'atelier ».
 */
export function applyBuyBooster(c: Collection, count = 1, now = Date.now()): CardActionResult | null {
  const next = buyBooster(c, count);
  return next && { collection: recordWorkshop(next, 0, now) };
}

/** Met une carte en favori / l'en retire, ou change la protection des favoris. Null si la carte n'est pas à toi. */
export function applyFavorite(c: Collection, action: FavoriteAction): CardActionResult | null {
  const next = action.type === "favorite" ? setFavorite(c, action.id, action.on) : setFavoritesTradable(c, action.on);
  return next && { collection: next };
}

/**
 * Applique une action de l'atelier. Les cartes viennent toujours de `pool` (la liste officielle),
 * jamais de ce qu'envoie le navigateur. Renvoie null si l'action n'est pas permise.
 */
export function applyWorkshop(
  c: Collection,
  action: WorkshopAction,
  pool: Card[],
  random: () => number = Math.random,
  now = Date.now(),
  /** cartes en attente d'échange, utilisées quand l'action demande keepTrades (lues par le serveur) */
  held?: Held,
): CardActionResult | null {
  const r = workshopStep(c, action, pool, random, held);
  if (!r) return null;
  // compte l'action pour les quêtes du jour
  const recycled = action.type === "recycleAll" || action.type === "recycleSome" ? (r.cards ?? 0) : action.type === "recycleOne" ? 1 : 0;
  return { ...r, collection: recordWorkshop(r.collection, recycled, now) };
}

function workshopStep(c: Collection, action: WorkshopAction, pool: Card[], random: () => number, held?: Held): CardActionResult | null {
  switch (action.type) {
    case "recycleAll": {
      const r = recycleAll(c, action.keep, action.rarities, action.keepTrades ? held : undefined);
      return r.cards ? r : null;
    }
    case "recycleSome":
      return recycleSome(c, action.picks, action.keepTrades ? held : undefined);
    case "recycleOne": {
      const next = recycleOne(c, action.id);
      return next && { collection: next };
    }
    case "craft": {
      const card = pool.find((p) => p.id === action.id);
      if (!card) return null;
      const next = craft(c, card, undefined, action.count);
      return next && { collection: next, card };
    }
    case "tradeUp":
      return tradeUp(c, action.rarity, pool, random, undefined, action.picks);
    case "upgrade": {
      const next = upgrade(c, action.id);
      return next && { collection: next };
    }
  }
}
