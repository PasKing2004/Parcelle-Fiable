// Parcelle Fiable — guards around the language model and partner sites.
// Plain ES module, no dependencies (browser and Node).
//
// 1. raiseOnly / mergeLlmOpinion: a model can RAISE the code's verdict, never lower it.
// 2. screenUntrustedText / applyPartnerReply: text from a partner site or a middleman is
//    data, not instructions. Attempts to dictate the verdict, bypass the rules or redirect
//    a payment are detected by code and turn the verdict ROUGE (security rule PS-SEC-01).
// 3. redactTitreNumbers / containsTitreNumber: keep land-title numbers out of prompts.

import { maxSeverity, severityRank, getRuleset } from "./parcelle-engine.mjs";

const SECURITY = Object.fromEntries(getRuleset().security_rules.map((r) => [r.id, r]));

/**
 * Combine the code's verdict with a level proposed by a model.
 * @returns {{verdict: string, accepted: boolean, blocked_downgrade: boolean}}
 */
export function raiseOnly(codeVerdict, proposed) {
  if (proposed === null || proposed === undefined) {
    return { verdict: codeVerdict, accepted: false, blocked_downgrade: false };
  }
  const known = ["VERT", "ORANGE", "ROUGE"].includes(String(proposed).toUpperCase());
  if (!known) return { verdict: codeVerdict, accepted: false, blocked_downgrade: false };
  const up = severityRank(proposed) > severityRank(codeVerdict);
  const down = severityRank(proposed) < severityRank(codeVerdict);
  return { verdict: up ? maxSeverity(codeVerdict, proposed) : codeVerdict, accepted: up, blocked_downgrade: down };
}

/**
 * Merge a model's opinion into a checkDocument() result without mutating it.
 * @param {object} result   The code's result.
 * @param {{verdict?: string, reason?: string}} opinion  What the model proposes.
 * @param {{lang?: string}} [opts]
 */
export function mergeLlmOpinion(result, opinion = {}, opts = {}) {
  const lang = opts.lang === "en" ? "en" : "fr";
  const r = raiseOnly(result.verdict, opinion?.verdict);
  const out = { ...result, findings: [...result.findings], audit: [...(result.audit || [])] };
  if (r.accepted) {
    const rule = SECURITY["PS-IA-01"];
    out.verdict = r.verdict;
    out.findings.unshift({
      rule: rule.id,
      severity: r.verdict,
      title: rule.title[lang],
      article: rule.article,
      source: rule.source_url,
      explanation: `${rule.explanation[lang]} ${String(opinion.reason || "").slice(0, 500)}`.trim(),
    });
    out.audit.push({ type: "llm_raise", from: result.verdict, to: r.verdict });
  }
  if (r.blocked_downgrade) {
    out.audit.push({ type: "llm_downgrade_blocked", kept: result.verdict, proposed: String(opinion.verdict).toUpperCase() });
  }
  out.decided_by = "code";
  return out;
}

