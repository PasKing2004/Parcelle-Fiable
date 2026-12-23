// Lectures partagées par le guichet « Domaines et Cadastre (DÉMO) » avec les autres sites
// agentiques. Elles tournent dans un cadre caché sur l'origine de ce site, sans page.
// Les données sont fictives et publiques : callerOrigins "*".
import { consulterRegistre, AVERTISSEMENT, DOSSIERS, STATUTS } from "../js/demo-data.js";

export class DomainesActions {
  static PAGE = new URL("../index.html", import.meta.url).href;
  static IDENTITE = new URL("../identite.json", import.meta.url).href;

  /**
   * :param availability: "local-only" for this page's assistant, "bridge" for other sites.
   */
  static definitions(availability) {
    const shared = availability === "bridge" ? { availability: "bridge", callerOrigins: ["*"] } : {};
    return [
      {
        name: "presenter_service_demo",
        description: "Read what this DEMO land-registry desk is, what it can answer, the demo title numbers to try and its page link. Changes nothing. Call it before answering a general question.",
        effect: "read",
        ...shared,
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        execute: DomainesActions.presenter,
      },
      {
        name: "consulter_registre_demo",
        description: "Look up one plot in the DEMO registry (synthetic data) with the private title fingerprint the calling site attached as sly_data. Never ask for the title number: it never goes through the AI. Returns found or not, status (double allocation, court case, mortgage), area, and the reminder that only the official request is authoritative. Changes nothing.",
        effect: "read",
        ...shared,
        slyData: { reads: ["empreinte_tf"] },
        inputSchema: {
          type: "object",
          additionalProperties: false,
          properties: {
            commune: { type: "string", maxLength: 80, description: "The commune the buyer gave (e.g. Kati), to compare with the registry. Optional." },
          },
        },
        execute: DomainesActions.consulter,
      },
    ];
  }

  static presenter() {
    return {
      service: "Domaines et Cadastre (DÉMO)",
      statut: "DÉMONSTRATION — pas un service officiel, données synthétiques",
      peut_repondre: [
        "état d'une parcelle du registre fictif (inscrite, double attribution signalée, litige, mutation en cours, charges)",
        "rappel : seule la réquisition officielle aux Domaines et au Cadastre fait foi (art. 190)",
      ],
      ne_peut_pas: ["dire qui est le vrai propriétaire", "consulter le vrai registre", "recevoir un numéro de titre en clair"],
      numeros_demo_a_essayer: DOSSIERS.map((d) => d.numero_demo),
      statuts_possibles: Object.fromEntries(Object.entries(STATUTS).map(([k, v]) => [k, v.fr])),
      page: DomainesActions.PAGE,
      fiche_identite: DomainesActions.IDENTITE,
      avertissement: AVERTISSEMENT.fr,
    };
  }

  static consulter(args, context) {
    return consulterRegistre({ empreinte_tf: context?.slyData?.empreinte_tf, commune: args?.commune });
  }
}

export function registerActions(actions) {
  for (const definition of DomainesActions.definitions("bridge")) actions.register(definition);
}
