import { bestRarity, type Card, type Rarity } from "./cards";
import { copies, type OwnedCard } from "./data";

/** Où ranger une carte de l'album : une rareté du catalogue actuel, ou « plus dans les boosters ». */
export type AlbumGroup = Rarity | "ancienne";

/**
 * Le catalogue des boosters change avec la popularité des jeux : une carte gagnée il y a longtemps
 * peut ne plus y être, ou avoir changé de rareté. Pour que « 540/560 » ait un sens, on compte une carte
 * dans une rareté seulement si elle est dans le catalogue actuel. Sa rareté est celle de ta carte, ou celle du
 * catalogue si elle est plus haute : une carte possédée ne baisse jamais de rareté.
 * Les autres vont dans « ancienne ». Sans catalogue (pas encore chargé), on garde la rareté de la carte.
 */
export function albumGroup(card: Card, pool: Map<number, Card> | null): AlbumGroup {
  if (!pool || pool.size === 0) return card.rarity;
  const fresh = pool.get(card.id);
  return fresh ? bestRarity(card.rarity, fresh.rarity) : "ancienne";
}

/** Compteurs de l'album : possédées / total pour chaque rareté, cartes hors catalogue, doublons. */
export function albumStats(owned: OwnedCard[], pool: Card[] | null) {
  const map = pool && pool.length ? new Map(pool.map((c) => [c.id, c])) : null;
  const held = owned.filter((o) => copies(o) >= 1);
  const byGroup = new Map<AlbumGroup, number>();
  for (const o of held) {
    const g = albumGroup(o.card, map);
    byGroup.set(g, (byGroup.get(g) ?? 0) + 1);
  }
  // le total d'une rareté : les cartes du catalogue qui ont cette rareté chez toi (une carte que tu as gardée plus
  // rare que dans le catalogue compte dans sa rareté à toi), pour ne jamais avoir plus de possédées que le total
  const mine = new Map<number, Rarity>();
  for (const o of held) {
    const g = albumGroup(o.card, map);
    if (g !== "ancienne") mine.set(o.card.id, g);
  }
  const totals = new Map<Rarity, number>();
  for (const c of pool ?? []) {
    const r = mine.get(c.id) ?? c.rarity;
    totals.set(r, (totals.get(r) ?? 0) + 1);
  }
  const old = byGroup.get("ancienne") ?? 0;
  return {
    /** Cartes différentes que tu as encore. */
    held: held.length,
    /** Parmi elles, celles du catalogue actuel (jamais plus que la taille du catalogue). */
    inPool: held.length - old,
    /** Celles qui ne sortent plus des boosters. */
    old,
    rarity: (r: Rarity) => ({ owned: byGroup.get(r) ?? 0, total: totals.get(r) ?? 0 }),
    duplicates: held.reduce((s, o) => s + copies(o) - 1, 0),
  };
}
