import { NextResponse } from "next/server";
import { getCardPool } from "@/lib/cardPool";
import { openPack, availablePacks, type PulledCard } from "@/lib/cards";
import { addPack, applyAdvent, applyBuyBooster, applyFavorite, applyChallenge, applyClaim, applyWorkshop, parseAction, type CardActionResult } from "@/lib/cardRules";
import { withLegacyBonus } from "@/lib/quests";
import { unifyWithPool } from "@/lib/sameGame";
import {
  adminClient,
  claimVitrail,
  loadCards,
  ratingsInfo,
  saveCards,
  userFromRequest,
  vitrailsLeft,
} from "@/lib/server/cardsServer";
import { tradeHeld } from "@/lib/server/tradesServer";
import type { Held } from "@/lib/workshop";

export const dynamic = "force-dynamic";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/**
 * POST /api/cartes/action : la seule façon de modifier une collection de cartes.
 * Le serveur vérifie qui tu es, si tu as le droit (booster disponible, doublons, pièces, quête finie…), tire les cartes
 * lui-même et enregistre le résultat. Le navigateur ne choisit jamais les cartes ni ses récompenses.
 */
export async function POST(req: Request) {
  const sb = adminClient();
  if (!sb) return fail("Le serveur des cartes n'est pas configuré (SUPABASE_SERVICE_ROLE_KEY manquante).", 503);

  const userId = await userFromRequest(sb, req);
  if (!userId) return fail("Connecte-toi pour utiliser tes cartes.", 401);

  const action = parseAction(await req.json().catch(() => null));
  if (!action) return fail("Demande invalide.", 400);

  try {
    const { cards: pool } = await getCardPool();
    const ratings = await ratingsInfo(sb, userId);
    // le booster est tiré une seule fois ; si une autre demande passe en même temps, on revérifie avec les données à jour
    let drawn: PulledCard[] | null = null;
    // recyclage « en gardant mes cartes en échange » : le serveur relit lui-même les offres en attente
    let held: Held | undefined;

    for (let attempt = 0; attempt < 3; attempt++) {
      const row = await loadCards(sb, userId);
      // les boosters bonus de l'ancien système (1 tous les 3 jeux notés) pas encore ouverts sont gardés, 3 au plus
      let collection = withLegacyBonus(row.collection, ratings.total);
      // un jeu qui a changé de numéro de carte (popularité RAWG/IGDB) est rangé sous son numéro actuel, pour ne plus
      // l'annoncer « Nouvelle » ni l'avoir en double ; pas pendant un choix de doublons, qui cite les anciens numéros
      const before = collection;
      if (!("picks" in action && action.picks)) collection = unifyWithPool(collection, pool);
      let result: CardActionResult | null;

      if (action.type === "booster") {
        if (availablePacks(collection).total === 0) return fail("Plus de booster pour l'instant.", 409);
        if (!drawn) {
          const left = await vitrailsLeft(sb);
          const { cards, vitrailUsed } = openPack(pool, { vitrailsLeft: left, nextVitrailNumber: 0 });
          if (vitrailUsed) {
            const i = cards.findIndex((c) => c.vitrail !== undefined);
            const n = await claimVitrail(sb);
            // plus de vitrail dans le stock partagé : la carte reste une carte normale
            if (n) cards[i] = { ...cards[i], vitrail: n };
            else delete cards[i].vitrail;
          }
          drawn = cards;
        }
        result = addPack(collection, drawn);
      } else if (action.type === "tidy") {
        // rien d'autre à faire : l'album vient d'être rangé juste au-dessus
        if (collection === before) return NextResponse.json({ collection });
        result = { collection };
      } else if (action.type === "buyBooster") {
        result = applyBuyBooster(collection, action.count);
        if (!result) return fail(action.count > 1 ? `Pas assez de pièces pour acheter ${action.count} boosters.` : "Pas assez de pièces pour acheter un booster.", 409);
      } else if (action.type === "claimQuest") {
        result = applyClaim(collection, action, ratings.rated);
        if (!result) return fail("Cette quête n'est pas encore finie, ou sa récompense est déjà récupérée.", 409);
      } else if (action.type === "claimChallenge") {
        result = applyChallenge(collection, action.id);
        if (!result) return fail("Ce défi n'est pas encore atteint, ou sa récompense est déjà récupérée.", 409);
      } else if (action.type === "advent") {
        const r = applyAdvent(collection, action.day, pool);
        if ("error" in r) return fail(r.error, 409);
        result = r;
      } else if (action.type === "favorite" || action.type === "favoritesTradable") {
        result = applyFavorite(collection, action);
        if (!result) return fail("Cette carte n'est plus dans ton album.", 409);
      } else {
        if ("keepTrades" in action && action.keepTrades) {
          held = (await tradeHeld(sb, userId).catch(() => null))?.held;
          // sans la liste des échanges on ne peut pas savoir quoi garder : on préfère ne rien recycler
          if (!held) return fail("Impossible de vérifier tes échanges en attente, réessaie dans un instant.", 502);
        }
        result = applyWorkshop(collection, action, pool, undefined, undefined, held);
      }

      if (!result) return fail("Action impossible avec ta collection actuelle.", 409);
      if (await saveCards(sb, userId, row, result.collection)) {
        return NextResponse.json({ ...result, vitrailsLeft: action.type === "booster" ? await vitrailsLeft(sb) : undefined });
      }
    }
    return fail("Trop de demandes en même temps, réessaie.", 409);
  } catch (e) {
    console.error("[jeu] action cartes :", (e as Error).message);
    return fail("Le serveur des cartes ne répond pas, réessaie dans un instant.", 502);
  }
}
