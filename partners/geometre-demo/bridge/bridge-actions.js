// Lectures partagées par le cabinet « Géomètre (DÉMO) » avec les autres sites agentiques.
// Données fictives et publiques : callerOrigins "*".
import { comparerSurface, servitudesZone, AVERTISSEMENT, ZONES } from "../js/demo-data.js";

export class GeometreActions {
  static PAGE = new URL("../index.html", import.meta.url).href;
  static IDENTITE = new URL("../identite.json", import.meta.url).href;

  static definitions(availability) {
    const shared = availability === "bridge" ? { availability: "bridge", callerOrigins: ["*"] } : {};
    return [
      {
        name: "presenter_service_demo",
        description: "Read what this DEMO surveyor is, the demo zones it knows and its page link. Changes nothing. Call it before answering a general question.",
        effect: "read",
        ...shared,
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        execute: GeometreActions.presenter,
      },
      {
        name: "comparer_surface_demo",
        description: "Compare the area on the title with the measured area: gap in percent and advice (DEMO tolerance). Changes nothing.",
        effect: "read",
        ...shared,
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["surface_titre_m2", "surface_mesuree_m2"],
          properties: {
            surface_titre_m2: { type: "number", minimum: 1, maximum: 1000000, description: "Area on the title, m², from the request." },
            surface_mesuree_m2: { type: "number", minimum: 1, maximum: 1000000, description: "Measured or announced area, m², from the request." },
          },
        },
        execute: GeometreActions.comparer,
      },
      {
        name: "servitudes_zone_demo",
        description: "List the constraints (stream, river, high-voltage line, road, flood zone) that this DEMO surveyor's invented zones have in a commune. Changes nothing.",
        effect: "read",
        ...shared,
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["commune"],
          properties: {
            commune: { type: "string", minLength: 1, maxLength: 80, description: "Commune from the request, such as Kati." },
            quartier: { type: "string", maxLength: 80, description: "A demo zone name, only if the request gives one." },
          },
        },
        execute: GeometreActions.zones,
      },
    ];
  }

  static presenter() {
    return {
      service: "Géomètre (DÉMO)",
      statut: "DÉMONSTRATION — cabinet fictif, zones inventées",
      peut_repondre: ["écart entre surface du titre et surface mesurée", "contraintes connues des zones de démo"],
      ne_peut_pas: ["faire un vrai bornage", "mesurer une parcelle", "dire qui est le propriétaire"],
      zones_demo: ZONES.map((z) => `${z.quartier} (${z.commune})`),
      page: GeometreActions.PAGE,
      fiche_identite: GeometreActions.IDENTITE,
      avertissement: AVERTISSEMENT.fr,
    };
  }

  static comparer(args) {
    return comparerSurface(args || {});
  }

  static zones(args) {
    return servitudesZone(args || {});
  }
}

export function registerActions(actions) {
  for (const definition of GeometreActions.definitions("bridge")) actions.register(definition);
}
