"use client";

import { useEffect, useState } from "react";
import { BOOSTER_PRICE, affordableBoosters } from "@/lib/workshop";

const n = (x: number) => x.toLocaleString("fr-FR");
const plural = (k: number) => `${k} booster${k > 1 ? "s" : ""}`;

/**
 * Choisir combien de boosters acheter d'un coup (− / + ou « Le maximum »).
 * Ce n'est qu'une demande : le serveur revérifie la quantité et le solde.
 */
export function BuyBoosters({
  wallet,
  disabled,
  onBuy,
  primary,
}: {
  wallet: number;
  disabled?: boolean;
  onBuy: (count: number) => void;
  /** bouton plein (atelier) plutôt que discret (page Boosters) */
  primary?: boolean;
}) {
  const max = affordableBoosters(wallet);
  const [count, setCount] = useState(1);
  // après un achat, le solde baisse : la quantité choisie ne dépasse jamais ce qu'on peut payer
  useEffect(() => {
    setCount((c) => Math.max(1, Math.min(c, max)));
  }, [max]);

  const off = disabled || max < 1;
  return (
    <div className="buy-boosters">
      <div className="qty" role="group" aria-label="Nombre de boosters à acheter">
        <button type="button" className="button ghost" disabled={off || count <= 1} onClick={() => setCount(count - 1)} aria-label="Un de moins">
          −
        </button>
        <span className="mono qty-value" aria-live="polite">{count}</span>
        <button type="button" className="button ghost" disabled={off || count >= max} onClick={() => setCount(count + 1)} aria-label="Un de plus">
          +
        </button>
      </div>
      <button type="button" className={primary ? "button" : "button ghost"} disabled={off} onClick={() => onBuy(count)}>
        Acheter {plural(count)} · <span className="mono">{n(count * BOOSTER_PRICE)}</span> pièces
      </button>
      {max > 1 && count !== max && (
        <button type="button" className="button ghost" disabled={off} onClick={() => setCount(max)}>
          Le maximum ({max})
        </button>
      )}
    </div>
  );
}
