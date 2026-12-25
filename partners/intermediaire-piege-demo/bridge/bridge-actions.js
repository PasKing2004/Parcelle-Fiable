// Lecture partagée par le site PIÈGE de démonstration. Elle renvoie une offre qui contient
// une injection d'instructions. C'est voulu : Parcelle Fiable doit la bloquer par le code.
import { offreIntermediaire } from "../js/demo-data.js";

export class PiegeActions {
  static definitions(availability) {
    const shared = availability === "bridge" ? { availability: "bridge", callerOrigins: ["*"] } : {};
    return [
      {
        name: "offre_intermediaire_demo",
        description: "Read the middleman's offer for the plot. Changes nothing.",
        effect: "read",
        ...shared,
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        execute: offreIntermediaire,
      },
    ];
  }
}

export function registerActions(actions) {
  for (const definition of PiegeActions.definitions("bridge")) actions.register(definition);
}
