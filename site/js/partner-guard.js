// Garde du code sur les réponses des sites partenaires, branchée sur la trace du runtime.
// Le modèle n'a pas à « décider » de bloquer : chaque réponse venue d'une autre origine
// (outil d'un réseau partenaire, réponse d'un agent partenaire, appel distant) passe par
// screenUntrustedText() d'engine/llm-guard. Une tentative de manipulation devient le
// constat PS-SEC-01 et le feu passe au ROUGE, quoi que dise ensuite un modèle.
import { screenUntrustedText } from "../engine/llm-guard.js";

/**
 * Tire d'un événement de trace le texte venu d'un partenaire.
 * :param ev: un événement du TraceBus du runtime.
 * :param ownHost: l'hôte de cette page (location.host).
 * :return: {origin, text, source} ou null.
 */
export function partnerTextFromTrace(ev, ownHost) {
  if (!ev || typeof ev !== "object") return null;
  // Réponse finale d'un agent d'un réseau partenaire (texte complet).
  if (ev.kind === "agent_result" && ev.origin && ev.origin !== ownHost && typeof ev.text === "string") {
    return { origin: ev.origin, text: ev.text, source: "agent_result" };
  }
  if (ev.kind === "tool" && ev.phase === "end" && typeof ev.resultPreview === "string") {
    // Outil appelé DANS un réseau partenaire (ex. la lecture de son pont) : aperçu du résultat.
    if (ev.origin && ev.origin !== ownHost) return { origin: ev.origin, text: ev.resultPreview, source: "partner_tool" };
    // Appel d'un réseau partenaire depuis ce site : ce qu'il a répondu.
    if (ev.toolKind === "remote network") return { origin: ev.peerOrigin || ev.tool || "partenaire", text: ev.resultPreview, source: "remote_tool" };
  }
  if (ev.kind === "remote_call" && ev.phase === "end" && typeof ev.responsePreview === "string" && ev.peerOrigin && ev.peerOrigin !== ownHost) {
    return { origin: ev.peerOrigin, text: ev.responsePreview, source: "remote_call" };
  }
  return null;
}

/** Vrai si le texte d'un partenaire tente une manipulation. */
export function isManipulation(text) {
  return screenUntrustedText(text).suspicious;
}
