"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { NewsBadge } from "./NewsBadge";
import type { CardNews } from "@/lib/news";
import { useCardNews } from "@/lib/useCardNews";

const TABS = [
  { key: "boosters", label: "Boosters", href: "/cartes", news: "boosters" },
  { key: "album", label: "Mon album", href: "/cartes/album" },
  { key: "atelier", label: "Atelier", href: "/cartes/atelier" },
  { key: "echanges", label: "Échanges", href: "/cartes/echanges", news: "echanges" },
  { key: "classement", label: "Classement", href: "/cartes/classement" },
  { key: "avent", label: "Calendrier de l'Avent", href: "/cartes/calendrier", news: "avent" },
] as const satisfies readonly { key: string; label: string; href: string; news?: keyof CardNews }[];

/** Ce que dit la pastille de chaque onglet, lu à voix haute. */
const NEWS_LABEL: Partial<Record<keyof CardNews, (n: number) => string>> = {
  boosters: (n) => `${n} booster${n > 1 ? "s" : ""} ou récompense${n > 1 ? "s" : ""} à récupérer`,
  echanges: (n) => `${n} offre${n > 1 ? "s" : ""} ou cadeau${n > 1 ? "x" : ""} à voir`,
  avent: (n) => `${n} case${n > 1 ? "s" : ""} à ouvrir`,
};

/** Onglets de la partie cartes : boosters, album, atelier, échanges, classement et calendrier de l'Avent. */
export function CardTabs({ active }: { active: (typeof TABS)[number]["key"] }) {
  const nav = useRef<HTMLElement>(null);
  // pastilles « 2 », « 5 »… : ce qui attend sur chaque onglet (offres reçues, cases à ouvrir…)
  const news = useCardNews();
  // sur téléphone, les onglets défilent : on montre celui de la page (ex. le calendrier, tout au bout)
  useEffect(() => {
    const el = nav.current;
    const tab = el?.querySelector<HTMLElement>(".tab.active");
    if (!el || !tab || el.scrollWidth <= el.clientWidth) return;
    const box = el.getBoundingClientRect();
    const t = tab.getBoundingClientRect();
    el.scrollLeft += t.left - box.left - (box.width - t.width) / 2;
  }, [active]);
  return (
    <nav ref={nav} className="tabs" aria-label="Cartes">
      {TABS.map((t) => (
        <Link key={t.key} href={t.href} className={t.key === active ? "tab active" : "tab"} aria-current={t.key === active ? "page" : undefined}>
          {t.label}
          {"news" in t && <NewsBadge count={news[t.news]} label={NEWS_LABEL[t.news]?.(news[t.news])} />}
        </Link>
      ))}
    </nav>
  );
}
