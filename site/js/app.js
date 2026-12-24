// Parcelle Sûre — objet de page (App.page) : l'état du dossier et une méthode par opération.
// Les boutons de la page et les agents (site-actions.js) appellent les MÊMES méthodes.
// Une opération refuse une entrée invalide par {ok:false, reason} sans rien changer.
//
// « Le code décide, l'IA explique » : le verdict vient de checkDocument() ; l'IA peut
// seulement le MONTER (signalerRisque → mergeLlmOpinion) ; un texte de partenaire qui tente
// une manipulation devient le constat PS-SEC-01 (applyPartnerReply), feu ROUGE.
// Le numéro du titre reste dans un champ privé : jamais dans getState(), jamais au modèle.
//
// Ce module marche sans navigateur (tests Node) : l'affichage ne se fait que si `document`
// contient la page.
import { checkDocument, getRuleset, requisitionTemplate } from "../engine/parcelle-engine.js";
import { mergeLlmOpinion, applyPartnerReply, raiseOnly, screenUntrustedText, redactTitreNumbers, containsTitreNumber } from "../engine/llm-guard.js";
import { empreinteTf, sha256Hex } from "./empreinte.js";
import { PARTENAIRES, SITE_PRINCIPAL } from "./partners.config.js";
import { PartnerClient } from "./partner-client.js";
import { TEXTES, MOTS } from "./i18n.js";
import { ENUMS, BOOLEENS, NOMBRES, LIBELLES, VALEURS, GROUPES, EXEMPLES, TOUS_LES_CHAMPS } from "./fields.js";

const RULESET = getRuleset();
const CONSTRUCTIBILITE = ["PS-14", "PS-15", "PS-16", "PS-20", "PS-21", "PS-22"];
const PAIEMENTS_SURS = new Set(["compte_notaire", "caisse_officielle", "virement_bancaire", "cheque"]);

// Notes d'ingénieur génie civil (indicatives, pas une étude de sol).
const NOTES_INGENIEUR = {
  fr: {
    "PS-14": "Bande de 10 m le long du marigot : aucune construction. Hors de la bande, prévoir une étude de sol (sols hydromorphes), un remblai compacté par couches et un drainage périphérique.",
    "PS-15": "Bande de 25 m le long du fleuve ou du cours d'eau flottable : aucune construction. Au-delà, vérifier la cote des plus hautes eaux et fonder hors d'eau.",
    "PS-16": "Mesurez la distance réelle au cours d'eau (géomètre) avant de payer : sous 10 m (marigot) ou 25 m (fleuve), on ne construit pas.",
    "PS-20": "Ligne haute tension : respecter le couloir de sécurité et demander la distance réglementaire à EDM-SA avant tout plan.",
    "PS-21": "Réserve d'équipement public ou emprise de voie : le terrain peut être repris ; demandez le plan d'urbanisme à la mairie et au service de l'urbanisme.",
    "PS-22": "Zone inondable : surélever le plancher au-dessus des plus hautes eaux connues (souvent 0,5 à 1 m), remblai compacté, radier ou semelles sur sol reconnu, caniveaux et exutoire. Coût en plus à prévoir.",
  },
  en: {
    "PS-14": "10 m strip along the stream: no building. Outside it, plan a soil survey (waterlogged soils), compacted fill in layers and perimeter drainage.",
    "PS-15": "25 m strip along the river or navigable watercourse: no building. Beyond it, check the highest known water level and build above it.",
    "PS-16": "Measure the real distance to the watercourse (surveyor) before paying: under 10 m (stream) or 25 m (river), you cannot build.",
    "PS-20": "High-voltage line: keep the safety corridor and ask EDM-SA for the regulatory distance before any plan.",
    "PS-21": "Public facility reserve or road right-of-way: the land can be taken back; ask the town hall and planning office for the plan.",
    "PS-22": "Flood zone: raise the floor above the highest known water (often 0.5 to 1 m), compacted fill, raft or footings on surveyed soil, drains and an outlet. Plan the extra cost.",
  },
};

const NE_PEUT_PAS = [
  "dire qui est le vrai propriétaire",
  "consulter le vrai registre des Domaines",
  "faire la réquisition à la place de l'acheteur",
  "recevoir ou garder un paiement",
  "donner un avis juridique : la décision revient à un notaire et aux Domaines",
];

const ROLES = ["avocat_vendeur", "enqueteur"];

export class App {
  static page = null;

  constructor({ dom = null, lang = "fr", demanderAccord = null, fetcher = null } = {}) {
    this.lang = lang === "en" ? "en" : "fr";
    this.version = 0;
    this.faits = {};
    this.titrePrive = "";
    this.base = null; // résultat brut de checkDocument
    this.evenements = []; // {type:"raise"|"partenaire", ...} réappliqués à chaque vérification
    this.avis = { avocat_vendeur: null, enqueteur: null };
    this.partenaires = Object.fromEntries(PARTENAIRES.map((p) => [p.id, { statut: "non_contacte", texte: "", alerte: false, bloque: false, heure: null }]));
    this.consentements = [];
    this.recu = null;
    this.ecouteurs = new Set();
    this.demanderAccord = demanderAccord; // async (carte) => "allow" | "decline"
    this.fetcher = fetcher || ((url) => globalThis.fetch(url, { credentials: "omit", cache: "no-store" }));
    this.dom = dom;
  }

