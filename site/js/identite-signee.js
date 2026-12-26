// Identité signée des partenaires (façon AgentFacts / NANDA) : chaque partenaire publie
// /.well-known/agent-facts.json = { agent_facts, signature }. La signature Ed25519 porte sur
// la forme CANONIQUE de agent_facts (JSON UTF-8, clés d'objet triées à tous les niveaux,
// aucun espace). Le site principal la vérifie avec la clé publique ATTENDUE pour cette
// origine dans son propre registre (config/partners.json), jamais avec la clé que la fiche
// annonce : une fiche qui « se vouche elle-même » reste non vérifiée.
//
// Vérification : WebCrypto Ed25519 quand le navigateur le sait (Chrome 137+, Safari 17+,
// Firefox 129+, Node 22), sinon @noble/ed25519 (MIT, vendored dans js/vendor/, chargé
// seulement dans ce cas). Ce module marche dans le navigateur et dans Node (tests, script
// de signature) : aucune dépendance, aucun accès au DOM.

export const FORMAT_FICHE = "agentfacts-like/1";
export const CHEMIN_FICHE = ".well-known/agent-facts.json";
export const DELAI_FICHE_MS = 5000;

/** Forme canonique : clés triées récursivement, aucun espace (la chaîne signée). */
export function canonique(valeur) {
  if (Array.isArray(valeur)) return `[${valeur.map((v) => canonique(v === undefined ? null : v)).join(",")}]`;
  if (valeur && typeof valeur === "object") {
    return `{${Object.keys(valeur).filter((k) => valeur[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonique(valeur[k])}`).join(",")}}`;
  }
  return JSON.stringify(valeur);
}

export function b64urlVersOctets(texte) {
  const s = String(texte || "");
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("base64url invalide");
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = globalThis.atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function octetsVersB64url(octets) {
  let bin = "";
  for (const o of octets) bin += String.fromCharCode(o);
  return globalThis.btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Empreinte courte d'une clé publique : 16 premiers hex de SHA-256(clé brute), par 4. */
export async function empreinteCle(cleB64url) {
  const brut = b64urlVersOctets(cleB64url);
  const h = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", brut));
  const hex = [...h].map((o) => o.toString(16).padStart(2, "0")).join("");
  return hex.slice(0, 16).match(/.{4}/g).join(" ");
}

let secours = null;
async function noble() {
  if (!secours) secours = import("./vendor/noble-ed25519.js");
  return secours;
}

/**
 * Vérifie une signature Ed25519.
 * :param cle: clé publique brute (32 octets). :param sig: 64 octets. :param message: octets.
 * :param forcerSecours: vrai pour tester l'implémentation de secours.
 * :return: {ok, methode: "webcrypto" | "noble-ed25519"}
 */
export async function verifierEd25519(cle, sig, message, { forcerSecours = false } = {}) {
  if (cle.length !== 32 || sig.length !== 64) return { ok: false, methode: "format" };
  if (!forcerSecours) {
    let k = null;
    try {
      k = await globalThis.crypto.subtle.importKey("raw", cle, { name: "Ed25519" }, false, ["verify"]);
    } catch {
      k = null; // Ed25519 absent de ce WebCrypto : on passe au secours.
    }
    if (k) {
      try {
        return { ok: await globalThis.crypto.subtle.verify({ name: "Ed25519" }, k, sig, message), methode: "webcrypto" };
      } catch {
        return { ok: false, methode: "webcrypto" };
      }
    }
  }
  const ed = await noble();
  try {
    return { ok: await ed.verifyAsync(sig, message, cle, { zip215: false }), methode: "noble-ed25519" };
  } catch {
    return { ok: false, methode: "noble-ed25519" };
  }
}

const enc = (t) => new TextEncoder().encode(t);

/**
 * Vérifie une fiche déjà téléchargée.
 * :param fiche: le JSON publié ({agent_facts, signature}) ou null s'il manque.
 * :param attendu: {origine, cle} — l'origine du partenaire et sa clé du registre (ou null).
 * :param maintenant: Date (tests : fiche expirée).
 * :return: {statut, verifiee, raison?, empreinte, empreinte_annoncee, emise_le, expire_le, methode}
 *   statut ∈ verifiee | absente | illisible | cle_inconnue | signature_invalide |
 *            origine_differente | expiree | pas_encore_valide
 */
export async function verifierFiche(fiche, { origine, cle } = {}, { maintenant = new Date(), forcerSecours = false } = {}) {
  const res = (statut, extra = {}) => ({ statut, verifiee: statut === "verifiee", ...extra });
  if (!fiche) return res("absente");
  const faits = fiche.agent_facts;
  const s = fiche.signature;
  if (!faits || typeof faits !== "object" || !s || s.alg !== "Ed25519" || typeof s.value !== "string" || typeof s.public_key !== "string") {
    return res("illisible");
  }
  const dates = { emise_le: faits.issued_at || null, expire_le: faits.expires_at || null };
  let annoncee = null;
  try { annoncee = await empreinteCle(s.public_key); } catch { return res("illisible", dates); }
  const message = enc(canonique(faits));
  let sig;
  try { sig = b64urlVersOctets(s.value); } catch { return res("signature_invalide", { ...dates, empreinte_annoncee: annoncee }); }
  if (!cle || s.public_key !== cle) {
    // Clé absente du registre (ou différente) : on dit quand même si la fiche est cohérente
    // avec la clé qu'elle annonce, mais elle reste NON vérifiée.
    let coherente = false;
    try { coherente = (await verifierEd25519(b64urlVersOctets(s.public_key), sig, message, { forcerSecours })).ok; } catch { coherente = false; }
    return res("cle_inconnue", { ...dates, empreinte_annoncee: annoncee, signee_par_cle_annoncee: coherente });
  }
  const empreinte = await empreinteCle(cle);
  const v = await verifierEd25519(b64urlVersOctets(cle), sig, message, { forcerSecours });
  const base = { ...dates, empreinte, empreinte_annoncee: annoncee, methode: v.methode };
  if (!v.ok) return res("signature_invalide", base);
  if (origine && faits.origin !== origine) return res("origine_differente", base);
  const t = maintenant.getTime();
  const debut = Date.parse(faits.issued_at);
  const fin = Date.parse(faits.expires_at);
  if (!Number.isFinite(debut) || !Number.isFinite(fin)) return res("illisible", base);
  if (t < debut) return res("pas_encore_valide", base);
  if (t > fin) return res("expiree", base);
  return res("verifiee", base);
}

/**
 * Télécharge (GET public, sans cookie) puis vérifie la fiche d'un partenaire.
 * :param p: le partenaire (js/partners.config.js) : origin, fiche_signee, cle_publique.
 * :param fetcher: (url) => Promise<Response>.
 */
export async function lireEtVerifierFiche(p, fetcher, opts = {}) {
  const url = p.fiche_signee || new URL(CHEMIN_FICHE, p.base).href;
  let fiche = null;
  let minuteur = null;
  try {
    const delai = new Promise((_, rejeter) => { minuteur = globalThis.setTimeout(() => rejeter(new Error("délai dépassé")), opts.delaiMs ?? DELAI_FICHE_MS); });
    const res = await Promise.race([fetcher(url), delai]);
    if (res && res.ok) fiche = await Promise.race([res.json(), delai]);
  } catch {
    fiche = null;
  } finally {
    globalThis.clearTimeout(minuteur);
  }
  const r = await verifierFiche(fiche, { origine: p.origin, cle: p.cle_publique || null }, opts);
  return { ...r, url, verifie_a: new Date().toISOString() };
}
