"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CardTabs } from "@/components/CardTabs";
import { useCardViewer } from "@/components/CardViewer";
import { Icon } from "@/components/Icon";
import { RarityGlyph } from "@/components/RarityGlyph";
import { ADVENT_DAYS, ADVENT_PRIZES, adventClock, nextDayIn, openedLabel, openedThisYear, wonCards, type AdventOpened } from "@/lib/advent";
import { rarityInfo, type Card } from "@/lib/cards";
import { runCardAction } from "@/lib/cardClient";
import { cloudEnabled, useCloud } from "@/lib/cloud";
import { coins } from "@/lib/data";
import { useStore } from "@/lib/store";

/** Les cases sont mélangées, comme sur un vrai calendrier de l'Avent (toujours le même ordre). */
const ORDER = [7, 15, 2, 21, 11, 18, 4, 23, 9, 13, 1, 20, 16, 6, 24, 10, 3, 14, 19, 8, 12, 22, 5, 17];

/** « Nouvelle ! » ou « Doublon » pour une carte gagnée (rien pour les cases ouvertes avant que ce soit enregistré) */
const badgeOf = (isNew?: boolean) => (isNew === undefined ? undefined : isNew ? "new" : "dup");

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

  /** montre une carte gagnée en grand (« 2 sur 3 » quand la case en a donné plusieurs) */
  const view = (day: number, i: number, total: number, card: Card, isNew?: boolean, reveal = false) =>
    viewer.open({ card, reveal, badge: badgeOf(isNew), title: `Case du ${day} décembre${total > 1 ? ` · carte ${i + 1} sur ${total}` : ""}` });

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
    setMsg({ text: `Case du ${day} décembre : ${openedLabel(got)} !` });
    const won = wonCards(got);
    if (won.length) view(day, 0, won.length, won[0].card, won[0].isNew, true);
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
              onView={(i) => {
                const won = wonCards(byDay.get(day) ?? {});
                if (won[i]) view(day, i, won.length, won[i].card, won[i].isNew);
              }}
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
  onView: (index: number) => void;
}) {
  const { day, opened, unlocked, today, pop, busy, disabled, onOpen, onView } = props;

  const bonus = ADVENT_PRIZES[day - 1].bonus;
  const bonusTag = bonus ? <span className={`advent-bonus x${bonus}`}>x{bonus}</span> : null;

  if (opened) {
    const won = wonCards(opened);
    const kindLabel = (isNew?: boolean) => (isNew === undefined ? "" : isNew ? ", nouvelle" : ", doublon");
    return (
      <div className={`advent-box opened${pop ? " pop" : ""}`}>
        <span className="advent-day mono">{day}</span>
        {bonusTag}
        {won.length ? (
          <span className={`advent-cards n${won.length}`}>
            {won.map((w, i) => {
              const art = w.card.cover ?? w.card.image;
              const badge = badgeOf(w.isNew);
              return (
                <button
                  key={`${w.card.id}-${i}`}
                  type="button"
                  className="advent-card"
                  style={{ "--rar": rarityInfo(w.card.rarity).color } as React.CSSProperties}
                  onClick={() => onView(i)}
                  aria-label={`Case ${day} : ${w.card.name}${kindLabel(w.isNew)}. Voir la carte en grand`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {art ? <img src={art} alt="" loading="lazy" /> : <Icon name="cards" size={won.length > 1 ? 18 : 28} />}
                  <span className="advent-rarity">
                    <RarityGlyph rarity={w.card.rarity} size={won.length > 1 ? 9 : 12} />
                  </span>
                  {badge && <span className={`advent-kind ${badge}`}>{won.length > 1 ? (w.isNew ? "N" : "D") : w.isNew ? "Nouvelle" : "Doublon"}</span>}
                </button>
              );
            })}
          </span>
        ) : (
          <span className="advent-coins">
            <span className="coin" aria-hidden="true" />
          </span>
        )}
        <span className="advent-label">
          {won.length === 1 ? won[0].card.name : won.length > 1 ? `${won.length} cartes` : `${opened.coins} pièces`}
        </span>
        {won.length && opened.coins ? <span className="advent-extra mono">+{opened.coins} pièces</span> : null}
      </div>
    );
  }

  if (!unlocked) {
    return (
      <div className="advent-box locked" aria-label={`Case ${day}, s'ouvre le ${day} décembre${bonus ? `, lot multiplié par ${bonus}` : ""}`}>
        <span className="advent-day mono">{day}</span>
        {bonusTag}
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
      aria-label={`Ouvrir la case ${day}${today ? " (aujourd'hui)" : ""}${bonus ? `, lot multiplié par ${bonus}` : ""}`}
    >
      {bonusTag}
      {today && <span className="advent-today">Aujourd&apos;hui</span>}
      <span className="advent-big">{day}</span>
      <span className="advent-label">{busy ? "Ouverture…" : "Ouvrir"}</span>
    </button>
  );
}
