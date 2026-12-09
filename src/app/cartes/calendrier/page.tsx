"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CardTabs } from "@/components/CardTabs";
import { useCardViewer } from "@/components/CardViewer";
import { Icon } from "@/components/Icon";
import { RarityGlyph } from "@/components/RarityGlyph";
import { ADVENT_DAYS, adventClock, nextDayIn, openedLabel, openedThisYear, type AdventOpened } from "@/lib/advent";
import { rarityInfo, type Card } from "@/lib/cards";
import { runCardAction } from "@/lib/cardClient";
import { cloudEnabled, useCloud } from "@/lib/cloud";
import { coins } from "@/lib/data";
import { useStore } from "@/lib/store";

/** Les cases sont mélangées, comme sur un vrai calendrier de l'Avent (toujours le même ordre). */
const ORDER = [7, 15, 2, 21, 11, 18, 4, 23, 9, 13, 1, 20, 16, 6, 24, 10, 3, 14, 19, 8, 12, 22, 5, 17];

/** « Nouvelle ! » ou « Doublon » pour une carte gagnée (rien pour les cases ouvertes avant que ce soit enregistré) */
const badgeOf = (o?: AdventOpened) => (o?.card && o.isNew !== undefined ? (o.isNew ? "new" : "dup") : undefined);

/** « 5 h 12 min », « 42 min » */
function duration(ms: number) {
  const min = Math.max(1, Math.ceil(ms / 60000));
  const h = Math.floor(min / 60);
  return h ? `${h} h ${String(min % 60).padStart(2, "0")} min` : `${min} min`;
}

