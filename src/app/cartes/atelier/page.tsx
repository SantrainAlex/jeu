"use client";

import Link from "next/link";
import { RarityGlyph } from "@/components/RarityGlyph";
import { useEffect, useMemo, useState } from "react";
import { CardTabs } from "@/components/CardTabs";
import { useCardViewer } from "@/components/CardViewer";
import { BuyBoosters } from "@/components/BuyBoosters";
import { CraftButton } from "@/components/CraftButton";
import { fold } from "@/lib/fold";
import { DuplicatePicker, DuplicateSearch, pickList, pickTotal, type Picks } from "@/components/DuplicatePicker";
import { TradingCard } from "@/components/TradingCard";
import { RARITIES, bestRarity, rarityInfo, withPoolArt, type Card, type Rarity } from "@/lib/cards";
import { coins, copies } from "@/lib/data";
import { runCardAction } from "@/lib/cardClient";
import type { CardAction, CardActionResult } from "@/lib/cardRules";
import { cloudEnabled, tradesRequest, useCloud } from "@/lib/cloud";
import { useStore } from "@/lib/store";
import {
  BOOSTER_PRICE,
  affordableBoosters,
  CRAFT_PRICE,
  craftPrice,
  FINISHES,
  SILVER_FOR_GOLD,
  RECYCLE_VALUE,
  TRADE_UP_COUNT,
  duplicates,
  heldDuplicates,
  heldOf,
  isProtected,
  type Held,
  nextFinish,
  protectedDuplicates,
  nextRarity,
  recyclePreview,
  tradeUpAvailable,
} from "@/lib/workshop";

type CraftFilter = "new" | "owned" | "all";
const CRAFT_FILTERS: { id: CraftFilter; label: string }[] = [
  { id: "new", label: "Nouvelles" },
  { id: "owned", label: "Déjà possédées" },
  { id: "all", label: "Toutes" },
];

const KEEP_OPTIONS = [
  { keep: 1, label: "1 exemplaire", hint: "Tous les doublons sont recyclés." },
  { keep: 2, label: "2 exemplaires", hint: "Un doublon de chaque carte est mis de côté." },
  { keep: 5, label: "5 (Argent)", hint: "Garde de quoi passer chaque carte en Argent." },
];

const n = (x: number) => x.toLocaleString("fr-FR");
const plural = (x: number, word: string) => `${n(x)} ${word}${x > 1 ? "s" : ""}`;

