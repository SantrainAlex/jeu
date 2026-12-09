"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CardTabs } from "@/components/CardTabs";
import { Icon } from "@/components/Icon";
import { RarityGlyph } from "@/components/RarityGlyph";
import { RARITIES } from "@/lib/cards";
import {
  claimSeasonPrizes,
  cloudEnabled,
  getLeaderboard,
  getMyRank,
  getMySeasonRank,
  getSeasonLeaderboard,
  getSeasonPodiums,
  getUsername,
  useCloud,
  type PodiumRow,
  type RankRow,
  type SeasonPrizeResult,
} from "@/lib/cloud";
import { FINISH_MULTIPLIER, RARITY_POINTS, VITRAIL_POINTS } from "@/lib/score";
import {
  SEASON_REWARDS,
  msUntilSeasonEnd,
  previousSeason,
  rankLabel,
  seasonEndLabel,
  seasonKey,
  seasonLabel,
  seasonShort,
} from "@/lib/seasons";

const fmt = (n: number) => n.toLocaleString("fr-FR");
/** Rang affiché : les trois premiers ont une pastille (or, argent, bronze) avec le numéro, pas seulement une couleur. */
const medal = (rank: number | null) =>
  rank && rank <= 3 ? <span className={`podium podium-${rank}`}>{rank}</span> : rank ? `${rank}` : "–";

type View = "season" | "last" | "all";

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
const rewardText = (r: { packs: number; coins: number }) => `${plural(r.packs, "booster")} et ${fmt(r.coins)} pièces`;

