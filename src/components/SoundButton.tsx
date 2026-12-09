"use client";

import { Icon } from "./Icon";
import { setSoundOn, useSoundOn } from "@/lib/rewardFx";

/** Bouton de l'en-tête, à côté de la recherche : coupe ou remet les sons des récompenses. */
export function SoundButton() {
  const on = useSoundOn();
  return (
    <button
      type="button"
      className={on ? "sound-button" : "sound-button off"}
      onClick={() => setSoundOn(!on)}
      aria-pressed={!on}
      aria-label={on ? "Couper le son" : "Remettre le son"}
      title={on ? "Couper le son" : "Remettre le son"}
    >
      <Icon name={on ? "sound" : "sound-off"} size={20} />
    </button>
  );
}
