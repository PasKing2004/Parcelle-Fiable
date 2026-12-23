// Empreinte privée d'un numéro de titre foncier. Le numéro ne quitte jamais la page :
// seule cette empreinte (16 hex de SHA-256 avec un sel public de démonstration) peut partir
// vers les Domaines (démo), en sly_data, après l'accord du visiteur.
// Même algorithme que partners/domaines-demo/js/demo-data.js (vérifié par les tests).
// Limite assumée : un numéro court peut être retrouvé par force brute à partir de
// l'empreinte. En production : vérification dans la fenêtre du partenaire ou réquisition.

export const SEL_PUBLIC = "parcelle-sure-demo-v1|";

export function normaliserNumeroTf(numero) {
  let s = String(numero ?? "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  s = s.replace(/^(TITRE\s+FONCIER|T\.?\s?F\.?)(?=[\s.:°N\d-]|$)\s*/, "");
  s = s.replace(/^(N\s?°|NO\.?|N\.|NUMERO)\s*/, "");
  return s.replace(/[^A-Z0-9/]/g, "").slice(0, 40);
}

export async function empreinteTf(numero) {
  const norm = normaliserNumeroTf(numero);
  if (!norm) return null;
  const bytes = new TextEncoder().encode(SEL_PUBLIC + norm);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

/** SHA-256 hexadécimal complet d'un texte (reçu scellé). */
export async function sha256Hex(text) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
