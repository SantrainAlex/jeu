/**
 * Les défis : de grands objectifs pour toute la vie du compte (ils ne repartent jamais à zéro).
 * Chaque défi a plusieurs paliers (ex. 50, 100, 200 cartes différentes) ; on récupère un palier à la fois,
 * puis le suivant apparaît. Sans dépendance au navigateur, donc testable.
 *
 * Tout se mesure dans la collection (pas les notes, pour ne pas pousser à noter au hasard), et c'est le serveur qui vérifie et donne la récompense.
 */
import type { IconName } from "@/components/Icon";
import type { Rarity } from "./cards";
import { FINISH_ORDER, type Collection, type Finish } from "./data";
import type { Reward } from "./quests";

export type ChallengeId = "album" | "argent" | "argent-epique" | "or" | "diamant" | "epique" | "legendaire" | "boosters" | "vitrail";

type Tier = { goal: number; reward: Reward };
type Challenge = {
  id: ChallengeId;
  icon: IconName;
  label: (n: number) => string;
  /** la valeur actuelle */
  measure: (c: Collection) => number;
  tiers: Tier[];
};

const t = (goal: number, packs: number, coins = 0): Tier => ({ goal, reward: coins ? { packs, coins } : { packs } });
const atLeast = (min: Rarity[]) => (c: Collection) => Object.values(c.cards).filter((o) => min.includes(o.card.rarity)).length;
/** cartes au moins dans cette finition (une carte Or est forcément passée par l'Argent, elle compte encore) */
const finishOrBetter = (f: Finish, min?: Rarity[]) => (c: Collection) =>
  Object.values(c.cards).filter(
    (o) => o.finish && FINISH_ORDER.indexOf(o.finish) >= FINISH_ORDER.indexOf(f) && (!min || min.includes(o.card.rarity)),
  ).length;

export const CHALLENGES: Challenge[] = [
  {
    id: "album",
    icon: "album",
    label: (n) => `Collectionne ${n} cartes différentes`,
    measure: (c) => Object.keys(c.cards).length,
    tiers: [t(50, 1, 50), t(100, 2, 100), t(200, 3, 200), t(350, 4, 300), t(500, 5, 500), t(750, 6, 800), t(1000, 10, 2000)],
  },
  {
    id: "argent",
    icon: "sparkle",
    label: (n) => (n > 1 ? `Passe ${n} cartes en finition Argent (ou mieux)` : "Passe une carte en finition Argent"),
    measure: finishOrBetter("argent"),
    tiers: [t(1, 1, 50), t(3, 1, 100), t(5, 2, 150), t(10, 3, 300), t(25, 5, 600), t(50, 8, 1000)],
  },
  {
    id: "argent-epique",
    icon: "star",
    label: (n) =>
      n > 1 ? `Passe ${n} cartes Épiques ou mieux en finition Argent (ou mieux)` : "Passe une carte Épique ou mieux en finition Argent",
    measure: finishOrBetter("argent", ["epique", "legendaire", "mythique"]),
    tiers: [t(1, 1, 100), t(3, 2, 200), t(5, 3, 400), t(10, 5, 800)],
  },
  {
    id: "or",
    icon: "sparkle",
    label: (n) => (n > 1 ? `Passe ${n} cartes en finition Or (ou Diamant)` : "Passe une carte en finition Or"),
    measure: finishOrBetter("or"),
    // une carte Or demande 5 cartes Argent (25 exemplaires) : paliers plus courts et mieux récompensés
    tiers: [t(1, 2, 200), t(3, 3, 400), t(5, 5, 800), t(10, 10, 2000)],
  },
  {
    id: "diamant",
    icon: "star",
    label: (n) => (n > 1 ? `Passe ${n} cartes en finition Diamant` : "Passe une carte en finition Diamant"),
    measure: finishOrBetter("diamant"),
    // 125 exemplaires d'une même carte : un défi pour les plus acharnés
    tiers: [t(1, 10, 2000), t(3, 20, 5000)],
  },
  {
    id: "epique",
    icon: "star",
    label: (n) => `Possède ${n} cartes Épiques ou mieux différentes`,
    measure: atLeast(["epique", "legendaire", "mythique"]),
    tiers: [t(3, 1, 100), t(10, 2, 200), t(20, 3, 400), t(40, 5, 800)],
  },
  {
    id: "legendaire",
    icon: "sparkle",
    label: (n) => (n > 1 ? `Possède ${n} cartes Légendaires ou mieux différentes` : "Possède une carte Légendaire ou mieux"),
    measure: atLeast(["legendaire", "mythique"]),
    tiers: [t(1, 2, 200), t(3, 3, 400), t(5, 5, 600), t(10, 8, 1000)],
  },
  {
    id: "boosters",
    icon: "booster",
    label: (n) => `Ouvre ${n} boosters au total`,
    measure: (c) => c.packsOpened,
    tiers: [t(50, 1, 50), t(100, 2, 100), t(250, 3, 250), t(500, 5, 500), t(1000, 8, 1000), t(2000, 12, 2000)],
  },
  {
    id: "vitrail",
    icon: "image",
    label: () => "Obtiens un vitrail numéroté",
    measure: (c) => c.vitraux.length,
    tiers: [t(1, 5, 500)],
  },
];

export const CHALLENGE_IDS = CHALLENGES.map((c) => c.id);
export const isChallengeId = (x: unknown): x is ChallengeId => CHALLENGE_IDS.includes(x as ChallengeId);

export type ChallengeView = {
  id: ChallengeId;
  icon: IconName;
  label: string;
  goal: number;
  progress: number;
  reward: Reward;
  done: boolean;
  /** palier en cours (à partir de 1) et nombre de paliers */
  tier: number;
  tiers: number;
  /** tous les paliers sont récupérés */
  finished: boolean;
};

/** Où en est chaque défi (le palier pas encore récupéré, ou le dernier si tout est fini). */
export function challengeBoard(c: Collection): ChallengeView[] {
  return CHALLENGES.map((ch) => {
    const claimed = Math.min(ch.tiers.length, c.challenges?.[ch.id] ?? 0);
    const finished = claimed >= ch.tiers.length;
    const tier = ch.tiers[finished ? ch.tiers.length - 1 : claimed];
    const value = ch.measure(c);
    return {
      id: ch.id,
      icon: ch.icon,
      label: ch.label(tier.goal),
      goal: tier.goal,
      progress: Math.min(tier.goal, value),
      reward: tier.reward,
      done: value >= tier.goal,
      tier: finished ? ch.tiers.length : claimed + 1,
      tiers: ch.tiers.length,
      finished,
    };
  });
}

/** Récupère le palier en cours d'un défi. Renvoie null s'il n'est pas atteint ou si tout est déjà récupéré. */
export function claimChallenge(c: Collection, id: ChallengeId): { collection: Collection; reward: Reward } | null {
  const ch = challengeBoard(c).find((x) => x.id === id);
  if (!ch || ch.finished || !ch.done) return null;
  const { packs = 0, coins = 0 } = ch.reward;
  return {
    reward: ch.reward,
    collection: {
      ...c,
      extraPacks: (c.extraPacks ?? 0) + packs,
      coinsEarned: c.coinsEarned + coins,
      challenges: { ...c.challenges, [id]: ch.tier },
    },
  };
}
