"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { CardTabs } from "@/components/CardTabs";
import { Icon } from "@/components/Icon";
import { rarityInfo } from "@/lib/cards";
import { cloudEnabled, refreshCards, tradesRequest, useCloud } from "@/lib/cloud";
import { GIFTS_SEEN_KEY } from "@/lib/news";
import { useStore } from "@/lib/store";
import { refreshNews } from "@/lib/useCardNews";
import { GIFT_BLOCKED_TEXT, GIFT_LIMITS, TRADE_LIMITS, USERNAME, giftBlocked, isGift, tradableCards, type TradeItem, type TradeLine, type TradeView, type TradesList } from "@/lib/trades";

type Picked = Record<number, number>;
const toLines = (p: Picked): TradeLine[] => Object.entries(p).filter(([, n]) => n > 0).map(([id, n]) => ({ id: Number(id), n }));
const total = (p: Picked) => Object.values(p).reduce((s, n) => s + n, 0);
const dateFr = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

const STATUS: Record<TradeView["status"], string> = {
  pending: "En attente",
  accepted: "Accepté ✅",
  refused: "Refusé",
  cancelled: "Annulé",
  expired: "Expiré",
};

export default function TradesPage() {
  const cloud = useCloud();
  const [{ collection }, ready] = useStore();
  const [list, setList] = useState<TradesList | null>(null);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  // erreur affichée juste sous le bouton « Envoyer l'offre », là où on regarde
  const [sendError, setSendError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // proposer un échange
  const [name, setName] = useState("");
  const [player, setPlayer] = useState<{ username: string; cards: TradeItem[]; newForThem?: number[]; favForThem?: number[] } | null>(null);
  const [give, setGive] = useState<Picked>({});
  const [want, setWant] = useState<Picked>({});
  // « Refaire une offre » : l'offre reçue à laquelle on répond (refusée quand la contre-offre part)
  const [counter, setCounter] = useState<TradeView | null>(null);
  const proposeRef = useRef<HTMLElement>(null);

  // offrir une carte (lien « Offrir » du classement : /cartes/echanges?offrir=Nom)
  const [giftName, setGiftName] = useState("");
  const [giftPlayer, setGiftPlayer] = useState<{ username: string; newForThem?: number[]; favForThem?: number[] } | null>(null);
  const [giftError, setGiftError] = useState<string | null>(null);
  const giftRef = useRef<HTMLElement>(null);
  // cadeaux reçus depuis ta dernière visite : mis en avant (et une petite fanfare)
  const [freshGifts, setFreshGifts] = useState<TradeView[]>([]);

  const load = useCallback(async () => {
    const res = await tradesRequest<TradesList>();
    if ("error" in res) setMessage({ text: res.error, ok: false });
    else {
      setList(res);
      const seen = localStorage.getItem(GIFTS_SEEN_KEY) ?? "";
      const fresh = (res.giftsReceived ?? []).filter((g) => g.createdAt > seen);
      if (fresh.length) {
        // la fanfare et l'animation viennent de l'arrivée de la carte (sur toutes les pages)
        setFreshGifts(fresh);
        localStorage.setItem(GIFTS_SEEN_KEY, fresh[0].createdAt);
      }
    }
    // la pastille de l'onglet Échanges suit : cadeaux vus, offres traitées
    refreshNews();
    // un autre joueur a peut-être accepté une de tes offres pendant ton absence
    refreshCards();
  }, []);

  useEffect(() => {
    if (cloud.status === "signedIn") load();
  }, [cloud.status, cloud.userId, load]);

  const lookUp = useCallback(async (who: string, reply: TradeView | null = null) => {
    const q = who.trim();
    setCounter(null);
    if (!USERNAME.test(q)) return setMessage({ text: "Tape le nom d'utilisateur exact du joueur (3 à 20 caractères).", ok: false });
    setBusy(true);
    const res = await tradesRequest<{ username: string; cards: TradeItem[]; newForThem?: number[]; favForThem?: number[] }>(`?joueur=${encodeURIComponent(q)}`);
    setBusy(false);
    setWant({});
    setSendError(null);
    if ("error" in res) {
      setPlayer(null);
      setMessage({ text: res.error, ok: false });
    } else {
      setPlayer(res);
      setMessage(null);
      if (reply) {
        // contre-offre : on part de son offre, côtés inversés (tu donnes ce qu'il demandait, tu demandes ce qu'il proposait),
        // dans la limite des doublons disponibles aujourd'hui ; tu ajustes ensuite
        const fill = (lines: TradeItem[], avail: TradeItem[]) => {
          const p: Picked = {};
          for (const l of lines) {
            const n = Math.min(l.n, avail.find((a) => a.id === l.id)?.n ?? 0);
            if (n > 0) p[l.id] = n;
          }
          return p;
        };
        setGive(fill(reply.want, tradableCardsRef.current));
        setWant(fill(reply.give, res.cards));
        setCounter(reply);
      }
    }
  }, []);

  const startCounter = (t: TradeView) => {
    setName(t.other);
    lookUp(t.other, t);
    proposeRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const lookUpGift = useCallback(async (who: string) => {
    const q = who.trim();
    setGiftError(null);
    if (!USERNAME.test(q)) return setGiftError("Tape le nom d'utilisateur exact du joueur (3 à 20 caractères).");
    setBusy(true);
    const res = await tradesRequest<{ username: string; newForThem?: number[]; favForThem?: number[] }>(`?joueur=${encodeURIComponent(q)}`);
    setBusy(false);
    if ("error" in res) {
      setGiftPlayer(null);
      setGiftError(res.error);
    } else setGiftPlayer(res);
  }, []);

  // liens du classement : « Échanger » (/cartes/echanges?avec=Nom) et « Offrir » (/cartes/echanges?offrir=Nom)
  useEffect(() => {
    if (cloud.status !== "signedIn") return;
    const params = new URLSearchParams(window.location.search);
    const avec = params.get("avec");
    if (avec) {
      setName(avec);
      lookUp(avec);
    }
    const offrir = params.get("offrir");
    if (offrir) {
      setGiftName(offrir);
      lookUpGift(offrir);
      setTimeout(() => giftRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 300);
    }
  }, [cloud.status, lookUp, lookUpGift]);

  const mine = useMemo(() => tradableCards(collection), [collection]);
  // tes favoris s'échangent aussi : on affiche l'étoile et on demande de confirmer avant qu'ils partent
  const isMyFav = (id: number) => !!collection.cards[id]?.favorite;
  const favNames = (lines: { id: number }[]) => lines.filter((l) => isMyFav(l.id)).map((l) => collection.cards[l.id].card.name);
  const [favAsk, setFavAsk] = useState<{ where: string; names: string[]; go: () => void } | null>(null);
  /** lance `go` tout de suite, ou d'abord la question « Es-tu sûr ? » si des favoris partent */
  const confirmFav = (where: string, names: string[], go: () => void) => (names.length ? setFavAsk({ where, names, go }) : go());
  const favQuestion = (where: string) =>
    favAsk?.where === where && (
      <FavConfirm
        names={favAsk.names}
        gift={where === "gift"}
        busy={busy}
        onYes={() => {
          const go = favAsk.go;
          setFavAsk(null);
          go();
        }}
        onNo={() => setFavAsk(null)}
      />
    );
  // la question porte sur les cartes choisies à ce moment-là : si le choix change, on la retire
  useEffect(() => setFavAsk(null), [give, giftPlayer]);
  const favNote = mine.some((c) => c.favorite) && (
    <p className="muted small">
      <span className="fav-star-inline" aria-hidden="true">★</span> = tes cartes favorites. Tu peux les échanger ou les offrir
      comme les autres : on te demandera de confirmer avant.
    </p>
  );
  const tradableCardsRef = useRef(mine);
  tradableCardsRef.current = mine;

  const act = async (action: unknown, after?: () => void, onError?: (text: string) => void) => {
    if (busy) return;
    setBusy(true);
    setSendError(null);
    const res = await tradesRequest<TradesList & { message: string }>("", action);
    setBusy(false);
    if ("error" in res) {
      if (onError) onError(res.error);
      else {
        setMessage({ text: res.error, ok: false });
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      load();
      return;
    }
    setList(res);
    setMessage({ text: res.message, ok: true });
    refreshNews();
    after?.();
  };

  const send = () => player && confirmFav("send", favNames(toLines(give)), sendNow);
  const sendNow = () =>
    player &&
    act(
      {
        type: "propose",
        to: player.username,
        give: toLines(give),
        want: toLines(want),
        ...(counter && counter.other === player.username ? { replaces: counter.id } : {}),
      },
      () => {
        setGive({});
        setWant({});
        setPlayer(null);
        setName("");
        if (counter) window.scrollTo({ top: 0, behavior: "smooth" });
        setCounter(null);
      },
      (text) => setSendError(`L'offre n'a pas pu être envoyée : ${text}`),
    );

  const offer = (id: number) => giftPlayer && confirmFav("gift", favNames([{ id }]), () => offerNow(id));
  const offerNow = (id: number) =>
    giftPlayer &&
    act(
      { type: "gift", to: giftPlayer.username, id },
      () => {
        setGiftPlayer(null);
        setGiftName("");
        window.scrollTo({ top: 0, behavior: "smooth" });
      },
      (text) => setGiftError(`La carte n'a pas pu être offerte : ${text}`),
    );

  if (!ready) return <h1>Échanges</h1>;

  const header = (
    <>
      <p className="eyebrow">Cartes · entre joueurs</p>
      <h1>Échanges</h1>
      <CardTabs active="echanges" />
    </>
  );

  if (!cloudEnabled) return <>{header}<p className="notice">Les échanges ont besoin des comptes en ligne, qui ne sont pas activés sur ce site.</p></>;
  if (cloud.status !== "signedIn") {
    return (
      <>
        {header}
        <p className="notice">
          {cloud.status === "loading" ? "Chargement…" : <><Link href="/connexion">Connecte-toi</Link> pour échanger des cartes avec les autres joueurs.</>}
        </p>
      </>
    );
  }

  const canSend = player && total(give) > 0 && total(want) > 0 && !busy;
  const used = list?.giftsUsed ?? { day: 0, week: 0, month: 0 };
  const blocked = giftBlocked(used);
  const history = list?.history.filter((t) => !isGift(t) || t.status === "accepted") ?? [];

  return (
    <>
      {header}
      <p className="muted">
        Propose tes doublons à un autre joueur contre les siens. Il accepte ou refuse ; s&apos;il accepte, les cartes changent
        d&apos;album en même temps des deux côtés. Seuls les doublons s&apos;échangent : ton dernier exemplaire d&apos;une carte reste
        toujours à toi.
      </p>

      {message && (
        <p className={message.ok ? "notice ok" : "notice"} role="status">
          {message.text}
        </p>
      )}

      {list && !list.username && (
        <p className="notice">
          Pour échanger, <Link href="/profil">choisis d&apos;abord ton nom d&apos;utilisateur</Link> : c&apos;est avec ce nom que les
          autres joueurs te trouvent.
        </p>
      )}

      {freshGifts.length > 0 && (
        <div className="gift-fresh" role="status">
          <span className="gift-fresh-icon"><Icon name="gift" size={28} /></span>
          <div>
            {freshGifts.slice(0, 3).map((g) => (
              <p key={g.id}>
                <strong>{g.other}</strong> t&apos;a offert <strong>{g.give[0]?.card.name}</strong>
                {g.give[0]?.isNew ? " : une nouvelle carte pour ton album !" : " (tu l'avais déjà : un doublon de plus)."}
              </p>
            ))}
            {freshGifts.length > 3 && <p className="muted small">… et {freshGifts.length - 3} autres cadeaux.</p>}
          </div>
        </div>
      )}

      {list?.giftsReceived && list.giftsReceived.length > 0 && (
        <section className="panel">
          <h2>Cadeaux reçus <span className="muted small">· 30 derniers jours</span></h2>
          <ul className="trade-offers">
            {list.giftsReceived.map((g) => (
              <li key={g.id} className="trade-offer">
                <p>
                  <Icon name="gift" size={16} className="gift-inline" /> De <strong>{g.other}</strong> <span className="muted small">· {dateFr(g.createdAt)}</span>
                </p>
                <Items items={g.give} giftBadge />
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ---------- Offres reçues ---------- */}
      <section className="panel">
        <h2>Offres reçues {list?.received.length ? <span className="chip-count">{list.received.length}</span> : null}</h2>
        {!list ? (
          <p className="muted">Chargement…</p>
        ) : list.received.length === 0 ? (
          <p className="muted">Aucune offre pour l&apos;instant.</p>
        ) : (
          <ul className="trade-offers">
            {list.received.map((t) => (
              <li key={t.id} className="trade-offer">
                <p>
                  <strong>{t.other}</strong> te propose <span className="muted small">· jusqu&apos;au {dateFr(t.expiresAt)}</span>
                </p>
                <OfferSides youGive={t.want} youGet={t.give} isNew={(id) => !collection.cards[id]} isFav={isMyFav} />
                {favQuestion(t.id)}
                <div className="row-actions">
                  <button
                    type="button"
                    className="button"
                    disabled={busy}
                    onClick={() => confirmFav(t.id, favNames(t.want), () => act({ type: "accept", id: t.id }))}
                  >
                    Accepter
                  </button>
                  <button type="button" className="button ghost" disabled={busy} onClick={() => act({ type: "refuse", id: t.id })}>
                    Refuser
                  </button>
                  <button type="button" className="button ghost" disabled={busy} onClick={() => startCounter(t)}>
                    Refaire une offre
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ---------- Offrir ---------- */}
      <section className="panel" ref={giftRef}>
        <h2>Offrir une carte</h2>
        <p className="muted">
          Fais plaisir à un autre joueur : offre-lui 1 exemplaire d&apos;un de tes doublons, sans rien demander en retour. Ton dernier
          exemplaire reste toujours à toi.
        </p>
        {favNote}
        <ul className="gift-quota" aria-label="Cadeaux déjà offerts">
          <li className={used.day >= GIFT_LIMITS.day ? "full" : undefined}>Aujourd&apos;hui <strong>{used.day} / {GIFT_LIMITS.day}</strong></li>
          <li className={used.week >= GIFT_LIMITS.week ? "full" : undefined}>Cette semaine <strong>{used.week} / {GIFT_LIMITS.week}</strong></li>
          <li className={used.month >= GIFT_LIMITS.month ? "full" : undefined}>Ce mois-ci <strong>{used.month} / {GIFT_LIMITS.month}</strong></li>
        </ul>
        {blocked ? (
          <p className="notice">{GIFT_BLOCKED_TEXT[blocked]}</p>
        ) : (
          <>
            <form
              className="trade-search"
              onSubmit={(e) => {
                e.preventDefault();
                lookUpGift(giftName);
              }}
            >
              <PlayerSearch
                value={giftName}
                onChange={setGiftName}
                onPick={(who) => {
                  setGiftName(who);
                  lookUpGift(who);
                }}
              />
              <button type="submit" className="button ghost" disabled={busy || giftName.trim().length < 3}>
                Choisir ce joueur
              </button>
            </form>
            {giftError && (
              <p className="notice" role="alert">
                {giftError}
              </p>
            )}
            {giftPlayer && (
              <>
                <h3 className="gift-title">Quelle carte offrir à {giftPlayer.username} ?</h3>
                {favQuestion("gift")}
                {mine.length === 0 ? (
                  <p className="muted">Tu n&apos;as pas encore de doublon à offrir. Ouvre des boosters pour en avoir !</p>
                ) : (
                  <GiftPicker
                    cards={mine}
                    isNewForThem={giftPlayer.newForThem ? (id) => giftPlayer.newForThem!.includes(id) : undefined}
                    isTheirFav={(id) => !!giftPlayer.favForThem?.includes(id)}
                    who={giftPlayer.username}
                    busy={busy}
                    onOffer={offer}
                  />
                )}
              </>
            )}
          </>
        )}
      </section>

      {/* ---------- Proposer ---------- */}
      <section className="panel" ref={proposeRef}>
        <h2>{counter ? `Refaire une offre à ${counter.other}` : "Proposer un échange"}</h2>
        {favNote}
        {counter && (
          <p className="notice ok">
            On est parti de l&apos;offre de {counter.other}, côtés inversés : change les cartes comme tu veux. Quand tu envoies ta
            contre-offre, son offre d&apos;avant est refusée automatiquement.{" "}
            <button type="button" className="link-button" onClick={() => setCounter(null)}>
              Ne pas refuser son offre
            </button>
          </p>
        )}
        <form
          className="trade-search"
          onSubmit={(e) => {
            e.preventDefault();
            lookUp(name);
          }}
        >
          <PlayerSearch
            value={name}
            onChange={setName}
            onPick={(who) => {
              setName(who);
              lookUp(who);
            }}
          />
          <button type="submit" className="button ghost" disabled={busy || name.trim().length < 3}>
            Voir ses doublons
          </button>
        </form>
        <p className="muted small">
          Tu peux aussi le trouver dans le <Link href="/cartes/classement">classement</Link>.
        </p>

        {player && (
          <>
            <div className="trade-pickers">
              <Picker
                title="Tu donnes"
                empty="Tu n'as pas encore de doublon à échanger."
                cards={mine}
                picked={give}
                onChange={setGive}
                markMissing={player.newForThem ? (id) => player.newForThem!.includes(id) : undefined}
                theirFav={(id) => !!player.favForThem?.includes(id)}
                theirFavLabel={`Favori de ${player.username}`}
                theirFavChip={`Ses favoris`}
                missingLabel={`Nouvelle pour ${player.username}`}
                ownedLabel="Il l'a déjà"
                onlyMissingLabel={`Seulement celles que ${player.username} n'a pas`}
                favLabel="Ta carte favorite"
                onlyFavLabel="Mes favoris"
              />
              <Picker
                title={`Tu veux (cartes de ${player.username})`}
                empty={`${player.username} n'a pas de doublon à échanger pour l'instant.`}
                cards={player.cards}
                picked={want}
                onChange={setWant}
                markMissing={(id) => !collection.cards[id]}
                missingLabel="Nouvelle pour toi"
                onlyMissingLabel="Seulement celles que je n'ai pas"
                favLabel={`${player.username} a mis cette carte en favori`}
                onlyFavLabel={`Favoris de ${player.username}`}
                theirFav={isMyFav}
                theirFavLabel="Dans mes favoris"
                theirFavChip="Mes favoris"
              />
            </div>
            <p className="muted small">
              Jusqu&apos;à {TRADE_LIMITS.cardsPerSide} cartes différentes et {TRADE_LIMITS.copiesPerSide} exemplaires de chaque côté. Sans
              réponse, l&apos;offre expire au bout de {TRADE_LIMITS.expireDays} jours.
            </p>
            {favQuestion("send")}
            <button type="button" className="button" disabled={!canSend} onClick={send}>
              Envoyer l&apos;offre à {player.username} ({total(give)} contre {total(want)})
            </button>
            {sendError && (
              <p className="notice" role="alert">
                {sendError}
              </p>
            )}
          </>
        )}
      </section>

      {/* ---------- Offres envoyées ---------- */}
      {list && list.sent.length > 0 && (
        <section className="panel">
          <h2>
            Mes offres en attente <span className="muted small">({list.sent.length} / {TRADE_LIMITS.openSent})</span>
          </h2>
          <ul className="trade-offers">
            {list.sent.map((t) => (
              <li key={t.id} className="trade-offer">
                <p>
                  À <strong>{t.other}</strong> <span className="muted small">· jusqu&apos;au {dateFr(t.expiresAt)}</span>
                </p>
                <OfferSides youGive={t.give} youGet={t.want} isNew={(id) => !collection.cards[id]} />
                <button type="button" className="button ghost" disabled={busy} onClick={() => act({ type: "cancel", id: t.id })}>
                  Annuler l&apos;offre
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ---------- Historique ---------- */}
      {history.length > 0 && (
        <section className="panel">
          <h2>Derniers échanges</h2>
          <ul className="trade-offers">
            {history.map((t) =>
              isGift(t) ? (
                <li key={t.id} className="trade-offer done">
                  <p>
                    <Icon name="gift" size={16} className="gift-inline" /> {t.sent ? <>Offert à <strong>{t.other}</strong></> : <>Cadeau de <strong>{t.other}</strong></>}
                    {t.resolvedAt && <span className="muted small"> · {dateFr(t.resolvedAt)}</span>}
                  </p>
                  <Items items={t.give} />
                </li>
              ) : (
              <li key={t.id} className="trade-offer done">
                <p>
                  {t.sent ? <>À <strong>{t.other}</strong></> : <>De <strong>{t.other}</strong></>} · {STATUS[t.status]}
                  {t.resolvedAt && <span className="muted small"> · {dateFr(t.resolvedAt)}</span>}
                </p>
                <OfferSides youGive={t.sent ? t.give : t.want} youGet={t.sent ? t.want : t.give} />
              </li>
              ),
            )}
          </ul>
        </section>
      )}
    </>
  );
}

/**
 * isNew : pour « Tu reçois », dit si la carte manque encore à ton album (badge « Nouvelle pour toi » ou « Tu l'as déjà »).
 * giftBadge : pour un cadeau reçu, dit si la carte était nouvelle au moment où on te l'a offerte (« Nouvelle » ou « Doublon »).
 */
function Items({ items, isNew, giftBadge, isFav }: { items: TradeItem[]; isNew?: (id: number) => boolean; giftBadge?: boolean; isFav?: (id: number) => boolean }) {
  return (
    <ul className="trade-items">
      {items.map((it) => {
        const r = rarityInfo(it.card.rarity);
        const art = it.card.cover ?? it.card.image;
        return (
          <li key={it.id} className="trade-item" style={{ borderColor: r.color }} title={`${it.card.name} · ${r.label}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {art ? <img src={art} alt="" loading="lazy" /> : <span className="trade-noart" />}
            <span className="trade-item-name">
              <span>
                {isFav?.(it.id) && <FavStar title="Ta carte favorite" />}
                {it.card.name}
              </span>
              <span className="muted small">
                <span className="dot" style={{ background: r.color }} /> {r.label}
                {it.n > 1 ? ` · ×${it.n}` : ""}
                {isNew && !isNew(it.id) && " · Tu l'as déjà"}
              </span>
              {isNew?.(it.id) && <span className="badge-new">Nouvelle pour toi</span>}
              {giftBadge && it.isNew !== undefined && (it.isNew ? <span className="badge-new">Nouvelle</span> : <span className="badge-dup">Doublon</span>)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function OfferSides({ youGive, youGet, isNew, isFav }: { youGive: TradeItem[]; youGet: TradeItem[]; isNew?: (id: number) => boolean; isFav?: (id: number) => boolean }) {
  return (
    <div className="trade-sides">
      <div>
        <p className="muted small">Tu donnes</p>
        <Items items={youGive} isFav={isFav} />
      </div>
      <span className="trade-arrow" aria-hidden="true">⇄</span>
      <div>
        <p className="muted small">Tu reçois</p>
        <Items items={youGet} isNew={isNew} />
      </div>
    </div>
  );
}

function Picker({
  title,
  empty,
  cards,
  picked,
  onChange,
  markMissing,
  missingLabel,
  ownedLabel,
  onlyMissingLabel,
  favLabel,
  onlyFavLabel,
  theirFav,
  theirFavLabel,
  theirFavChip,
}: {
  title: string;
  empty: string;
  cards: TradeItem[];
  picked: Picked;
  onChange: (p: Picked) => void;
  /** cartes que celui qui les reçoit n'a pas encore : signalées par un badge */
  markMissing?: (id: number) => boolean;
  missingLabel?: string;
  /** petit texte pour les cartes qu'il a déjà (sinon rien) */
  ownedLabel?: string;
  /** texte du bouton qui ne garde que les cartes signalées « nouvelles » (sinon pas de bouton) */
  onlyMissingLabel?: string;
  /** bulle de l'étoile sur les cartes favorites du joueur qui les possède */
  favLabel?: string;
  /** texte du bouton qui ne garde que les favoris (affiché s'il y en a) */
  onlyFavLabel?: string;
  /** cartes favorites de celui qui les reçoit (tes doublons qu'il aime, ou ses cartes que tu aimes) : badge + filtre */
  theirFav?: (id: number) => boolean;
  theirFavLabel?: string;
  /** texte du bouton-filtre de ces cartes */
  theirFavChip?: string;
}) {
  const [q, setQ] = useState("");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [onlyFav, setOnlyFav] = useState(false);
  const [onlyTheirFav, setOnlyTheirFav] = useState(false);
  const theirFavCount = theirFav ? cards.filter((c) => theirFav(c.id)).length : 0;
  const theirFavOn = onlyTheirFav && theirFavCount > 0;
  const missingCount = markMissing ? cards.filter((c) => markMissing(c.id)).length : 0;
  const favCount = cards.filter((c) => c.favorite).length;
  const filterOn = onlyMissing && !!markMissing;
  const favOn = onlyFav && favCount > 0;
  const shown = cards.filter(
    (c) =>
      (q.trim().length < 2 || c.card.name.toLowerCase().includes(q.trim().toLowerCase())) &&
      (!filterOn || markMissing!(c.id)) &&
      (!favOn || c.favorite) &&
      (!theirFavOn || theirFav!(c.id)),
  );
  const kinds = Object.values(picked).filter((n) => n > 0).length;
  const full = total(picked) >= TRADE_LIMITS.copiesPerSide;
  const set = (id: number, n: number) => {
    const next = { ...picked };
    if (n > 0) next[id] = n;
    else delete next[id];
    onChange(next);
  };

  return (
    <div className="trade-picker">
      <h3>
        {title} <span className="muted small">· {total(picked)} choisie{total(picked) > 1 ? "s" : ""}</span>
      </h3>
      {cards.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <>
          {(cards.length > 8 || (markMissing && onlyMissingLabel) || !!onlyFavLabel || !!theirFav) && (
            <div className="gift-filters">
              {cards.length > 8 && (
                <input className="search-input" type="search" placeholder="Filtrer…" aria-label={`Filtrer : ${title}`} value={q} onChange={(e) => setQ(e.target.value)} />
              )}
              {markMissing && onlyMissingLabel && (
                <button type="button" className={`chip${filterOn ? " active" : ""}`} aria-pressed={filterOn} onClick={() => setOnlyMissing(!onlyMissing)}>
                  {onlyMissingLabel} <span className="chip-count">{missingCount}</span>
                </button>
              )}
              {/* toujours affichés, même à 0, pour qu'on sache que le filtre existe */}
              {onlyFavLabel && (
                <button
                  type="button"
                  className={`chip${favOn ? " active" : ""}`}
                  aria-pressed={favOn}
                  disabled={favCount === 0}
                  title={favCount === 0 ? "Aucune de ces cartes n'est en favori" : undefined}
                  onClick={() => setOnlyFav(!onlyFav)}
                >
                  <span className="fav-star-inline" aria-hidden="true">★</span> {onlyFavLabel} <span className="chip-count">{favCount}</span>
                </button>
              )}
              {theirFav && (
                <button
                  type="button"
                  className={`chip${theirFavOn ? " active" : ""}`}
                  aria-pressed={theirFavOn}
                  disabled={theirFavCount === 0}
                  title={theirFavCount === 0 ? "Aucune de ces cartes n'est en favori" : undefined}
                  onClick={() => setOnlyTheirFav(!onlyTheirFav)}
                >
                  <span className="fav-star-inline" aria-hidden="true">★</span> {theirFavChip ?? theirFavLabel} <span className="chip-count">{theirFavCount}</span>
                </button>
              )}
            </div>
          )}
          <ul className="trade-pick-list">
            {shown.slice(0, 60).map((c) => {
              const r = rarityInfo(c.card.rarity);
              const n = picked[c.id] ?? 0;
              const canAdd = n < c.n && !full && (n > 0 || kinds < TRADE_LIMITS.cardsPerSide);
              return (
                <li key={c.id} className={n ? "picked" : undefined}>
                  <span className="dot" style={{ background: r.color }} />
                  <span className="craft-name">
                    {c.favorite && <FavStar title={favLabel ?? "Carte favorite"} />}
                    {c.card.name}
                    {theirFav?.(c.id) && <span className="badge-fav">★ {theirFavLabel}</span>}
                    {markMissing &&
                      (markMissing(c.id) ? (
                        <span className="badge-new">{missingLabel}</span>
                      ) : (
                        ownedLabel && <span className="muted small"> · {ownedLabel}</span>
                      ))}
                  </span>
                  <span className="muted small mono">{c.n} dispo</span>
                  <span className="stepper">
                    <button type="button" className="button ghost" aria-label={`Retirer ${c.card.name}`} disabled={n === 0} onClick={() => set(c.id, n - 1)}>
                      −
                    </button>
                    <span className="mono">{n}</span>
                    <button type="button" className="button ghost" aria-label={`Ajouter ${c.card.name}`} disabled={!canAdd} onClick={() => set(c.id, n + 1)}>
                      +
                    </button>
                  </span>
                </li>
              );
            })}
            {shown.length === 0 && <li className="muted small">Aucune carte ne correspond.</li>}
            {shown.length > 60 && <li className="muted small">… et {shown.length - 60} autres : filtre par nom.</li>}
          </ul>
        </>
      )}
    </div>
  );
}

/** La liste de tes doublons, avec un bouton « Offrir » sur chacun (1 exemplaire). */
function GiftPicker({
  cards,
  isNewForThem,
  isTheirFav,
  who,
  busy,
  onOffer,
}: {
  cards: TradeItem[];
  isNewForThem?: (id: number) => boolean;
  isTheirFav?: (id: number) => boolean;
  who: string;
  busy: boolean;
  onOffer: (id: number) => void;
}) {
  const [q, setQ] = useState("");
  const [onlyNew, setOnlyNew] = useState(false);
  const shown = cards.filter(
    (c) => (q.trim().length < 2 || c.card.name.toLowerCase().includes(q.trim().toLowerCase())) && (!onlyNew || isNewForThem?.(c.id)),
  );
  return (
    <div className="trade-picker">
      <div className="gift-filters">
        {cards.length > 8 && (
          <input className="search-input" type="search" placeholder="Filtrer…" aria-label="Filtrer mes doublons" value={q} onChange={(e) => setQ(e.target.value)} />
        )}
        {isNewForThem && (
          <label className="muted small">
            <input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} /> Seulement celles qu&apos;il n&apos;a pas
          </label>
        )}
      </div>
      <ul className="trade-pick-list">
        {shown.slice(0, 60).map((c) => {
          const r = rarityInfo(c.card.rarity);
          return (
            <li key={c.id}>
              <span className="dot" style={{ background: r.color }} />
              <span className="craft-name">
                {c.favorite && <FavStar title="Ta carte favorite" />}
                {c.card.name}
                <span className="muted small"> · {r.label}</span>
                {isTheirFav?.(c.id) && <span className="badge-fav">★ Favori de {who}</span>}
                {isNewForThem &&
                  (isNewForThem(c.id) ? <span className="badge-new">Nouvelle pour {who}</span> : <span className="muted small"> · Il l&apos;a déjà</span>)}
              </span>
              <span className="muted small mono">{c.n} dispo</span>
              <button type="button" className="button" disabled={busy} onClick={() => onOffer(c.id)} aria-label={`Offrir ${c.card.name} à ${who}`}>
                Offrir
              </button>
            </li>
          );
        })}
        {shown.length === 0 && <li className="muted small">Aucune carte ne correspond.</li>}
        {shown.length > 60 && <li className="muted small">… et {shown.length - 60} autres : filtre par nom.</li>}
      </ul>
    </div>
  );
}

/** Petite étoile jaune devant le nom d'une carte favorite. */
function FavStar({ title }: { title: string }) {
  return (
    <span className="fav-star-inline fav-mark" title={title} aria-label={`${title} :`} role="img">
      ★
    </span>
  );
}

/** « Es-tu sûr de vouloir échanger tes favoris ? » avant qu'une carte favorite parte. */
function FavConfirm({ names, gift, busy, onYes, onNo }: { names: string[]; gift?: boolean; busy: boolean; onYes: () => void; onNo: () => void }) {
  const one = names.length === 1;
  const verb = gift ? "offrir" : "échanger";
  return (
    <div className="notice fav-confirm" role="alertdialog" aria-label={gift ? "Confirmer le cadeau d'un favori" : "Confirmer l'échange de favoris"}>
      <p>
        <span className="fav-star-inline" aria-hidden="true">★</span> Es-tu sûr de vouloir {verb} {one ? "ton favori" : "tes favoris"}{" "}
        {names.map((n, i) => (
          <span key={n}>
            {i > 0 && (i === names.length - 1 ? " et " : ", ")}
            <strong>{n}</strong>
          </span>
        ))}{" "}
        ? Tu gardes toujours ton dernier exemplaire.
      </p>
      <div className="row-actions">
        <button type="button" className="button" disabled={busy} onClick={onYes}>
          {gift ? "Oui, je l'offre" : `Oui, ${one ? "je l'échange" : "je les échange"}`}
        </button>
        <button type="button" className="button ghost" onClick={onNo}>
          Non, je garde
        </button>
      </div>
    </div>
  );
}

/** Temps d'attente après la dernière lettre tapée avant de chercher les joueurs (ms). */
const WAIT = 200;

/**
 * Le champ « Nom du joueur » : dès la 1re lettre, les joueurs dont le nom contient ces lettres
 * apparaissent juste en dessous (ceux qui commencent par elles d'abord). Un clic, ou flèches + Entrée, choisit le joueur.
 */
function PlayerSearch({ value, onChange, onPick }: { value: string; onChange: (v: string) => void; onPick: (username: string) => void }) {
  const listId = useId();
  const [items, setItems] = useState<{ username: string; score: number }[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(-1);
  const typed = useRef(false);
  const wanted = value.trim();

  useEffect(() => {
    if (!typed.current || wanted.length < 1) {
      setItems([]);
      setLoading(false);
      return;
    }
    let stale = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      const res = await tradesRequest<{ players: { username: string; score: number }[] }>(`?chercher=${encodeURIComponent(wanted)}`);
      if (stale) return;
      setItems("error" in res ? [] : res.players);
      setActive(-1);
      setLoading(false);
    }, WAIT);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [wanted]);

  const pick = (username: string) => {
    setOpen(false);
    typed.current = false;
    setItems([]);
    onPick(username);
  };
  const show = open && wanted.length >= 1 && typed.current;

  return (
    <div className="player-search">
      <input
        className="search-input"
        type="search"
        placeholder="Nom du joueur…"
        aria-label="Nom d'utilisateur du joueur"
        autoComplete="off"
        role="combobox"
        aria-expanded={show}
        aria-controls={listId}
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        value={value}
        onChange={(e) => {
          typed.current = true;
          onChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          if (!items.length) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((i) => (i + 1) % items.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => (i <= 0 ? items.length - 1 : i - 1));
          } else if (e.key === "Enter" && active >= 0 && items[active]) {
            e.preventDefault();
            pick(items[active].username);
          }
        }}
      />
      {show && (
        // onMouseDown : on choisit avant que le champ perde le focus (sinon la liste se ferme d'abord)
        <div className="suggestions" onMouseDown={(e) => e.preventDefault()}>
          <ul id={listId} role="listbox" aria-label="Joueurs">
            {items.map((p, i) => (
              <li key={p.username} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
                <a
                  href={`/cartes/echanges?avec=${encodeURIComponent(p.username)}`}
                  className={i === active ? "active" : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    pick(p.username);
                  }}
                >
                  <span className="suggestion-placeholder">{p.username.slice(0, 1).toUpperCase()}</span>
                  <span className="suggestion-name">{p.username}</span>
                  <span className="suggestion-year">{p.score.toLocaleString("fr-FR")} pts</span>
                </a>
              </li>
            ))}
          </ul>
          {loading && items.length === 0 && <p className="suggestion-note">Recherche…</p>}
          {!loading && items.length === 0 && <p className="suggestion-note">Aucun joueur trouvé.</p>}
        </div>
      )}
    </div>
  );
}
