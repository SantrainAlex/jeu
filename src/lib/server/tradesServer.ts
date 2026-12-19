/**
 * Les échanges de cartes côté serveur (clé service_role) : chercher un joueur, proposer, accepter, refuser, annuler.
 * Le navigateur ne fait que demander ; ici on vérifie les deux collections et on fait l'échange en une seule fois
 * dans la base (fonction apply_trade), pour qu'aucune carte ne soit dupliquée ni perdue.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Collection } from "../data";
import { EXPIRE_MS, GIFT_BLOCKED_TEXT, TRADE_LIMITS, applyTrade, giftBlocked, giftsUsed, heldCards, isGift, itemsFrom, tradableCards, type GiftPeriod, type Arrival, type TradeAction, type TradeItem, type TradeStatus, type TradeView, type TradesList } from "../trades";
import type { TradeNews } from "../news";
import { ownsGame } from "../sameGame";
import { raiseRarities, withPoolRarity, type Card } from "../cards";
import { getCardPool } from "../cardPool";
import { loadCards as loadStoredCards, saveCards } from "./cardsServer";

/** Le catalogue actuel des boosters, par numéro de carte (null s'il ne répond pas : on garde les raretés enregistrées). */
async function poolMap(): Promise<Map<number, Card> | null> {
  try {
    const { cards } = await getCardPool();
    return new Map(cards.map((c) => [c.id, c]));
  } catch {
    return null;
  }
}

/**
 * La collection d'un joueur, avec la même rareté que dans son album : celle de la carte obtenue, ou celle du
 * catalogue si le jeu est monté depuis (une carte possédée ne baisse jamais). Ainsi l'échange montre la même
 * rareté que l'album, même si ce joueur n'est pas revenu sur le site depuis.
 */
async function loadCards(sb: SupabaseClient, userId: string) {
  const [row, pool] = await Promise.all([loadStoredCards(sb, userId), poolMap()]);
  return pool ? { ...row, collection: raiseRarities(row.collection, pool) } : row;
}

export class TradeError extends Error {
  constructor(message: string, public status = 409) {
    super(message);
  }
}

type TradeRow = {
  id: string;
  from_user: string;
  to_user: string;
  give: TradeItem[];
  want: TradeItem[];
  status: TradeStatus;
  created_at: string;
  resolved_at: string | null;
};

const COLS = "id, from_user, to_user, give, want, status, created_at, resolved_at";

export async function usernameOf(sb: SupabaseClient, userId: string): Promise<string | null> {
  const { data, error } = await sb.from("profiles").select("username").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return data?.username ?? null;
}

/** Trouve un joueur par son nom (sans tenir compte des majuscules). */
export async function findPlayer(sb: SupabaseClient, name: string): Promise<{ userId: string; username: string } | null> {
  const pattern = name.trim().replace(/[\\%_]/g, "\\$&");
  const { data, error } = await sb.from("profiles").select("user_id, username").ilike("username", pattern).limit(1);
  if (error) throw error;
  const row = data?.[0];
  return row ? { userId: row.user_id, username: row.username } : null;
}

/**
 * Les joueurs dont le nom contient ces lettres (ceux qui commencent par elles d'abord), sans toi.
 * Seulement le nom et les points du classement, comme le classement public.
 */
