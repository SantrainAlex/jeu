import { NextResponse } from "next/server";
import { claimSeasonRewards, type SeasonWin } from "@/lib/seasons";
import { adminClient, loadCards, saveCards, userFromRequest } from "@/lib/server/cardsServer";

export const dynamic = "force-dynamic";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/**
 * POST /api/saisons : donne les récompenses des saisons terminées où le joueur a fini dans les 3 premiers.
 * Le podium est calculé par la base (fonction season_wins) et chaque saison n'est donnée qu'une fois :
 * le navigateur ne choisit jamais la récompense.
 */
export async function POST(req: Request) {
  const sb = adminClient();
  if (!sb) return fail("Le serveur des cartes n'est pas configuré (SUPABASE_SERVICE_ROLE_KEY manquante).", 503);

  const userId = await userFromRequest(sb, req);
  if (!userId) return fail("Connecte-toi pour récupérer tes récompenses de saison.", 401);

  try {
    const { data, error } = await sb.rpc("season_wins", { uid: userId });
    if (error) {
      // fonction absente : le SQL des saisons n'a pas encore été lancé dans Supabase
      if (error.code === "PGRST202" || error.code === "42883") return NextResponse.json({ prizes: [] });
      throw error;
    }
    const wins = ((data as { season: string; rank: number | string }[]) ?? []).map(
      (w): SeasonWin => ({ season: String(w.season), rank: Number(w.rank) }),
    );
    if (wins.length === 0) return NextResponse.json({ prizes: [] });

    for (let attempt = 0; attempt < 3; attempt++) {
      const row = await loadCards(sb, userId);
      const result = claimSeasonRewards(row.collection, wins);
      if (result.prizes.length === 0) return NextResponse.json({ prizes: [] });
      // enregistré seulement si la collection n'a pas changé entre-temps : deux demandes en même temps ne passent pas toutes les deux
      if (await saveCards(sb, userId, row, result.collection)) return NextResponse.json(result);
    }
    return fail("Trop de demandes en même temps, réessaie.", 409);
  } catch (e) {
    console.error("[jeu] saisons :", (e as Error).message);
    return fail("Le serveur ne répond pas, réessaie dans un instant.", 502);
  }
}
