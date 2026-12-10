import { badgeText } from "@/lib/news";

/** Petite pastille ronde avec un nombre (« 2 », « 9+ ») ; rien quand il n'y a rien de nouveau. */
export function NewsBadge({ count, label }: { count: number; label?: string }) {
  if (count <= 0) return null;
  const text = label ?? `${count} nouveauté${count > 1 ? "s" : ""}`;
  return (
    <span className="news-badge" title={text}>
      <span aria-hidden="true">{badgeText(count)}</span>
      <span className="sr-only">, {text}</span>
    </span>
  );
}
