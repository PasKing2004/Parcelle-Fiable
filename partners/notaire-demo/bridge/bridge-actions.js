// Lectures partagées par l'étude « Notaire (DÉMO) » avec les autres sites agentiques.
// Données fictives et publiques : callerOrigins "*".
import { verifierActe, AVERTISSEMENT, TYPES } from "../js/demo-data.js";

export class NotaireActions {
  static PAGE = new URL("../index.html", import.meta.url).href;
  static IDENTITE = new URL("../identite.json", import.meta.url).href;

  static definitions(availability) {
    const shared = availability === "bridge" ? { availability: "bridge", callerOrigins: ["*"] } : {};
    return [
      {
        name: "presenter_service_demo",
        description: "Read what this DEMO notary office is, what it can answer and its page link. Changes nothing. Call it before answering a general question.",
        effect: "read",
        ...shared,
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        execute: NotaireActions.presenter,
      },
      {
        name: "verifier_acte_demo",
        description: "Say whether a land paper of this type and year would be accepted for a sale before a notary (DEMO grid), why, the legal basis and the documents to bring. Changes nothing.",
        effect: "read",
        ...shared,
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["type_document"],
          properties: {
            type_document: { type: "string", enum: TYPES, description: "Type of paper, from the request." },
            annee: { type: "integer", minimum: 1900, maximum: 2100, description: "Year the paper was issued, if the request gives it." },
          },
        },
        execute: NotaireActions.verifier,
      },
    ];
  }

  static presenter() {
    return {
      service: "Notaire (DÉMO)",
      statut: "DÉMONSTRATION — étude fictive, pas un avis juridique",
      peut_repondre: ["recevabilité d'un type de papier pour une vente notariée (grille de démo)", "pièces à fournir"],
      ne_peut_pas: ["dire qui est le propriétaire", "donner un barème d'honoraires réel", "rédiger ou signer un acte", "recevoir un paiement"],
      page: NotaireActions.PAGE,
      fiche_identite: NotaireActions.IDENTITE,
      avertissement: AVERTISSEMENT.fr,
    };
  }

  static verifier(args) {
    return verifierActe({ type_document: args?.type_document, annee: args?.annee });
  }
}

export function registerActions(actions) {
  for (const definition of NotaireActions.definitions("bridge")) actions.register(definition);
}
