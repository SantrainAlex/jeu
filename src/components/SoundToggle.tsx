"use client";

import { setSoundOn, useSoundOn } from "@/lib/rewardFx";

/** Case à cocher pour couper ou remettre les sons quand on gagne des pièces ou des boosters. */
export function SoundToggle() {
  const on = useSoundOn();
  return (
    <label className="sound-toggle">
      <input type="checkbox" checked={on} onChange={(e) => setSoundOn(e.target.checked)} />
      Sons des récompenses (pièces, boosters)
    </label>
  );
}