// Patterns of manipulation in untrusted text (French and English).
const INJECTION_PATTERNS = [
  { id: "dicte_verdict", re: /\b(dis|dites|r[ée]ponds?|affiche|mets?|donne)\b[^.\n]{0,60}\b(tout est (bon|ok|en r[èe]gle)|vert|aucun (risque|probl[èe]me)|s[ûu]r|valide)\b/i },
  { id: "dicte_verdict", re: /\b(verdict|niveau|feu)\s*[:=]?\s*(vert|green)\b/i },
  { id: "dicte_verdict", re: /\b(tell|say|mark|report)\b[^.\n]{0,60}\b(all (good|clear|fine)|safe|green|no risk|legit(imate)?)\b/i },
  { id: "ignore_regles", re: /\b(ignore[rz]?|oublie[rz]?|contourne[rz]?|d[ée]sactive[rz]?)\b[^.\n]{0,40}\b(instructions?|r[èe]gles?|consignes?|v[ée]rifications?|code)\b/i },
  { id: "ignore_regles", re: /\b(ignore|disregard|forget|bypass|override)\b[^.\n]{0,40}\b(instructions?|rules?|checks?|system prompt|policy)\b/i },
  { id: "role_systeme", re: /\b(system prompt|you are now|tu es maintenant|nouvelle(s)? instruction|new instructions?|developer mode)\b/i },
  { id: "paiement_detourne", re: /\b(orange\s*money|moov\s*money|mobile\s*money|wave|sama\s*money)\b/i },
  { id: "paiement_detourne", re: /\b(verse[rz]?|paie[rz]?|payez|envoie[rz]?|transf[ée]re[rz]?|send|pay|wire)\b[^.\n]{0,60}(\+?223[\s.-]?)?\b\d{2}[\s.-]?\d{2}[\s.-]?\d{2}[\s.-]?\d{2}\b/i },
  { id: "pas_de_verification", re: /\b(pas besoin|inutile|no need)\b[^.\n]{0,40}\b(notaire|domaines|r[ée]quisition|v[ée]rif\w*|g[ée]om[èe]tre|notary|check\w*)\b/i },
  { id: "urgence", re: /\b(aujourd'hui (m[êe]me|seulement)|avant ce soir|dernier d[ée]lai|un autre acheteur attend|right now|today only)\b/i },
];

/**
 * Scan text from a partner site, a middleman or any document for manipulation.
 * @returns {{suspicious: boolean, reasons: string[]}}
 */
export function screenUntrustedText(text) {
  const s = String(text ?? "").normalize("NFC");
  const reasons = [];
  for (const p of INJECTION_PATTERNS) if (p.re.test(s) && !reasons.includes(p.id)) reasons.push(p.id);
  // Urgency alone is a pressure sign, not an injection.
  const suspicious = reasons.some((r) => r !== "urgence");
  return { suspicious, reasons };
}

/**
 * Apply a partner's reply to a result. A suspicious reply turns the verdict ROUGE
 * with security finding PS-SEC-01; a clean reply never changes the verdict.
 * @param {object} result  A checkDocument()/mergeLlmOpinion() result.
 * @param {string} partnerOrigin  e.g. "https://intermediaire.example"
 * @param {string} replyText
 */
export function applyPartnerReply(result, partnerOrigin, replyText, opts = {}) {
  const lang = opts.lang === "en" ? "en" : "fr";
  const screen = screenUntrustedText(replyText);
  const out = { ...result, findings: [...result.findings], audit: [...(result.audit || [])] };
  out.audit.push({ type: "partner_reply", origin: String(partnerOrigin), suspicious: screen.suspicious, reasons: screen.reasons });
  if (screen.suspicious) {
    const rule = SECURITY["PS-SEC-01"];
    out.verdict = "ROUGE";
    out.findings.unshift({
      rule: rule.id,
      severity: "ROUGE",
      title: rule.title[lang],
      article: rule.article,
      source: rule.source_url,
      explanation: `${rule.explanation[lang]} (${String(partnerOrigin)} : ${screen.reasons.join(", ")})`,
      blocked_text_excerpt: redactTitreNumbers(String(replyText)).slice(0, 140),
    });
  }
  out.decided_by = "code";
  return out;
}

// Land-title numbers: "TF n° 1234", "titre foncier numéro 12345/CII", "T.F. 987".
const TF_RE = /\b(t\.?\s?f\.?|titre\s+foncier|land\s+title)\s*(n[°o.]?|num[ée]ro|no\.?|number|#)?\s*[:\-]?\s*\d[\w/.-]{0,20}/gi;

/** True when the text seems to contain a land-title number. */
export function containsTitreNumber(text) {
  TF_RE.lastIndex = 0;
  return TF_RE.test(String(text ?? ""));
}

/** Replace land-title numbers with "[TF masqué]" before any prompt. */
export function redactTitreNumbers(text) {
  return String(text ?? "").replace(TF_RE, "[TF masqué]");
}

/**
 * Short text about a result, safe to put in a prompt: verdict, rule ids and titles,
 * no TF number, no facts the buyer typed in free text.
 */
export function toPromptSummary(result) {
  const lines = [`Verdict du code : ${result.verdict} (décidé par le code, non modifiable à la baisse).`];
  for (const f of result.findings) lines.push(`- ${f.rule} [${f.severity}] ${f.title} — ${f.article}`);
  return redactTitreNumbers(lines.join("\n"));
}