export async function searchPlayers(sb: SupabaseClient, me: string, text: string): Promise<{ players: { username: string; score: number }[] }> {
  const q = text.trim().replace(/[\\%_]/g, "\\$&");
  const LIMIT = 8;
  const [starts, contains] = await Promise.all([
    sb.from("profiles").select("user_id, username").ilike("username", `${q}%`).neq("user_id", me).order("username").limit(LIMIT),
    sb.from("profiles").select("user_id, username").ilike("username", `%${q}%`).neq("user_id", me).order("username").limit(LIMIT * 2),
  ]);
  if (starts.error) throw starts.error;
  if (contains.error) throw contains.error;
  const seen = new Set<string>();
  const found = [...(starts.data ?? []), ...(contains.data ?? [])]
    .filter((p) => !seen.has(p.user_id) && seen.add(p.user_id))
    .slice(0, LIMIT) as { user_id: string; username: string }[];
  if (!found.length) return { players: [] };
  const { data: cards, error } = await sb.from("user_cards").select("user_id, score").in("user_id", found.map((p) => p.user_id));
  if (error) throw error;
  const score = new Map((cards ?? []).map((c) => [c.user_id as string, c.score as number]));
  return { players: found.map((p) => ({ username: p.username, score: score.get(p.user_id) ?? 0 })) };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Combien de cadeaux tu as offerts ce jour, cette semaine et ce mois (heure de Paris). En cours d'envoi compris. */
async function giftsSent(sb: SupabaseClient, me: string): Promise<Record<GiftPeriod, number>> {
  const { data, error } = await sb
    .from("card_trades")
    .select("want, created_at")
    .eq("from_user", me)
    .in("status", ["pending", "accepted"])
    .gte("created_at", new Date(Date.now() - 32 * DAY_MS).toISOString())
    .limit(500);
  if (error) throw error;
  return giftsUsed((data ?? []).filter((r) => isGift(r as { want: unknown[] })).map((r) => r.created_at as string));
}

/** Offrir 1 exemplaire d'un de ses doublons à un autre joueur (1 par jour, 3 par semaine, 10 par mois). */
async function sendGift(sb: SupabaseClient, me: string, to: string, cardId: number): Promise<{ message: string; collection?: Collection }> {
  if (!(await usernameOf(sb, me))) throw new TradeError("Choisis d'abord ton nom d'utilisateur dans ton profil, pour que l'autre joueur sache qui lui offre la carte.", 400);
  const target = await findPlayer(sb, to);
  if (!target) throw new TradeError("Aucun joueur ne porte ce nom.", 404);
  if (target.userId === me) throw new TradeError("Tu ne peux pas t'offrir une carte à toi-même.", 400);

  const blocked = giftBlocked(await giftsSent(sb, me));
  if (blocked) throw new TradeError(GIFT_BLOCKED_TEXT[blocked], 429);

  const [mine, theirs] = await Promise.all([loadCards(sb, me), loadCards(sb, target.userId)]);
  const items = itemsFrom(mine.collection, [{ id: cardId, n: 1 }]);
  if (!items) throw new TradeError("Tu n'as plus de doublon de cette carte : ton dernier exemplaire reste toujours à toi.");
  // on retient si la carte était nouvelle pour lui, pour l'afficher dans ses « Cadeaux reçus »
  const give = items.map((it) => ({ ...it, isNew: !ownsGame(theirs.collection.cards, it.card) }));

  // on enregistre le cadeau d'abord, puis on recompte : deux envois en même temps ne peuvent pas dépasser la limite
  const { data: row, error } = await sb.from("card_trades").insert({ from_user: me, to_user: target.userId, give, want: [] }).select("id").single();
  if (error) throw error;
  const cancel = () => sb.from("card_trades").update({ status: "cancelled", resolved_at: new Date().toISOString() }).eq("id", row.id).eq("status", "pending");
  const over = giftBlocked(Object.fromEntries(Object.entries(await giftsSent(sb, me)).map(([p, n]) => [p, n - 1])) as Record<GiftPeriod, number>);
  if (over) {
    await cancel();
    throw new TradeError(GIFT_BLOCKED_TEXT[over], 429);
  }

  const lines = { give: [{ id: cardId, n: 1 }], want: [] };
  for (let attempt = 0; attempt < 3; attempt++) {
    const [from, dest] = attempt === 0 ? [mine, theirs] : await Promise.all([loadCards(sb, me), loadCards(sb, target.userId)]);
    const done = applyTrade(from.collection, dest.collection, lines);
    if (!done) {
      await cancel();
      throw new TradeError("Tu n'as plus de doublon de cette carte : ton dernier exemplaire reste toujours à toi.");
    }
    const { data: res, error: e } = await sb.rpc("apply_trade", {
      trade: row.id,
      from_id: me,
      from_version: from.version,
      from_coll: done.from,
      to_id: target.userId,
      to_version: dest.version,
      to_coll: done.to,
    });
    if (e) {
      await cancel();
      throw e;
    }
    if (res === "ok") return { message: `Carte offerte à ${target.username} !`, collection: done.from };
    if (res === "closed") throw new TradeError("Le cadeau n'a pas pu être envoyé, réessaie.");
  }
  await cancel();
  throw new TradeError("Trop de changements en même temps, réessaie.");
}

/**
 * Les cartes arrivées dans ton album grâce aux autres joueurs depuis la dernière fois qu'on te les a montrées :
 * cadeaux reçus, et tes offres qu'un autre joueur a acceptées (tu reçois alors ce que tu demandais). 7 jours au plus.
 * La date de la dernière carte montrée est gardée par le serveur dans ta collection (`arrivalsSeenAt`), telle que la base
 * l'écrit (à la microseconde près) : chaque carte n'est montrée qu'une fois, même sur plusieurs pages ou appareils.
 */
export async function claimArrivals(sb: SupabaseClient, me: string): Promise<{ arrivals: Arrival[] }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await loadCards(sb, me);
    const seen = row.collection.arrivalsSeenAt;
    if (!seen) {
      // première fois : on ne rejoue pas les anciens cadeaux et échanges
      const ok = await saveCards(sb, me, row, { ...row.collection, arrivalsSeenAt: new Date().toISOString() });
      if (ok) return { arrivals: [] };
      continue;
    }
    const weekAgo = new Date(Date.now() - 7 * DAY_MS).toISOString();
    const { data, error } = await sb
      .from("card_trades")
      .select(COLS)
      .eq("status", "accepted")
      .or(`from_user.eq.${me},to_user.eq.${me}`)
      .gt("resolved_at", seen)
      .gt("resolved_at", weekAgo)
      .order("resolved_at", { ascending: true })
      .limit(20);
    if (error) throw error;
    const all = data as TradeRow[];
    if (!all.length) return { arrivals: [] };
    // on avance la date même pour les lignes qui ne te donnent rien (offres que tu as acceptées toi-même)
    const last = all[all.length - 1].resolved_at!;
    if (!(await saveCards(sb, me, row, { ...row.collection, arrivalsSeenAt: last }))) continue;

    const rows = all.filter((r) => (r.to_user === me ? isGift(r) : !isGift(r)));
    if (!rows.length) return { arrivals: [] };
    const ids = [...new Set(rows.map((r) => (r.to_user === me ? r.from_user : r.to_user)))];
    const { data: profiles, error: e } = await sb.from("profiles").select("user_id, username").in("user_id", ids);
    if (e) throw e;
    const names = new Map((profiles ?? []).map((p) => [p.user_id as string, p.username as string]));
    return {
      arrivals: rows.map((r) => {
        const gift = r.to_user === me;
        return {
          id: r.id,
          kind: gift ? "gift" : "trade",
          from: names.get(gift ? r.from_user : r.to_user) ?? "Un joueur",
          cards: gift ? r.give : r.want,
          at: r.resolved_at ?? r.created_at,
        };
      }),
    };
  }
  // la collection change beaucoup en ce moment : on réessaiera à la prochaine vérification
  return { arrivals: [] };
}

