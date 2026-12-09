"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import { Logo } from "./Logo";
import {
  onGain,
  playCoin,
  playFanfare,
  playThud,
  playWhoosh,
  reducedMotion,
  setSoundOn,
  useSoundOn,
  type Gain,
} from "@/lib/rewardFx";

const MAX_FLYING_COINS = 12;
const MAX_FALLING_PACKS = 3;
const HOLD_MS = 1100;

type Show = Gain & { key: number };

const plural = (n: number, word: string) => `${n.toLocaleString("fr-FR")} ${word}${n > 1 ? "s" : ""}`;

/**
 * Animation des gains, affichée par-dessus toutes les pages : des pièces s'envolent de là où on a cliqué
 * et s'empilent sur le compteur (avec un « cling »), un booster tombe du haut de l'écran dans la réserve.
 */
export function RewardFx() {
  const [queue, setQueue] = useState<Show[]>([]);
  const show = queue[0] ?? null;
  const [shownCoins, setShownCoins] = useState(0);
  const [pile, setPile] = useState(0);
  const [landed, setLanded] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [done, setDone] = useState(false);
  const sound = useSoundOn();

  const hud = useRef<HTMLDivElement>(null);
  const pileRef = useRef<HTMLSpanElement>(null);
  const slotRef = useRef<HTMLSpanElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const lastPointer = useRef<{ x: number; y: number; at: number } | null>(null);

  // on retient le dernier clic : c'est de là que partent les pièces
  useEffect(() => {
    const remember = (e: PointerEvent) => (lastPointer.current = { x: e.clientX, y: e.clientY, at: Date.now() });
    window.addEventListener("pointerdown", remember, true);
    const off = onGain((g) => setQueue((q) => [...q, { ...g, key: Date.now() + Math.random() }]));
    return () => {
      window.removeEventListener("pointerdown", remember, true);
      off();
    };
  }, []);

  // lance l'animation du gain en tête de file
  useLayoutEffect(() => {
    if (!show) return;
    setShownCoins(show.coinsTotal - show.coins);
    setPile(0);
    setLanded(0);
    setLeaving(false);
    setDone(false);
    setHovered(false);

    const timers: number[] = [];
    const later = (fn: () => void, ms: number) => timers.push(window.setTimeout(fn, ms));
    const anims: Animation[] = [];
    const still = reducedMotion();
    const nCoins = show.coins > 0 ? Math.min(MAX_FLYING_COINS, Math.max(4, Math.round(show.coins / 15))) : 0;
    const nPacks = Math.min(MAX_FALLING_PACKS, show.packs);

    if (still) {
      // pas de mouvement : on affiche directement le résultat, avec un seul son
      setShownCoins(show.coinsTotal);
      setPile(nCoins);
      setLanded(show.packs);
      if (show.coins) playCoin();
      later(playFanfare, 120);
      later(() => setDone(true), 400);
      return () => timers.forEach(clearTimeout);
    }

    const box = layer.current;
    const recent = lastPointer.current && Date.now() - lastPointer.current.at < 15000 ? lastPointer.current : null;
    const from = recent ?? { x: window.innerWidth / 2, y: window.innerHeight * 0.6 };
    let packsTime = 0;

    // les boosters tombent du haut de l'écran dans la réserve
    const slot = slotRef.current?.getBoundingClientRect();
    if (slot && box) {
      for (let i = 0; i < nPacks; i++) {
        const el = document.createElement("div");
        el.className = "fx-pack";
        el.innerHTML = '<span class="fx-pack-top"></span><span class="fx-pack-label">Booster</span>';
        box.appendChild(el);
        const w = 44;
        const h = 65;
        const tx = slot.left + slot.width / 2 - w / 2;
        const ty = slot.top + slot.height / 2 - h / 2;
        const delay = 150 + i * 260;
        const tilt = (i % 2 ? 1 : -1) * (8 + i * 4);
        later(playWhoosh, delay);
        const a = el.animate(
          [
            { transform: `translate(${tx}px, ${-h - 40}px) rotate(${tilt}deg) scale(1.9)`, opacity: 1 },
            { transform: `translate(${tx}px, ${ty + 14}px) rotate(${-tilt / 3}deg) scale(1.05)`, offset: 0.62 },
            { transform: `translate(${tx}px, ${ty - 10}px) rotate(${tilt / 6}deg) scale(1)`, offset: 0.8 },
            { transform: `translate(${tx}px, ${ty}px) rotate(0deg) scale(0.92)`, opacity: 1, offset: 0.94 },
            { transform: `translate(${tx}px, ${ty}px) rotate(0deg) scale(0.6)`, opacity: 0 },
          ],
          { duration: 820, delay, easing: "cubic-bezier(.3,.1,.4,1)", fill: "both" },
        );
        anims.push(a);
        a.onfinish = () => el.remove();
        later(() => {
          playThud();
          setLanded((n) => n + (i === nPacks - 1 ? show.packs - (nPacks - 1) : 1));
        }, delay + 820 * 0.62);
        packsTime = delay + 820;
      }
    }

    // les pièces s'envolent du clic et tombent une à une sur la pile
    const target = pileRef.current?.getBoundingClientRect();
    const coinsStart = nPacks ? 250 : 120;
    let coinsTime = 0;
    if (target && box && nCoins) {
      const start = show.coinsTotal - show.coins;
      for (let i = 0; i < nCoins; i++) {
        const el = document.createElement("span");
        el.className = "coin fx-coin";
        box.appendChild(el);
        const sx = from.x - 11 + (Math.random() - 0.5) * 50;
        const sy = from.y - 11 + (Math.random() - 0.5) * 30;
        const tx = target.left + target.width / 2 - 11;
        const ty = target.top + 2;
        const mx = (sx + tx) / 2 + (Math.random() - 0.5) * 120;
        const my = Math.max(12, Math.min(sy, ty) - 70 - Math.random() * 70);
        const delay = coinsStart + i * 75;
        const duration = 620 + Math.random() * 120;
        const a = el.animate(
          [
            { transform: `translate(${sx}px, ${sy}px) scale(0.4) rotateY(0deg)`, opacity: 0 },
            { transform: `translate(${sx}px, ${sy - 20}px) scale(1.15) rotateY(180deg)`, opacity: 1, offset: 0.15 },
            { transform: `translate(${mx}px, ${my}px) scale(1.25) rotateY(540deg)`, offset: 0.55 },
            { transform: `translate(${tx}px, ${ty}px) scale(0.9) rotateY(900deg)`, opacity: 1 },
          ],
          { duration, delay, easing: "cubic-bezier(.45,.05,.55,.95)", fill: "both" },
        );
        anims.push(a);
        a.onfinish = () => el.remove();
        later(() => {
          playCoin(i);
          setPile(i + 1);
          setShownCoins(start + Math.round((show.coins * (i + 1)) / nCoins));
        }, delay + duration);
        coinsTime = Math.max(coinsTime, delay + duration);
      }
    } else if (show.coins) {
      setShownCoins(show.coinsTotal);
    }

    const end = Math.max(coinsTime, packsTime, 300);
    later(playFanfare, end + 60);
    later(() => setDone(true), end + 100);
    return () => {
      timers.forEach(clearTimeout);
      anims.forEach((a) => a.cancel());
      box?.replaceChildren();
    };
  }, [show]);

  const next = useCallback(() => setQueue((q) => q.slice(1)), []);

  // une fois fini, on laisse le résultat un instant (plus longtemps si la souris est dessus), puis ça s'efface
  useEffect(() => {
    if (!done || hovered) return;
    const t1 = window.setTimeout(() => setLeaving(true), queue.length > 1 ? 300 : HOLD_MS);
    return () => clearTimeout(t1);
  }, [done, hovered, queue.length]);

  if (!show) return <div ref={layer} className="fx-layer" aria-hidden="true" />;

  const sr = [show.coins ? plural(show.coins, "pièce") : "", show.packs ? plural(show.packs, "booster") : ""]
    .filter(Boolean)
    .join(" et ");

  return (
    <>
      <div
        key={show.key}
        ref={hud}
        className={`fx-hud${leaving ? " leaving" : ""}`}
        role="status"
        onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onAnimationEnd={(e) => {
          if (leaving && e.target === hud.current) next();
        }}
      >
        <span className="sr-only">Tu gagnes {sr} !</span>
        {show.coins > 0 && (
          <span className="fx-part" aria-hidden="true">
            <span ref={pileRef} className="fx-pile">
              {Array.from({ length: 2 + Math.min(pile, 7) }, (_, i) => (
                <span key={i} className={i >= 2 ? "fx-pile-coin new" : "fx-pile-coin"} style={{ bottom: i * 4 }} />
              ))}
            </span>
            <span className="fx-numbers">
              <span className="fx-gain mono">+{show.coins.toLocaleString("fr-FR")}</span>
              <span key={shownCoins} className="fx-total mono">{shownCoins.toLocaleString("fr-FR")} pièces</span>
            </span>
          </span>
        )}
        {show.packs > 0 && (
          <span className="fx-part" aria-hidden="true">
            <span ref={slotRef} className={`fx-slot${landed ? " filled" : ""}`} key={`slot-${landed}`}>
              {landed > 0 ? <Logo size={18} wordmark={false} /> : null}
            </span>
            <span className="fx-numbers">
              <span className="fx-gain mono">+{landed || 0}</span>
              <span className="fx-total">booster{show.packs > 1 ? "s" : ""}</span>
            </span>
          </span>
        )}
        <button
          type="button"
          className="fx-sound"
          onClick={() => setSoundOn(!sound)}
          aria-label={sound ? "Couper le son des récompenses" : "Remettre le son des récompenses"}
          title={sound ? "Couper le son" : "Remettre le son"}
        >
          <Icon name={sound ? "sound" : "sound-off"} size={18} />
        </button>
      </div>
      <div ref={layer} className="fx-layer" aria-hidden="true" />
    </>
  );
}
