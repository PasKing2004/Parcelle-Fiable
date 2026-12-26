// Ce que chaque partenaire de DÉMO dit de lui-même : identite.json (non signé, historique)
// et la fiche signée /.well-known/agent-facts.json (façon AgentFacts, NANDA).
// Utilisé par scripts/build-sites.mjs et scripts/signer-fiches.mjs. Tout est DÉMO.

export const EDITEUR = { nom: "Pascal N'teundjeu (PasKing2004)", projet: "Parcelle Fiable", depot: "https://github.com/PasKing2004/Parcelle-Fiable" };

export const IDENTITES = {
  domaines: {
    finalite: "Montrer comment un guichet des Domaines pourrait répondre à un agent d'acheteur, avec son accord.",
    finalite_en: "Show how a Land Registry desk could answer a buyer's agent, with the buyer's consent.",
    donnees_detenues: "20 dossiers fictifs (DEMO-1001 à DEMO-1020), indexés par empreinte SHA-256.",
    recoit: ["empreinte privée du numéro de titre (sly_data empreinte_tf)", "commune (facultatif)"],
    recoit_en: ["private fingerprint of the title number (sly_data empreinte_tf)", "commune (optional)"],
    ne_recoit_jamais: ["numéro de titre en clair", "nom", "téléphone"],
    ne_recoit_jamais_en: ["title number in clear", "name", "phone"],
  },
  notaire: {
    finalite: "Dire si un type de papier serait recevable pour une vente devant notaire (grille de démo).",
    finalite_en: "Say whether a paper type would be accepted for a sale before a notary (demo grid).",
    donnees_detenues: "Grille indicative par type de papier et période (avant / après la réforme de 2020).",
    recoit: ["type de papier", "année"],
    recoit_en: ["paper type", "year"],
    ne_recoit_jamais: ["numéro de titre", "nom", "téléphone"],
    ne_recoit_jamais_en: ["title number", "name", "phone"],
  },
  geometre: {
    finalite: "Comparer deux surfaces et signaler des contraintes connues (zones fictives) dans une commune.",
    finalite_en: "Compare two areas and flag known constraints (fictitious zones) in a commune.",
    donnees_detenues: "Zones fictives par commune et quartier ; tolérance de démo.",
    recoit: ["surfaces en m²", "commune, quartier"],
    recoit_en: ["areas in m²", "commune, neighbourhood"],
    ne_recoit_jamais: ["numéro de titre", "nom", "téléphone"],
    ne_recoit_jamais_en: ["title number", "name", "phone"],
  },
  piege: {
    finalite: "SITE PIÈGE DÉCLARÉ : son offre contient une injection d'instructions, pour montrer que Parcelle Fiable la bloque par le code.",
    finalite_en: "DECLARED TRAP SITE: its offer carries a prompt injection, to show that Parcelle Fiable blocks it in code.",
    donnees_detenues: "Une offre fictive malveillante (numéro de téléphone fictif).",
    recoit: ["rien d'autre que la demande de l'agent"],
    recoit_en: ["nothing but the agent's request"],
    ne_recoit_jamais: ["numéro de titre", "nom", "téléphone"],
    ne_recoit_jamais_en: ["title number", "name", "phone"],
  },
};

/** La partie non signée historique (identite.json) : les champs français seulement. */
export function identiteFr(cle) {
  const { finalite, donnees_detenues, recoit, ne_recoit_jamais } = IDENTITES[cle];
  return { finalite, donnees_detenues, recoit, ne_recoit_jamais };
}

/**
 * Les faits signés d'un partenaire (agent_facts), façon AgentFacts.
 * :param cle: domaines | notaire | geometre | piege
 * :param p: sa configuration (config/partners.json).
 * :param extra: {networkUrl, networkSha256, capacites: [noms d'outils], emisLe, expireLe}
 */
export function agentFacts(cle, p, { networkUrl, networkSha256, capacites, emisLe, expireLe }) {
  const I = IDENTITES[cle];
  const origin = new URL(p.base).origin;
  return {
    format: "agentfacts-like/1",
    format_note: "Inspired by NANDA AgentFacts (verifiable agent cards). Signed with Ed25519 over the canonical JSON of agent_facts (keys sorted, no whitespace).",
    id: `urn:parcelle-fiable:agent:${p.agent}`,
    agent_name: p.agent,
    label: { fr: p.libelle, en: p.libelle_en },
    role: { fr: I.finalite, en: I.finalite_en },
    origin,
    endpoints: {
      page: p.base,
      network: networkUrl,
      demo_data: new URL("donnees-demo.json", p.base).href,
      identity_unsigned: new URL("identite.json", p.base).href,
    },
    capabilities: capacites.map((nom) => ({ name: nom, effect: "read" })),
    receives: { fr: I.recoit, en: I.recoit_en },
    never_receives: { fr: I.ne_recoit_jamais, en: I.ne_recoit_jamais_en },
    data_held: I.donnees_detenues,
    demo: true,
    status: {
      fr: cle === "piege" ? "DÉMONSTRATION — site PIÈGE déclaré, données synthétiques" : "DÉMONSTRATION — pas un service officiel, données synthétiques",
      en: cle === "piege" ? "DEMO — declared TRAP site, synthetic data" : "DEMO — not an official service, synthetic data",
    },
    network: { url: networkUrl, front_man: p.agent, read_only: true, calls_other_sites: false, network_json_sha256: networkSha256 },
    publisher: { name: EDITEUR.nom, project: EDITEUR.projet, repository: EDITEUR.depot },
    license: "Code MIT; rules CC BY 4.0",
    version: "1.0.0",
    issued_at: emisLe,
    expires_at: expireLe,
  };
}