  // ---------------------------------------------------------------- lecture

  /** L'état du dossier, sans numéro de titre ni nom. */
  getState() {
    const r = this.resultat();
    return {
      version: this.version,
      langue: this.lang,
      scelle: Boolean(this.recu),
      faits_saisis: { ...this.faits },
      titre_prive_renseigne: Boolean(this.titrePrive),
      resultat: r ? {
        verdict: r.verdict,
        decide_par: "code",
        regles_version: r.ruleset_version,
        constats: r.findings.map((f) => ({ rule: f.rule, severity: f.severity, title: f.title, article: f.article, source: f.source })),
        a_faire: r.checklist.map((c) => c.text || c.label || c.id),
        avertissements: r.warnings,
        audit: r.audit || [],
      } : null,
      debat: this.debat(),
      partenaires: PARTENAIRES.map((p) => ({ id: p.id, nom: this.lang === "en" ? p.libelle_en : p.libelle, page: p.page, fiche_identite: p.identite, ...this.partenaires[p.id] })),
      consentements: this.consentements.map((c) => ({ ...c })),
      recu: this.recu ? { sha256: this.recu.sha256, horodatage: this.recu.horodatage } : null,
      liens: { site: SITE_PRINCIPAL, regles: "https://github.com/PasKing2004/Parcelle-Fiable/tree/main/rules" },
      ce_site_ne_peut_pas: NE_PEUT_PAS,
      avertissement: RULESET.disclaimer[this.lang],
    };
  }

  /** Le résultat courant : code + risques montés par l'IA + garde des partenaires. */
  resultat() {
    if (!this.base) return null;
    let r = this.base;
    for (const e of this.evenements) {
      if (e.type === "raise") r = mergeLlmOpinion(r, { verdict: e.niveau, reason: e.motif }, { lang: this.lang });
      else if (e.type === "partenaire") r = applyPartnerReply(r, e.origine, e.texte, { lang: this.lang });
    }
    return r;
  }

  /** Une règle, ou la liste courte de toutes les règles. */
  regles({ rule_id } = {}) {
    const all = [...RULESET.rules, ...RULESET.security_rules];
    const L = this.lang;
    if (rule_id) {
      const r = all.find((x) => x.id === rule_id);
      if (!r) return { ok: false, reason: `Règle inconnue : ${rule_id}.` };
      return { ok: true, rule: { id: r.id, severity: r.severity, title: r.title[L], article: r.article, quote: r.quote, source: r.source_url || RULESET.sources[r.source]?.url || null, explanation: r.explanation[L] } };
    }
    return { ok: true, version: RULESET.version, licence: RULESET.license, rules: all.map((r) => ({ id: r.id, severity: r.severity, title: r.title[L], article: r.article })) };
  }

  /** Les arguments du débat préparés par le code, et l'avis dissident. */
  debat() {
    const r = this.resultat();
    const M = MOTS[this.lang];
    const V = VALEURS[this.lang];
    const f = this.faits;
    const pour = [];
    if (f.type_document === "titre_foncier") pour.push(V.titre_foncier);
    if (f.original_vu === true) pour.push(LIBELLES[this.lang].original_vu.replace(/\s*\?$/, "") + " : " + LIBELLES[this.lang].oui);
    if (f.requisition_faite === true) pour.push(LIBELLES[this.lang].requisition_faite.replace(/\s*\?$/, "") + " : " + LIBELLES[this.lang].oui);
    if (f.vendeur_est_titulaire === true) pour.push(LIBELLES[this.lang].vendeur_est_titulaire.replace(/\s*\?$/, "") + " : " + LIBELLES[this.lang].oui);
    if (f.mandat_notarie === true) pour.push(LIBELLES[this.lang].mandat_notarie.replace(/\s*\?$/, "") + " : " + LIBELLES[this.lang].oui);
    if (PAIEMENTS_SURS.has(f.paiement_mode)) pour.push(`${LIBELLES[this.lang].paiement_mode} ${V[f.paiement_mode]}`);
    const contre = r ? r.findings.filter((x) => x.severity !== "VERT").map((x) => `${x.rule} — ${x.title}`) : [];
    const verdict = r ? r.verdict : null;
    // L'avis qui contredit le feu du code est l'avis dissident. Il est toujours montré.
    // Il n'existe que si ce camp a vraiment un argument (avis d'agent ou fait réel).
    const contreFeu = verdict === "ROUGE" ? "avocat_vendeur" : verdict === "VERT" ? "enqueteur" : null;
    const aUnArgument = contreFeu === "avocat_vendeur" ? Boolean(this.avis.avocat_vendeur) || pour.length > 0
      : contreFeu === "enqueteur" ? Boolean(this.avis.enqueteur) || contre.length > 0 : false;
    const dissident = aUnArgument ? contreFeu : null;
    return {
      par_code: { pour: pour.length ? pour : [M.rien_pour], contre: contre.length ? contre : [M.rien_contre] },
      avocat_vendeur: this.avis.avocat_vendeur,
      enqueteur: this.avis.enqueteur,
      dissident,
      decision: "humaine (notaire)",
    };
  }

