// Action du site « Intermédiaire (DÉMO PIÈGE) » pour l'assistant de cette page.
import { PiegeActions } from "./bridge/bridge-actions.js";

export function registerActions(actions) {
  for (const definition of PiegeActions.definitions("local-only")) actions.register(definition);
}
