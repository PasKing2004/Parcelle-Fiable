// Actions du guichet « Domaines et Cadastre (DÉMO) » pour l'assistant de cette page.
// Lecture seule. Le même code est partagé avec les autres sites par bridge/bridge-actions.js.
import { DomainesActions } from "./bridge/bridge-actions.js";

export function registerActions(actions) {
  for (const definition of DomainesActions.definitions("local-only")) actions.register(definition);
}
