"use client";

import Link from "next/link";
import { RarityGlyph } from "@/components/RarityGlyph";
import { useEffect, useMemo, useState } from "react";
import { CardTabs } from "@/components/CardTabs";
import { useCardViewer } from "@/components/CardViewer";
import { TradingCard } from "@/components/TradingCard";
import { RARITIES, withPoolArt, type Card, type Rarity } from "@/lib/cards";
import { FINISH_LABEL, FINISH_ORDER, coins, copies, type Finish } from "@/lib/data";
import { useStore } from "@/lib/store";
import { runCardAction } from "@/lib/cardClient";
import { albumGroup, albumStats } from "@/lib/album";
import { fold } from "@/lib/fold";


type Sort = "rarete" | "doublons" | "nom" | "recent";
const SORTS: { id: Sort; label: string }[] = [
  { id: "rarete", label: "Rareté" },
  { id: "doublons", label: "Doublons d'abord" },
  { id: "recent", label: "Plus récentes" },
  { id: "nom", label: "Nom" },
];

export default function AlbumPage() {
  const [{ collection }, ready] = useStore();
  const [pool, setPool] = useState<Card[] | null>(null);
  const [filter, setFilter] = useState<Rarity | "ancienne" | "tout">("tout");
  const [onlyDups, setOnlyDups] = useState(false);
  const [onlyFavs, setOnlyFavs] = useState(false);
  // cartes transformées : null = pas de filtre, "toutes" = Argent, Or et Diamant, sinon une finition précise
  const [finishFilter, setFinishFilter] = useState<Finish | "toutes" | null>(null);
  // étoile en cours d'envoi (une à la fois) et message d'erreur éventuel
  const [favBusy, setFavBusy] = useState<number | null>(null);
  const [favError, setFavError] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>("rarete");
  const [query, setQuery] = useState("");
  const q = fold(query);
  const viewer = useCardViewer();

  useEffect(() => {
    fetch("/api/cartes")
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((d: { cards: Card[] }) => setPool(d.cards))
      .catch(() => setPool([]));
  }, []);

  const poolById = useMemo(() => (pool ? new Map(pool.map((c) => [c.id, c])) : null), [pool]);
  // les cartes déjà possédées prennent l'image actuelle (jaquette verticale quand elle existe) ; leur rareté est celle
  // obtenue, ou celle du catalogue si le jeu est monté depuis (jamais plus basse), la même que filtres, compteurs et échanges
  const owned = useMemo(
    () =>
      Object.values(collection.cards)
        .filter((o) => copies(o) >= 1)
        .map((o) => ({ ...o, card: withPoolArt(o.card, poolById) })),
    [collection.cards, poolById],
  );
  const vitraux = collection.vitraux.map((v) => ({ ...v, card: withPoolArt(v.card, poolById) }));
  const stats = useMemo(() => albumStats(owned, pool), [owned, pool]);
  const order = RARITIES.map((r) => r.id).reverse(); // les plus rares d'abord
  const byRarityOrder = (a: (typeof owned)[number], b: (typeof owned)[number]) =>
    order.indexOf(a.card.rarity) - order.indexOf(b.card.rarity);
  const dupCount = stats.duplicates;
  const favCount = owned.filter((o) => o.favorite).length;
  const finishCount = (f: Finish) => owned.filter((o) => o.finish === f).length;
  const transformedCount = owned.filter((o) => o.finish).length;
  const favProtected = !collection.favoritesTradable;
  const toggleFavorite = async (id: number, on: boolean) => {
    if (favBusy !== null) return;
    setFavBusy(id);
    setFavError(null);
    const res = await runCardAction({ type: "favorite", id, on }, pool ?? []);
    setFavBusy(null);
    if ("error" in res) setFavError(res.error);
  };
  const shown = owned
    .filter(
      (o) =>
        (filter === "tout" || albumGroup(o.card, poolById) === filter) &&
        (!onlyDups || copies(o) > 1) &&
        (!onlyFavs || o.favorite) &&
        (!finishFilter || (finishFilter === "toutes" ? !!o.finish : o.finish === finishFilter)) &&
        (!q || fold(o.card.name).includes(q)),
    )
    .sort(
      (a, b) =>
        (sort === "doublons"
          ? copies(b) - copies(a)
          : sort === "recent"
            ? b.firstAt.localeCompare(a.firstAt)
            : sort === "nom"
              ? 0
              : byRarityOrder(a, b)) ||
        byRarityOrder(a, b) ||
        a.card.name.localeCompare(b.card.name),
    );

  if (!ready) return <h1>Mon album</h1>;

  return (
    <>
      <h1>Mon album</h1>
      <CardTabs active="album" />
      <p className="muted">
        {pool?.length ? (
          <>
            {stats.inPool} carte{stats.inPool > 1 ? "s" : ""} sur {pool.length}
            {stats.old > 0 ? ` (+ ${stats.old} qui ne sortent plus des boosters)` : ""}
          </>
        ) : (
          <>
            {owned.length} carte{owned.length > 1 ? "s" : ""} différente{owned.length > 1 ? "s" : ""}
          </>
        )}{" "}
        · {collection.packsOpened} booster{collection.packsOpened > 1 ? "s" : ""}{" "}
        ouvert{collection.packsOpened > 1 ? "s" : ""} · <Link href="/cartes">Ouvrir un booster</Link>
      </p>
      <p className="muted">
        <span className="mono">{dupCount}</span> doublon{dupCount > 1 ? "s" : ""} ·{" "}
        <span className="mono">{coins(collection)}</span> pièce{coins(collection) > 1 ? "s" : ""} ·{" "}
        <Link href="/cartes/atelier">Aller à l&apos;atelier</Link>
      </p>

      <p className="muted small fav-help">
        <span className="fav-star-inline" aria-hidden="true">★</span> Touche l&apos;étoile d&apos;une carte pour la mettre en
        favori.{" "}
        {favProtected
          ? "Tes favoris sont protégés dans l'atelier : leurs doublons ne sont jamais recyclés ni utilisés pour monter en rareté. Tu peux les échanger, après confirmation."
          : "Attention : tu as autorisé l'utilisation de tes favoris, leurs doublons peuvent partir comme les autres."}{" "}
        <Link href="/cartes/atelier#favoris">Régler dans l&apos;atelier</Link>
      </p>
      {favError && (
        <p className="notice" role="alert">
          {favError}
        </p>
      )}

      <input
        className="search-input album-search"
        type="search"
        placeholder="Rechercher une carte par nom…"
        aria-label="Rechercher une carte dans mon album"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />

      <div className="sorts">
        <button type="button" className={filter === "tout" ? "chip active" : "chip"} onClick={() => setFilter("tout")}>
          Toutes
        </button>
        {[...RARITIES].reverse().map((r) => {
          const n = stats.rarity(r.id);
          return (
            <button
              key={r.id}
              type="button"
              className={filter === r.id ? "chip active" : "chip"}
              onClick={() => setFilter(r.id)}
              style={{ "--rarity": r.color } as React.CSSProperties}
            >
              <RarityGlyph rarity={r.id} />
              {r.label} {n.owned}
              {pool?.length ? `/${n.total}` : ""}
            </button>
          );
        })}
        {stats.old > 0 && (
          <button
            type="button"
            className={filter === "ancienne" ? "chip active" : "chip"}
            onClick={() => setFilter("ancienne")}
            title="Ces jeux ne font plus partie des 1000 jeux les plus populaires : tu gardes tes cartes, mais on ne peut plus les gagner en booster."
          >
            Retirées des boosters {stats.old}
          </button>
        )}
        <button
          type="button"
          className={onlyDups ? "chip active" : "chip"}
          onClick={() => setOnlyDups(!onlyDups)}
          aria-pressed={onlyDups}
        >
          Doublons seulement
        </button>
        <button
          type="button"
          className={onlyFavs ? "chip active" : "chip"}
          onClick={() => setOnlyFavs(!onlyFavs)}
          aria-pressed={onlyFavs}
        >
          ★ Favoris {favCount}
        </button>
        <button
          type="button"
          className={finishFilter ? "chip active" : "chip"}
          onClick={() => setFinishFilter(finishFilter ? null : "toutes")}
          aria-pressed={!!finishFilter}
          title="Tes cartes passées en Argent, Or ou Diamant à l'atelier"
        >
          ✦ Transformées {transformedCount}
        </button>
        <label className="sort-select">
          <span className="muted">Trier par</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {finishFilter && (
        <div className="sorts finish-filters" role="group" aria-label="Finition">
          <button
            type="button"
            className={finishFilter === "toutes" ? "chip active" : "chip"}
            onClick={() => setFinishFilter("toutes")}
          >
            Toutes les finitions {transformedCount}
          </button>
          {FINISH_ORDER.map((f) => (
            <button
              key={f}
              type="button"
              className={finishFilter === f ? `chip active finish-chip-${f}` : `chip finish-chip-${f}`}
              onClick={() => setFinishFilter(f)}
            >
              {FINISH_LABEL[f]} {finishCount(f)}
            </button>
          ))}
        </div>
      )}

      {collection.vitraux.length > 0 && filter === "tout" && !onlyDups && !onlyFavs && !finishFilter && !q && (
        <>
          <h2>Vitraux numérotés</h2>
          <div className="card-grid">
            {vitraux.map((v) => (
              <TradingCard
                key={v.number}
                card={v.card}
                vitrail={v.number}
                onOpen={() => viewer.open({ card: v.card, vitrail: v.number })}
              />
            ))}
          </div>
          <h2>Cartes</h2>
        </>
      )}

      {shown.length === 0 ? (
        <p className="muted">
          {owned.length === 0
            ? "Ton album est vide pour l'instant. "
            : q
              ? `Aucune carte ne correspond à « ${query.trim()} » avec ces filtres.`
              : finishFilter
                ? finishFilter === "toutes"
                  ? "Aucune carte transformée ici pour l'instant : passe une carte en Argent dans l'atelier (5 exemplaires). "
                  : `Aucune carte ${FINISH_LABEL[finishFilter]} ici pour l'instant. `
              : onlyFavs
                ? "Aucun favori ici pour l'instant : touche l'étoile ☆ d'une carte pour l'ajouter. "
                : onlyDups
                ? "Aucun doublon ici pour l'instant. "
                : filter === "ancienne"
                  ? "Aucune ancienne carte. "
                  : "Aucune carte de cette rareté pour l'instant. "}
          {finishFilter && !q ? (
            <Link href="/cartes/atelier">Aller à l&apos;atelier</Link>
          ) : (
            !q &&
            !onlyFavs && (
              <>
                <Link href="/cartes">Ouvre un booster</Link> !
              </>
            )
          )}
        </p>
      ) : (
        <div className="card-grid">
          {shown.map((o) => (
            <div key={o.card.id} className={o.favorite ? "album-card is-fav" : "album-card"}>
              <TradingCard
                card={o.card}
                count={copies(o)}
                finish={o.finish}
                onOpen={() => viewer.open({ card: o.card, count: copies(o), finish: o.finish })}
              />
              <button
                type="button"
                className="fav-star"
                aria-pressed={!!o.favorite}
                aria-label={o.favorite ? `Retirer ${o.card.name} de mes favoris` : `Mettre ${o.card.name} en favori`}
                title={
                  o.favorite
                    ? favProtected
                      ? "Favori protégé : ses doublons restent dans ton album. Touche pour retirer l'étoile."
                      : "Favori (protection désactivée dans l'atelier). Touche pour retirer l'étoile."
                    : "Mettre en favori : ses doublons seront protégés"
                }
                disabled={favBusy !== null}
                onClick={() => toggleFavorite(o.card.id, !o.favorite)}
              >
                {o.favorite ? "★" : "☆"}
              </button>
            </div>
          ))}
        </div>
      )}
      {viewer.element}
    </>
  );
}
