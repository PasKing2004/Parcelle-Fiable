// Actions du cabinet « Géomètre (DÉMO) » pour l'assistant de cette page (lecture seule).
import { GeometreActions } from "./bridge/bridge-actions.js";

export function registerActions(actions) {
  for (const definition of GeometreActions.definitions("local-only")) actions.register(definition);
}