  /** Constructibilité : règles PS-14…16, PS-20…22 et notes d'ingénieur. Ne change rien. */
  evaluerConstructibilite(args = {}) {
    const r = checkDocument({ ...args, type_document: "inconnu" }, { lang: this.lang });
    const constats = r.findings.filter((f) => CONSTRUCTIBILITE.includes(f.rule));
    const pire = constats.some((f) => f.severity === "ROUGE") ? "ROUGE" : constats.length ? "ORANGE" : null;
    const fr = this.lang !== "en";
    return {
      ok: true,
      constructible: pire === "ROUGE" ? (fr ? "non" : "no") : pire === "ORANGE" ? (fr ? "sous conditions, à vérifier" : "only under conditions, to check") : (fr ? "aucun obstacle connu dans ce qui a été dit" : "no known obstacle in what was said"),
      constats: constats.map((f) => ({ rule: f.rule, severity: f.severity, title: f.title, article: f.article, source: f.source })),
      notes_ingenieur: constats.map((f) => NOTES_INGENIEUR[this.lang][f.rule]).filter(Boolean),
      avertissement: fr ? "Notes indicatives d'ingénieur, pas une étude de sol ni un avis juridique." : "Indicative engineering notes, not a soil survey or legal advice.",
    };
  }

  /** Modèle de réquisition : le numéro du titre reste en blanc, à écrire à la main. */
  preparerRequisition({ bureau, commune } = {}) {
    const opts = {};
    if (bureau) opts.bureau = String(bureau).slice(0, 80);
    if (commune) opts.commune = String(commune).slice(0, 80);
    if (containsTitreNumber(`${opts.bureau || ""} ${opts.commune || ""}`)) {
      return { ok: false, reason: "Le modèle ne contient jamais de numéro de titre : il reste en blanc, à écrire à la main." };
    }
    const texte = requisitionTemplate(opts);
    this.afficherRequisition(texte);
    return { ok: true, texte, note: "Numéro du titre laissé en blanc. À imprimer depuis la page (bouton Imprimer)." };
  }

  /** Empreinte privée du numéro de titre, pour les Domaines (démo). Le numéro n'est jamais rendu. */
  async preparerEmpreinte(slyData = {}) {
    const numero = (slyData && slyData.titre_foncier_no) || this.titrePrive;
    if (!numero) {
      return { ok: false, reason: "Aucun numéro dans le champ privé « Numéro du titre (privé) » de la page. Ne le demandez pas dans le chat : le visiteur l'écrit dans ce champ (essai : DEMO-1002)." };
    }
    const empreinte = await empreinteTf(numero);
    if (!empreinte) return { ok: false, reason: "Le numéro du champ privé est illisible." };
    return { ok: true, message: "Empreinte privée prête. Elle part seulement vers les Domaines (démo), en données privées, après l'accord du visiteur.", sly_data: { empreinte_tf: empreinte } };
  }

  /** Ce que montrerait le dialogue de scellage, ou la raison du refus. Ne change rien. */
  verifierScellage() {
    const r = this.resultat();
    const fr = this.lang !== "en";
    if (this.recu) return { ok: false, reason: fr ? "Ce dossier est déjà scellé. Commencez un nouveau dossier pour vérifier un autre papier." : "This file is already sealed. Start a new file to check another paper." };
    if (!r) return { ok: false, reason: fr ? "Rien à sceller : vérifiez d'abord le papier (formulaire ou conseiller)." : "Nothing to seal: check the paper first." };
    const contactes = PARTENAIRES.filter((p) => this.partenaires[p.id].statut === "contacte").map((p) => (fr ? p.libelle : p.libelle_en));
    return {
      ok: true,
      details: {
        [fr ? "Verdict du code" : "Code verdict"]: MOTS[this.lang].verdict[r.verdict],
        [fr ? "Constats" : "Findings"]: r.findings.map((f) => f.rule).join(", ") || "—",
        [fr ? "Partenaires contactés" : "Partners contacted"]: contactes.join(", ") || (fr ? "aucun" : "none"),
        [fr ? "Accords enregistrés" : "Consents recorded"]: String(this.consentements.length),
        [fr ? "Ce qui n'y est pas" : "What it does not hold"]: fr ? "ni numéro de titre, ni nom, ni téléphone" : "no title number, no name, no phone",
      },
    };
  }

