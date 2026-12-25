// Parcelle Fiable — deterministic rules engine.
// Plain ES module, no dependencies: runs in the browser and in Node (>= 18).
//
// "The code decides, the AI explains": the verdict comes only from the rules in
// rules/droit-foncier-mali.rules.json. A language model may add explanations and
// may RAISE the risk level through llm-guard.mjs, never lower it.
//
// Privacy: the engine never needs the land-title (TF) number. If an input carries
// one, it is dropped and a warning is returned, so it cannot leak into a prompt.

import RULESET from "../rules/rules.data.mjs";

export const SEVERITIES = Object.freeze(["VERT", "ORANGE", "ROUGE"]);
export const CUTOFF_DATE = RULESET.cutoff_date; // "2020-12-24"

const PROVISIONAL_TYPES = new Set([
  "permis_occuper", "lettre_attribution", "cuh", "crh", "concession_urbaine", "concession_rurale",
]);

const DOCUMENT_TYPES = new Set([
  "titre_foncier", ...PROVISIONAL_TYPES, "notification", "attestation_vente", "convention_vente",
  "acte_coutumier", "autre", "inconnu",
]);

// Fields that must never reach the engine (or a prompt).
const FORBIDDEN_FIELDS = ["numero_titre", "titre_foncier_no", "numero_tf", "tf_numero", "nom_vendeur", "nom_acheteur", "telephone"];

/** Rank of a severity: VERT 0, ORANGE 1, ROUGE 2; unknown values rank as ORANGE. */
export function severityRank(severity) {
  const i = SEVERITIES.indexOf(String(severity || "").toUpperCase());
  return i === -1 ? 1 : i;
}

/** The higher of two severities. */
export function maxSeverity(a, b) {
  return severityRank(a) >= severityRank(b) ? normalizeSeverity(a) : normalizeSeverity(b);
}

function normalizeSeverity(s) {
  return SEVERITIES[severityRank(s)];
}

/**
 * Normalise a date written as AAAA-MM-JJ, JJ/MM/AAAA, JJ-MM-AAAA or AAAA.
 * A year alone becomes AAAA-01-01. Returns null when unreadable.
 */
export function normalizeDate(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && Number.isInteger(value)) value = String(value);
  if (typeof value !== "string") return null;
  const s = value.trim();
  let y, m, d;
  let r;
  if ((r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) [, y, m, d] = r;
  else if ((r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s))) [, d, m, y] = r;
  else if ((r = /^(\d{4})$/.exec(s))) { y = r[1]; m = "1"; d = "1"; }
  else return null;
  const yi = +y, mi = +m, di = +d;
  if (yi < 1900 || yi > 2100 || mi < 1 || mi > 12 || di < 1 || di > 31) return null;
  const dt = new Date(Date.UTC(yi, mi - 1, di));
  if (dt.getUTCMonth() !== mi - 1) return null; // e.g. 31/02
  return `${String(yi).padStart(4, "0")}-${String(mi).padStart(2, "0")}-${String(di).padStart(2, "0")}`;
}

function toBool(v) {
  if (v === true || v === false) return v;
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    if (["oui", "yes", "true", "vrai", "1"].includes(s)) return true;
    if (["non", "no", "false", "faux", "0"].includes(s)) return false;
  }
  return null; // unknown
}

