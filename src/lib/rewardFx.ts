"use client";

/**
 * Petites animations et sons quand on gagne des pièces ou des boosters (quêtes, calendrier, atelier, codes promo…).
 * C'est purement visuel : les récompenses elles-mêmes sont données (et vérifiées) ailleurs, souvent par le serveur.
 */
import { availablePacks } from "./cards";
import { coins, type Collection } from "./data";
import { withLegacyBonus } from "./quests";
import { useSyncExternalStore } from "react";

export type Gain = {
  /** pièces gagnées (0 si aucune) */
  coins: number;
  /** boosters gagnés (0 si aucun) */
  packs: number;
  /** total de pièces après le gain, pour faire défiler le compteur */
  coinsTotal: number;
};

const EVENT = "raidly:gain";

/** Ce qu'on a gagné entre deux états de la collection (rien si on a seulement dépensé). */
export function gainBetween(before: Collection, after: Collection, ratingsCount = 0, now = Date.now()): Gain | null {
  const coinGain = Math.max(0, coins(after) - coins(before));
  const packsOf = (c: Collection) => availablePacks(withLegacyBonus(c, ratingsCount), now).total;
  const packGain = Math.max(0, packsOf(after) - packsOf(before));
  if (coinGain === 0 && packGain === 0) return null;
  return { coins: coinGain, packs: packGain, coinsTotal: coins(after) };
}

/** Lance l'animation (et le son) d'un gain. */
export function celebrate(gain: Gain | null) {
  if (!gain || typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<Gain>(EVENT, { detail: gain }));
}

export function onGain(listener: (g: Gain) => void) {
  const handler = (e: Event) => listener((e as CustomEvent<Gain>).detail);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}

// ---------- Son coupé / activé (gardé dans ce navigateur) ----------

const SOUND_KEY = "raidly-sound";
const SOUND_EVENT = "raidly:sound";

export function soundOn() {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundOn(on: boolean) {
  try {
    localStorage.setItem(SOUND_KEY, on ? "on" : "off");
  } catch {
    /* navigation privée : tant pis, le choix ne sera pas gardé */
  }
  window.dispatchEvent(new Event(SOUND_EVENT));
}

export function useSoundOn() {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener(SOUND_EVENT, cb);
      window.addEventListener("storage", cb);
      return () => {
        window.removeEventListener(SOUND_EVENT, cb);
        window.removeEventListener("storage", cb);
      };
    },
    soundOn,
    () => true,
  );
}

export function reducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

// ---------- Sons fabriqués dans le navigateur (aucun fichier, aucun droit d'auteur) ----------

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (!soundOn()) return null;
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx ??= new AC();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(ac: AudioContext, freq: number, start: number, length: number, volume: number, type: OscillatorType = "sine", endFreq?: number) {
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, start + length);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(ac.destination);
  osc.start(start);
  osc.stop(start + length + 0.02);
}

/** « Cling » d'une pièce qui tombe sur la pile (légèrement différent à chaque fois). */
export function playCoin(step = 0) {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  const base = 1760 * Math.pow(2, ((step % 5) * 2) / 12) * (0.98 + Math.random() * 0.04);
  tone(ac, base, t, 0.16, 0.09, "triangle");
  tone(ac, base * 1.5, t + 0.012, 0.22, 0.05, "sine");
}

/** Petit « ta-da » à la fin d'un gain. */
export function playFanfare() {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  [1047, 1319, 1568, 2093].forEach((f, i) => tone(ac, f, t + i * 0.07, 0.28, 0.06, "triangle"));
}

/** « Fiou » d'un booster qui tombe, puis le « poc » quand il arrive. */
export function playWhoosh() {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  const length = 0.4;
  const buffer = ac.createBuffer(1, Math.floor(ac.sampleRate * length), ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = "bandpass";
  filter.Q.value = 1.2;
  filter.frequency.setValueAtTime(2400, t);
  filter.frequency.exponentialRampToValueAtTime(380, t + length);
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.12, t + 0.12);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  src.connect(filter).connect(gain).connect(ac.destination);
  src.start(t);
}

export function playThud() {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  tone(ac, 180, t, 0.2, 0.22, "sine", 55);
}

/**
 * « Shiiing » quand une carte passe en Argent, Or ou Diamant : un arpège qui monte, plus haut et plus long
 * pour les finitions rares, avec un scintillement par-dessus.
 */
export function playUpgrade(finish?: "argent" | "or" | "diamant") {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  const notes =
    finish === "diamant"
      ? [784, 988, 1175, 1568, 1976, 2349, 3136]
      : finish === "or"
        ? [659, 831, 988, 1319, 1661, 1976]
        : [523, 659, 784, 1047, 1319];
  notes.forEach((f, i) => tone(ac, f, t + i * 0.06, 0.5, 0.055, "triangle"));
  const end = t + notes.length * 0.06;
  for (let i = 0; i < 6; i++) tone(ac, 2600 + Math.random() * 1800, end + i * 0.05, 0.18, 0.025, "sine");
}