export default function WorkshopPage() {
  const [{ collection }, ready] = useStore();
  const [pool, setPool] = useState<Card[] | null>(null);
  const [keep, setKeep] = useState(1);
  // « Tout d'un coup » : raretés décochées, dont les doublons restent dans l'album
  const [skipped, setSkipped] = useState<Rarity[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [gift, setGift] = useState<Card | null>(null);
  const [query, setQuery] = useState("");
  const [craftRarity, setCraftRarity] = useState<Rarity | null>(null);
  const [craftOwned, setCraftOwned] = useState<CraftFilter>("new");
  const [craftFav, setCraftFav] = useState(false);
  // « Je choisis » : le joueur décide lui-même quels doublons partent
  const [recycleMode, setRecycleMode] = useState<"auto" | "choose">("auto");
  const [recyclePicks, setRecyclePicks] = useState<Picks>({});
  const [recycleRarity, setRecycleRarity] = useState<Rarity | null>(null);
  const [recycleQuery, setRecycleQuery] = useState("");
  const [recycleFav, setRecycleFav] = useState(false);
  // cartes en attente d'échange : gardées par défaut au moment de recycler (bouton pour les inclure quand même)
  const [held, setHeld] = useState<Held>({});
  const [keepTrades, setKeepTrades] = useState(true);
  const [tradeRarity, setTradeRarity] = useState<Rarity | null>(null);
  const [tradePicks, setTradePicks] = useState<Picks>({});
  const viewer = useCardViewer();

  useEffect(() => {
    fetch("/api/cartes")
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((d: { cards: Card[] }) => setPool(d.cards))
      .catch(() => setPool([]));
  }, []);

  const cloud = useCloud();
  const signedIn = cloud.status === "signedIn";
  useEffect(() => {
    if (!cloudEnabled || !signedIn) return;
    tradesRequest<{ held: Held }>("?reservees=1").then((r) => {
      if (!("error" in r)) setHeld(r.held);
    });
  }, [signedIn]);
  const heldCount = heldDuplicates(collection, held);
  /** ce qu'il faut garder pour les échanges, seulement si le bouton est activé */
  const kept = keepTrades && heldCount > 0 ? held : undefined;
  const tradesFlag = kept ? ({ keepTrades: true } as const) : {};

  const wallet = coins(collection);
  const fullPreview = recyclePreview(collection, keep, kept);
  const chosen = fullPreview.byRarity.filter((r) => !skipped.includes(r.id));
  const preview = {
    byRarity: fullPreview.byRarity,
    cards: chosen.reduce((s, r) => s + r.cards, 0),
    coins: chosen.reduce((s, r) => s + r.coins, 0),
  };
  const toggleRarity = (id: Rarity) => {
    setSkipped((list) => (list.includes(id) ? list.filter((r) => r !== id) : [...list, id]));
    setConfirming(false);
  };
  const poolById = pool ? new Map(pool.map((c) => [c.id, c])) : null;
  // les cartes déjà possédées prennent l'image actuelle (jaquette verticale quand elle existe)
  const owned = Object.values(collection.cards).map((o) => ({ ...o, card: withPoolArt(o.card, poolById) }));
  // les favoris protégés n'apparaissent pas dans les choix de doublons
  const usable = owned.filter((o) => !isProtected(collection, o));
  const favCount = owned.filter((o) => o.favorite && copies(o) >= 1).length;
  const favKept = protectedDuplicates(collection);
  const favTradable = !!collection.favoritesTradable;

  const craftable = useMemo(() => {
    if (!pool) return [];
    const q = fold(query.trim());
    if (q.length < 2 && !craftRarity && !craftFav) return [];
    return pool
      .map((c) => {
        const o = collection.cards[c.id];
        // une carte possédée garde sa rareté d'origine (jamais plus basse que celle du catalogue)
        return o ? { ...c, rarity: bestRarity(o.card.rarity, c.rarity) } : c;
      })
      .filter((c) => {
        const has = !!collection.cards[c.id];
        if (craftFav) {
          // « Mes favoris » : seulement les cartes étoilées dans Mon album (forcément déjà possédées)
          if (!collection.cards[c.id]?.favorite) return false;
        } else if (craftOwned !== "all" && (craftOwned === "owned") !== has) return false;
        return (
          (!craftRarity || c.rarity === craftRarity) &&
          (q.length < 2 || fold(c.name).includes(q))
        );
      });
  }, [pool, query, craftRarity, craftOwned, craftFav, collection.cards]);
  /** nombre de favoris qu'on peut fabriquer (présents dans le catalogue des boosters) */
  const craftFavCount = pool ? pool.filter((c) => collection.cards[c.id]?.favorite).length : 0;

  const upgradable = owned
    .map((o) => ({ o, f: nextFinish(o) }))
    .filter(({ o, f }) => f && copies(o) >= f.need)
    .sort((a, b) => copies(b.o) - copies(a.o));

  const done = (text: string) => {
    setMessage(text);
    setConfirming(false);
  };

  const recycleList = pickList(recyclePicks);
  const recycleCount = pickTotal(recyclePicks);
  const recycleCoins = recycleList.reduce(
    (s, p) => s + p.n * RECYCLE_VALUE[collection.cards[p.id]?.card.rarity ?? "commune"],
    0,
  );
  const tradeCount = pickTotal(tradePicks);
  /** Coche tous les doublons visibles (rareté + recherche, en gardant 1 exemplaire de chaque carte). */
  const pickAllVisible = () =>
    setRecyclePicks({
      // garde ce qui est déjà choisi dans les autres raretés
      ...recyclePicks,
      ...Object.fromEntries(
        usable
          .filter(
            (o) =>
              duplicates(o) - heldOf(o, kept) > 0 &&
              (!recycleRarity || o.card.rarity === recycleRarity) &&
              (!recycleFav || o.favorite) &&
              fold(o.card.name).includes(fold(recycleQuery)),
          )
          .map((o) => [o.card.id, duplicates(o) - heldOf(o, kept)]),
      ),
    });

  const [busy, setBusy] = useState(false);
  /** Envoie l'action (au serveur quand les comptes sont activés) et affiche le résultat ou l'erreur. */
  const act = async (action: CardAction, success: (r: CardActionResult) => string) => {
    if (busy) return;
    setBusy(true);
    const res = await runCardAction(action, pool ?? []);
    setBusy(false);
    if ("error" in res) done(res.error);
    else {
      setRecyclePicks({});
      setTradePicks({});
      done(success(res));
    }
  };

  if (!ready) return <h1>Atelier</h1>;
  if (cloudEnabled && cloud.status === "signedOut") {
    return (
      <>
        <h1>Atelier</h1>
        <CardTabs active="atelier" />
        <p className="notice">
          <Link href="/connexion">Connecte-toi</Link> pour utiliser l&apos;atelier : ta collection est gardée sur ton compte.
        </p>
      </>
    );
  }

  return (
    <>
      <p className="eyebrow">Cartes · doublons</p>
      <h1>Atelier</h1>
      <CardTabs active="atelier" />
      <p className="muted">
        Tes doublons ne dorment plus : recycle-les en pièces, fabrique les cartes qui te manquent, échange-les contre une
        rareté supérieure ou fais briller tes cartes préférées. Ton dernier exemplaire d&apos;une carte n&apos;est jamais
        utilisé. <Link href="/cartes/album">Voir mon album</Link>
      </p>

      <div className="wallet">
        <span className="coin" aria-hidden="true" />
        <strong className="mono">{n(wallet)}</strong> pièce{wallet > 1 ? "s" : ""}
      </div>

      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}

      {/* ---------- Favoris ---------- */}
      <section className="panel" id="favoris">
        <h2>
          <span className="fav-star-inline" aria-hidden="true">★</span> Mes cartes favorites
        </h2>
        <p className="muted">
          {favCount > 0 ? (
            <>
              Tu as <strong>{favCount > 1 ? `${n(favCount)} cartes favorites` : "1 carte favorite"}</strong>.{" "}
            </>
          ) : (
            <>Tu n&apos;as pas encore de favori. </>
          )}
          Pour mettre une carte en favori, touche son étoile ☆ dans <Link href="/cartes/album">Mon album</Link>.
        </p>
        <label className="fav-settings">
          <input
            type="checkbox"
            checked={favTradable}
            disabled={busy}
            onChange={(e) => {
              const on = e.target.checked;
              act({ type: "favoritesTradable", on }, () =>
                on
                  ? "C'est noté : les doublons de tes favoris peuvent maintenant être recyclés ou utilisés pour monter en rareté."
                  : "C'est noté : tes favoris sont de nouveau protégés.",
              );
            }}
          />
          <span>
            <strong>Autoriser l&apos;utilisation de mes favoris</strong>
            <span className="muted small" style={{ display: "block" }}>
              Coche cette case si tu acceptes que l&apos;atelier utilise les doublons de tes favoris comme les autres.
            </span>
          </span>
        </label>
        <p className="notice" role="status">
          {favTradable
            ? "⚠️ Protection désactivée : les doublons de tes favoris peuvent être recyclés ou utilisés pour monter en rareté. Ton dernier exemplaire reste toujours à toi."
            : favKept > 0
              ? `🔒 Favoris protégés : ${plural(favKept, "doublon")} de tes favoris ${favKept > 1 ? "restent" : "reste"} dans ton album. Ils ne sont jamais recyclés ni utilisés pour monter en rareté.`
              : "🔒 Favoris protégés : leurs doublons ne sont jamais recyclés ni utilisés pour monter en rareté."}{" "}
          Les finitions restent possibles sur tes favoris. Dans les échanges, tes favoris sont marqués d&apos;une étoile ★ et on te demande de confirmer avant qu&apos;ils partent.
        </p>
      </section>

      {/* ---------- Recycler ---------- */}
      <section className="panel">
        <h2>Recycler mes doublons</h2>
        <p className="muted">Chaque doublon rapporte des pièces selon sa rareté.</p>
        {favKept > 0 && (
          <p className="muted small">
            <span className="fav-star-inline" aria-hidden="true">★</span> {plural(favKept, "doublon")} de tes favoris{" "}
            {favKept > 1 ? "sont protégés et ne seront pas recyclés" : "est protégé et ne sera pas recyclé"} (
            <a href="#favoris">réglage</a>).
          </p>
        )}
        {heldCount > 0 && (
          <div className="sorts">
            <button
              type="button"
              className={keepTrades ? "chip active" : "chip"}
              aria-pressed={keepTrades}
              onClick={() => {
                setKeepTrades(!keepTrades);
                setRecyclePicks({});
                setConfirming(false);
              }}
            >
              🔄 Garder mes cartes en échange <span className="chip-count">{n(heldCount)}</span>
            </button>
            <span className="muted small">
              {keepTrades
                ? `${plural(heldCount, "doublon")} ${heldCount > 1 ? "sont" : "est"} dans tes échanges en attente : ${heldCount > 1 ? "ils ne seront pas recyclés" : "il ne sera pas recyclé"}.`
                : "Attention : les cartes de tes échanges en attente peuvent être recyclées, l'échange ne pourra alors plus se faire."}
            </span>
          </div>
        )}
        <div className="sorts" role="group" aria-label="Façon de recycler">
          {(
            [
              ["auto", "Tout d'un coup"],
              ["choose", "Je choisis mes doublons"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={recycleMode === id ? "chip active" : "chip"}
              aria-pressed={recycleMode === id}
              onClick={() => {
                setRecycleMode(id);
                setConfirming(false);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {recycleMode === "choose" ? (
          <>
            <p className="muted small">
              Choisis avec − / + combien d&apos;exemplaires de chaque carte tu recycles. Ceux que tu ne choisis pas restent de
              côté (par exemple pour passer une carte en Argent).
            </p>
            <DuplicateSearch query={recycleQuery} onChange={setRecycleQuery} />
            <div className="sorts" role="group" aria-label="Rareté">
              <button
                type="button"
                className={!recycleRarity ? "chip active" : "chip"}
                aria-pressed={!recycleRarity}
                onClick={() => setRecycleRarity(null)}
              >
                Toutes
              </button>
              {[...recyclePreview(collection, 1, kept).byRarity.filter((r) => r.cards > 0)].reverse().map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={recycleRarity === r.id ? "chip active" : "chip"}
                  aria-pressed={recycleRarity === r.id}
                  onClick={() => setRecycleRarity(recycleRarity === r.id ? null : r.id)}
                >
                  <RarityGlyph rarity={r.id} />
                  {r.label} <span className="chip-count">{n(r.cards)}</span>
                </button>
              ))}
            </div>
            <div className="row-actions">
              <button type="button" className="button ghost" onClick={pickAllVisible}>
                Tout choisir
              </button>
              <button
                type="button"
                className="button ghost"
                disabled={recycleCount === 0}
                onClick={() => setRecyclePicks({})}
              >
                Rien choisir
              </button>
            </div>
            <DuplicatePicker
              owned={usable}
              picks={recyclePicks}
              onChange={setRecyclePicks}
              rarity={recycleRarity}
              query={recycleQuery}
              onQueryChange={setRecycleQuery}
              favOnly={recycleFav}
              onFavOnlyChange={setRecycleFav}
              held={kept}
            />
            <div className="row-actions">
              <button
                type="button"
                className="button"
                disabled={busy || recycleCount === 0}
                onClick={() =>
                  act({ type: "recycleSome", picks: recycleList, ...tradesFlag }, (r) =>
                    `Recyclage terminé : ${plural(r.cards ?? 0, "carte")} → +${plural(r.coins ?? 0, "pièce")}.`,
                  )
                }
              >
                {recycleCount === 0
                  ? "Choisis des doublons à recycler"
                  : `Recycler ${plural(recycleCount, "carte")} · +${n(recycleCoins)}`}
              </button>
            </div>
          </>
        ) : (
          <>
        <div className="sorts" role="group" aria-label="Exemplaires à garder">
          <span className="muted">Garder :</span>
          {KEEP_OPTIONS.map((k) => (
            <button
              key={k.keep}
              type="button"
              className={keep === k.keep ? "chip active" : "chip"}
              aria-pressed={keep === k.keep}
              onClick={() => {
                setKeep(k.keep);
                setConfirming(false);
              }}
            >
              {k.label}
            </button>
          ))}
        </div>
        <p className="muted small">
          {KEEP_OPTIONS.find((k) => k.keep === keep)?.hint} Décoche une rareté pour garder tous ses doublons.
        </p>
        <table className="workshop-table">
          <thead>
            <tr>
              <th>Rareté</th>
              <th className="num">Par doublon</th>
              <th className="num">Doublons</th>
              <th className="num">Pièces</th>
            </tr>
          </thead>
          <tbody>
            {[...preview.byRarity].reverse().map((r) => {
              const on = !skipped.includes(r.id);
              return (
                <tr key={r.id} className={on ? undefined : "off"}>
                  <td>
                    <label className="rarity-check">
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={r.cards === 0}
                        onChange={() => toggleRarity(r.id)}
                        aria-label={`Recycler les doublons ${r.label}`}
                      />
                      <RarityGlyph rarity={r.id} /> {r.label}
                    </label>
                  </td>
                  <td className="num mono">+{n(RECYCLE_VALUE[r.id])}</td>
                  <td className="num mono">{n(r.cards)}</td>
                  <td className="num mono strong">{on && r.coins ? `+${n(r.coins)}` : "–"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {preview.cards === 0 ? (
          <p className="muted">
            {fullPreview.cards === 0 ? "Aucun doublon à recycler." : "Coche au moins une rareté à recycler."}
          </p>
        ) : confirming ? (
          <div className="row-actions">
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() =>
                act({ type: "recycleAll", keep, ...(skipped.length ? { rarities: chosen.map((r) => r.id) } : {}), ...tradesFlag }, (r) =>
                  `Recyclage terminé : ${plural(r.cards ?? 0, "carte")} → +${plural(r.coins ?? 0, "pièce")}.`,
                )
              }
            >
              Confirmer : {plural(preview.cards, "carte")} → +{n(preview.coins)}
            </button>
            <button type="button" className="button ghost" onClick={() => setConfirming(false)}>
              Annuler
            </button>
          </div>
        ) : (
          <button type="button" className="button" onClick={() => setConfirming(true)}>
            Recycler {plural(preview.cards, "doublon")} · +{n(preview.coins)}
          </button>
        )}
          </>
        )}
      </section>

      {/* ---------- Échange de rareté ---------- */}
      <section className="panel">
        <h2>Monter en rareté</h2>
        <p className="muted">
          Donne {TRADE_UP_COUNT} doublons d&apos;une rareté pour une carte au hasard de la rareté au-dessus. Les cartes que
          tu as en plus grand nombre partent en premier, ou appuie sur « Choisir » pour décider toi-même lesquels donner.
        </p>
        {favKept > 0 && (
          <p className="muted small">
            <span className="fav-star-inline" aria-hidden="true">★</span> Les doublons de tes favoris ne sont pas comptés
            ici : ils sont protégés (<a href="#favoris">réglage</a>).
          </p>
        )}
        <div className="trade-list">
          {RARITIES.filter((r) => nextRarity(r.id)).map((r) => {
            const have = tradeUpAvailable(collection, r.id);
            const to = rarityInfo(nextRarity(r.id)!);
            return (
              <div key={r.id} className="trade-row">
                <span>
                  <RarityGlyph rarity={r.id} /> {TRADE_UP_COUNT} {r.label} →{" "}
                  <RarityGlyph rarity={to.id} /> 1 {to.label}
                </span>
                <span className="muted mono">
                  {n(have)} / {TRADE_UP_COUNT}
                </span>
                <button
                  type="button"
                  className="button ghost"
                  disabled={!pool || busy || have < TRADE_UP_COUNT}
                  onClick={() =>
                    act({ type: "tradeUp", rarity: r.id }, (res) => {
                      setGift(res.card ?? null);
                      if (res.card) viewer.open({ card: res.card, title: "Échange réussi ! Tu gagnes :", reveal: true });
                      return `Échange réussi : tu obtiens ${res.card?.name} (${to.label}) !`;
                    })
                  }
                >
                  Échanger
                </button>
                <button
                  type="button"
                  className={tradeRarity === r.id ? "button" : "button ghost"}
                  aria-pressed={tradeRarity === r.id}
                  disabled={!pool || busy || have < TRADE_UP_COUNT}
                  onClick={() => {
                    setTradeRarity(tradeRarity === r.id ? null : r.id);
                    setTradePicks({});
                  }}
                >
                  Choisir
                </button>
              </div>
            );
          })}
        </div>
        {tradeRarity && (
          <div className="dup-chooser">
            <h3>
              Choisis {TRADE_UP_COUNT} doublons <RarityGlyph rarity={tradeRarity} /> {rarityInfo(tradeRarity).label}{" "}
              <span className="muted mono">
                {tradeCount} / {TRADE_UP_COUNT}
              </span>
            </h3>
            <DuplicatePicker
              key={tradeRarity}
              owned={usable}
              picks={tradePicks}
              onChange={setTradePicks}
              rarity={tradeRarity}
              limit={TRADE_UP_COUNT}
            />
            <div className="row-actions">
              <button
                type="button"
                className="button"
                disabled={!pool || busy || tradeCount !== TRADE_UP_COUNT}
                onClick={() => {
                  const to = rarityInfo(nextRarity(tradeRarity)!);
                  act({ type: "tradeUp", rarity: tradeRarity, picks: pickList(tradePicks) }, (res) => {
                    setGift(res.card ?? null);
                    setTradeRarity(null);
                    if (res.card) viewer.open({ card: res.card, title: "Échange réussi ! Tu gagnes :", reveal: true });
                    return `Échange réussi : tu obtiens ${res.card?.name} (${to.label}) !`;
                  });
                }}
              >
                {tradeCount === TRADE_UP_COUNT
                  ? `Échanger ces ${TRADE_UP_COUNT} cartes`
                  : `Encore ${TRADE_UP_COUNT - tradeCount} à choisir`}
              </button>
              <button type="button" className="button ghost" onClick={() => setTradeRarity(null)}>
                Annuler
              </button>
            </div>
          </div>
        )}
        {gift && (
          <div className="gift">
            <TradingCard
              key={gift.id + "-" + collection.cards[gift.id]?.count}
              card={gift}
              badge={collection.cards[gift.id]?.count === 1 ? "new" : "dup"}
              onOpen={() => viewer.open({ card: gift })}
            />
          </div>
        )}
      </section>

      {/* ---------- Fabriquer ---------- */}
      <section className="panel">
        <h2>Fabriquer une carte</h2>
        <p className="muted">
          Fabrique avec tes pièces une carte qui te manque, ou un exemplaire de plus d&apos;une carte que tu as déjà pour
          monter sa finition (5 exemplaires = 1 Argent).
        </p>
        <div className="sorts" role="group" aria-label="Quelles cartes afficher">
          {CRAFT_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={!craftFav && craftOwned === f.id ? "chip active" : "chip"}
              aria-pressed={!craftFav && craftOwned === f.id}
              onClick={() => {
                setCraftOwned(f.id);
                setCraftFav(false);
              }}
            >
              {f.label}
            </button>
          ))}
          <button
            type="button"
            className={craftFav ? "chip active" : "chip"}
            aria-pressed={craftFav}
            onClick={() => setCraftFav(!craftFav)}
          >
            ★ Mes favoris <span className="chip-count">{n(craftFavCount)}</span>
          </button>
        </div>
        <div className="sorts">
          {[...RARITIES].reverse().map((r) => (
            <button
              key={r.id}
              type="button"
              className={craftRarity === r.id ? "chip active" : "chip"}
              aria-pressed={craftRarity === r.id}
              onClick={() => setCraftRarity(craftRarity === r.id ? null : r.id)}
            >
              <RarityGlyph rarity={r.id} />
              {r.label} · <span className="mono">{n(CRAFT_PRICE[r.id])}</span>
            </button>
          ))}
        </div>
        <input
          className="search-input"
          type="search"
          placeholder="Nom du jeu…"
          aria-label="Rechercher une carte à fabriquer"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {!pool ? (
          <p className="muted">Chargement des cartes…</p>
        ) : query.trim().length < 2 && !craftRarity && !craftFav ? (
          <p className="muted small">
            Tape au moins 2 lettres ou choisis une rareté pour voir les cartes
            {craftOwned === "new" ? " qui te manquent" : craftOwned === "owned" ? " que tu as déjà" : ""}.
          </p>
        ) : craftable.length === 0 ? (
          <p className="muted">
            {craftFav
              ? craftFavCount === 0
                ? "Tu n'as pas encore de favori : mets une étoile ☆ sur tes cartes dans Mon album."
                : "Aucun favori ne correspond."
              : craftOwned === "new"
              ? "Aucune carte manquante ne correspond."
              : craftOwned === "owned"
                ? "Aucune carte que tu as déjà ne correspond."
                : "Aucune carte ne correspond."}
          </p>
        ) : (
          <ul className="craft-list">
            {craftable.slice(0, 30).map((c) => {
              const price = craftPrice(collection, c);
              const r = rarityInfo(c.rarity);
              const o = collection.cards[c.id];
              const f = o && nextFinish(o);
              return (
                <li key={c.id}>
                  <RarityGlyph rarity={r.id} />
                  <span className="craft-name">{c.name}</span>
                  <span className="muted small">
                    {r.label}
                    {o && (
                      <>
                        {" · "}
                        <span className="mono">×{copies(o)}</span>
                        {f && ` (${Math.min(copies(o), f.need)}/${f.need} pour ${f.label})`}
                      </>
                    )}
                  </span>
                  <CraftButton
                    name={c.name}
                    price={price}
                    wallet={wallet}
                    disabled={busy}
                    onCraft={(count) =>
                      act({ type: "craft", id: c.id, count }, () => {
                        viewer.open({
                          card: c,
                          title: count > 1 ? `${count} exemplaires fabriqués !` : o ? "Exemplaire fabriqué !" : "Carte fabriquée !",
                          reveal: true,
                        });
                        if (count > 1) return `${count} exemplaires de ${c.name} fabriqués !`;
                        return o ? `Un exemplaire de plus de ${c.name} !` : `${c.name} a rejoint ton album !`;
                      })
                    }
                  />
                </li>
              );
            })}
            {craftable.length > 30 && <li className="muted small">… et {craftable.length - 30} autres : affine ta recherche.</li>}
          </ul>
        )}
      </section>

      {/* ---------- Acheter un booster ---------- */}
      <section className="panel">
        <h2>Acheter des boosters</h2>
        <p className="muted">
          Échange tes pièces contre des boosters de plus ({n(BOOSTER_PRICE)} pièces chacun), un seul ou plusieurs d&apos;un coup. Ils
          s&apos;ajoutent à tes boosters à ouvrir, même si ta réserve est pleine.
        </p>
        <div className="row-actions">
          <BuyBoosters
            primary
            wallet={wallet}
            disabled={busy}
            onBuy={(count) =>
              act({ type: "buyBooster", count }, () =>
                count > 1 ? `${count} boosters achetés ! Ils t'attendent dans l'onglet Boosters.` : "Booster acheté ! Il t'attend dans l'onglet Boosters.",
              )
            }
          />
          <Link href="/cartes" className="button ghost">Ouvrir mes boosters</Link>
        </div>
        {wallet < BOOSTER_PRICE ? (
          <p className="muted small">Encore {n(BOOSTER_PRICE - wallet)} pièces : recycle des doublons ou termine des quêtes.</p>
        ) : (
          <p className="muted small">
            Avec tes {n(wallet)} pièces, tu peux en acheter {n(affordableBoosters(wallet))}
            {wallet - affordableBoosters(wallet) * BOOSTER_PRICE > 0 &&
              ` (il te restera ${n(wallet - affordableBoosters(wallet) * BOOSTER_PRICE)} pièces)`}.
          </p>
        )}
      </section>

      {/* ---------- Finitions ---------- */}
      <section className="panel">
        <h2>Finitions argent, or et diamant</h2>
        <p className="muted">
          {FINISHES[0].need} exemplaires d&apos;une carte = 1 carte <strong className="silver">Argent</strong>.{" "}
          {SILVER_FOR_GOLD} cartes <strong className="silver">Argent</strong> = 1 carte <strong className="gold-text">Or</strong>.{" "}
          {SILVER_FOR_GOLD} cartes <strong className="gold-text">Or</strong> = 1 carte{" "}
          <strong className="diamond-text">Diamant</strong>.
        </p>
        <p className="muted">
          Ta carte compte déjà pour sa finition : pour passer une carte Argent en Or, il te faut encore {FINISHES[1].cost}{" "}
          doublons ({SILVER_FOR_GOLD - 1} × {FINISHES[0].total}). Pour passer une carte Or en Diamant, encore{" "}
          {FINISHES[2].cost} doublons ({SILVER_FOR_GOLD - 1} × {FINISHES[1].total}).
        </p>
        {upgradable.length === 0 ? (
          <p className="muted">Aucune carte n&apos;a encore assez d&apos;exemplaires.</p>
        ) : (
          <div className="card-grid">
            {upgradable.map(({ o, f }) => (
              <div key={o.card.id} className="upgrade-item">
                <TradingCard
                  card={o.card}
                  count={copies(o)}
                  finish={o.finish}
                  onOpen={() => viewer.open({ card: o.card, count: copies(o), finish: o.finish })}
                />
                <button
                  type="button"
                  className="button ghost"
                  disabled={busy}
                  onClick={() =>
                    act({ type: "upgrade", id: o.card.id }, () => {
                      viewer.open({
                        card: o.card,
                        count: copies(o) - f!.cost,
                        finish: f!.id,
                        upgrade: { from: o.finish },
                      });
                      return `${o.card.name} passe en ${f!.label} !`;
                    })
                  }
                >
                  Passer en {f!.label} ({f!.cost} doublons)
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
      {viewer.element}
    </>
  );
}
