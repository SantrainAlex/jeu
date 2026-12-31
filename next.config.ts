import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // l'ancien calendrier de l'Avent (retiré le 1er janvier 2027) : les liens gardés mènent aux boosters
  redirects: async () => [{ source: "/cartes/calendrier", destination: "/cartes", permanent: false }],
};

export default nextConfig;
