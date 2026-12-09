"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

const TABS = [
  { key: "boosters", label: "Boosters", href: "/cartes" },
  { key: "album", label: "Mon album", href: "/cartes/album" },
  { key: "atelier", label: "Atelier", href: "/cartes/atelier" },
  { key: "echanges", label: "Échanges", href: "/cartes/echanges" },
  { key: "classement", label: "Classement", href: "/cartes/classement" },
  { key: "avent", label: "Calendrier de l'Avent", href: "/cartes/calendrier" },
] as const;

/** Onglets de la partie cartes : boosters, album, atelier, échanges, classement et calendrier de l'Avent. */
export function CardTabs({ active }: { active: (typeof TABS)[number]["key"] }) {
  const nav = useRef<HTMLElement>(null);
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
        </Link>
      ))}
    </nav>
  );
}
