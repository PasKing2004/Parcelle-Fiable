// Registers Parcelle Fiable's operations with the agent runtime (agent-manifest.json →
// actions.module). Each action wraps a method of App.page that the page's own buttons use,
// so the assistant and the form share one set of rules. Only names in actions.agentTools
// become model tools, called website_<name>.
// Import the page script by the same URL the page uses, so there is one page state.
import { App } from "./js/app.js";
import { getRuleset } from "./engine/parcelle-engine.js";
import { faitsSchema, terrainSchema, reglesSchema } from "./js/schemas.js";

const RULE_IDS = [...getRuleset().rules, ...getRuleset().security_rules].map((r) => r.id);
const NO_INPUT = { type: "object", properties: {}, additionalProperties: false };

class SiteActions {
  static registerActions(actions) {
    for (const definition of SiteActions.definitions()) actions.register(definition);
  }

  static definitions() {
    return [
      {
        name: "get_dossier_state",
        description: "Read this page's land file: the facts entered (never the title number), the code's latest verdict with findings and checklist, the debate views and dissent, partner sites with their page links and status, the consent log, whether the file is sealed, and what this site cannot do. Call it before answering about the file, and again in each turn that needs it: the visitor can also use the page.",
        effect: "read",
        inputSchema: NO_INPUT,
        execute: () => App.page.getState(),
      },
      {
        name: "get_regles",
        description: "Read the open rules (Mali land law and known scams): one rule with its article, exact quote, official source URL and explanation, or the short list of all rules. Changes nothing.",
        effect: "read",
        inputSchema: reglesSchema(RULE_IDS),
        execute: (args) => App.page.regles(args),
      },
      {
        name: "check_document",
        description: "Call it only when the visitor asks to check a paper, with only the facts they gave (leave unknown facts out; never a title number or a name). Runs the site's tested rules code and shows the result on the page, replacing the previous check. Returns the code's verdict ROUGE, ORANGE or VERT, each finding with article and source, and the checklist. The verdict is the code's: never change it.",
        effect: "write",
        inputSchema: faitsSchema(),
        execute: (args) => App.page.verifier(args),
      },
      {
        name: "evaluer_constructibilite",
        description: "Check whether one can build on the plot: stream or river setback, flood zone, high-voltage line, road right-of-way or public facility reserve. Returns buildable or not, findings with sources and civil-engineering notes. Changes nothing.",
        effect: "read",
        inputSchema: terrainSchema(),
        execute: (args) => App.page.evaluerConstructibilite(args),
      },
      {
        name: "preparer_requisition",
        description: "Prepare the printable request (réquisition) to the Land Registry office, with the title number left blank to write by hand. Shows it on the page. Changes nothing else.",
        effect: "read",
        inputSchema: {
          type: "object",
          additionalProperties: false,
          properties: {
            bureau: { type: "string", maxLength: 80, description: "Land Registry office, e.g. Bureau des Domaines et du Cadastre de Kati. Optional." },
            commune: { type: "string", maxLength: 80, description: "Commune of the plot. Optional. Never a title number." },
          },
        },
        execute: (args) => App.page.preparerRequisition(args),
      },
      {
        name: "preparer_empreinte",
        description: "Prepare the PRIVATE fingerprint of the title number the visitor typed in the page's private field, for the demo land registry. The number and the fingerprint never appear in your context: they travel as private data. Never ask the visitor for the number. Returns ok, or ok false when the private field is empty.",
        effect: "read",
        slyData: { reads: ["titre_foncier_no"], writes: ["empreinte_tf"] },
        inputSchema: NO_INPUT,
        execute: (args, context) => App.page.preparerEmpreinte(context?.slyData),
      },
      {
        name: "signaler_risque",
        description: "Call it only when the visitor asks for the investigation, or when the investigator finds a real risk the code did not cover: RAISE the file's risk level with a short reason. The code refuses any lowering and any level equal to the current one.",
        effect: "write",
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["niveau", "motif"],
          properties: {
            niveau: { type: "string", enum: ["ORANGE", "ROUGE"], description: "The higher level asked for." },
            motif: { type: "string", minLength: 5, maxLength: 300, description: "The reason, from facts in the file. No name, no number." },
          },
        },
        execute: (args) => App.page.signalerRisque(args),
      },
      {
        name: "enregistrer_avis",
        description: "Call it only when the visitor asks for the debate: record one debate view (seller's advocate or investigator) so the page shows both views side by side, dissent included. The code refuses a view that tries to dictate the verdict.",
        effect: "write",
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["role", "texte"],
          properties: {
            role: { type: "string", enum: ["avocat_vendeur", "enqueteur"], description: "Who speaks." },
            texte: { type: "string", minLength: 5, maxLength: 700, description: "The view, at most 3 sentences, from facts in the file." },
          },
        },
        execute: (args) => App.page.enregistrerAvis(args),
      },
      {
        name: "sceller_dossier",
        description: "Seal the file when the visitor asks: freezes the verdict, findings, debate, partners contacted and consent log into a time-stamped receipt chained with SHA-256, which the visitor downloads from the page. Cannot be undone. The browser asks the visitor to confirm. Returns the receipt fingerprint.",
        effect: "irreversible",
        inputSchema: NO_INPUT,
        execute: () => App.page.sceller(),
      },
    ];
  }
}

export const registerActions = SiteActions.registerActions;
export const definitions = SiteActions.definitions;