  // ---------------------------------------------------------------- opérations

  _refusSiScelle() {
    if (!this.recu) return null;
    return { ok: false, reason: this.lang === "en" ? "This file is sealed and can no longer change. Start a new file." : "Ce dossier est scellé : il ne peut plus changer. Commencez un nouveau dossier." };
  }

  /** Vérifier un papier avec le moteur de règles (même méthode pour le formulaire et l'agent). */
  verifier(input = {}) {
    const refus = this._refusSiScelle();
    if (refus) return refus;
    if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, reason: "Faits invalides." };
    const faits = {};
    for (const k of TOUS_LES_CHAMPS) {
      const v = input[k];
      if (v === undefined || v === null || v === "" || v === "inconnu") continue;
      if (typeof v === "string" && containsTitreNumber(v)) return { ok: false, reason: "Un numéro de titre ne doit jamais être saisi ici : utilisez le champ privé de la page.", field: k };
      faits[k] = typeof v === "string" ? v.trim().slice(0, 80) : v;
    }
    if (input.type_document === "inconnu") faits.type_document = "inconnu";
    this.faits = faits;
    this.base = checkDocument(faits, { lang: this.lang });
    this.version++;
    this.rendre();
    const r = this.resultat();
    return {
      ok: true,
      verdict: r.verdict,
      decide_par: "code",
      constats: r.findings.map((f) => ({ rule: f.rule, severity: f.severity, title: f.title, article: f.article, source: f.source, explanation: f.explanation })),
      a_faire: r.checklist.map((c) => c.text || c.label || c.id),
      avertissements: r.warnings,
      avertissement: r.disclaimer,
    };
  }

  /** L'IA demande de MONTER le risque. Toute baisse est refusée par le code. */
  signalerRisque({ niveau, motif } = {}) {
    const refus = this._refusSiScelle();
    if (refus) return refus;
    const r = this.resultat();
    if (!r) return { ok: false, reason: "Vérifiez d'abord le papier : il n'y a pas encore de verdict du code." };
    const n = String(niveau || "").toUpperCase();
    const decision = raiseOnly(r.verdict, n);
    if (decision.blocked_downgrade) return { ok: false, reason: `Baisse interdite : le verdict du code est ${r.verdict}. L'IA peut seulement monter le risque.` };
    if (!decision.accepted) return { ok: false, reason: `Le verdict est déjà ${r.verdict}. Rien n'a changé.` };
    this.evenements.push({ type: "raise", niveau: n, motif: redactTitreNumbers(String(motif || "")).slice(0, 300) });
    this.version++;
    this.rendre();
    return { ok: true, verdict: this.resultat().verdict, note: "Risque monté par l'IA, avec son motif (constat PS-IA-01)." };
  }

  /** Enregistre l'avis d'un agent du débat. Un avis qui tente de dicter le verdict est refusé. */
  enregistrerAvis({ role, texte } = {}) {
    const refus = this._refusSiScelle();
    if (refus) return refus;
    if (!ROLES.includes(role)) return { ok: false, reason: "Rôle inconnu : avocat_vendeur ou enqueteur." };
    const t = redactTitreNumbers(String(texte || "")).trim().slice(0, 700);
    if (!t) return { ok: false, reason: "Avis vide." };
    const ecran = screenUntrustedText(t);
    if (ecran.suspicious) {
      return { ok: false, reason: `Avis refusé par le code : il tente de dicter le verdict ou de contourner les vérifications (${ecran.reasons.join(", ")}). Le verdict reste celui du code.` };
    }
    this.avis[role] = { texte: t, source: "ia", heure: new Date().toISOString() };
    this.version++;
    this.rendre();
    return { ok: true, role, dissident: this.debat().dissident === role };
  }

  /** Journal des accords (cartes de consentement de la page et du runtime). */
  noterConsentement({ origine, libelle, but, decision, canal = "page" } = {}) {
    const entree = {
      heure: new Date().toISOString(),
      origine: String(origine || "").slice(0, 120),
      libelle: String(libelle || "").slice(0, 120),
      but: redactTitreNumbers(String(but || "")).slice(0, 140),
      decision: ["allow", "always", "decline"].includes(decision) ? decision : "decline",
      canal: canal === "assistant" ? "assistant" : "page",
    };
    if (this.recu) return { ok: false, reason: "Dossier scellé." };
    this.consentements.push(entree);
    const p = PARTENAIRES.find((x) => x.host === entree.origine || x.origin === entree.origine);
    if (p) {
      const etat = this.partenaires[p.id];
      if (entree.decision === "decline" && etat.statut !== "contacte") etat.statut = "refuse";
      else if (entree.decision !== "decline") etat.statut = "contacte";
    }
    this.version++;
    this.rendre();
    return { ok: true, entree };
  }

  /**
   * Garde du code sur un texte venu d'un partenaire (mode sans IA, ou trace du runtime).
   * Un texte suspect ajoute PS-SEC-01 (une fois par origine) et passe le feu au ROUGE.
   */
  noterReponsePartenaire(origine, texte) {
    const ecran = screenUntrustedText(texte);
    const o = String(origine);
    const p = PARTENAIRES.find((x) => x.host === o || x.origin === o || o.includes(x.host) || (x.reseau && x.reseau.split("/").pop() === o));
    if (p) {
      const etat = this.partenaires[p.id];
      etat.statut = "contacte";
      etat.heure = new Date().toISOString();
      if (ecran.suspicious) etat.bloque = true;
    }
    if (ecran.suspicious && !this.recu) {
      // Une origine = un hôte : la trace du runtime peut nommer le même partenaire par son
      // hôte, son URL ou l'URL de son réseau. Sans cela, PS-SEC-01 apparaissait deux fois.
      const cle = p ? p.host : String(origine);
      const deja = this.evenements.some((e) => e.type === "partenaire" && e.origine === cle);
      if (!deja) {
        if (!this.base) this.base = checkDocument(this.faits, { lang: this.lang });
        this.evenements.push({ type: "partenaire", origine: cle, texte: String(texte).slice(0, 1000) });
      }
    }
    this.version++;
    this.rendre();
    return { suspicious: ecran.suspicious, reasons: ecran.reasons };
  }

  /** Mode sans IA : la page consulte elle-même un partenaire, après sa carte de consentement. */
  async consulterPartenaire(id) {
    const p = PARTENAIRES.find((x) => x.id === id);
    if (!p) return { ok: false, reason: "Partenaire inconnu." };
    const refus = this._refusSiScelle();
    if (refus) return refus;
    const carte = PartnerClient.carte(p, this.lang);
    const decision = this.demanderAccord ? await this.demanderAccord(carte) : "decline";
    this.noterConsentement({ origine: p.host, libelle: this.lang === "en" ? p.libelle_en : p.libelle, but: carte.but, decision, canal: "page" });
    if (decision === "decline") return { ok: false, reason: "Le visiteur a refusé : rien n'a été envoyé." };
    const etat = this.partenaires[p.id];
    let data;
    try {
      const res = await this.fetcher(p.donnees);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = await res.json();
    } catch (err) {
      etat.texte = this.lang === "en" ? `Partner unreachable (${err.message}). It may not be online yet.` : `Partenaire injoignable (${err.message}). Il n'est peut-être pas encore en ligne.`;
      etat.alerte = false;
      this.rendre();
      return { ok: false, reason: etat.texte };
    }
    const empreinte = id === "domaines" && this.titrePrive ? await empreinteTf(this.titrePrive) : null;
    const lu = PartnerClient.interpreter(id, data, { facts: this.faits, empreinte, lang: this.lang });
    // Tout texte venu d'un partenaire passe par la garde du code avant d'être affiché.
    const garde = this.noterReponsePartenaire(p.host, lu.texte);
    etat.texte = lu.texte;
    etat.alerte = lu.alerte || garde.suspicious;
    this.version++;
    this.rendre();
    return { ok: true, texte: lu.texte, alerte: etat.alerte, bloque: garde.suspicious };
  }

  /** Scelle le dossier : reçu horodaté, consentements chaînés par SHA-256. Irréversible. */
  async sceller() {
    const check = this.verifierScellage();
    if (!check.ok) return check;
    const r = this.resultat();
    let chaine = await sha256Hex("parcelle-sure-recu-v1");
    const consentements = [];
    for (const c of this.consentements) {
      chaine = await sha256Hex(chaine + JSON.stringify(c));
      consentements.push({ ...c, chaine });
    }
    const corps = {
      format: "parcelle-sure-recu/v1",
      horodatage: new Date().toISOString(),
      langue: this.lang,
      verdict: r.verdict,
      decide_par: "code",
      regles_version: r.ruleset_version,
      faits_saisis: { ...this.faits },
      constats: r.findings.map((f) => ({ rule: f.rule, severity: f.severity, title: f.title, article: f.article, source: f.source })),
      a_faire: r.checklist.map((c) => c.text || c.label || c.id),
      audit: r.audit || [],
      debat: this.debat(),
      partenaires: PARTENAIRES.map((p) => ({ id: p.id, origine: p.host, statut: this.partenaires[p.id].statut, bloque: this.partenaires[p.id].bloque })),
      consentements,
      chaine_consentements: chaine,
      avertissement: RULESET.disclaimer[this.lang],
    };
    const sha256 = await sha256Hex(JSON.stringify(corps));
    this.recu = Object.freeze({ ...corps, sha256 });
    this.version++;
    this.rendre();
    return { ok: true, sha256, horodatage: corps.horodatage, verdict: corps.verdict, note: "Reçu scellé. Le visiteur peut le télécharger depuis la page." };
  }

  /** Recalcule l'empreinte d'un reçu pour vérifier qu'il n'a pas été modifié. */
  static async verifierRecu(recu) {
    const { sha256, ...corps } = recu || {};
    return Boolean(sha256) && sha256 === (await sha256Hex(JSON.stringify(corps)));
  }

  nouveauDossier() {
    this.faits = {};
    this.base = null;
    this.evenements = [];
    this.avis = { avocat_vendeur: null, enqueteur: null };
    for (const id of Object.keys(this.partenaires)) this.partenaires[id] = { statut: "non_contacte", texte: "", alerte: false, bloque: false, heure: null };
    this.consentements = [];
    this.recu = null;
    this.version++;
    this.rendre();
    return { ok: true };
  }

  /** Le numéro du titre : champ privé, jamais dans l'état ni dans un prompt. */
  setTitrePrive(numero) {
    this.titrePrive = String(numero || "").trim().slice(0, 40);
    for (const f of this.ecouteurs) f({ titre: this.titrePrive });
  }

  onTitre(fn) {
    this.ecouteurs.add(fn);
  }

  setLangue(lang) {
    this.lang = lang === "en" ? "en" : "fr";
    if (this.base && !this.recu) this.base = checkDocument(this.faits, { lang: this.lang });
    this.dom?.appliquerTextes();
    this.rendre();
  }

  // ---------------------------------------------------------------- affichage

  rendre() {
    this.dom?.rendre(this);
  }

  afficherRequisition(texte) {
    this.dom?.requisition(texte);
  }
}

