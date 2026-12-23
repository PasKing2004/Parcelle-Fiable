// Actions de l'étude « Notaire (DÉMO) » pour l'assistant de cette page (lecture seule).
import { NotaireActions } from "./bridge/bridge-actions.js";

export function registerActions(actions) {
  for (const definition of NotaireActions.definitions("local-only")) actions.register(definition);
}
