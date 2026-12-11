/** « Pokémon : Légendes » → « pokemon legendes » (minuscules, sans accents ni ponctuation), pour les recherches par nom. */
export const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