export default function LeaderboardPage() {
  const cloud = useCloud();
  const signedIn = cloud.status === "signedIn";
  const [view, setView] = useState<View>("season");
  const [rows, setRows] = useState<RankRow[] | null>(null);
  const [me, setMe] = useState<RankRow | null>(null);
  const [failed, setFailed] = useState(false);
  const [podiums, setPodiums] = useState<PodiumRow[]>([]);
  const [prizes, setPrizes] = useState<SeasonPrizeResult[]>([]);
  const [myName, setMyName] = useState<string | null>(null);
  // l'heure n'est connue qu'une fois la page ouverte (la page est préparée à l'avance, peut-être un autre mois)
  const [now, setNow] = useState<number | null>(null);

  const current = seasonKey(now ?? Date.now());
  const last = previousSeason(current);
  const month = (key: string) => (now === null ? "" : seasonLabel(key));

  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!cloudEnabled) return;
    getSeasonPodiums().then(setPodiums).catch(() => setPodiums([]));
  }, [current]);

  // le classement affiché (saison en cours, saison dernière ou général)
  useEffect(() => {
    if (!cloudEnabled) return;
    let live = true;
    setRows(null);
    setFailed(false);
    const load = view === "all" ? getLeaderboard(100) : getSeasonLeaderboard(view === "last" ? last : undefined, 100);
    load.then((r) => live && setRows(r)).catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [view, last]);

  // ta place : saison en cours ou classement général (pour la saison dernière, on te retrouve dans la liste)
  useEffect(() => {
    if (!signedIn || view === "last") return setMe(null);
    let live = true;
    (view === "all" ? getMyRank() : getMySeasonRank()).then((r) => live && setMe(r)).catch(() => live && setMe(null));
    return () => {
      live = false;
    };
  }, [signedIn, cloud.userId, view]);

  useEffect(() => {
    if (!signedIn) return setMyName(null);
    getUsername().then(setMyName).catch(() => setMyName(null));
  }, [signedIn, cloud.userId]);

  // récompenses du podium des saisons terminées (une seule fois, vérifiées par le serveur)
  useEffect(() => {
    if (!signedIn) return setPrizes([]);
    claimSeasonPrizes().then(setPrizes);
  }, [signedIn, cloud.userId]);

  /** Les trophées de chaque joueur (nom → saisons sur le podium, de la plus récente à la plus ancienne). */
  const trophies = useMemo(() => {
    const m = new Map<string, PodiumRow[]>();
    for (const p of podiums) m.set(p.username, [...(m.get(p.username) ?? []), p]);
    return m;
  }, [podiums]);

  const seasons = useMemo(() => {
    const m = new Map<string, PodiumRow[]>();
    for (const p of podiums) m.set(p.season, [...(m.get(p.season) ?? []), p]);
    return [...m.entries()].slice(0, 6);
  }, [podiums]);

  const VIEWS: { id: View; label: string }[] = [
    { id: "season", label: now === null ? "Saison en cours" : `Saison de ${seasonLabel(current).split(" ")[0]}` },
    { id: "last", label: now === null ? "Saison dernière" : `Saison de ${seasonLabel(last).split(" ")[0]}` },
    { id: "all", label: "Général" },
  ];

  return (
    <>
      <h1>Classement des collectionneurs</h1>
      <CardTabs active="classement" />

      {prizes.map((p) => (
        <p key={p.season} className="notice season-prize">
          <Icon name="trophy" size={18} />
          <span>
            Bravo ! Tu as fini <strong>{rankLabel(p.rank)}</strong> de la saison de {seasonLabel(p.season)} : tu gagnes{" "}
            <strong>{rewardText(p.reward)}</strong>.
          </span>
        </p>
      ))}

      <section className="season-head" aria-labelledby="season-title">
        <div className="season-title-row">
          <h2 id="season-title">{now === null ? "Saison en cours" : `Saison de ${month(current)}`}</h2>
          {now !== null && <span className="muted small mono">Fin dans {seasonEndLabel(msUntilSeasonEnd(now))}</span>}
        </div>
        <p className="muted">
          Chaque mois, le classement de la saison repart de zéro : tu marques les points de collection que tu gagnes
          pendant le mois. Ton album, lui, ne change pas.
        </p>
        <ul className="season-rewards">
          {([1, 2, 3] as const).map((r) => (
            <li key={r}>
              <span className={`podium podium-${r}`}>{r}</span>
              <span>
                <strong>{rankLabel(r)}</strong> : trophée + {rewardText(SEASON_REWARDS[r])}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {!cloudEnabled ? (
        <p className="notice">Le classement a besoin des comptes en ligne, qui ne sont pas activés sur ce site.</p>
      ) : (
        <>
          <div className="quest-tabs" role="tablist" aria-label="Classement affiché">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={v.id === view}
                className={v.id === view ? "quest-tab active" : "quest-tab"}
                onClick={() => setView(v.id)}
              >
                {v.label}
              </button>
            ))}
          </div>

          <p className="muted small">
            {view === "season"
              ? "Les points gagnés depuis le 1er du mois. Les 3 premiers à la fin du mois (minuit, heure de Paris) remportent les récompenses."
              : view === "last"
                ? `Le classement final de la saison de ${month(last)}.`
                : "Tous les points de ton album, depuis le début."}
          </p>

          {view !== "last" && <MyRank me={me} signedIn={signedIn} season={view === "season"} />}

          {failed ? (
            <p className="notice">Le classement n&apos;est pas disponible pour le moment, réessaie plus tard.</p>
          ) : rows === null ? (
            <p className="muted">Chargement…</p>
          ) : rows.length === 0 ? (
            <p className="muted">
              {view === "season"
                ? "Personne n'a encore marqué de points cette saison. Ouvre un booster pour prendre la tête !"
                : view === "last"
                  ? "Personne n'a marqué de points pendant cette saison."
                  : "Personne n'est encore classé. Choisis ton nom dans ton profil et sois le premier !"}
            </p>
          ) : (
            <table className="rank-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Joueur</th>
                  <th className="num">Points</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.username} className={myName === r.username ? "me" : undefined}>
                    <td className="pos">{medal(r.rank)}</td>
                    <td className="name">
                      {r.username}
                      <Trophies list={r.username ? trophies.get(r.username) : undefined} />
                      {signedIn && r.username && myName !== r.username && (
                        <Link className="rank-trade" href={`/cartes/echanges?avec=${encodeURIComponent(r.username)}`}>
                          Échanger
                        </Link>
                      )}
                    </td>
                    <td className="num">{fmt(r.score)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {seasons.length > 0 && (
            <section className="hall" aria-labelledby="hall-title">
              <h2 id="hall-title">Palmarès des saisons</h2>
              <ul className="hall-list">
                {seasons.map(([season, list]) => (
                  <li key={season} className="hall-season">
                    <strong className="hall-name">{seasonLabel(season)}</strong>
                    <ol className="hall-podium">
                      {list.map((p) => (
                        <li key={p.username}>
                          <span className={`podium podium-${p.rank}`}>{p.rank}</span> {p.username}
                          <span className="muted small mono"> {fmt(p.score)} pts</span>
                        </li>
                      ))}
                    </ol>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <h2>Le barème des points</h2>
      <p className="muted">Chaque carte différente de ton album te rapporte des points selon sa rareté :</p>
      <ul className="points-scale">
        {RARITIES.map((r) => (
          <li key={r.id}>
            <RarityGlyph rarity={r.id} /> {r.label} : <strong>{RARITY_POINTS[r.id]}</strong>
          </li>
        ))}
        <li><RarityGlyph rarity="vitrail" /> Vitrail numéroté : <strong>{VITRAIL_POINTS}</strong></li>
      </ul>
      <p className="muted small">
        Les doublons ne comptent pas. Une carte en finition argent vaut ×{FINISH_MULTIPLIER.argent}, en or ×
        {FINISH_MULTIPLIER.or}. Les points sont calculés par le serveur à partir de ta collection : impossible de tricher.
      </p>
    </>
  );
}

/** Les trophées d'un joueur (les 3 plus récents, puis « +N »). */
function Trophies({ list }: { list?: PodiumRow[] }) {
  if (!list?.length) return null;
  const shown = list.slice(0, 3);
  return (
    <span className="season-badges">
      {shown.map((p) => (
        <span
          key={p.season}
          className={`season-badge season-badge-${p.rank}`}
          title={`${rankLabel(p.rank)} de la saison de ${seasonLabel(p.season)}`}
          aria-label={`${rankLabel(p.rank)} de la saison de ${seasonLabel(p.season)}`}
        >
          <Icon name="trophy" size={12} strokeWidth={2.4} /> {seasonShort(p.season)}
        </span>
      ))}
      {list.length > shown.length && <span className="season-badge">+{list.length - shown.length}</span>}
    </span>
  );
}

function MyRank({ me, signedIn, season }: { me: RankRow | null; signedIn: boolean; season: boolean }) {
  if (!signedIn) {
    return (
      <p className="notice">
        <Link href="/connexion">Connecte-toi</Link> pour voir ta place dans le classement.
      </p>
    );
  }
  if (!me) return null;
  return (
    <div className="rank-me">
      <span className="rank-big">{me.rank ? medal(me.rank) : "–"}</span>
      <div className="rank-text">
        <strong>{me.username ?? "Toi"}</strong> · {fmt(me.score)} point{me.score > 1 ? "s" : ""}
        {season && " cette saison"}
        <div className="muted small">
          {!me.username ? (
            <>
              Tu n&apos;apparais pas encore : <Link href="/profil">choisis ton nom d&apos;utilisateur</Link>.
            </>
          ) : me.score <= 0 ? (
            <>
              Ouvre un <Link href="/cartes">booster</Link> pour {season ? "marquer tes premiers points de la saison" : "entrer dans le classement"}.
            </>
          ) : (
            <>{season ? "Ta place dans la saison en cours." : "Ta place parmi tous les joueurs."}</>
          )}
        </div>
      </div>
    </div>
  );
}
