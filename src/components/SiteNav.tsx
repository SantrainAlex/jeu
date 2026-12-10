"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { AccountLink } from "./AccountLink";
import { HeaderSearch, HeaderSearchFallback } from "./HeaderSearch";
import { SITE_NAME } from "@/lib/site";
import { useCardNews } from "@/lib/useCardNews";
import { Icon, type IconName } from "./Icon";
import { Logo } from "./Logo";
import { NewsBadge } from "./NewsBadge";
import { SoundButton } from "./SoundButton";

type Item = { href: string; label: string; icon: IconName; match: (p: string) => boolean };

const ITEMS: Item[] = [
  { href: "/", label: "Jeux", icon: "gamepad", match: (p) => p === "/" || p.startsWith("/plateforme") },
  { href: "/recommandations", label: "Pour toi", icon: "sparkle", match: (p) => p.startsWith("/recommandations") },
  { href: "/cartes", label: "Cartes", icon: "cards", match: (p) => p.startsWith("/cartes") },
  { href: "/mes-notes", label: "Mes notes", icon: "notes", match: (p) => p.startsWith("/mes-notes") },
  { href: "/profil", label: "Profil", icon: "user", match: (p) => p.startsWith("/profil") || p.startsWith("/connexion") },
];

/** En-tête fixe (ordinateur) et barre d'onglets en bas de l'écran (téléphone). */
export function SiteNav() {
  const path = usePathname() ?? "/";
  // pastille sur « Cartes » : tout ce qui attend dans la partie cartes (c'est le menu qui redemande au serveur)
  const news = useCardNews({ poll: true });
  const badge = (it: Item) =>
    it.href === "/cartes" ? <NewsBadge count={news.total} label={`${news.total} nouveauté${news.total > 1 ? "s" : ""} dans les cartes`} /> : null;
  return (
    <>
      <header className="site-header">
        <Link href="/" className="brand" aria-label={`${SITE_NAME}, accueil`}>
          <Logo size={28} />
        </Link>
        <nav className="top-nav" aria-label="Navigation principale">
          {ITEMS.map((it) => (
            <Link key={it.href} href={it.href} className={it.match(path) ? "active" : undefined} aria-current={it.match(path) ? "page" : undefined}>
              <Icon name={it.icon} size={18} />
              {it.label}
              {badge(it)}
            </Link>
          ))}
        </nav>
        <Suspense fallback={<HeaderSearchFallback />}>
          <HeaderSearch />
        </Suspense>
        <SoundButton />
        <AccountLink />
      </header>
      <nav className="tab-bar" aria-label="Navigation">
        {ITEMS.map((it) => (
          <Link key={it.href} href={it.href} className={it.match(path) ? "active" : undefined} aria-current={it.match(path) ? "page" : undefined}>
            <Icon name={it.icon} size={22} />
            <span>{it.label}</span>
            {badge(it)}
          </Link>
        ))}
      </nav>
    </>
  );
}