function toNumber(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(",", ".").replace(/\s/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function toEnum(v, fallback = "inconnu") {
  if (typeof v !== "string" || !v.trim()) return fallback;
  return v.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\s'-]+/g, "_");
}

const BOOL_FIELDS = [
  "original_vu", "vendeur_est_titulaire", "mandat_notarie", "jugement_heredite", "titulaire_decede",
  "titre_mute_heritiers", "avance_avant_verification", "requisition_faite", "zone_inondee",
  "ligne_haute_tension", "reserve_equipement_public", "emprise_route", "lot_issu_titre_mere",
  "plan_morcellement_approuve", "vendeur_presse", "se_reclame_organisme_public",
  "numeros_lots_incoherents", "voisins_autre_proprietaire", "charges_signalees",
];

/**
 * Turn raw input into the facts the rules read. Unknown values become null
 * ("je ne sais pas"), never a guess.
 */
export function normalizeInput(input = {}) {
  const warnings = [];
  const raw = input && typeof input === "object" ? input : {};
  for (const f of FORBIDDEN_FIELDS) {
    if (Object.hasOwn(raw, f)) warnings.push(`Champ « ${f} » ignoré : il ne doit jamais être transmis au moteur ni à l'IA.`);
  }
  let type = toEnum(raw.type_document);
  const aliases = { tf: "titre_foncier", titre: "titre_foncier", permis_d_occuper: "permis_occuper", po: "permis_occuper",
    lettre_d_attribution: "lettre_attribution", attestation_de_vente: "attestation_vente", convention_de_vente: "convention_vente",
    lettre_de_notification: "notification" };
  if (aliases[type]) type = aliases[type];
  if (!DOCUMENT_TYPES.has(type)) {
    warnings.push(`Type de document « ${raw.type_document} » inconnu : traité comme « inconnu ».`);
    type = "inconnu";
  }
  const date = normalizeDate(raw.date_document);
  if (raw.date_document !== undefined && raw.date_document !== null && raw.date_document !== "" && !date) {
    warnings.push(`Date « ${raw.date_document} » illisible : traitée comme inconnue.`);
  }
  const facts = {
    type_document: type,
    est_provisoire: PROVISIONAL_TYPES.has(type),
    date_document: date,
    signataire: toEnum(raw.signataire),
    paiement_mode: toEnum(raw.paiement_mode),
    cours_eau_type: toEnum(raw.cours_eau_type, "aucun"),
    distance_cours_eau_m: toNumber(raw.distance_cours_eau_m),
    surface_declaree_m2: toNumber(raw.surface_declaree_m2),
    surface_titre_m2: toNumber(raw.surface_titre_m2),
    commune: typeof raw.commune === "string" ? raw.commune.slice(0, 80) : null,
  };
  for (const f of BOOL_FIELDS) facts[f] = toBool(raw[f]);
  facts.ecart_surface_pct =
    facts.surface_declaree_m2 !== null && facts.surface_titre_m2
      ? Math.round((Math.abs(facts.surface_declaree_m2 - facts.surface_titre_m2) / facts.surface_titre_m2) * 1000) / 10
      : null;
  return { facts, warnings };
}

function isMissing(v) {
  return v === null || v === undefined;
}

function compare(a, b) {
  // Numbers compare as numbers, everything else as strings (ISO dates sort lexically).
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

/**
 * Evaluate one condition of the JSON rule language against the facts.
 * Comparisons with a missing value are false (the rule does not fire), except
 * the explicit "missing" and "not_true" tests.
 */
export function evaluateCondition(cond, facts) {
  if (!cond || typeof cond !== "object") throw new Error("Condition invalide");
  if (Array.isArray(cond.all)) return cond.all.every((c) => evaluateCondition(c, facts));
  if (Array.isArray(cond.any)) return cond.any.some((c) => evaluateCondition(c, facts));
  if (cond.not) return !evaluateCondition(cond.not, facts);
  if (typeof cond.field !== "string") throw new Error("Condition sans champ");
  const v = facts[cond.field];
  if ("missing" in cond) return isMissing(v) === Boolean(cond.missing);
  if ("not_true" in cond) return v !== true;
  if ("is" in cond) return v === cond.is;
  if ("eq" in cond) return v === cond.eq;
  if ("ne" in cond) return v !== cond.ne;
  if ("in" in cond) return cond.in.includes(v);
  if ("nin" in cond) return !cond.nin.includes(v);
  if (isMissing(v)) return false;
  if ("lt" in cond) return compare(v, cond.lt) < 0;
  if ("lte" in cond) return compare(v, cond.lte) <= 0;
  if ("gt" in cond) return compare(v, cond.gt) > 0;
  if ("gte" in cond) return compare(v, cond.gte) >= 0;
  throw new Error(`Opérateur inconnu dans la condition sur ${cond.field}`);
}

function sourceUrl(key) {
  return RULESET.sources[key]?.url ?? null;
}

function checklistItem(id, lang) {
  const item = RULESET.checklist_items[id];
  if (!item) return null;
  return { id, text: item[lang] ?? item.fr, source: sourceUrl(item.source) };
}

/**
 * Check a land document described by the buyer.
 *
 * @param {object} input  Facts about the paper (see rules JSON "input_fields"). Never the TF number.
 * @param {object} [opts] { lang: "fr" | "en" }
 * @returns {{verdict: "ROUGE"|"ORANGE"|"VERT", findings: object[], checklist: object[],
 *            warnings: string[], ruleset_version: string, disclaimer: string, decided_by: "code"}}
 */
export function checkDocument(input, opts = {}) {
  const lang = opts.lang === "en" ? "en" : "fr";
  const { facts, warnings } = normalizeInput(input);
  const findings = [];
  for (const rule of RULESET.rules) {
    if (!evaluateCondition(rule.condition, facts)) continue;
    findings.push({
      rule: rule.id,
      severity: rule.severity,
      title: rule.title[lang],
      article: rule.article,
      source: sourceUrl(rule.source),
      extra_sources: (rule.extra_sources || []).map(sourceUrl).filter(Boolean),
      quote: rule.quote,
      explanation: rule.explanation[lang],
      catalogue_patterns: rule.catalogue_patterns,
    });
  }
  // Most serious first; stable within a level (rule order).
  findings.sort((a, b) => severityRank(b.severity) - severityRank(a.severity));

  let verdict = findings.reduce((acc, f) => maxSeverity(acc, f.severity), "VERT");
  // Green needs a positive reason (a land title); no finding at all is "I don't know".
  if (verdict === "VERT" && !findings.some((f) => f.severity === "VERT")) verdict = "ORANGE";

  const ids = new Set(RULESET.base_checklist);
  for (const f of findings) for (const c of RULESET.rules.find((r) => r.id === f.rule).checklist) ids.add(c);
  const checklist = [...ids].map((id) => checklistItem(id, lang)).filter(Boolean);

  return {
    verdict,
    findings,
    checklist,
    warnings,
    facts,
    ruleset_version: RULESET.version,
    decided_by: "code",
    disclaimer: RULESET.disclaimer[lang],
  };
}

/** The ruleset as loaded (read-only use). */
export function getRuleset() {
  return RULESET;
}

/**
 * Text of a verification request (réquisition) the buyer can print. The TF number
 * is a blank to fill by hand: it is never produced by the engine or a model.
 */
export function requisitionTemplate({ bureau = "Bureau des Domaines et du Cadastre de ……………", commune = "……………" } = {}) {
  return [
    `À Monsieur le Chef du ${bureau}`,
    "",
    "Objet : Réquisition de renseignements (état des droits réels et des charges)",
    "",
    "Je soussigné(e) ……………………………, agissant en qualité de ……………… (propriétaire / mandataire / notaire),",
    "sollicite la délivrance d'un état des droits réels et des charges grevant l'immeuble",
    `objet du Titre foncier n° ……………… (à remplir à la main), situé à ${commune}.`,
    "",
    "Fait à ……………, le ……………        Signature :",
    "",
    "Rappel : coût indiqué environ 5 000 FCFA, délai 2 jours au plus (demarchesadministratives.gouv.ml).",
    "Base légale : Ordonnance n°2020-014, art. 190.",
  ].join("\n");
}
