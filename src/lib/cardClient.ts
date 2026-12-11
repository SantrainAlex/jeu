"use client";

/**
 * Point d'entrée unique des pages pour agir sur les cartes.
 * - Comptes activés : la demande part au serveur, qui vérifie tout (voir /api/cartes/action).
 * - Site sans comptes (Supabase pas configuré) : tout se passe dans le navigateur, comme avant.
 */
import type { Card } from "./cards";
import { applyAdvent, applyBuyBooster, applyFavorite, applyChallenge, applyWorkshop, type CardAction } from "./cardRules";
import { withLegacyBonus } from "./quests";
import { unifyWithPool } from "./sameGame";
import { cloudEnabled, serverCardAction, type ServerCardResult } from "./cloud";
import { celebrate, gainBetween } from "./rewardFx";
import { claimLocalQuest, openLocalBooster, read, updateCollection } from "./store";

// les actions partent l'une après l'autre, dans l'ordre des clics : une quête validée pendant l'ouverture de
// plusieurs boosters attend son tour au lieu de couper l'ouverture (et le serveur revérifie tout de toute façon)
let queue: Promise<unknown> = Promise.resolve();

export function runCardAction(action: CardAction, pool: Card[]): Promise<ServerCardResult> {
  const run = queue.then(async () => {
    const before = read();
    const res = await act(action, pool);
    // pièces ou boosters gagnés (quête, calendrier, atelier, achat…) : petite animation, purement visuelle
    if (!("error" in res) && res.collection) celebrate(gainBetween(before.collection, res.collection, Object.keys(before.ratings).length));
    return res;
  });
  queue = run.catch(() => {});
  return run.catch((): ServerCardResult => ({ error: "Action impossible pour le moment, réessaie." }));
}

async function act(action: CardAction, pool: Card[]): Promise<ServerCardResult> {
  if (cloudEnabled) return await serverCardAction(action);
  if (action.type === "booster") {
    const pulled = openLocalBooster(pool);
    return pulled ? { collection: read().collection, pulled } : { error: "Plus de booster pour l'instant." };
  }
  if (action.type === "claimQuest") {
    const reward = claimLocalQuest(action);
    return reward ? { collection: read().collection, reward } : { error: "Cette quête n'est pas encore finie." };
  }
  if (action.type === "buyBooster") {
    const ratings = Object.keys(read().ratings).length;
    return updateCollection((c) => applyBuyBooster(withLegacyBonus(c, ratings), action.count)) ?? { error: "Pas assez de pièces pour acheter un booster." };
  }
  if (action.type === "claimChallenge") {
    const ratings = Object.keys(read().ratings).length;
    return (
      updateCollection((c) => applyChallenge(withLegacyBonus(c, ratings), action.id)) ?? {
        error: "Ce défi n'est pas encore atteint.",
      }
    );
  }
  if (action.type === "advent") {
    let error = "Action impossible.";
    const res = updateCollection((c) => {
      const r = applyAdvent(c, action.day, pool);
      if ("error" in r) error = r.error;
      return "error" in r ? null : r;
    });
    return res ?? { error };
  }
  if (action.type === "tidy") return updateCollection((c) => ({ collection: unifyWithPool(c, pool) })) ?? { error: "Action impossible." };
  if (action.type === "favorite" || action.type === "favoritesTradable")
    return updateCollection((c) => applyFavorite(c, action)) ?? { error: "Cette carte n'est plus dans ton album." };
  return updateCollection((c) => applyWorkshop(c, action, pool)) ?? { error: "Action impossible." };
}