/** Les offres restées sans réponse trop longtemps passent en « expirée ». */
async function expireOld(sb: SupabaseClient, userId: string) {
  const limit = new Date(Date.now() - EXPIRE_MS).toISOString();
  const { error } = await sb
    .from("card_trades")
    .update({ status: "expired", resolved_at: new Date().toISOString() })
    .eq("status", "pending")
    .lt("created_at", limit)
    .or(`from_user.eq.${userId},to_user.eq.${userId}`);
  if (error) throw error;
}

async function countOpen(sb: SupabaseClient, column: "from_user" | "to_user", userId: string, other?: string) {
  let q = sb.from("card_trades").select("id", { count: "exact", head: true }).eq("status", "pending").eq(column, userId);
  if (other) q = q.eq("to_user", other);
  const { count, error } = await q;
  if (error) throw error;
  return count ?? 0;
}

/**
 * Tes cartes en attente d'échange (offres envoyées : ce que tu donnes ; offres reçues : ce qu'on te demande),
 * pour que l'atelier puisse les garder au moment de recycler.
 */
export async function tradeHeld(sb: SupabaseClient, me: string): Promise<{ held: Record<number, number> }> {
  const { data, error } = await sb
    .from("card_trades")
    .select("from_user, to_user, give, want, created_at")
    .eq("status", "pending")
    .or(`from_user.eq.${me},to_user.eq.${me}`)
    .gte("created_at", new Date(Date.now() - EXPIRE_MS).toISOString())
    .limit(TRADE_LIMITS.openReceived + TRADE_LIMITS.openSent + 5);
  if (error) throw error;
  return { held: heldCards((data ?? []) as Parameters<typeof heldCards>[0], me) };
}

