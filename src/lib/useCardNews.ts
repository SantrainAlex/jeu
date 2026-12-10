"use client";

/**
 * Les pastilles de nouveautés, partagées par le menu et les onglets Cartes : une seule demande au serveur pour toute
 * la page, refaite toutes les minutes (si l'onglet est visible), au retour sur l'onglet et après chaque échange.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { cloudEnabled, tradesRequest, useCloud } from "./cloud";
import { GIFTS_SEEN_KEY, NO_NEWS, cardNews, type CardNews, type TradeNews } from "./news";
import { useStore } from "./store";

const CHECK_MS = 60_000;

let trades: TradeNews | null = null;
let loading = false;
let userOf: string | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Redemande au serveur les offres reçues et les cadeaux (après un échange, ou quand on vient de voir ses cadeaux). */
export async function refreshNews() {
  if (!cloudEnabled || loading) return;
  loading = true;
  const res = await tradesRequest<TradeNews>("?nouveautes=1");
  loading = false;
  // échanges pas encore activés, pas connecté… : pas de pastille sur Échanges, le reste marche quand même
  trades = "error" in res ? null : { offers: res.offers ?? 0, gifts: res.gifts ?? [] };
  emit();
}

const readSeen = () => {
  try {
    return localStorage.getItem(GIFTS_SEEN_KEY);
  } catch {
    return null;
  }
};

/**
 * Les compteurs à afficher (tout à zéro tant que la page charge, ou si tu n'es pas connecté alors qu'il faut l'être).
 * `poll` : c'est ce composant qui redemande au serveur régulièrement (le menu, présent sur toutes les pages).
 */
export function useCardNews({ poll = false }: { poll?: boolean } = {}): CardNews {
  const cloud = useCloud();
  const [{ collection, ratings }, ready] = useStore();
  const tradeNews = useSyncExternalStore(subscribe, () => trades, () => null);
  // relu à chaque nouvelle réponse du serveur (l'onglet Échanges l'écrit juste avant de redemander)
  const giftsSeen = useSyncExternalStore(subscribe, readSeen, () => null);
  const [now, setNow] = useState<number | null>(null);

  // l'horloge : boosters qui se rechargent, case du calendrier qui s'ouvre à minuit
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), CHECK_MS);
    return () => window.clearInterval(id);
  }, []);

  const signedIn = cloud.status === "signedIn";
  useEffect(() => {
    if (!poll) return;
    if (!signedIn) {
      trades = null;
      userOf = null;
      return;
    }
    if (userOf !== cloud.userId) {
      userOf = cloud.userId;
      trades = null;
      refreshNews();
    }
    const timer = window.setInterval(() => document.visibilityState === "visible" && refreshNews(), CHECK_MS);
    const onFocus = () => refreshNews();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [poll, signedIn, cloud.userId]);

  if (!ready || now === null) return NO_NEWS;
  // avec les comptes, il faut être connecté pour ouvrir un booster ou une case : pas de pastille sinon
  if (cloudEnabled && !signedIn) return NO_NEWS;
  return cardNews({ collection, ratings, trades: tradeNews, giftsSeen }, now);
}
