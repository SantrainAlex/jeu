"use client";

import { useEffect, useState } from "react";
import { affordableCrafts } from "@/lib/workshop";

const n = (x: number) => x.toLocaleString("fr-FR");

/**
 * « Fabriquer » une carte : un seul exemplaire ou plusieurs d'un coup (− / + ou « Max »), comme pour les boosters.
 * Ce n'est qu'une demande : le serveur revérifie la quantité et le solde.
 */
export function CraftButton({
  name,
  price,
  wallet,
  disabled,
  onCraft,
}: {
  name: string;
  price: number;
  wallet: number;
  disabled?: boolean;
  onCraft: (count: number) => void;
}) {
  const max = affordableCrafts(wallet, price);
  const [count, setCount] = useState(1);
  // après un achat, le solde baisse : la quantité choisie ne dépasse jamais ce qu'on peut payer
  useEffect(() => {
    setCount((c) => Math.max(1, Math.min(c, max)));
  }, [max]);

  const off = disabled || max < 1;
  return (
    <div className="craft-buy buy-boosters">
      {max > 1 && (
        <div className="qty" role="group" aria-label={`Nombre d'exemplaires de ${name} à fabriquer`}>
          <button type="button" className="button ghost" disabled={off || count <= 1} onClick={() => setCount(count - 1)} aria-label="Un de moins">
            −
          </button>
          <span className="mono qty-value" aria-live="polite">{count}</span>
          <button type="button" className="button ghost" disabled={off || count >= max} onClick={() => setCount(count + 1)} aria-label="Un de plus">
            +
          </button>
          {count !== max && (
            <button type="button" className="button ghost" disabled={off} onClick={() => setCount(max)} title={`Le maximum (${max})`}>
              Max
            </button>
          )}
        </div>
      )}
      <button type="button" className="button ghost" disabled={off} onClick={() => onCraft(count)}>
        Fabriquer{count > 1 ? ` ${count}` : ""} · <span className="mono">{n(count * price)}</span>
      </button>
    </div>
  );
}