/** Les doublons qu'un joueur peut échanger (pour choisir ce qu'on lui demande). */
export async function playerCards(sb: SupabaseClient, me: string, name: string) {
  const p = await findPlayer(sb, name);
  if (!p) throw new TradeError("Aucun joueur ne porte ce nom.", 404);
  if (p.userId === me) throw new TradeError("C'est toi ! Cherche le nom d'un autre joueur.", 400);
  const [{ collection }, mine] = await Promise.all([loadCards(sb, p.userId), loadCards(sb, me)]);
  // parmi TES doublons, ceux que ce joueur n'a pas encore : on ne révèle rien d'autre de son album
  const newForThem = tradableCards(mine.collection)
    .map((c) => c.id)
    .filter((id) => !collection.cards[id]);
  // parmi TES doublons, ceux que ce joueur a mis en favori (il les aime : de bonnes cartes à lui proposer)
  const favForThem = tradableCards(mine.collection)
    .map((c) => c.id)
    .filter((id) => !!collection.cards[id]?.favorite);
  return { username: p.username, cards: tradableCards(collection), newForThem, favForThem };
}

/**
 * Pour les pastilles de nouveautés : combien d'offres reçues attendent ta réponse, et quand les cadeaux des 30 derniers
 * jours sont arrivés (le navigateur sait lesquels tu as déjà vus). Deux petites requêtes, sans les cartes ni les noms.
 */
export async function tradeNews(sb: SupabaseClient, me: string): Promise<TradeNews> {
  const [offers, gifts] = await Promise.all([
    sb
      .from("card_trades")
      .select("want")
      .eq("status", "pending")
      .eq("to_user", me)
      // une offre trop vieille est expirée, même si personne ne l'a encore marquée comme telle
      .gte("created_at", new Date(Date.now() - EXPIRE_MS).toISOString())
      .limit(TRADE_LIMITS.openReceived + 5),
    sb
      .from("card_trades")
      .select("want, created_at")
      .eq("status", "accepted")
      .eq("to_user", me)
      .gte("created_at", new Date(Date.now() - 30 * DAY_MS).toISOString())
      .order("created_at", { ascending: false })
      .limit(60),
  ]);
  if (offers.error) throw offers.error;
  if (gifts.error) throw gifts.error;
  return {
    // un cadeau en cours d'envoi (quelques millisecondes) n'est pas une offre à laquelle répondre
    offers: (offers.data as { want: unknown[] }[]).filter((r) => !isGift(r)).length,
    gifts: (gifts.data as { want: unknown[]; created_at: string }[]).filter(isGift).slice(0, 20).map((r) => r.created_at),
  };
}