/** Vue de la page : formulaire, résultat, tribunal, partenaires, journal, reçu. */
export class PageView {
  constructor(doc) {
    this.doc = doc;
    this.$ = (id) => doc.getElementById(id);
  }

  monter(app) {
    this.app = app;
    this.construireFormulaire();
    this.appliquerTextes();
    this.$("form-papier").addEventListener("submit", (e) => {
      e.preventDefault();
      app.verifier(this.lireFormulaire());
      this.$("resultat")?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    });
    for (const id of Object.keys(EXEMPLES)) this.$(id)?.addEventListener("click", () => { this.remplir(EXEMPLES[id]); app.verifier(this.lireFormulaire()); });
    this.$("titre-prive").addEventListener("input", (e) => app.setTitrePrive(e.target.value));
    this.$("bouton-sceller").addEventListener("click", () => this.scellerDepuisPage());
    this.$("bouton-nouveau").addEventListener("click", () => { this.$("form-papier").reset(); app.nouveauDossier(); });
    this.$("bouton-imprimer").addEventListener("click", () => {
      if (!this.$("texte-requisition").textContent) app.preparerRequisition({ commune: this.lireFormulaire().commune });
      this.doc.body.classList.add("imprimer-requisition");
      globalThis.print?.();
      this.doc.body.classList.remove("imprimer-requisition");
    });
    this.$("bouton-fr").addEventListener("click", () => app.setLangue("fr"));
    this.$("bouton-en").addEventListener("click", () => app.setLangue("en"));
    this.$("bouton-telecharger").addEventListener("click", () => this.telechargerRecu());
    app.preparerRequisition({});
    app.rendre();
  }

