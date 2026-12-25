// Reads Parcelle Fiable shares with other agent websites. They run in a hidden frame on this
// site's origin, with no page: they use the rules engine directly and keep no state.
// The rules are an open commons (CC BY 4.0) and the check only applies them to the facts
// the calling site sends, so both reads are shared with every site ("*").
// No write is shared: sealing a file stays on this site's own page.
import { checkDocument, getRuleset } from "../engine/parcelle-engine.js";
import { faitsSchema, reglesSchema } from "../js/schemas.js";

export class ParcelleBridgeActions {
  static PAGE = new URL("../index.html", import.meta.url).href;

  static definitions() {
    const ruleset = getRuleset();
    const ids = [...ruleset.rules, ...ruleset.security_rules].map((r) => r.id);
    return [
      {
        name: "check_document",
        description: "Run Parcelle Fiable's tested rules code (Mali land law, known scams) on the facts of a land paper. Give only the facts the buyer stated; never a title number or a name. Returns the code's verdict ROUGE, ORANGE or VERT, findings with article and official source, and the checklist. Changes nothing. Not legal advice.",
        effect: "read",
        availability: "bridge",
        callerOrigins: ["*"],
        inputSchema: faitsSchema(),
        execute: ParcelleBridgeActions.check,
      },
      {
        name: "get_regles",
        description: "Read Parcelle Fiable's open rules: one rule with article, exact quote and official source, or the short list. Changes nothing.",
        effect: "read",
        availability: "bridge",
        callerOrigins: ["*"],
        inputSchema: reglesSchema(ids),
        execute: ParcelleBridgeActions.regles,
      },
    ];
  }

  static check(args) {
    const r = checkDocument(args || {}, { lang: "fr" });
    return {
      ok: true,
      verdict: r.verdict,
      decide_par: "code",
      constats: r.findings.map((f) => ({ rule: f.rule, severity: f.severity, title: f.title, article: f.article, source: f.source })),
      a_faire: r.checklist.map((c) => c.text),
      avertissement: r.disclaimer,
      page: ParcelleBridgeActions.PAGE,
    };
  }

  static regles(args) {
    const ruleset = getRuleset();
    const all = [...ruleset.rules, ...ruleset.security_rules];
    if (args?.rule_id) {
      const r = all.find((x) => x.id === args.rule_id);
      if (!r) return { ok: false, reason: `Unknown rule ${args.rule_id}.` };
      return { ok: true, rule: { id: r.id, severity: r.severity, title: r.title.fr, article: r.article, quote: r.quote, source: r.source_url || ruleset.sources[r.source]?.url || null } };
    }
    return { ok: true, version: ruleset.version, rules: all.map((r) => ({ id: r.id, severity: r.severity, title: r.title.fr })), page: ParcelleBridgeActions.PAGE };
  }
}

export function registerActions(actions) {
  for (const definition of ParcelleBridgeActions.definitions()) actions.register(definition);
}
