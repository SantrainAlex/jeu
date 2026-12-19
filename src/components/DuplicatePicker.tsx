"use client";

import { useState } from "react";
import { RarityGlyph } from "@/components/RarityGlyph";
import { RARITIES, type Rarity } from "@/lib/cards";
import { copies, type OwnedCard } from "@/lib/data";
import { fold } from "@/lib/fold";
import { duplicates, heldOf, nextFinish, type Held, type Pick } from "@/lib/workshop";

/** Doublons choisis : id de la carte → nombre d'exemplaires à donner. */
export type Picks = Record<number, number>;

export const pickList = (p: Picks): Pick[] =>
  Object.entries(p)
    .filter(([, n]) => n > 0)
    .map(([id, n]) => ({ id: Number(id), n }));

export const pickTotal = (p: Picks) => Object.values(p).reduce((s, n) => s + n, 0);

const RANK = Object.fromEntries(RARITIES.map((r, i) => [r.id, i])) as Record<Rarity, number>;

/**
 * Liste des cartes qui ont des doublons, avec un compteur − / + pour choisir combien d'exemplaires on donne.
 * Le dernier exemplaire n'est jamais proposé. `limit` bloque le total (ex. 5 pour monter en rareté).
 * Un champ de recherche filtre par nom. Si le parent fournit `query` / `onQueryChange`, c'est lui qui affiche le champ.
 * Avec `held`, les exemplaires en attente d'échange ne sont pas proposés.
 */
export function DuplicatePicker({
  owned,
  picks,
  onChange,
  rarity,
  limit,
  query: controlledQuery,
  onQueryChange,
  favOnly: controlledFav,
  onFavOnlyChange,
  held,
}: {
  owned: OwnedCard[];
  picks: Picks;
  onChange: (p: Picks) => void;
  rarity?: Rarity | null;
  limit?: number;
  query?: string;
  onQueryChange?: (q: string) => void;
  /** filtre « ★ Mes favoris » piloté par le parent (ex. pour que « Tout choisir » le respecte) */
  favOnly?: boolean;
  onFavOnlyChange?: (on: boolean) => void;
  /** cartes en attente d'échange à garder (numéro de carte → exemplaires) */
  held?: Held;
}) {
  const [localQuery, setLocalQuery] = useState("");
  const [localFav, setLocalFav] = useState(false);
  const onlyFavs = controlledFav ?? localFav;
  const setOnlyFavs = onFavOnlyChange ?? setLocalFav;
  const query = controlledQuery ?? localQuery;
  const q = fold(query);
  const free = (o: OwnedCard) => Math.max(0, duplicates(o) - heldOf(o, held));
  const withDups = owned.filter((o) => free(o) > 0 && (!rarity || o.card.rarity === rarity));
  const favCount = withDups.filter((o) => o.favorite).length;
  const favOn = onlyFavs && favCount > 0;
  const items = withDups
    .filter((o) => (!q || fold(o.card.name).includes(q)) && (!favOn || o.favorite))
    .sort(
      (a, b) =>
        RANK[b.card.rarity] - RANK[a.card.rarity] || free(b) - free(a) || a.card.name.localeCompare(b.card.name),
    );
  const total = pickTotal(picks);
  const set = (id: number, n: number) => onChange({ ...picks, [id]: n });

  if (!withDups.length) return <p className="muted">Aucun doublon ici.</p>;

  return (
    <>
      {!onQueryChange && <DuplicateSearch query={query} onChange={setLocalQuery} />}
      {favCount > 0 && (
        <div className="sorts">
          <button
            type="button"
            className={favOn ? "chip active" : "chip"}
            aria-pressed={favOn}
            onClick={() => setOnlyFavs(!onlyFavs)}
          >
            ★ Mes favoris <span className="chip-count">{favCount}</span>
          </button>
        </div>
      )}
      {!items.length ? (
        <p className="muted">
          {query.trim() ? `Aucun doublon ne correspond à « ${query.trim()} ».` : "Aucun doublon favori ici."}
        </p>
      ) : (
        <ul className="trade-pick-list dup-pick-list">
          {items.map((o) => {
            const max = free(o);
            const inTrade = Math.min(duplicates(o), heldOf(o, held));
            const n = picks[o.card.id] ?? 0;
            const roomLeft = limit === undefined ? Infinity : limit - total;
            const f = nextFinish(o);
            const left = copies(o) - n;
            return (
              <li key={o.card.id} className={n > 0 ? "picked" : undefined}>
                <RarityGlyph rarity={o.card.rarity} />
                <span className="craft-name">
                  {o.favorite && (
                    <span className="fav-star-inline" title="Carte favorite" aria-label="Carte favorite">
                      ★{" "}
                    </span>
                  )}
                  {o.card.name}
                  <span className="muted small dup-pick-info">
                    {copies(o)} ex. en main
                    {inTrade > 0 ? ` · ${inTrade} en échange` : ""}
                    {f && left < f.need && copies(o) >= f.need ? ` · attention, plus assez pour ${f.label}` : ""}
                  </span>
                </span>
                <span className="stepper">
                  <button
                    type="button"
                    className="button ghost"
                    aria-label={`Donner un exemplaire de moins de ${o.card.name}`}
                    disabled={n === 0}
                    onClick={() => set(o.card.id, n - 1)}
                  >
                    −
                  </button>
                  <span className="mono" aria-label={`${n} sur ${max}`}>
                    {n}/{max}
                  </span>
                  <button
                    type="button"
                    className="button ghost"
                    aria-label={`Donner un exemplaire de plus de ${o.card.name}`}
                    disabled={n >= max || roomLeft <= 0}
                    onClick={() => set(o.card.id, n + 1)}
                  >
                    +
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/** Champ « Rechercher un jeu » au-dessus de la liste des doublons (accents et majuscules ignorés). */
export function DuplicateSearch({ query, onChange }: { query: string; onChange: (q: string) => void }) {
  return (
    <input
      className="search-input dup-search"
      type="search"
      placeholder="Rechercher un jeu par nom…"
      aria-label="Rechercher un jeu parmi mes doublons"
      value={query}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
