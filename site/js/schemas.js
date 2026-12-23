// Schémas d'entrée des actions, partagés par site-actions.js (page) et bridge/bridge-actions.js
// (autres sites). Aucun champ pour un numéro de titre, un nom ou un téléphone :
// additionalProperties false les refuse avant même le moteur.
import { ENUMS, BOOLEENS, NOMBRES } from "./fields.js";

const DESCRIPTIONS = {
  type_document: "Type of land paper the buyer was offered. Use inconnu when not said.",
  date_document: "Issue date as written: YYYY, DD/MM/YYYY or YYYY-MM-DD. Leave out when not said.",
  signataire: "Who signed the paper. Leave out when not said.",
  paiement_mode: "How the seller wants to be paid. Leave out when not said.",
  cours_eau_type: "Nearby watercourse: aucun, marigot (stream), fleuve (river), cours_eau_flottable. Leave out when not said.",
  commune: "Commune of the plot, e.g. Kati or Bamako Commune VI. Never a title number or a name.",
  distance_cours_eau_m: "Distance to the watercourse in metres.",
  surface_declaree_m2: "Area the seller announces, in m².",
  surface_titre_m2: "Area written on the title, in m².",
};

/** Schéma des faits d'un papier (les input_fields du commun de règles). */
export function faitsSchema() {
  const properties = {};
  properties.type_document = { type: "string", enum: [...ENUMS.type_document, "inconnu"], description: DESCRIPTIONS.type_document };
  properties.date_document = { type: "string", maxLength: 20, description: DESCRIPTIONS.date_document };
  properties.signataire = { type: "string", enum: [...ENUMS.signataire, "inconnu"], description: DESCRIPTIONS.signataire };
  properties.paiement_mode = { type: "string", enum: ENUMS.paiement_mode, description: DESCRIPTIONS.paiement_mode };
  properties.cours_eau_type = { type: "string", enum: ENUMS.cours_eau_type, description: DESCRIPTIONS.cours_eau_type };
  properties.commune = { type: "string", maxLength: 80, description: DESCRIPTIONS.commune };
  for (const n of NOMBRES) properties[n] = { type: "number", minimum: 0, maximum: 1000000, description: DESCRIPTIONS[n] };
  for (const b of BOOLEENS) properties[b] = { type: "boolean", description: `Yes/no fact "${b}". Leave out when the buyer did not say.` };
  return { type: "object", additionalProperties: false, properties };
}

/** Schéma de l'évaluation de constructibilité (faits du terrain seulement). */
export function terrainSchema() {
  const all = faitsSchema().properties;
  const keys = ["cours_eau_type", "distance_cours_eau_m", "zone_inondee", "ligne_haute_tension", "reserve_equipement_public", "emprise_route", "commune"];
  return { type: "object", additionalProperties: false, properties: Object.fromEntries(keys.map((k) => [k, all[k]])) };
}

export function reglesSchema(ids) {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      rule_id: { type: "string", enum: ids, description: "One rule id, such as PS-02. Leave out to list every rule briefly." },
    },
  };
}