/** Tes offres reçues et envoyées en attente, et les 10 dernières terminées. */
export async function listTrades(sb: SupabaseClient, me: string): Promise<TradesList> {
  await expireOld(sb, me);
  const [pending, done, gifts, used] = await Promise.all([
    sb.from("card_trades").select(COLS).eq("status", "pending").or(`from_user.eq.${me},to_user.eq.${me}`).order("created_at", { ascending: false }).limit(TRADE_LIMITS.openReceived + TRADE_LIMITS.openSent + 5),
    sb.from("card_trades").select(COLS).neq("status", "pending").or(`from_user.eq.${me},to_user.eq.${me}`).order("resolved_at", { ascending: false }).limit(10),
    sb.from("card_trades").select(COLS).eq("status", "accepted").eq("to_user", me).gte("created_at", new Date(Date.now() - 30 * DAY_MS).toISOString()).order("created_at", { ascending: false }).limit(60),
    giftsSent(sb, me),
  ]);
  if (pending.error) throw pending.error;
  if (done.error) throw done.error;
  if (gifts.error) throw gifts.error;
  // un cadeau en cours d'envoi (quelques millisecondes) n'est pas une offre à laquelle répondre
  const open = (pending.data as TradeRow[]).filter((r) => !isGift(r));
  const received = (gifts.data as TradeRow[]).filter(isGift).slice(0, 20);
  const rows = [...open, ...(done.data as TradeRow[]), ...received];

  const ids = [...new Set([me, ...rows.flatMap((r) => [r.from_user, r.to_user])])];
  const { data: profiles, error } = await sb.from("profiles").select("user_id, username").in("user_id", ids);
  if (error) throw error;
  const names = new Map((profiles ?? []).map((p) => [p.user_id as string, p.username as string]));
  // les cartes d'une offre sont enregistrées telles qu'au moment de l'offre : on montre leur rareté d'aujourd'hui
  // (jamais plus basse), la même que dans l'album
  const pool = await poolMap();
  const fresh = (items: TradeItem[]) => (pool ? items.map((it) => ({ ...it, card: withPoolRarity(it.card, pool) })) : items);

  const view = (r: TradeRow): TradeView => {
    const sent = r.from_user === me;
    return {
      id: r.id,
      sent,
      other: names.get(sent ? r.to_user : r.from_user) ?? "Joueur supprimé",
      give: fresh(r.give),
      want: fresh(r.want),
      status: r.status,
      createdAt: r.created_at,
      resolvedAt: r.resolved_at,
      expiresAt: new Date(Date.parse(r.created_at) + EXPIRE_MS).toISOString(),
    };
  };
  const openViews = open.map(view);
  return {
    username: names.get(me) ?? null,
    received: openViews.filter((t) => !t.sent),
    sent: openViews.filter((t) => t.sent),
    history: (done.data as TradeRow[]).map(view),
    giftsReceived: received.map(view),
    giftsUsed: used,
  };
}

