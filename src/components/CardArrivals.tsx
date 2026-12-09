"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import { TradingCard } from "./TradingCard";
import { cloudEnabled, refreshCards, tradesRequest, useCloud } from "@/lib/cloud";
import { playCoin, playFanfare, playWhoosh, reducedMotion } from "@/lib/rewardFx";
import { read } from "@/lib/store";
import type { Arrival } from "@/lib/trades";

/** Toutes les combien de temps on regarde si un autre joueur t'a envoyé une carte (et à chaque retour sur l'onglet). */
const CHECK_MS = 60_000;
/** Temps pendant lequel la carte reste à l'écran si on ne touche à rien. */
const STAY_MS = 6500;

const seenKey = (userId: string) => `raidly-cartes-recues:${userId}`;

type Show = Arrival & { index: number };

/**
 * Sur toutes les pages : quand un autre joueur t'offre une carte, ou accepte ton offre d'échange, la carte tombe du haut
 * de l'écran en tournant, se retourne avec une petite fanfare, puis file se ranger dans l'onglet « Cartes ».
 * Une seule fois par carte reçue (on retient la date de la dernière vue dans ce navigateur).
 */
export function CardArrivals() {
  const cloud = useCloud();
  const [queue, setQueue] = useState<Show[]>([]);
  const [phase, setPhase] = useState<"in" | "shown" | "out">("in");
  const busy = useRef(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const show = queue[0] ?? null;

  const check = useCallback(async () => {
    const userId = cloud.userId;
    if (!userId || busy.current) return;
    const key = seenKey(userId);
    const since = localStorage.getItem(key);
    if (!since) {
      // première visite depuis l'arrivée de cette animation : on ne rejoue pas les vieux cadeaux
      localStorage.setItem(key, new Date().toISOString());
      return;
    }
    busy.current = true;
    const res = await tradesRequest<{ arrivals: Arrival[]; now: string }>(`?recus=${encodeURIComponent(since)}`);
    busy.current = false;
    if ("error" in res || !res.arrivals.length) return;
    localStorage.setItem(key, res.arrivals[res.arrivals.length - 1].at);
    // une carte à la fois, même si l'offre en contenait plusieurs ; pour un échange, « nouvelle » se lit dans l'album
    // tel qu'il est dans ce navigateur, avant de le recharger
    const album = read().collection.cards;
    const shows = res.arrivals.flatMap((a) =>
      a.cards.map((c, index) => ({ ...a, cards: [{ ...c, isNew: c.isNew ?? !album[c.id] }], index, id: `${a.id}-${c.id}` })),
    );
    setQueue((q) => [...q, ...shows.filter((a) => !q.some((x) => x.id === a.id))]);
    refreshCards();
  }, [cloud.userId]);

  useEffect(() => {
    if (!cloudEnabled || cloud.status !== "signedIn") return;
    check();
    const timer = window.setInterval(() => document.visibilityState === "visible" && check(), CHECK_MS);
    const onFocus = () => check();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [cloud.status, check]);

  const next = useCallback(() => {
    setQueue((q) => q.slice(1));
    setPhase("in");
  }, []);

  // la carte file se ranger dans l'onglet « Cartes » du menu, qui sautille en la recevant
  const leaving = useRef(false);
  const leave = useCallback(() => {
    // une seule sortie par carte (clic et minuterie peuvent arriver ensemble)
    if (leaving.current) return;
    leaving.current = true;
    setPhase("out");
    const el = cardRef.current;
    const tab = [...document.querySelectorAll<HTMLAnchorElement>('a[href="/cartes"]')].find((a) => a.getBoundingClientRect().width > 0);
    const land = () => {
      playCoin(4);
      tab?.classList.remove("arrival-bump");
      void tab?.offsetWidth;
      tab?.classList.add("arrival-bump");
      next();
    };
    if (!el || !tab || reducedMotion() || !el.animate) return void window.setTimeout(land, 200);
    const from = el.getBoundingClientRect();
    const to = tab.getBoundingClientRect();
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    el.animate(
      [
        { transform: "translate(0, 0) scale(1) rotate(0deg)", opacity: 1 },
        { transform: `translate(${dx * 0.35}px, ${dy * 0.35 - 40}px) scale(0.6) rotate(-8deg)`, opacity: 1, offset: 0.4 },
        { transform: `translate(${dx}px, ${dy}px) scale(0.08) rotate(-20deg)`, opacity: 0.2 },
      ],
      { duration: 700, easing: "cubic-bezier(.5,0,.75,0)", fill: "forwards" },
    ).onfinish = land;
  }, [next]);

  // arrivée : chute + retournement, puis fanfare ; elle repart toute seule au bout de quelques secondes
  useEffect(() => {
    if (!show) return;
    leaving.current = false;
    const still = reducedMotion();
    if (!still) playWhoosh();
    const timers = [
      window.setTimeout(() => {
        setPhase("shown");
        playFanfare();
      }, still ? 0 : 900),
    ];
    timers.push(window.setTimeout(() => leave(), STAY_MS));
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show?.id]);

  if (!show) return null;
  const item = show.cards[0];
  const isNew = item.isNew;
  const title = show.kind === "gift" ? `${show.from} t'a offert une carte\u00a0!` : `${show.from} a accepté ton échange\u00a0!`;

  return (
    <div className={`arrival${phase === "out" ? " leaving" : ""}`} role="status" aria-live="polite">
      <div className="arrival-backdrop" onClick={leave} />
      <div className="arrival-box">
        <p className="arrival-eyebrow">
          <Icon name={show.kind === "gift" ? "gift" : "refresh"} size={16} />
          {show.kind === "gift" ? "Cadeau reçu" : "Échange réussi"}
        </p>
        <h2 className="arrival-title">{title}</h2>
        <div className="arrival-stage">
          <div className="arrival-rays" aria-hidden="true" />
          <div ref={cardRef} className={`arrival-card${phase === "in" ? " falling" : ""}`}>
            <TradingCard card={item.card} hidden={phase === "in"} badge={isNew === undefined ? undefined : isNew ? "new" : "dup"} />
          </div>
        </div>
        <p className="arrival-name">
          <strong>{item.card.name}</strong>
          {item.n > 1 ? ` ×${item.n}` : ""}
          {isNew === true && " · nouvelle pour ton album"}
          {isNew === false && " · un doublon de plus"}
        </p>
        <div className="row-actions arrival-actions">
          <button type="button" className="button" onClick={leave}>
            Ranger dans mon album
          </button>
          <Link className="button ghost" href={show.kind === "gift" ? "/cartes/echanges" : "/cartes/album"} onClick={next}>
            {show.kind === "gift" ? "Voir mes cadeaux" : "Voir mon album"}
          </Link>
        </div>
        {queue.length > 1 && <p className="muted small">Encore {queue.length - 1} carte{queue.length > 2 ? "s" : ""} à recevoir…</p>}
      </div>
    </div>
  );
}