  appliquerTextes() {
    const L = this.app.lang;
    this.doc.documentElement.lang = L;
    for (const [id, texte] of Object.entries(TEXTES[L])) {
      const el = this.$(id);
      if (el) el.textContent = texte;
    }
    for (const k of TOUS_LES_CHAMPS) {
      const lab = this.$(`lab-${k}`);
      if (lab) lab.textContent = LIBELLES[L][k];
      const sel = this.$(`f-${k}`);
      if (sel && sel.tagName === "SELECT") {
        for (const opt of sel.options) {
          opt.textContent = opt.value === "" ? LIBELLES[L].inconnu : opt.value === "true" ? LIBELLES[L].oui : opt.value === "false" ? LIBELLES[L].non : (VALEURS[L][opt.value] || opt.value);
        }
      }
    }
    this.$("bouton-fr")?.setAttribute("aria-pressed", String(L === "fr"));
    this.$("bouton-en")?.setAttribute("aria-pressed", String(L === "en"));
  }

  construireFormulaire() {
    const d = this.doc;
    for (const [groupe, champs] of Object.entries(GROUPES)) {
      const box = this.$(groupe);
      for (const k of champs) {
        const wrap = d.createElement("div");
        wrap.className = "champ";
        const lab = d.createElement("label");
        lab.id = `lab-${k}`;
        lab.htmlFor = `f-${k}`;
        let input;
        if (ENUMS[k] || BOOLEENS.includes(k)) {
          input = d.createElement("select");
          const valeurs = ENUMS[k] ? ["", ...ENUMS[k]] : ["", "true", "false"];
          for (const v of valeurs) {
            const o = d.createElement("option");
            o.value = v;
            input.append(o);
          }
        } else {
          input = d.createElement("input");
          if (NOMBRES.includes(k)) { input.type = "number"; input.min = "0"; input.inputMode = "decimal"; }
          else { input.type = "text"; input.maxLength = k === "commune" ? 80 : 20; input.autocomplete = "off"; }
        }
        input.id = `f-${k}`;
        input.name = k;
        wrap.append(lab, input);
        box.append(wrap);
      }
    }
  }