export default function AdventPage() {
  const [{ collection }, ready] = useStore();
  const cloud = useCloud();
  const viewer = useCardViewer();
  const [pool, setPool] = useState<Card[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  // case qu'on vient d'ouvrir (pour l'animation)
  const [justOpened, setJustOpened] = useState<number | null>(null);

  // l'horloge avance chaque minute : une nouvelle case se débloque à minuit (heure de Paris)
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  // sans les comptes, les cartes sont tirées dans le navigateur : il faut la liste des cartes
  useEffect(() => {
    if (cloudEnabled) return;
    fetch("/api/cartes")
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((p: { cards: Card[] }) => setPool(p.cards))
      .catch(() => setPool([]));
  }, []);

  const clock = now === null ? null : adventClock(now);
  const opened = now === null ? [] : openedThisYear(collection, now);
  const byDay = new Map(opened.map((o) => [o.day, o]));
  const signedOut = cloudEnabled && cloud.status !== "signedIn";
  const waitingPool = !cloudEnabled && pool === null;
  const left = clock ? Math.max(0, clock.unlocked - opened.length) : 0;
  const next = now === null ? null : nextDayIn(now);

  const open = async (day: number) => {
    if (busy !== null || signedOut || waitingPool) return;
    setMsg(null);
    setBusy(day);
    // avec les comptes, c'est le serveur qui vérifie la date, que la case n'est pas déjà ouverte, et tire la carte
    const res = await runCardAction({ type: "advent", day }, pool ?? []);
    setBusy(null);
    if ("error" in res) return setMsg({ text: res.error, error: true });
    const got = res.advent;
    if (!got) return;
    setJustOpened(day);
    const kind = got.card ? (got.isNew ? " (nouvelle carte)" : " (doublon)") : "";
    setMsg({ text: `Case du ${day} décembre : ${openedLabel(got)}${kind} !` });
    if (got.card) viewer.open({ card: got.card, reveal: true, badge: badgeOf(got), title: `Case du ${day} décembre` });
  };

  return (
    <>
      <h1>Calendrier de l&apos;Avent</h1>
      <CardTabs active="avent" />

      <p className="muted">
        Du 1er au 24 décembre, une nouvelle case se débloque chaque jour à minuit (heure de Paris). Chaque case cache une
        carte ou des pièces, à ouvrir une seule fois. Tu as raté un jour ? Les cases passées restent ouvrables jusqu&apos;au
        31 décembre.
      </p>

      {signedOut && (
        <p className="notice">
          <Link href="/connexion">Connecte-toi</Link> pour ouvrir les cases du calendrier.
        </p>
      )}

      {clock && (
        <div className="advent-status">
          {clock.offSeason ? (
            <span>Le calendrier revient le 1er décembre.</span>
          ) : (
            <>
              <span>
                <strong className="mono">{opened.length}</strong> / {ADVENT_DAYS} cases ouvertes
              </span>
              {left > 0 && (
                <span className="advent-left">
                  {left} case{left > 1 ? "s" : ""} à ouvrir
                </span>
              )}
              {next !== null && <span className="muted">Prochaine case dans {duration(next)}</span>}
            </>
          )}
          <span className="muted">
            <span className="coin" aria-hidden="true" /> {ready ? coins(collection).toLocaleString("fr-FR") : "…"} pièces
          </span>
        </div>
      )}

      {msg && (
        <p className={msg.error ? "advent-msg error" : "advent-msg"} role="status">
          {msg.text}
        </p>
      )}

      <ol className="advent-grid" aria-label="Les 24 cases">
        {ORDER.map((day) => (
          <li key={day}>
            <AdventBox
              day={day}
              opened={byDay.get(day)}
              unlocked={clock ? day <= clock.unlocked : false}
              today={clock?.today === day}
              pop={justOpened === day}
              busy={busy === day}
              disabled={!ready || busy !== null || signedOut || waitingPool}
              onOpen={() => open(day)}
              onView={(card) => viewer.open({ card, badge: badgeOf(byDay.get(day)), title: `Case du ${day} décembre` })}
            />
          </li>
        ))}
      </ol>

      {viewer.element}
    </>
  );
}

function AdventBox(props: {
  day: number;
  opened?: AdventOpened;
  unlocked: boolean;
  today: boolean;
  pop: boolean;
  busy: boolean;
  disabled: boolean;
  onOpen: () => void;
  onView: (card: Card) => void;
}) {
  const { day, opened, unlocked, today, pop, busy, disabled, onOpen, onView } = props;

  if (opened) {
    const card = opened.card;
    const art = card ? (card.cover ?? card.image) : null;
    const content = (
      <>
        <span className="advent-day mono">{day}</span>
        {card ? (
          <span className="advent-card" style={{ "--rar": rarityInfo(card.rarity).color } as React.CSSProperties}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {art ? <img src={art} alt="" loading="lazy" /> : <Icon name="cards" size={28} />}
            <span className="advent-rarity">
              <RarityGlyph rarity={card.rarity} size={12} />
            </span>
            {badgeOf(opened) && (
              <span className={`advent-kind ${badgeOf(opened)}`}>{opened.isNew ? "Nouvelle" : "Doublon"}</span>
            )}
          </span>
        ) : (
          <span className="advent-coins">
            <span className="coin" aria-hidden="true" />
          </span>
        )}
        <span className="advent-label">{card ? card.name : `${opened.coins} pièces`}</span>
        {card && opened.coins ? <span className="advent-extra mono">+{opened.coins} pièces</span> : null}
      </>
    );
    return card ? (
      <button
        type="button"
        className={`advent-box opened${pop ? " pop" : ""}`}
        onClick={() => onView(card)}
        aria-label={`Case ${day}, ouverte : ${openedLabel(opened)}${opened.isNew === undefined ? "" : opened.isNew ? ", nouvelle carte" : ", doublon"}. Voir la carte en grand`}
      >
        {content}
      </button>
    ) : (
      <div className={`advent-box opened${pop ? " pop" : ""}`} aria-label={`Case ${day}, ouverte : ${opened.coins} pièces`}>
        {content}
      </div>
    );
  }

  if (!unlocked) {
    return (
      <div className="advent-box locked" aria-label={`Case ${day}, s'ouvre le ${day} décembre`}>
        <span className="advent-day mono">{day}</span>
        <Icon name="lock" size={20} />
        <span className="advent-label">le {day} déc.</span>
      </div>
    );
  }

  return (
    <button
      type="button"
      className={`advent-box ready${today ? " today" : ""}${busy ? " busy" : ""}`}
      onClick={onOpen}
      disabled={disabled}
      aria-label={`Ouvrir la case ${day}${today ? " (aujourd'hui)" : ""}`}
    >
      {today && <span className="advent-today">Aujourd&apos;hui</span>}
      <span className="advent-big">{day}</span>
      <span className="advent-label">{busy ? "Ouverture…" : "Ouvrir"}</span>
    </button>
  );
}
