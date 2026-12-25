// Domaines et Cadastre (DÉMO) — données SYNTHÉTIQUES et logique de consultation.
// Ce n'est PAS le registre officiel. Aucun de ces dossiers n'existe. Seule une réquisition
// officielle aux Domaines et au Cadastre fait foi (Ordonnance n°2020-014, art. 190).
//
// Le site principal Parcelle Fiable n'envoie jamais le numéro du titre : il envoie (ou compare
// localement) une EMPREINTE = 16 premiers caractères hexadécimaux de
// SHA-256(SEL_PUBLIC + numéro normalisé). Limite assumée : un numéro court peut être
// retrouvé par force brute à partir de l'empreinte ; en production, la vérification se
// ferait dans la fenêtre du partenaire ou par réquisition papier.

export const SEL_PUBLIC = "parcelle-sure-demo-v1|";

export const AVERTISSEMENT = {
  fr: "DÉMONSTRATION : registre fictif, données synthétiques. Seule la réquisition officielle aux Domaines et au Cadastre fait foi (Ordonnance n°2020-014, art. 190).",
  en: "DEMONSTRATION: fictitious registry, synthetic data. Only an official request to the Land Registry is authoritative (Ordinance 2020-014, art. 190).",
};

/** Normalise un numéro de titre : majuscules, sans espaces ni préfixe « TF », « N° ». */
export function normaliserNumeroTf(numero) {
  let s = String(numero ?? "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  // Préfixes : « TITRE FONCIER », « TF », « T.F. », puis « N° », « NO », « NUMERO ».
  s = s.replace(/^(TITRE\s+FONCIER|T\.?\s?F\.?)(?=[\s.:°N\d-]|$)\s*/, "");
  s = s.replace(/^(N\s?°|NO\.?|N\.|NUMERO)\s*/, "");
  // Séparateurs ignorés : espaces, tirets, points, deux-points.
  return s.replace(/[^A-Z0-9/]/g, "").slice(0, 40);
}

/** Empreinte d'un numéro de titre (16 caractères hexadécimaux). Navigateur et Node >= 20. */
export async function empreinteTf(numero) {
  const norm = normaliserNumeroTf(numero);
  if (!norm) return null;
  const bytes = new TextEncoder().encode(SEL_PUBLIC + norm);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

// 20 dossiers synthétiques. Les numéros « DEMO-10xx » sont publics : ils servent à essayer.
export const DOSSIERS = [
  { numero_demo: "DEMO-1001", commune: "Kati", superficie_m2: 300, statut: "inscrit", charges: [] },
  { numero_demo: "DEMO-1002", commune: "Kati", superficie_m2: 400, statut: "double_attribution_signalee", charges: [] },
  { numero_demo: "DEMO-1003", commune: "Bamako Commune VI", superficie_m2: 250, statut: "inscrit", charges: [] },
  { numero_demo: "DEMO-1004", commune: "Bamako Commune V", superficie_m2: 300, statut: "inscrit", charges: ["hypotheque"] },
  { numero_demo: "DEMO-1005", commune: "Kalaban Coro", superficie_m2: 360, statut: "inscrit", charges: [] },
  { numero_demo: "DEMO-1006", commune: "Kati", superficie_m2: 500, statut: "litige_pendant", charges: [] },
  { numero_demo: "DEMO-1007", commune: "Baguineda", superficie_m2: 600, statut: "inscrit", charges: [] },
  { numero_demo: "DEMO-1008", commune: "Bamako Commune I", superficie_m2: 200, statut: "mutation_heritiers_en_cours", charges: [] },
  { numero_demo: "DEMO-1009", commune: "Siby", superficie_m2: 900, statut: "inscrit", charges: [] },
  { numero_demo: "DEMO-1010", commune: "Kati", superficie_m2: 300, statut: "double_attribution_signalee", charges: [] },
  { numero_demo: "DEMO-1011", commune: "Bamako Commune IV", superficie_m2: 280, statut: "inscrit", charges: [] },
  { numero_demo: "DEMO-1012", commune: "Kalaban Coro", superficie_m2: 300, statut: "inscrit", charges: ["hypotheque"] },
  { numero_demo: "DEMO-1013", commune: "Kati", superficie_m2: 450, statut: "inscrit", charges: [] },
  { numero_demo: "DEMO-1014", commune: "Bamako Commune VI", superficie_m2: 300, statut: "litige_pendant", charges: [] },
  { numero_demo: "DEMO-1015", commune: "Mandé", superficie_m2: 1000, statut: "inscrit", charges: [] },
  { numero_demo: "DEMO-1016", commune: "Kati", superficie_m2: 350, statut: "double_attribution_signalee", charges: [] },
  { numero_demo: "DEMO-1017", commune: "Bamako Commune II", superficie_m2: 220, statut: "inscrit", charges: [] },
  { numero_demo: "DEMO-1018", commune: "Baguineda", superficie_m2: 500, statut: "inscrit", charges: [] },
  { numero_demo: "DEMO-1019", commune: "Kati", superficie_m2: 300, statut: "inscrit", charges: ["saisie"] },
  { numero_demo: "DEMO-1020", commune: "Bamako Commune III", superficie_m2: 260, statut: "inscrit", charges: [] },
];

export const STATUTS = {
  inscrit: { fr: "Titre inscrit au registre (démo), aucune alerte.", en: "Title registered (demo), no alert." },
  double_attribution_signalee: { fr: "ALERTE : double attribution signalée sur cette parcelle (démo).", en: "ALERT: double allocation reported on this plot (demo)." },
  litige_pendant: { fr: "ALERTE : litige en cours devant le tribunal (démo).", en: "ALERT: court case pending (demo)." },
  mutation_heritiers_en_cours: { fr: "Mutation au nom des héritiers en cours (démo) : le vendeur doit avoir un jugement d'hérédité.", en: "Transfer to heirs in progress (demo): the seller needs an inheritance judgment." },
};

export const CHARGES = {
  hypotheque: { fr: "hypothèque inscrite", en: "mortgage registered" },
  saisie: { fr: "saisie inscrite", en: "seizure registered" },
};

let registreCache = null;

/** Registre indexé par empreinte (calculé une fois). */
export async function registre() {
  if (!registreCache) {
    const entries = await Promise.all(DOSSIERS.map(async (d) => [await empreinteTf(d.numero_demo), d]));
    registreCache = new Map(entries);
  }
  return registreCache;
}

/** Les données publiques exportées en JSON (aucun numéro n'est nécessaire au site principal). */
export async function exportPublic() {
  const reg = await registre();
  const dossiers = {};
  for (const [emp, d] of reg) {
    dossiers[emp] = { commune: d.commune, superficie_m2: d.superficie_m2, statut: d.statut, charges: d.charges };
  }
  return {
    service: "domaines_cadastre_demo",
    statut: "DÉMONSTRATION — données synthétiques",
    avertissement: AVERTISSEMENT,
    empreinte: "16 premiers hex de SHA-256(\"" + SEL_PUBLIC + "\" + numéro normalisé)",
    statuts: STATUTS,
    charges: CHARGES,
    dossiers,
  };
}

/**
 * Consulter le registre de démonstration avec une empreinte.
 * @returns {{ok: boolean, reason?: string, ...}}
 */
export async function consulterRegistre({ empreinte_tf, commune } = {}, lang = "fr") {
  const L = lang === "en" ? "en" : "fr";
  if (typeof empreinte_tf !== "string" || !/^[0-9a-f]{16}$/.test(empreinte_tf)) {
    return {
      ok: false,
      reason: L === "fr"
        ? "Aucune empreinte privée reçue. Le numéro du titre ne passe jamais par l'IA : le site Parcelle Fiable joint son empreinte en privé, ou tapez un numéro de démonstration dans le formulaire de cette page."
        : "No private fingerprint received. The title number never goes through the AI: Parcelle Fiable attaches its fingerprint privately, or type a demo number in this page's form.",
      avertissement: AVERTISSEMENT[L],
    };
  }
  const reg = await registre();
  const d = reg.get(empreinte_tf);
  if (!d) {
    return {
      ok: true, trouve: false, statut_demo: "DÉMONSTRATION",
      resultat: L === "fr" ? "Inconnu du registre de démonstration. Cela ne prouve rien : faites la réquisition officielle." : "Not in the demo registry. This proves nothing: make the official request.",
      avertissement: AVERTISSEMENT[L],
    };
  }
  const communeDiffere = typeof commune === "string" && commune.trim() !== ""
    && commune.trim().toLowerCase() !== d.commune.toLowerCase();
  return {
    ok: true,
    trouve: true,
    statut_demo: "DÉMONSTRATION",
    commune_registre: d.commune,
    commune_differe: communeDiffere,
    superficie_m2: d.superficie_m2,
    statut: d.statut,
    resultat: STATUTS[d.statut][L],
    alerte: d.statut !== "inscrit" || d.charges.length > 0,
    charges: d.charges.map((c) => CHARGES[c][L]),
    avertissement: AVERTISSEMENT[L],
  };
}