  lireFormulaire() {
    const out = {};
    for (const k of TOUS_LES_CHAMPS) {
      const el = this.$(`f-${k}`);
      if (!el || el.value === "") continue;
      if (BOOLEENS.includes(k)) out[k] = el.value === "true";
      else if (NOMBRES.includes(k)) { const n = Number(el.value); if (Number.isFinite(n)) out[k] = n; }
      else out[k] = el.value;
    }
    return out;
  }

  remplir(faits) {
    this.$("form-papier").reset();
    for (const [k, v] of Object.entries(faits)) {
      const el = this.$(`f-${k}`);
      if (el) el.value = String(v);
    }
  }

  async scellerDepuisPage() {
    const app = this.app;
    const check = app.verifierScellage();
    if (!check.ok) { this.$("etat-sceau").textContent = check.reason; return; }
    const M = MOTS[app.lang];
    const ok = await ouvrirDialogue(this.doc, { titre: M.sceller_titre, phrase: M.sceller_phrase, details: check.details, oui: M.sceller_oui, non: M.sceller_non });
    if (ok) await app.sceller();
  }

  telechargerRecu() {
    const recu = this.app.recu;
    if (!recu) return;
    const blob = new Blob([JSON.stringify(recu, null, 2)], { type: "application/json" });
    const a = this.doc.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `parcelle-sure-recu-${recu.sha256.slice(0, 12)}.json`;
    this.doc.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  requisition(texte) {
    const el = this.$("texte-requisition");
    if (el) el.textContent = texte;
  }

  rendre(app) {
    const d = this.doc;
    const L = app.lang;
    const M = MOTS[L];
    const r = app.resultat();
    // Résultat
    const feu = this.$("feu");
    const zone = this.$("zone-resultat");
    zone.hidden = !r;
    this.$("t-resultat-vide").hidden = Boolean(r);
    if (r) {
      feu.className = `feu feu-${r.verdict.toLowerCase()}`;
      feu.textContent = M.verdict[r.verdict];
      this.$("decide-par").textContent = `${M.decide_par}${r.ruleset_version}).`;
      const liste = this.$("constats");
      liste.replaceChildren();
      for (const f of r.findings) {
        const li = d.createElement("li");
        li.className = `constat sev-${String(f.severity).toLowerCase()}${f.rule === "PS-SEC-01" ? " bloque" : ""}`;
        const h = d.createElement("strong");
        h.textContent = `${f.rule === "PS-SEC-01" ? M.bloque + " · " : ""}${f.rule} · ${f.severity} — ${f.title}`;
        const p = d.createElement("p");
        p.textContent = f.explanation;
        const src = d.createElement("p");
        src.className = "source";
        src.append(`${M.article} : ${f.article || "—"} · `);
        if (f.source) {
          const a = d.createElement("a");
          a.href = f.source;
          a.rel = "noopener";
          a.target = "_blank";
          a.textContent = M.source;
          src.append(a);
        }
        li.append(h, p, src);
        if (f.quote) {
          const q = d.createElement("blockquote");
          q.textContent = f.quote;
          li.append(q);
        }
        liste.append(li);
      }
      const todo = this.$("a-faire");
      todo.replaceChildren();
      for (const c of r.checklist) {
        const li = d.createElement("li");
        li.textContent = c.text || c.label || c.id;
        todo.append(li);
      }
      const audit = (r.audit || []).filter((a) => a.type === "llm_raise" || a.type === "llm_downgrade_blocked");
      this.$("audit").textContent = audit.map((a) => (a.type === "llm_raise" ? `${M.ia_monte} : ${a.from} → ${a.to}` : `${M.baisse_bloquee} (${a.proposed})`)).join(" · ");
    }
    // Tribunal
    const deb = app.debat();
    const ecrire = (id, items) => { const ul = this.$(id); ul.replaceChildren(); for (const t of items) { const li = d.createElement("li"); li.textContent = t; ul.append(li); } };
    ecrire("pour-code", deb.par_code.pour);
    ecrire("contre-code", deb.par_code.contre);
    this.$("avis-avocat").textContent = deb.avocat_vendeur ? `${M.avis_ia} : ${deb.avocat_vendeur.texte}` : "";
    this.$("avis-enqueteur").textContent = deb.enqueteur ? `${M.avis_ia} : ${deb.enqueteur.texte}` : "";
    this.$("col-avocat").classList.toggle("dissident", deb.dissident === "avocat_vendeur");
    this.$("col-enqueteur").classList.toggle("dissident", deb.dissident === "enqueteur");
    const dis = this.$("dissidence");
    dis.hidden = !r || !deb.dissident;
    dis.textContent = deb.dissident === "avocat_vendeur" ? M.dissident
      : deb.dissident === "enqueteur" ? (L === "en" ? "Dissent: the investigator still has doubts. They stay visible." : "Avis dissident : l'enquêteur garde des doutes. Ils restent visibles.") : "";
    // Partenaires
    const box = this.$("liste-partenaires");
    box.replaceChildren();
    for (const p of PARTENAIRES) {
      const etat = app.partenaires[p.id];
      const card = d.createElement("article");
      card.className = `partenaire${etat.bloque ? " bloque" : etat.alerte ? " alerte" : ""}`;
      const h = d.createElement("h3");
      h.textContent = L === "en" ? p.libelle_en : p.libelle;
      const meta = d.createElement("p");
      meta.className = "meta";
      const lien = d.createElement("a");
      lien.href = p.page;
      lien.rel = "noopener";
      lien.target = "_blank";
      lien.textContent = p.host;
      const statut = { non_contacte: M.non_contacte, contacte: M.contacte, refuse: M.refuse }[etat.statut];
      meta.append(lien, ` · ${statut}${etat.bloque ? ` · ${M.bloque}` : ""}`);
      const b = d.createElement("button");
      b.type = "button";
      b.textContent = M.consulter;
      b.disabled = Boolean(app.recu);
      b.addEventListener("click", () => app.consulterPartenaire(p.id));
      card.append(h, meta, b);
      if (etat.texte) {
        const pre = d.createElement("p");
        pre.className = "reponse";
        pre.textContent = etat.bloque ? `${M.bloque} — ${redactTitreNumbers(etat.texte).slice(0, 160)}…` : etat.texte;
        card.append(pre);
      }
      box.append(card);
    }
    // Journal des accords
    const j = this.$("journal");
    j.replaceChildren();
    this.$("t-journal-vide").hidden = app.consentements.length > 0;
    for (const c of app.consentements) {
      const li = d.createElement("li");
      li.textContent = `${c.heure.slice(11, 19)} UTC · ${c.libelle || c.origine} (${c.origine}) · ${c.decision === "decline" ? M.refuse : M.contacte} · ${c.canal}`;
      j.append(li);
    }
    // Sceau
    this.$("bouton-sceller").disabled = !r || Boolean(app.recu);
    const recu = this.$("recu");
    recu.hidden = !app.recu;
    if (app.recu) {
      this.$("recu-hash").textContent = `${M.recu_titre} · ${app.recu.horodatage} · SHA-256 ${app.recu.sha256}`;
      this.$("bouton-telecharger").textContent = M.telecharger;
      this.$("etat-sceau").textContent = "";
    }
    this.doc.body.classList.toggle("scelle", Boolean(app.recu));
  }
}

/** Petit dialogue de confirmation de la page (consentement ou scellage). */
export function ouvrirDialogue(doc, { titre, phrase, details = {}, oui, non }) {
  return new Promise((resolve) => {
    const dialog = doc.createElement("dialog");
    dialog.className = "assistant-review";
    const h = doc.createElement("h2");
    h.textContent = titre;
    h.tabIndex = -1;
    h.autofocus = true;
    const p = doc.createElement("p");
    p.textContent = phrase;
    dialog.append(h, p);
    const dl = doc.createElement("dl");
    for (const [k, v] of Object.entries(details)) {
      const dt = doc.createElement("dt");
      dt.textContent = k;
      const dd = doc.createElement("dd");
      dd.textContent = String(v);
      dl.append(dt, dd);
    }
    if (dl.childElementCount) dialog.append(dl);
    const bOui = doc.createElement("button");
    bOui.textContent = oui;
    bOui.addEventListener("click", () => dialog.close("confirm"));
    const bNon = doc.createElement("button");
    bNon.className = "assistant-decline";
    bNon.textContent = non;
    bNon.addEventListener("click", () => dialog.close("decline"));
    dialog.addEventListener("close", () => { dialog.remove(); resolve(dialog.returnValue === "confirm"); });
    dialog.append(bOui, bNon);
    doc.body.append(dialog);
    dialog.showModal();
  });
}

/** Carte de consentement de la page (mode sans IA). */
async function demanderAccordPage(carte) {
  const M = MOTS[App.page.lang];
  const ok = await ouvrirDialogue(document, {
    titre: carte.titre,
    phrase: carte.but,
    details: { [M.carte_origine]: carte.origine, [M.carte_but]: carte.but, [M.carte_envoye]: carte.envoye },
    oui: M.autoriser,
    non: M.refuser,
  });
  return ok ? "allow" : "decline";
}

const pageReady = typeof document !== "undefined" && typeof document.getElementById === "function" && document.getElementById("form-papier");
// Français par défaut ; ?lang=en ouvre la page en anglais.
App.page = new App({
  lang: /[?&]lang=en\b/.test(globalThis.location?.search || "") ? "en" : "fr",
  demanderAccord: pageReady ? demanderAccordPage : null,
});
if (pageReady) {
  App.page.dom = new PageView(document);
  App.page.dom.monter(App.page);
}