/** Fait une action d'échange. Renvoie ta collection à jour quand elle a changé (échange accepté). */
export async function runTrade(sb: SupabaseClient, me: string, action: TradeAction): Promise<{ message: string; collection?: Collection }> {
  await expireOld(sb, me);

  if (action.type === "gift") return sendGift(sb, me, action.to, action.id);

  if (action.type === "propose") {
    if (!(await usernameOf(sb, me))) throw new TradeError("Choisis d'abord ton nom d'utilisateur dans ton profil, pour que l'autre joueur sache qui propose.", 400);
    const target = await findPlayer(sb, action.to);
    if (!target) throw new TradeError("Aucun joueur ne porte ce nom.", 404);
    if (target.userId === me) throw new TradeError("Tu ne peux pas échanger avec toi-même.", 400);

    if ((await countOpen(sb, "from_user", me)) >= TRADE_LIMITS.openSent)
      throw new TradeError(`Tu as déjà ${TRADE_LIMITS.openSent} offres en attente : attends une réponse ou annules-en une.`);
    if ((await countOpen(sb, "from_user", me, target.userId)) >= TRADE_LIMITS.openToSamePlayer)
      throw new TradeError(`Tu as déjà ${TRADE_LIMITS.openToSamePlayer} offres en attente avec ${target.username}.`);
    if ((await countOpen(sb, "to_user", target.userId)) >= TRADE_LIMITS.openReceived)
      throw new TradeError(`${target.username} a déjà trop d'offres en attente, réessaie plus tard.`);

    const [mine, theirs] = await Promise.all([loadCards(sb, me), loadCards(sb, target.userId)]);
    const give = itemsFrom(mine.collection, action.give);
    if (!give) throw new TradeError("Tu n'as plus assez de doublons des cartes que tu proposes.");
    const want = itemsFrom(theirs.collection, action.want);
    if (!want) throw new TradeError(`${target.username} n'a plus assez de doublons des cartes que tu demandes.`);

    const { error } = await sb.from("card_trades").insert({ from_user: me, to_user: target.userId, give, want });
    if (error) throw error;
    if (action.replaces) {
      // contre-offre : l'offre que ce joueur t'avait faite est refusée (seulement si elle venait bien de lui, vers toi)
      const { data: old, error: e } = await sb
        .from("card_trades")
        .update({ status: "refused", resolved_at: new Date().toISOString() })
        .eq("id", action.replaces)
        .eq("status", "pending")
        .eq("from_user", target.userId)
        .eq("to_user", me)
        .select("id");
      if (e) throw e;
      if (old?.length) return { message: `Contre-offre envoyée à ${target.username} ! Son offre d'avant a été refusée.` };
    }
    return { message: `Offre envoyée à ${target.username} ! Tu verras ici sa réponse.` };
  }

  if (action.type === "cancel" || action.type === "refuse") {
    const { data, error } = await sb
      .from("card_trades")
      .update({ status: action.type === "cancel" ? "cancelled" : "refused", resolved_at: new Date().toISOString() })
      .eq("id", action.id)
      .eq("status", "pending")
      .eq(action.type === "cancel" ? "from_user" : "to_user", me)
      .select("id");
    if (error) throw error;
    if (!data?.length) throw new TradeError("Cette offre n'est plus en attente.");
    return { message: action.type === "cancel" ? "Offre annulée." : "Offre refusée." };
  }

  // accepter : seul celui qui reçoit l'offre peut le faire
  const { data, error } = await sb.from("card_trades").select(COLS).eq("id", action.id).eq("to_user", me).maybeSingle();
  if (error) throw error;
  const trade = data as TradeRow | null;
  if (!trade || trade.status !== "pending") throw new TradeError("Cette offre n'est plus en attente.");

  const lines = { give: trade.give.map(({ id, n }) => ({ id, n })), want: trade.want.map(({ id, n }) => ({ id, n })) };
  for (let attempt = 0; attempt < 3; attempt++) {
    const [from, to] = await Promise.all([loadCards(sb, trade.from_user), loadCards(sb, me)]);
    if (!itemsFrom(from.collection, lines.give)) throw new TradeError("L'autre joueur n'a plus les cartes qu'il te propose. Tu peux refuser cette offre.");
    const done = applyTrade(from.collection, to.collection, lines);
    if (!done) throw new TradeError("Tu n'as plus assez de doublons des cartes demandées.");

    const { data: res, error: e } = await sb.rpc("apply_trade", {
      trade: trade.id,
      from_id: trade.from_user,
      from_version: from.version,
      from_coll: done.from,
      to_id: me,
      to_version: to.version,
      to_coll: done.to,
    });
    if (e) throw e;
    if (res === "ok") return { message: "Échange réussi ! Les cartes sont dans ton album.", collection: done.to };
    if (res === "closed") throw new TradeError("Cette offre n'est plus en attente.");
    // 'stale' : une des deux collections a changé pendant ce temps, on recommence avec les cartes à jour
  }
  throw new TradeError("Trop de changements en même temps, réessaie.");
}
