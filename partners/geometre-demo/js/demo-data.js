// Géomètre (DÉMO) — cabinet fictif. Comparaison de surfaces et servitudes de zones
// SYNTHÉTIQUES (quartiers inventés « Zone démo … »). Aucune donnée réelle de terrain.

export const AVERTISSEMENT = {
  fr: "DÉMONSTRATION : cabinet de géomètre fictif, zones inventées. Seul un bornage contradictoire par un géomètre agréé, sur le terrain, fait foi.",
  en: "DEMONSTRATION: fictitious surveyor, invented zones. Only an on-site boundary survey by a licensed surveyor is authoritative.",
};

/** Tolérance de la démo pour un écart de surface (convention de démonstration, pas une norme). */
export const TOLERANCE_PCT = 5;

export const ZONES = [
  { commune: "Kati", quartier: "Zone démo Kati-Marigot", contraintes: [{ type: "marigot", distance_m: 6, note: "Couloir de marigot fictif : bande de 10 m non constructible dans cette démo (règle PS-14 de Parcelle Fiable)." }] },
  { commune: "Kati", quartier: "Zone démo Kati-Ligne", contraintes: [{ type: "ligne_haute_tension", distance_m: 12, note: "Ligne haute tension fictive : couloir à laisser libre." }] },
  { commune: "Kati", quartier: "Zone démo Kati-Plateau", contraintes: [] },
  { commune: "Kalaban Coro", quartier: "Zone démo Kalaban-Bas", contraintes: [{ type: "zone_inondable", note: "Zone basse fictive inondée en saison des pluies : remblai, drainage et fondations adaptées." }] },
  { commune: "Bamako Commune VI", quartier: "Zone démo Fleuve", contraintes: [{ type: "fleuve", distance_m: 18, note: "Berge fictive du fleuve : bande de 25 m du domaine public (règle PS-15)." }] },
  { commune: "Bamako Commune VI", quartier: "Zone démo Route", contraintes: [{ type: "emprise_route", note: "Emprise fictive d'une voie prévue : parcelle à exclure." }] },
  { commune: "Baguineda", quartier: "Zone démo Baguineda-Centre", contraintes: [] },
];

/** Compare la surface du titre et la surface mesurée. */
export function comparerSurface({ surface_titre_m2, surface_mesuree_m2 } = {}) {
  for (const [nom, v] of [["surface_titre_m2", surface_titre_m2], ["surface_mesuree_m2", surface_mesuree_m2]]) {
    if (typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v > 1000000) {
      return { ok: false, reason: `${nom} doit être un nombre de m² entre 1 et 1 000 000.`, field: nom };
    }
  }
  const ecart = Math.round((Math.abs(surface_mesuree_m2 - surface_titre_m2) / surface_titre_m2) * 1000) / 10;
  const concordant = ecart <= TOLERANCE_PCT;
  return {
    ok: true,
    statut_demo: "DÉMONSTRATION",
    surface_titre_m2,
    surface_mesuree_m2,
    ecart_pct: ecart,
    tolerance_demo_pct: TOLERANCE_PCT,
    concordant,
    conseil: concordant
      ? "Écart faible dans cette démo. Faites quand même borner la parcelle avant de payer."
      : "Écart important : demandez un bornage contradictoire (vendeur, acheteur, voisins) avant de payer.",
    avertissement: AVERTISSEMENT.fr,
  };
}

function norm(s) {
  return String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

/** Servitudes connues (fictives) d'une commune, ou d'une zone de démo précise. */
export function servitudesZone({ commune, quartier } = {}) {
  if (typeof commune !== "string" || !commune.trim()) {
    return { ok: false, reason: "Indiquez la commune (par exemple Kati).", field: "commune" };
  }
  const zonesCommune = ZONES.filter((z) => norm(z.commune) === norm(commune));
  const choisies = quartier ? zonesCommune.filter((z) => norm(z.quartier) === norm(quartier)) : zonesCommune;
  return {
    ok: true,
    statut_demo: "DÉMONSTRATION",
    commune,
    quartier: quartier ?? null,
    connu: choisies.length > 0,
    zones: choisies.map((z) => ({ quartier: z.quartier, contraintes: z.contraintes })),
    message: choisies.length
      ? "Zones fictives de la démo : vérifiez sur le terrain avec un géomètre agréé."
      : "Aucune zone de démo pour cette recherche. Cela ne prouve rien : faites vérifier sur le terrain.",
    avertissement: AVERTISSEMENT.fr,
  };
}

export function exportPublic() {
  return { service: "geometre_demo", statut: "DÉMONSTRATION — données synthétiques", avertissement: AVERTISSEMENT, tolerance_demo_pct: TOLERANCE_PCT, zones: ZONES };
}
