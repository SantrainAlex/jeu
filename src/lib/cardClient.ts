"use client";

/**
 * Point d'entrée unique des pages pour agir sur les cartes.
 * - Comptes activés : la demande part au serveur, qui vérifie tout (voir /api/cartes/action).
 * - Site sans comptes (Supabase pas configuré) : tout se passe dans le navigateur, comme avant.
 */
import type { Card } from "./cards";
import { applyAdvent, applyBuyBooster, applyChallenge, applyWorkshop, type CardAction } from "./cardRules";
import { withLegacyBonus } from "./quests";
import { cloudEnabled, serverCardAction, type ServerCardResult } from "./cloud";
import { celebrate, gainBetween } from "./rewardFx";
import { claimLocalQuest, openLocalBooster, read, updateCollection } from "./store";

let busy = false;

export async function runCardAction(action: CardAction, pool: Card[]): Promise<ServerCardResult> {
  // une seule action à la fois depuis cette page (double clic…) ; le serveur bloque de toute façon les doublons
  if (busy) return { error: "Une action est déjà en cours." };
  busy = true;
  const before = read();
  try {
    const res = await act(action, pool);
    // pièces ou boosters gagnés (quête, calendrier, atelier, achat…) : petite animation, purement visuelle
    if (!("error" in res) && res.collection) celebrate(gainBetween(before.collection, res.collection, Object.keys(before.ratings).length));
    return res;
  } finally {
    busy = false;
  }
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
    return updateCollection((c) => applyBuyBooster(withLegacyBonus(c, ratings))) ?? { error: "Pas assez de pièces pour acheter un booster." };
  }
  if (action.type === "claimChallenge") {
    const ratings = Object.keys(read().ratings).length;
    return (
      updateCollection((c) => applyChallenge(withLegacyBonus(c, ratings), action.id, ratings)) ?? {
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
  return updateCollection((c) => applyWorkshop(c, action, pool)) ?? { error: "Action impossible." };
}
