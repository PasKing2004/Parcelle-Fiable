// Parcelle Fiable — objet de page (App.page) : l'état du dossier et une méthode par opération.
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
import { lireEtVerifierFiche } from "./identite-signee.js";
import { TEXTES, MOTS } from "./i18n.js";
import { ListeSelect } from "./liste-select.js";
import { Sons, signalCoche } from "./sons.js";
import { ENUMS, BOOLEENS, NOMBRES, LIBELLES, VALEURS, GROUPES, EXEMPLES, TOUS_LES_CHAMPS, AIDES, CHAMPS_CLES } from "./fields.js";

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
    this.verifieA = null; // heure ISO de la dernière vérification
    this.evenements = []; // {type:"raise"|"partenaire", ...} réappliqués à chaque vérification
    this.avis = { avocat_vendeur: null, enqueteur: null };
    this.partenaires = Object.fromEntries(PARTENAIRES.map((p) => [p.id, { statut: "non_contacte", texte: "", alerte: false, bloque: false, heure: null }]));
    this.consentements = [];
    this.identites = {}; // fiche signée de chaque partenaire, vérifiée avant sa carte d'accord
    this.coches = new Set(); // points de la liste « Avant de payer » cochés par le visiteur
    this.recu = null;
    this.chrono = null; // durées réelles mesurées pendant la vérification (frise de la page)
    this.enAttente = null; // partenaire dont la carte de consentement est ouverte
    this.dossier = 0; // numéro du dossier : « Nouveau dossier » l'incrémente (réponses tardives ignorées)
    this.scellageEnCours = false; // empreinte SHA-256 en cours de calcul : pas de 2e scellage
    this.ecouteurs = new Set();
    this.ecouteursLangue = new Set();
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
        verifie_a: this.verifieA,
        non_indiques: this.nonIndiques().map((x) => x.champ),
      } : null,
      debat: this.debat(),
      partenaires: PARTENAIRES.map((p) => ({ id: p.id, nom: this.lang === "en" ? p.libelle_en : p.libelle, page: p.page, fiche_identite: p.identite, fiche_signee: p.fiche_signee, ...this.partenaires[p.id], identite: this.resumeIdentite(p.id) })),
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

  /**
   * Les faits clés que le vendeur n'a pas indiqués. Ce n'est pas une erreur de saisie :
   * chacun reste un point à demander avant de payer (étape 4 de la page).
   */
  nonIndiques() {
    const f = this.faits;
    const M = MOTS[this.lang];
    const out = [];
    for (const k of CHAMPS_CLES) {
      if (k === "distance_cours_eau_m" && (!f.cours_eau_type || f.cours_eau_type === "aucun")) continue;
      const v = f[k];
      if (v === undefined || v === null || v === "" || v === "inconnu") out.push({ champ: k, libelle: LIBELLES[this.lang][k].replace(/\s*\?$/, "") });
    }
    if (!this.titrePrive) out.push({ champ: "numero_titre", libelle: M.numero_titre });
    return out;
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

  /**
   * Les Domaines ne peuvent rien vérifier sans titre foncier (ou sans son numéro) : la carte
   * le dit tout de suite et son bouton est désactivé. null quand la consultation a un sens.
   */
  etatDomaines() {
    const type = this.faits.type_document;
    if (type && type !== "inconnu" && type !== "titre_foncier") return { raison: "sans_titre" };
    if (!this.titrePrive) return { raison: "sans_numero" };
    return null;
  }

  /** Coche ou décoche un point de la liste « Avant de payer » (par son texte). */
  cocherTache(texte, coche) {
    if (this.recu) return { ok: false, reason: "Dossier scellé." };
    const r = this.resultat();
    const textes = r ? r.checklist.map((c) => c.text || c.label || c.id) : [];
    if (!textes.includes(texte)) return { ok: false, reason: "Point inconnu." };
    if (coche) this.coches.add(texte); else this.coches.delete(texte);
    return { ok: true, ...this.avancement() };
  }

  /** Combien de points de la liste « Avant de payer » sont faits. */
  avancement() {
    const r = this.resultat();
    const textes = r ? r.checklist.map((c) => c.text || c.label || c.id) : [];
    const faits = textes.filter((t) => this.coches.has(t));
    return { faits: faits.length, total: textes.length, textes_faits: faits };
  }

  /** Ce que montrerait le dialogue de scellage, ou la raison du refus. Ne change rien. */
  verifierScellage() {
    const r = this.resultat();
    const fr = this.lang !== "en";
    if (this.recu) return { ok: false, reason: fr ? "Ce dossier est déjà scellé. Commencez un nouveau dossier pour vérifier un autre papier." : "This file is already sealed. Start a new file to check another paper." };
    if (!r) return { ok: false, reason: fr ? "Rien à sceller : vérifiez d'abord le papier (formulaire ou conseiller)." : "Nothing to seal: check the paper first." };
    if (this.scellageEnCours) return { ok: false, reason: fr ? "Scellage déjà en cours…" : "Sealing already in progress…" };
    if (this.consultationEnCours()) return { ok: false, reason: fr ? "Attendez la réponse du partenaire avant de sceller." : "Wait for the partner's reply before sealing." };
    const contactes = PARTENAIRES.filter((p) => this.partenaires[p.id].statut === "contacte").map((p) => (fr ? p.libelle : p.libelle_en));
    const M = MOTS[this.lang];
    const av = this.avancement();
    const incomplet = av.total > 0 && av.faits < av.total;
    return {
      ok: true,
      avancement: { faits: av.faits, total: av.total },
      avertissement: incomplet ? M.sceller_attention(av.faits, av.total) : null,
      details: {
        [M.sceller_liste]: M.sceller_liste_val(av.faits, av.total),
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
    const maintenant = () => globalThis.performance?.now?.() ?? Date.now();
    const t0 = maintenant();
    const faits = {};
    for (const k of TOUS_LES_CHAMPS) {
      const v = input[k];
      if (v === undefined || v === null || v === "" || v === "inconnu") continue;
      if (typeof v === "string" && containsTitreNumber(v)) return { ok: false, reason: "Un numéro de titre ne doit jamais être saisi ici : utilisez le champ privé de la page.", field: k };
      faits[k] = typeof v === "string" ? v.trim().slice(0, 80) : v;
    }
    if (input.type_document === "inconnu") faits.type_document = "inconnu";
    this.faits = faits;
    const t1 = maintenant();
    this.base = checkDocument(faits, { lang: this.lang });
    const t2 = maintenant();
    this.verifieA = new Date().toISOString();
    this.coches = new Set(); // nouvelle vérification = nouvelle liste
    this.chrono = { lire_ms: t1 - t0, regles_ms: t2 - t1, debat_ms: 0, sceller_ms: null };
    const t3 = maintenant();
    this.debat();
    this.chrono.debat_ms = maintenant() - t3;
    this.version++;
    this.dom?.refleterFaits?.(faits);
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

  /** Résumé de la fiche signée d'un partenaire (état du dossier, reçu), ou null. */
  resumeIdentite(id) {
    const r = this.identites[id];
    if (!r) return null;
    return { statut: r.statut, verifiee: r.verifiee, empreinte_cle: r.empreinte || r.empreinte_annoncee || null, emise_le: r.emise_le || null, expire_le: r.expire_le || null, verifie_a: r.verifie_a || null };
  }

  /**
   * Lit et vérifie la fiche signée (/.well-known/agent-facts.json) d'un partenaire avec la clé
   * du registre (config/partners.json). Une requête GET publique, sans cookie : rien ne part.
   */
  async verifierIdentite(id) {
    const p = PARTENAIRES.find((x) => x.id === id || x.host === id || x.origin === id);
    if (!p) return null;
    const r = await lireEtVerifierFiche(p, this.fetcher);
    this.identites[p.id] = r;
    this.version++;
    this.rendre();
    return r;
  }

  /** Journal des accords (cartes de consentement de la page et du runtime). */
  noterConsentement({ origine, libelle, but, decision, canal = "page", identite = null } = {}) {
    const entree = {
      heure: new Date().toISOString(),
      origine: String(origine || "").slice(0, 120),
      libelle: String(libelle || "").slice(0, 120),
      but: redactTitreNumbers(String(but || "")).slice(0, 140),
      decision: ["allow", "always", "decline"].includes(decision) ? decision : "decline",
      canal: canal === "assistant" ? "assistant" : "page",
    };
    if (identite) entree.identite = String(identite).slice(0, 40);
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

  /** Vrai quand une carte d'accord est ouverte ou qu'un partenaire n'a pas encore répondu. */
  consultationEnCours() {
    return Boolean(this.enAttente) || Object.values(this.partenaires).some((e) => e.enCours);
  }

  /** Mode sans IA : la page consulte elle-même un partenaire, après sa carte de consentement. */
  async consulterPartenaire(id) {
    const p = PARTENAIRES.find((x) => x.id === id);
    if (!p) return { ok: false, reason: "Partenaire inconnu." };
    const refus = this._refusSiScelle();
    if (refus) return refus;
    const etat0 = this.partenaires[p.id];
    // Numéro du dossier relu après chaque attente : si le visiteur a commencé un nouveau
    // dossier entre-temps, la réponse tardive (même celle du piège) est ignorée.
    const dossier = this.dossier;
    const perime = () => this.dossier !== dossier;
    const ignoree = () => ({ ok: false, ignore: true, reason: this.lang === "en" ? "Reply ignored: a new file was started meanwhile." : "Réponse ignorée : un nouveau dossier a été commencé entre-temps." });
    // Domaines sans numéro de titre : il n'y a rien à comparer au registre. La page le dit
    // tout de suite (c'est un signal d'alerte), sans carte de consentement ni requête.
    const dom = id === "domaines" ? this.etatDomaines() : null;
    if (dom) {
      const M = MOTS[this.lang];
      etat0.texte = dom.raison === "sans_titre" ? M.domaines_sans_titre : M.domaines_sans_numero;
      etat0.alerte = true;
      this.version++;
      this.rendre();
      return { ok: false, reason: etat0.texte, sans_numero: true };
    }
    this.enAttente = p.id;
    this.rendre();
    let decision;
    let carte;
    try {
      // AVANT la carte d'accord : la fiche signée du partenaire est vérifiée (clé du registre).
      // Non vérifiée → la carte le dit en rouge et demande une confirmation renforcée.
      const identite = await this.verifierIdentite(p.id);
      if (perime()) return ignoree();
      carte = { ...PartnerClient.carte(p, this.lang), identite, renforce: !identite?.verifiee };
      decision = this.demanderAccord ? await this.demanderAccord(carte) : "decline";
    } finally {
      if (!perime() && this.enAttente === p.id) this.enAttente = null;
    }
    if (perime()) return ignoree();
    this.noterConsentement({ origine: p.host, libelle: this.lang === "en" ? p.libelle_en : p.libelle, but: carte.but, decision, canal: "page", identite: carte.identite?.statut });
    if (decision === "decline") return { ok: false, reason: "Le visiteur a refusé : rien n'a été envoyé." };
    const etat = this.partenaires[p.id];
    let data;
    const tP = globalThis.performance?.now?.() ?? Date.now();
    // Pendant l'attente, la carte dit « Contact en cours… » (pas encore « Contacté »).
    etat.enCours = true;
    this.rendre();
    try {
      const res = await this.fetcher(p.donnees);
      if (perime()) return ignoree();
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = await res.json();
      if (perime()) return ignoree();
    } catch (err) {
      if (perime()) return ignoree();
      etat.enCours = false;
      etat.texte = this.lang === "en" ? `Partner unreachable (${err.message}). It may not be online yet.` : `Partenaire injoignable (${err.message}). Il n'est peut-être pas encore en ligne.`;
      etat.alerte = false;
      this.rendre();
      return { ok: false, reason: etat.texte };
    }
    const empreinte = id === "domaines" && this.titrePrive ? await empreinteTf(this.titrePrive) : null;
    if (perime()) return ignoree();
    const lu = PartnerClient.interpreter(id, data, { facts: this.faits, empreinte, lang: this.lang });
    etat.enCours = false;
    // Tout texte venu d'un partenaire passe par la garde du code avant d'être affiché.
    const garde = this.noterReponsePartenaire(p.host, lu.texte);
    etat.ms = (globalThis.performance?.now?.() ?? Date.now()) - tP;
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
    this.scellageEnCours = true;
    this.rendre(); // le bouton « Sceller » se désactive pendant le calcul
    try {
      return await this._sceller();
    } finally {
      this.scellageEnCours = false;
      this.rendre();
    }
  }

  async _sceller() {
    const dossier = this.dossier;
    const r = this.resultat();
    const tS = globalThis.performance?.now?.() ?? Date.now();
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
      a_faire_faits: this.avancement().textes_faits,
      audit: r.audit || [],
      debat: this.debat(),
      partenaires: PARTENAIRES.map((p) => ({ id: p.id, origine: p.host, statut: this.partenaires[p.id].statut, bloque: this.partenaires[p.id].bloque, identite: this.identites[p.id]?.statut || null })),
      consentements,
      chaine_consentements: chaine,
      avertissement: RULESET.disclaimer[this.lang],
    };
    const sha256 = await sha256Hex(JSON.stringify(corps));
    if (this.dossier !== dossier) return { ok: false, reason: this.lang === "en" ? "A new file was started: nothing was sealed." : "Un nouveau dossier a été commencé : rien n'a été scellé." };
    this.recu = Object.freeze({ ...corps, sha256 });
    if (this.chrono) this.chrono.sceller_ms = (globalThis.performance?.now?.() ?? Date.now()) - tS;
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
    this.verifieA = null;
    this.evenements = [];
    this.avis = { avocat_vendeur: null, enqueteur: null };
    for (const id of Object.keys(this.partenaires)) this.partenaires[id] = { statut: "non_contacte", texte: "", alerte: false, bloque: false, heure: null };
    this.consentements = [];
    this.identites = {};
    this.coches = new Set();
    this.recu = null;
    this.chrono = null;
    this.enAttente = null;
    this.dossier++;
    this.version++;
    this.rendre();
    return { ok: true };
  }

  /** Le numéro du titre : champ privé, jamais dans l'état ni dans un prompt. */
  setTitrePrive(numero) {
    this.titrePrive = String(numero || "").trim().slice(0, 40);
    for (const f of this.ecouteurs) f({ titre: this.titrePrive });
    this.rendre();
  }

  onTitre(fn) {
    this.ecouteurs.add(fn);
  }

  setLangue(lang) {
    this.lang = lang === "en" ? "en" : "fr";
    // Même scellé, l'affichage change de langue : le reçu, lui, reste figé dans this.recu.
    if (this.base) {
      // Les points cochés sont gardés par position : leurs textes changent de langue.
      const avant = this.resultat()?.checklist.map((c) => c.text || c.label || c.id) || [];
      const pos = avant.map((t, i) => (this.coches.has(t) ? i : -1)).filter((i) => i >= 0);
      this.base = checkDocument(this.faits, { lang: this.lang });
      const apres = this.resultat()?.checklist.map((c) => c.text || c.label || c.id) || [];
      this.coches = new Set(pos.map((i) => apres[i]).filter(Boolean));
    }
    const changer = () => {
      this.dom?.appliquerTextes();
      this.rendre();
      for (const f of this.ecouteursLangue) f(this.lang);
    };
    if (this.dom?.lot) this.dom.lot(changer); else changer();
  }

  /** Prévenir (ex. le conseiller IA) quand la page change de langue. */
  onLangue(fn) {
    this.ecouteursLangue.add(fn);
  }

  // ---------------------------------------------------------------- affichage

  rendre() {
    this.dom?.rendre(this);
  }

  afficherRequisition(texte) {
    this.dom?.requisition(texte);
  }
}

/**
 * L'état de la barre d'étapes : une étape est « faite » seulement pour le dossier en cours.
 * Après « Nouveau dossier », tout revient à zéro.
 */
export function etatsEtapes(app) {
  const r = app.resultat();
  return {
    1: Boolean(r),
    2: Boolean(r),
    3: Object.values(app.partenaires).some((p) => p.statut !== "non_contacte"),
    4: Boolean(app.recu),
  };
}

/** Une heure ISO en heure de ce téléphone, « 15:14:00 » : la seule convention de la page. */
export function heureLocale(iso, lang = "fr", avecDate = false) {
  const h = new Date(iso);
  if (Number.isNaN(h.getTime())) return "";
  const loc = lang === "en" ? "en-GB" : "fr-FR";
  // Formateurs créés une fois (Intl est coûteux sur un petit téléphone), même résultat que toLocale*String.
  const f = (FORMATS[loc] ||= { heure: new Intl.DateTimeFormat(loc, { hour: "2-digit", minute: "2-digit", second: "2-digit" }), date: new Intl.DateTimeFormat(loc) });
  const heure = f.heure.format(h);
  return avecDate ? `${f.date.format(h)} ${heure}` : heure;
}
const FORMATS = {};

/** Vue de la page : 4 étapes (papier, résultat, partenaires, avant de payer) + conseiller. */
export class PageView {
  constructor(doc) {
    this.doc = doc;
    this.$ = (id) => doc.getElementById(id);
    this.formModifie = false;
    this.derniereVersionAnimee = 0;
    // L'identité sonore (js/sons.js) : jamais sans un geste réel de la personne.
    this.sons = new Sons({ win: doc.defaultView || globalThis });
    this.tamponsVus = new Set(); // partenaires dont le tampon BLOQUÉ est déjà tombé
    this.badgesVus = new Set(); // badges d'identité déjà posés (animation jouée une fois)
    this.etapesCochees = new Set();
  }

  monter(app) {
    this.app = app;
    this.construireFormulaire();
    // Les listes au style du site ; le <select> natif caché reste la source de vérité.
    if (typeof this.doc.defaultView?.HTMLSelectElement === "function") this.listes = ListeSelect.enrichirTout(this.$("form-papier"));
    this.appliquerTextes();
    const form = this.$("form-papier");
    // « Vérifier » au doigt ou à la touche Entrée : un geste réel, qui autorise le son.
    this.$("bouton-verifier")?.addEventListener("click", (e) => this.sons.geste(e));
    // Tout appui réel sur la page ouvre le son (le contexte audio naît pendant le geste,
    // ce qu'exige Chrome sur Android) ; un bouton répond par un petit clic de papier.
    const docGeste = (e) => this.sons.geste(e);
    this.doc.addEventListener("pointerdown", docGeste, true);
    this.doc.addEventListener("keydown", docGeste, true);
    this.doc.addEventListener("click", (e) => {
      const b = e.target?.closest?.("button, [role=option], [role=combobox], summary, a.bouton");
      if (!b || !e.isTrusted || b.disabled) return;
      if (b.id === "bouton-verifier" || b.id === "bouton-son") return;
      this.sons.jouer("clic");
    }, true);
    form.addEventListener("keydown", (e) => { if (e.key === "Enter") this.sons.geste(e); });
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      // L'ancre est remise avant le défilement vers le résultat, jamais pendant.
      const res = this.lot(() => { this.cacherNote("note-exemple"); return app.verifier(this.lireFormulaire()); });
      if (res && res.ok) {
        this.sons.jouer("verifier");
        this.montrerResultat();
      }
    });
    this.$("bouton-son")?.addEventListener("click", (e) => {
      const actif = this.sons.setActif(!this.sons.actif);
      this.majBoutonSon();
      if (actif) { this.sons.geste(e); this.sons.jouer("accord"); }
    });
    // Un changement après la vérification : le dire, plutôt que laisser un vieux résultat passer pour neuf.
    const changement = (e) => {
      if (e.target?.id === "titre-prive") return;
      this.majCompteurs();
      if (app.base && !app.recu) { this.formModifie = true; this.majNoteModifie(); }
    };
    form.addEventListener("input", changement);
    form.addEventListener("change", changement);
    for (const id of Object.keys(EXEMPLES)) {
      this.$(id)?.addEventListener("click", () => this.lot(() => {
        // Un exemple remplit seulement le formulaire : le résultat reste vide jusqu'au clic sur « Vérifier ».
        this.remplir(EXEMPLES[id]);
        // « Titre foncier vérifié » apporte son numéro de démo (champ privé) pour montrer la
        // carte d'accord des Domaines ; les autres exemples retirent ce numéro de démo.
        const titre = this.$("titre-prive");
        if (titre) {
          if (id === "ex-tf" && !titre.value) titre.value = "DEMO-1002";
          else if (id !== "ex-tf" && titre.value === "DEMO-1002") titre.value = "";
          app.setTitrePrive(titre.value);
        }
        app.nouveauDossier();
        this.formModifie = false;
        this.majNoteModifie();
        const note = this.$("note-exemple");
        this.exempleNote = id;
        note.textContent = MOTS[app.lang].note_exemple(this.$(id).textContent);
        note.hidden = false;
        this.$("bouton-verifier")?.focus?.({ preventScroll: true });
      }));
    }
    this.$("titre-prive").addEventListener("input", (e) => app.setTitrePrive(e.target.value));
    this.$("bouton-sceller").addEventListener("click", (e) => { this.sons.geste(e); this.scellerDepuisPage(); });
    this.$("bouton-nouveau").addEventListener("click", () => {
      const titre = this.$("titre-prive");
      this.lot(() => {
        form.reset();
        if (titre) app.setTitrePrive("");
        this.cacherNote("note-exemple");
        this.formModifie = false;
        app.nouveauDossier();
        this.majCompteurs();
      });
      this.etapeActive("etape-1");
      this.$("etape-1")?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    });
    this.$("bouton-imprimer").addEventListener("click", () => {
      if (!this.$("texte-requisition").textContent) app.preparerRequisition({ commune: this.lireFormulaire().commune });
      const det = this.$("requisition");
      const ouvert = det?.open;
      if (det) det.open = true;
      this.doc.body.classList.add("imprimer-requisition");
      globalThis.print?.();
      this.doc.body.classList.remove("imprimer-requisition");
      if (det) det.open = ouvert;
    });
    this.$("bouton-fr").addEventListener("click", () => app.setLangue("fr"));
    this.$("bouton-en").addEventListener("click", () => app.setLangue("en"));
    this.$("bouton-telecharger").addEventListener("click", () => this.telechargerRecu());
    this.$("bouton-copier")?.addEventListener("click", () => this.copierEmpreinte());
    this.$("bouton-imprimer-recu")?.addEventListener("click", () => {
      this.doc.body.classList.add("imprimer-recu");
      globalThis.print?.();
      this.doc.body.classList.remove("imprimer-recu");
    });
    this.suivreEtapes();
    app.preparerRequisition({});
    this.majCompteurs();
    app.rendre();
    // Préparer au repos les formateurs d'heure (le premier appel à Intl coûte cher sur un petit téléphone).
    const w = this.doc.defaultView;
    if (typeof w?.requestIdleCallback === "function") w.requestIdleCallback(() => { for (const l of ["fr", "en"]) heureLocale(new Date().toISOString(), l, true); });
  }

  cacherNote(id) {
    const el = this.$(id);
    if (el) el.hidden = true;
  }

  majNoteModifie() {
    const el = this.$("note-modifie");
    if (!el) return;
    el.hidden = !this.formModifie;
    el.textContent = this.formModifie ? MOTS[this.app.lang].note_modifie : "";
  }

  /** Après « Vérifier » : aller au feu, le faire apparaître, donner l'heure. */
  montrerResultat() {
    this.formModifie = false;
    this.majNoteModifie();
    const feu = this.$("feu");
    if (!feu) return;
    const bloc = this.$("feu-bloc") || feu;
    // Relance l'animation sans forcer une mise en page de toute la page (pas de offsetWidth).
    if (bloc.classList.contains("apparait") && typeof bloc.getAnimations === "function") {
      for (const a of bloc.getAnimations({ subtree: true })) { a.cancel(); a.play(); }
    } else bloc.classList.add("apparait");
    const reduit = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    // Le signal du verdict tombe avec le feu qui s'allume (vibration courte pour ROUGE).
    const signal = { ROUGE: "rouge", ORANGE: "orange", VERT: "vert" }[this.app.resultat()?.verdict];
    if (signal) globalThis.setTimeout?.(() => this.sons.jouer(signal), reduit ? 0 : 160);
    (this.$("resultat") || bloc).scrollIntoView?.({ behavior: reduit ? "auto" : "smooth", block: "start" });
    feu.focus?.({ preventScroll: true });
  }

  /** La barre d'étapes : l'étape en cours de lecture est soulignée, une étape finie porte une coche. */
  suivreEtapes() {
    const liens = [...this.doc.querySelectorAll("#barre-etapes a[data-etape]")];
    this.liensEtapes = liens;
    const sections = liens.map((a) => this.$(a.getAttribute("href").slice(1))).filter(Boolean);
    if (!sections.length || typeof globalThis.addEventListener !== "function") return;
    let prevu = false;
    const maj = () => {
      prevu = false;
      // L'étape en cours : la dernière dont le haut a passé le tiers supérieur de l'écran.
      const ligne = (globalThis.innerHeight || 800) * 0.35;
      let courant = sections[0].id;
      for (const s of sections) if (s.getBoundingClientRect().top <= ligne) courant = s.id;
      this.etapeActive(courant);
    };
    const planifier = () => { if (!prevu) { prevu = true; (globalThis.requestAnimationFrame || setTimeout)(maj); } };
    globalThis.addEventListener("scroll", planifier, { passive: true });
    globalThis.addEventListener("resize", planifier);
    maj();
  }

  /** Souligne l'étape en cours (par l'id de sa section). */
  etapeActive(id) {
    for (const a of this.liensEtapes || []) {
      const actif = a.getAttribute("href") === `#${id}`;
      a.classList.toggle("actif", actif);
      if (actif) a.setAttribute("aria-current", "step"); else a.removeAttribute("aria-current");
    }
  }

  /** Le bouton 🔊/🔇 : état, icône et nom dans la langue de la page. */
  majBoutonSon() {
    const b = this.$("bouton-son");
    if (!b) return;
    const M = MOTS[this.app?.lang || "fr"];
    b.setAttribute("aria-pressed", String(this.sons.actif));
    // L'icône 🔊 / 🔇 est dessinée en SVG (visible même sans police d'émojis) ; le CSS
    // montre l'une ou l'autre selon aria-pressed.
    const nom = b.querySelector(".son-nom");
    if (nom) nom.textContent = M.son_nom;
    b.title = this.sons.actif ? M.son_couper : M.son_activer;
  }

  majEtapes(app) {
    const faits = etatsEtapes(app);
    const M = MOTS[app.lang];
    for (const a of this.liensEtapes || []) {
      const fait = Boolean(faits[a.dataset.etape]);
      // La coche s'imprime (petit rebond) au moment où l'étape devient faite.
      const nouveau = fait && !this.etapesCochees.has(a.dataset.etape);
      if (fait) this.etapesCochees.add(a.dataset.etape); else this.etapesCochees.delete(a.dataset.etape);
      a.classList.toggle("vient-coche", nouveau || (fait && a.classList.contains("vient-coche")));
      a.classList.toggle("fait", fait);
      // Pour les lecteurs d'écran : « Papier, fait ».
      let sr = a.querySelector(".sr-etat");
      if (!sr) { sr = this.doc.createElement("span"); sr.className = "sr sr-etat"; a.append(sr); }
      sr.textContent = fait ? `\u00A0(${M.tl_etat.fait})` : "";
    }
  }

  /** « 3/9 renseignés » sur chaque groupe replié. */
  majCompteurs() {
    const M = MOTS[this.app.lang];
    for (const [groupe, champs] of Object.entries(GROUPES)) {
      const n = champs.filter((k) => this.$(`f-${k}`)?.value !== "" && this.$(`f-${k}`)?.value !== undefined).length;
      const el = this.$(`n-${groupe}`);
      if (el) { el.textContent = M.renseignes(n, champs.length); el.classList.toggle("zero", n === 0); }
      for (const k of champs) this.$(`f-${k}`)?.closest?.(".champ")?.classList.toggle("vide", !this.$(`f-${k}`)?.value);
    }
  }

  appliquerTextes() {
    const L = this.app.lang;
    this.doc.documentElement.lang = L;
    // L'onglet du navigateur suit la langue de la page.
    if (MOTS[L]?.titre_onglet && "title" in this.doc) this.doc.title = MOTS[L].titre_onglet;
    for (const [id, texte] of Object.entries(TEXTES[L])) {
      const el = this.$(id);
      if (el) el.textContent = texte;
    }
    for (const k of TOUS_LES_CHAMPS) {
      const lab = this.$(`lab-${k}`);
      if (lab) lab.textContent = LIBELLES[L][k];
      const aide = this.$(`aide-${k}`);
      if (aide) aide.textContent = AIDES[L][k] || "";
      const sel = this.$(`f-${k}`);
      if (sel && sel.tagName === "SELECT") {
        for (const opt of sel.options) {
          opt.textContent = opt.value === "" ? LIBELLES[L].inconnu : opt.value === "true" ? LIBELLES[L].oui : opt.value === "false" ? LIBELLES[L].non : (VALEURS[L][opt.value] || opt.value);
        }
      } else if (sel) sel.placeholder = LIBELLES[L].vide;
    }
    const titre = this.$("titre-prive");
    if (titre) titre.placeholder = LIBELLES[L].vide;
    this.majBoutonSon();
    this.$("barre-etapes")?.setAttribute("aria-label", L === "en" ? "Steps" : "Étapes");
    this.$("bouton-fr")?.setAttribute("aria-pressed", String(L === "fr"));
    this.$("bouton-en")?.setAttribute("aria-pressed", String(L === "en"));
    if (this.app) { this.majCompteurs?.(); this.majNoteModifie?.(); }
    this.majNoteExemple(L);
  }

  /** La note « Exemple … chargé » suit la langue (elle restait en français en anglais). */
  majNoteExemple(L) {
    const note = this.$("note-exemple");
    const ex = this.exempleNote && this.$(this.exempleNote);
    if (note && !note.hidden && ex) note.textContent = MOTS[L].note_exemple(ex.textContent);
  }

  construireFormulaire() {
    const d = this.doc;
    for (const [groupe, champs] of Object.entries(GROUPES)) {
      const box = this.$(groupe);
      for (const k of champs) {
        const wrap = d.createElement("div");
        wrap.className = "champ vide";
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
        const aide = d.createElement("p");
        aide.className = "aide-champ";
        aide.id = `aide-${k}`;
        input.setAttribute("aria-describedby", aide.id);
        wrap.append(lab, input, aide);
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
    // Le numéro privé n'appartient pas à l'exemple : il reste tel que le visiteur l'a écrit.
    const titre = this.$("titre-prive")?.value || "";
    this.$("form-papier").reset();
    if (this.$("titre-prive")) this.$("titre-prive").value = titre;
    this.refleterFaits(faits);
    // Les groupes restent repliés : leur compteur (« 4/9 renseignés ») montre ce que
    // l'exemple a rempli, et la page reste courte sur téléphone.
  }

  /** Montre dans le formulaire les faits vérifiés (aussi quand c'est le conseiller IA qui vérifie). */
  refleterFaits(faits) {
    for (const k of TOUS_LES_CHAMPS) {
      const el = this.$(`f-${k}`);
      if (!el) continue;
      const v = faits[k];
      const val = v === undefined || v === null || v === "inconnu" ? "" : String(v);
      if (el.tagName === "SELECT" && val && ![...el.options].some((o) => o.value === val)) continue;
      el.value = val;
    }
    this.majCompteurs?.();
  }

  async scellerDepuisPage() {
    const app = this.app;
    if (this.dialogueScellage) return; // un seul dialogue de scellage à la fois
    const check = app.verifierScellage();
    if (!check.ok) { this.$("etat-sceau").textContent = check.reason; return; }
    const M = MOTS[app.lang];
    this.dialogueScellage = true;
    let ok;
    try {
      ok = await ouvrirDialogue(this.doc, { titre: M.sceller_titre, phrase: M.sceller_phrase, alerte: check.avertissement, details: check.details, oui: M.sceller_oui, non: M.sceller_non });
    } finally {
      this.dialogueScellage = false;
    }
    if (ok) {
      const res = await app.sceller();
      if (!res.ok) this.$("etat-sceau").textContent = res.reason;
      if (app.recu) {
        this.sons.jouer("scelle");
        // Le bouton « Sceller » est désactivé : le focus passe au reçu au lieu de tomber sur la page.
        const recu = this.$("recu");
        if (recu && !recu.hidden && (this.doc.activeElement === this.doc.body || this.doc.activeElement?.disabled)) recu.focus({ preventScroll: true });
      }
    }
  }

  async copierEmpreinte() {
    const recu = this.app.recu;
    const b = this.$("bouton-copier");
    if (!recu || !b) return;
    try {
      await globalThis.navigator.clipboard.writeText(recu.sha256);
    } catch {
      // Sans presse-papiers : sélectionner l'empreinte pour une copie à la main.
      const sel = globalThis.getSelection?.();
      const range = this.doc.createRange?.();
      if (sel && range) { range.selectNodeContents(this.$("recu-hash")); sel.removeAllRanges(); sel.addRange(range); }
      return;
    }
    const M = MOTS[this.app.lang];
    b.textContent = M.copie;
    b.classList.add("copie");
    setTimeout(() => { b.textContent = TEXTES[this.app.lang]["bouton-copier"]; b.classList.remove("copie"); }, 1800);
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

  /**
   * Ce que la personne lit (l'élément à 40 % de la hauteur de l'écran, par son id) et sa
   * position : rendre() reconstruit des listes au-dessus (constats, partenaires), ce qui
   * ferait sauter la page quand une réponse arrive. garderAncre() la remet en place.
   */
  ancreDeLecture() {
    const w = this.doc.defaultView;
    if (!w || !(w.scrollY > 0) || typeof this.doc.elementFromPoint !== "function") return null;
    let n = this.doc.elementFromPoint((w.innerWidth || 390) / 2, (w.innerHeight || 800) * 0.4);
    const main = this.doc.querySelector("main");
    while (n && n !== main && !n.id) n = n.parentElement;
    if (!n || n === main || !main?.contains(n)) return null;
    return { id: n.id, haut: n.getBoundingClientRect().top };
  }

  garderAncre(ancre) {
    const n = ancre && this.$(ancre.id);
    if (!n || n.closest("[hidden]")) return;
    const dy = n.getBoundingClientRect().top - ancre.haut;
    if (Math.abs(dy) >= 1) this.doc.defaultView.scrollBy(0, dy);
  }

  rendre(app) {
    // L'ancre est lue au premier rendu d'une suite de rendus, puis remise une seule fois,
    // juste avant que le navigateur dessine (micro-tâche) : une seule mise en page forcée.
    if (this.ancreFixe === undefined && !this.ancrePrevue) {
      const ancre = this.ancreDeLecture();
      if (ancre) {
        this.ancrePrevue = true;
        globalThis.queueMicrotask(() => { this.ancrePrevue = false; this.garderAncre(ancre); });
      }
    }
    // rendre() reconstruit les cartes des partenaires : le focus clavier y est gardé
    // (par la clé de la carte), et revient sur la carte après sa carte d'accord.
    const actif = this.doc.activeElement;
    const surCorps = !actif || actif === this.doc.body;
    const cle = actif?.closest?.("[data-focus-cle]")?.dataset.focusCle || (surCorps ? this.focusRetour : null);
    this.rendreTout(app);
    if (cle && (surCorps || !actif.isConnected || actif.disabled)) {
      this.focusRetour = null;
      this.remettreFocus(cle);
    }
  }

  /** Focus sur le bouton de la carte s'il est actif, sinon sur la carte elle-même. */
  remettreFocus(cle) {
    const carte = this.doc.querySelector(`[data-focus-cle="${cle}"]`);
    if (!carte) return;
    const b = carte.querySelector("button:not([disabled])");
    (b || carte).focus({ preventScroll: true });
  }

  /**
   * Plusieurs changements d'un coup (langue, exemple, nouveau dossier) : l'ancre est lue une
   * fois avant, quand la mise en page est propre, et remise une fois après.
   */
  lot(fn) {
    if (this.ancreFixe !== undefined) return fn();
    const ancre = this.ancreDeLecture();
    this.ancreFixe = ancre;
    try { return fn(); } finally { this.ancreFixe = undefined; this.garderAncre(ancre); }
  }

  rendreTout(app) {
    const d = this.doc;
    const L = app.lang;
    const M = MOTS[L];
    const r = app.resultat();
    const el = (tag, cls, texte) => { const e = d.createElement(tag); if (cls) e.className = cls; if (texte !== undefined) e.textContent = texte; return e; };
    // Étape 2 : résultat
    const feu = this.$("feu");
    const zone = this.$("zone-resultat");
    zone.hidden = !r;
    this.$("resultat-vide").hidden = Boolean(r);
    if (r) {
      const v = r.verdict.toLowerCase();
      const bloc = this.$("feu-bloc");
      if (bloc) bloc.className = `feu-bloc etat-${v}${bloc.classList.contains("apparait") ? " apparait" : ""}`;
      feu.className = `feu feu-${v}`;
      feu.textContent = M.verdict[r.verdict];
      const h = app.verifieA ? new Date(app.verifieA) : null;
      this.$("verifie-a").textContent = h ? M.verifie_a(heureLocale(app.verifieA, L)) : "";
      this.$("decide-par").textContent = `${M.decide_par}${r.ruleset_version}).`;
      const n = { ROUGE: 0, ORANGE: 0, VERT: 0 };
      for (const f of r.findings) n[f.severity] = (n[f.severity] || 0) + 1;
      this.$("resume-constats").textContent = r.findings.length ? M.resume(n) : M.aucun_constat;
      const liste = this.$("constats");
      liste.replaceChildren();
      if (!r.findings.some((f) => f.rule === "PS-SEC-01")) this.tamponsVus.delete("constat");
      for (const f of r.findings) {
        const sev = String(f.severity).toLowerCase();
        const bloque = f.rule === "PS-SEC-01";
        const li = el("li", `constat sev-${sev}${bloque ? " bloque" : ""}`);
        const det = d.createElement("details");
        if (bloque) det.open = true;
        const sum = d.createElement("summary");
        const tete = el("span", "constat-tete");
        tete.append(el("span", `badge badge-${sev}`, M.sev[f.severity] || f.severity), el("span", "regle", f.rule));
        const ia = f.rule === "PS-IA-01";
        tete.append(el("span", `origine ${ia ? "origine-ia" : "origine-code"}`, ia ? M.par_ia : M.par_code));
        sum.append(tete, el("strong", "constat-titre", f.title));
        if (bloque) {
          const tombe = !this.tamponsVus.has("constat");
          this.tamponsVus.add("constat");
          sum.append(el("span", `tampon${tombe ? " tombe" : ""}`, M.tampon));
        }
        const src = el("p", "source");
        // Ponctuation de la langue : « Article : … » en français, "Article: …" en anglais.
        src.append(`${M.article}${L === "en" ? ":" : " :"} ${f.article || "—"}`);
        if (f.source) {
          const a = el("a", "", M.source);
          a.href = f.source;
          a.rel = "noopener";
          a.target = "_blank";
          src.append(" · ", a);
        }
        det.append(sum, el("p", "", f.explanation), src);
        if (f.quote) det.append(el("blockquote", "", f.quote));
        li.append(det);
        liste.append(li);
      }
      const audit = (r.audit || []).filter((a) => a.type === "llm_raise" || a.type === "llm_downgrade_blocked");
      this.$("audit").textContent = audit.map((a) => (a.type === "llm_raise" ? `${M.ia_monte} : ${a.from} → ${a.to}` : `${M.baisse_bloquee} (${a.proposed})`)).join(" · ");
      this.$("audit").hidden = audit.length === 0;
    }
    this.rendreFrise(app, r);
    // Étape 4 : avant de payer (liste du code à cocher + ce que le vendeur n'a pas indiqué)
    this.$("zone-avant").hidden = !r;
    this.$("t-avant-vide").hidden = Boolean(r);
    const todo = this.$("a-faire");
    todo.replaceChildren();
    const demander = this.$("a-demander");
    demander.replaceChildren();
    if (r) {
      r.checklist.forEach((c, i) => {
        const texte = c.text || c.label || c.id;
        const li = el("li", "tache");
        const lab = d.createElement("label");
        const box = d.createElement("input");
        box.type = "checkbox";
        box.id = `tache-${i}`;
        box.checked = app.coches.has(texte);
        box.disabled = Boolean(app.recu);
        box.addEventListener("change", () => {
          app.cocherTache(texte, box.checked);
          this.sons.jouer(signalCoche(app.coches.size, box.checked));
          li.classList.toggle("cochee", box.checked);
          this.majProgression(app);
        });
        li.classList.toggle("cochee", box.checked);
        lab.append(box, el("span", "case", ""), el("span", "tache-texte", texte));
        li.append(lab);
        todo.append(li);
      });
      this.majProgression(app);
      const manque = app.nonIndiques();
      this.$("bloc-a-demander").hidden = manque.length === 0;
      for (const x of manque) demander.append(el("li", "", M.a_demander(x.libelle)));
    }
    // Tribunal
    const deb = app.debat();
    const ecrire = (id, items) => { const ul = this.$(id); ul.replaceChildren(); for (const t of items) ul.append(el("li", "", t)); };
    ecrire("pour-code", deb.par_code.pour);
    ecrire("contre-code", deb.par_code.contre);
    this.$("avis-avocat").textContent = deb.avocat_vendeur ? `${M.avis_ia} : ${deb.avocat_vendeur.texte}` : "";
    this.$("avis-enqueteur").textContent = deb.enqueteur ? `${M.avis_ia} : ${deb.enqueteur.texte}` : "";
    this.$("avis-avocat").hidden = !deb.avocat_vendeur;
    this.$("avis-enqueteur").hidden = !deb.enqueteur;
    this.$("col-avocat").classList.toggle("dissident", deb.dissident === "avocat_vendeur");
    this.$("col-enqueteur").classList.toggle("dissident", deb.dissident === "enqueteur");
    const dis = this.$("dissidence");
    dis.hidden = !r || !deb.dissident;
    dis.textContent = deb.dissident === "avocat_vendeur" ? M.dissident
      : deb.dissident === "enqueteur" ? (L === "en" ? "Dissent: the investigator still has doubts. They stay visible." : "Avis dissident : l'enquêteur garde des doutes. Ils restent visibles.") : "";
    if (deb.avocat_vendeur || deb.enqueteur) { const t = this.$("d-tribunal"); if (t) t.open = true; }
    // Étape 3 : partenaires
    const box = this.$("liste-partenaires");
    box.replaceChildren();
    for (const p of PARTENAIRES) {
      const etat = app.partenaires[p.id];
      const attend = app.enAttente === p.id;
      const enCours = Boolean(etat.enCours);
      // Domaines sans titre (ou sans numéro) : rien à consulter, et la carte le dit d'emblée.
      const dom = p.id === "domaines" && !app.recu ? app.etatDomaines() : null;
      if (!etat.bloque) this.tamponsVus.delete(p.id);
      const card = el("article", `partenaire${etat.bloque ? " bloque" : etat.alerte || dom ? " alerte" : ""} p-${etat.statut}${attend ? " attend" : ""}${enCours ? " en-cours" : ""}`);
      card.id = `p-carte-${p.id}`;
      card.dataset.focusCle = `partenaire-${p.id}`;
      card.tabIndex = -1;
      card.setAttribute("aria-labelledby", `p-titre-${p.id}`);
      const tete = el("div", "partenaire-tete");
      const h = el("h3", "", L === "en" ? p.libelle_en : p.libelle);
      h.id = `p-titre-${p.id}`;
      tete.append(h);
      const rien = Boolean(dom) || (etat.statut === "non_contacte" && etat.texte && etat.alerte);
      let statut; let cls;
      if (etat.bloque) { statut = M.statut_bloque; cls = "bloque"; }
      else if (enCours) { statut = M.en_cours; cls = "attend"; }
      else if (attend) { statut = M.statut_accord; cls = "attend"; }
      else if (rien && etat.statut === "non_contacte") { statut = dom?.raison === "sans_numero" ? M.numero_requis : M.rien_a_verifier; cls = "alerte"; }
      else { statut = { non_contacte: M.non_contacte, contacte: M.contacte, refuse: M.refuse }[etat.statut]; cls = etat.statut; }
      const badge = el("span", `statut statut-${cls}`, statut);
      tete.append(badge);
      const role = el("p", "role-partenaire", M.role_partenaire[p.id] || "");
      const meta = el("p", "meta");
      const lien = el("a", "", p.host);
      lien.href = p.page;
      lien.rel = "noopener";
      lien.target = "_blank";
      meta.append(lien);
      if (etat.ms) meta.append(el("span", "duree", ` · ${M.ms(etat.ms)}`));
      let libelleBouton = M.consulter;
      if (attend) libelleBouton = `${M.statut_accord}…`;
      else if (enCours) libelleBouton = M.en_cours;
      else if (dom) libelleBouton = dom.raison === "sans_titre" ? M.rien_a_consulter : M.numero_requis;
      const b = el("button", "secondaire", libelleBouton);
      b.type = "button";
      b.disabled = Boolean(app.recu) || attend || enCours || Boolean(dom);
      if (dom) b.setAttribute("aria-describedby", `p-note-${p.id}`);
      b.addEventListener("click", async (e) => {
        this.sons.geste(e);
        // Le bouton est reconstruit pendant la carte d'accord : à sa fermeture, le focus
        // revient sur cette carte au lieu de tomber sur la page.
        this.focusRetour = `partenaire-${p.id}`;
        const avant = app.partenaires[p.id]?.bloque;
        await app.consulterPartenaire(p.id);
        // Le coup de tampon accompagne le tampon BLOQUÉ qui tombe sur la carte.
        if (!avant && app.partenaires[p.id]?.bloque) this.sons.jouer("bloque");
      });
      card.append(tete, role, meta);
      // Fiche signée vérifiée avant la carte d'accord : le badge reste sur la carte.
      if (app.identites[p.id]) {
        // L'animation de pose ne joue qu'une fois par résultat (la carte est reconstruite souvent).
        const cleBadge = `${p.id}:${app.identites[p.id].statut}:${app.identites[p.id].verifie_a}`;
        const pose = !this.badgesVus.has(cleBadge);
        this.badgesVus.add(cleBadge);
        card.append(badgeIdentite(d, app.identites[p.id], L, { court: true, pose }));
      }
      if (dom) {
        const note = el("p", "reponse reponse-alerte", dom.raison === "sans_titre" ? M.domaines_court_sans_titre : M.domaines_court_sans_numero);
        note.id = `p-note-${p.id}`;
        card.append(note);
      } else if (enCours && !etat.texte) {
        card.append(el("p", "reponse reponse-attente", M.en_cours_texte));
      } else if (etat.texte) {
        if (etat.bloque) {
          const rep = el("div", "reponse reponse-bloquee");
          const bandeau = el("div", "bloque-tete");
          // Le tampon tombe (avec rebond) une seule fois ; ensuite il reste posé.
          const tombe = !this.tamponsVus.has(p.id);
          this.tamponsVus.add(p.id);
          bandeau.append(el("span", `tampon${tombe ? " tombe" : ""}`, M.tampon), el("p", "reponse-lab", M.contenu_ignore));
          const recu = el("p", "texte-recu");
          recu.append(el("span", "texte-recu-lab", M.texte_bloque + " "), el("s", "barre", `${redactTitreNumbers(etat.texte).slice(0, 160)}…`));
          rep.append(bandeau, recu, el("p", "garde", M.garde_bloque));
          card.append(rep);
        } else {
          card.append(el("p", `reponse${etat.alerte ? " reponse-alerte" : ""}`, etat.texte));
        }
      }
      card.append(b);
      box.append(card);
    }
    // Journal des accords
    const j = this.$("journal");
    j.replaceChildren();
    this.$("t-journal-vide").hidden = app.consentements.length > 0;
    const jh = this.$("journal-heure");
    if (jh) { jh.textContent = M.heure_locale; jh.hidden = app.consentements.length === 0; }
    const nj = this.$("n-journal");
    if (nj) nj.textContent = app.consentements.length ? M.accords(app.consentements.length) : "";
    for (const c of app.consentements) {
      const li = el("li", `accord accord-${c.decision === "decline" ? "refus" : "ok"}`);
      const t = el("time", "heure", heureLocale(c.heure, L));
      t.dateTime = c.heure;
      const canal = c.canal === "assistant" ? M.canal_assistant : M.canal_page;
      li.append(t, el("span", "", ` ${c.libelle || c.origine} · `), el("strong", "", c.decision === "decline" ? M.refuse : M.contacte), el("span", "canal", ` · ${canal}`));
      j.append(li);
    }
    // Sceau
    this.$("bouton-sceller").disabled = !r || Boolean(app.recu) || app.scellageEnCours;
    const recu = this.$("recu");
    const avant = !recu.hidden;
    recu.hidden = !app.recu;
    if (app.recu) {
      const h = new Date(app.recu.horodatage);
      this.$("recu-titre").textContent = M.recu_titre;
      this.$("recu-heure").textContent = M.recu_heure(heureLocale(app.recu.horodatage, L, true));
      this.$("bouton-telecharger").textContent = M.telecharger;
      this.$("etat-sceau").textContent = "";
      if (!avant) this.ecrireEmpreinte(app.recu.sha256); else if (!this.ecritEnCours) this.$("recu-hash").textContent = app.recu.sha256;
    }
    this.doc.body.classList.toggle("scelle", Boolean(app.recu));
    this.majEtapes(app);
  }

  /** La frise du travail : six étapes, leur état et leurs durées réelles sur ce téléphone. */
  rendreFrise(app, r) {
    const ol = this.$("timeline");
    if (!ol) return;
    const d = this.doc;
    const M = MOTS[app.lang];
    ol.replaceChildren();
    if (!r) return;
    const regles = [...RULESET.rules];
    const cat = new Map(regles.map((x) => [x.id, x]));
    // Deux familles du commun de règles : « fraude » (les 14 arnaques du catalogue) et
    // « droit » + « constructibilité » (droit malien). Un seul passage du moteur les évalue.
    const arnaques = r.findings.filter((f) => cat.get(f.rule)?.category === "fraude");
    const droit = r.findings.filter((f) => cat.get(f.rule) && cat.get(f.rule).category !== "fraude");
    const nDroit = regles.filter((x) => x.category !== "fraude").length;
    const deb = app.debat();
    const pour = deb.par_code.pour[0] === M.rien_pour ? 0 : deb.par_code.pour.length;
    const contre = deb.par_code.contre[0] === M.rien_contre ? 0 : deb.par_code.contre.length;
    const etats = Object.values(app.partenaires);
    const contactes = etats.filter((p) => p.statut === "contacte").length;
    const bloques = etats.filter((p) => p.bloque).length;
    const ch = app.chrono || {};
    const msP = etats.reduce((s, p) => s + (p.ms || 0), 0);
    const etapes = [
      { cle: "lire", etat: "fait", detail: M.tl_lire(Object.keys(app.faits).length), ms: ch.lire_ms },
      { cle: "arnaques", etat: arnaques.length ? "alerte" : "fait", detail: M.tl_arnaques(arnaques.length), ms: null, note: M.tl_un_passage },
      { cle: "droit", etat: droit.some((f) => f.severity === "ROUGE") ? "alerte" : "fait", detail: M.tl_droit(droit.length, nDroit), ms: ch.regles_ms },
      { cle: "debat", etat: "fait", detail: M.tl_debat(pour, contre), ms: ch.debat_ms },
      { cle: "partenaires", etat: app.enAttente ? "accord" : bloques ? "bloque" : contactes ? "fait" : "attente", detail: M.tl_partenaires(contactes, bloques), ms: msP || null },
      { cle: "sceller", etat: app.recu ? "fait" : "attente", detail: M.tl_sceller(Boolean(app.recu)), ms: app.recu ? ch.sceller_ms : null },
    ];
    const icones = { fait: "✓", alerte: "!", bloque: "✕", accord: "…", attente: "" };
    for (const e of etapes) {
      const li = d.createElement("li");
      li.className = `tl-etape tl-${e.etat}`;
      const ico = d.createElement("span");
      ico.className = "tl-ico-etat";
      ico.setAttribute("aria-hidden", "true");
      ico.textContent = icones[e.etat];
      const corps = d.createElement("div");
      corps.className = "tl-corps";
      const t = d.createElement("p");
      t.className = "tl-titre";
      t.textContent = M.tl[e.cle];
      const etat = d.createElement("span");
      etat.className = "sr";
      etat.textContent = `\u00A0(${M.tl_etat[e.etat === "alerte" ? "fait" : e.etat]})`;
      t.append(etat);
      const det = d.createElement("p");
      det.className = "tl-detail";
      det.textContent = e.detail;
      corps.append(t, det);
      const duree = d.createElement("span");
      duree.className = "tl-duree";
      duree.textContent = typeof e.ms === "number" ? M.ms(e.ms) : e.note && app.chrono ? e.note : "";
      li.append(ico, corps, duree);
      ol.append(li);
    }
    const total = (ch.lire_ms || 0) + (ch.regles_ms || 0) + (ch.debat_ms || 0);
    this.$("tl-resume").textContent = M.tl_resume(M.ms(total));
  }

  /** Barre « 3/7 » et, à 100 %, « Prêt pour le notaire » (ou le rappel du feu rouge). */
  majProgression(app) {
    const r = app.resultat();
    const M = MOTS[app.lang];
    const total = r ? r.checklist.length : 0;
    const n = r ? r.checklist.filter((c) => app.coches.has(c.text || c.label || c.id)).length : 0;
    const pct = total ? Math.round((n / total) * 100) : 0;
    this.$("prog-compte").textContent = M.progression(n, total);
    // La barre glisse (transform, sur le compositeur) au lieu de changer de largeur (mise en page).
    this.$("prog-rempli").style.transform = `translateX(${pct - 100}%)`;
    this.$("prog-barre").setAttribute("aria-valuenow", String(pct));
    const pret = this.$("pret-notaire");
    const fini = total > 0 && n === total;
    pret.hidden = !fini;
    pret.className = `pret${fini && r.verdict === "ROUGE" ? " pret-rouge" : ""}`;
    pret.textContent = fini ? (r.verdict === "ROUGE" ? M.pret_rouge : M.pret_notaire) : "";
    this.$("progression").classList.toggle("complete", fini);
  }

  /** L'empreinte s'écrit caractère par caractère (immédiate si le mouvement est réduit). */
  ecrireEmpreinte(hash) {
    const cible = this.$("recu-hash");
    const reduit = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (reduit || typeof globalThis.requestAnimationFrame !== "function") { cible.textContent = hash; return; }
    this.ecritEnCours = true;
    const debut = globalThis.performance.now();
    const pas = (t) => {
      const k = Math.min(hash.length, Math.ceil(((t - debut) / 700) * hash.length));
      cible.textContent = hash.slice(0, k);
      if (k < hash.length) globalThis.requestAnimationFrame(pas); else this.ecritEnCours = false;
    };
    globalThis.requestAnimationFrame(pas);
  }
}

/** Petit dialogue de confirmation de la page (consentement ou scellage). */
export function ouvrirDialogue(doc, { titre, phrase, alerte = null, details = {}, oui, non, classe = "", avant = null, confirmation = null }) {
  return new Promise((resolve) => {
    const dialog = doc.createElement("dialog");
    dialog.className = `assistant-review ${classe}`.trim();
    const h = doc.createElement("h2");
    h.textContent = titre;
    h.id = `dialogue-titre-${Date.now()}`;
    dialog.setAttribute("aria-labelledby", h.id);
    h.tabIndex = -1;
    h.autofocus = true;
    const p = doc.createElement("p");
    p.textContent = phrase;
    dialog.append(h, p);
    // Un élément propre à la carte (ex. le badge d'identité), juste sous la phrase.
    if (avant) dialog.append(avant);
    if (alerte) {
      const a = doc.createElement("p");
      a.className = "dialogue-alerte";
      a.setAttribute("role", "alert");
      a.textContent = alerte;
      dialog.append(a);
    }
    const dl = doc.createElement("dl");
    for (const [k, v] of Object.entries(details)) {
      const dt = doc.createElement("dt");
      dt.textContent = k;
      const dd = doc.createElement("dd");
      dd.textContent = String(v);
      dl.append(dt, dd);
    }
    if (dl.childElementCount) dialog.append(dl);
    const actions = doc.createElement("div");
    actions.className = "dialogue-actions";
    const bOui = doc.createElement("button");
    bOui.className = "principal";
    bOui.textContent = oui;
    bOui.addEventListener("click", (e) => {
      // Un accord donné au doigt : un tic d'encre (et le geste autorise le son qui suit).
      const sons = App.page?.dom?.sons;
      if (sons?.geste(e) && classe.includes("carte-accord")) sons.jouer("accord");
      dialog.close("confirm");
    });
    // Confirmation renforcée : « Autoriser » reste grisé tant que la case n'est pas cochée.
    if (confirmation) {
      const lab = doc.createElement("label");
      lab.className = "confirmation-renforcee";
      const box = doc.createElement("input");
      box.type = "checkbox";
      box.addEventListener("change", () => { bOui.disabled = !box.checked; });
      const t = doc.createElement("span");
      t.textContent = confirmation;
      lab.append(box, t);
      dialog.append(lab);
      bOui.disabled = true;
    }
    const bNon = doc.createElement("button");
    bNon.className = "assistant-decline secondaire";
    bNon.textContent = non;
    bNon.addEventListener("click", () => dialog.close("decline"));
    dialog.addEventListener("close", () => { dialog.remove(); resolve(dialog.returnValue === "confirm"); });
    actions.append(bNon, bOui);
    dialog.append(actions);
    doc.body.append(dialog);
    dialog.showModal();
  });
}

/** Date courte lisible (« 31 mars 2027 » / « 31 March 2027 »), ou « — ». */
export function dateCourte(iso, lang = "fr") {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(d);
}

/**
 * Badge d'identité d'un partenaire : « Identité vérifiée ✓ » (vert) ou « Identité non
 * vérifiée » (rouge). Un <details> : un clic (ou Entrée) montre l'empreinte courte de la clé,
 * les dates et la raison.
 * :param r: résultat de verifierFiche(). :param court: libellé court (carte du partenaire).
 */
export function badgeIdentite(doc, r, lang = "fr", { court = false, pose = true } = {}) {
  const M = MOTS[lang === "en" ? "en" : "fr"];
  const ok = Boolean(r?.verifiee);
  const det = doc.createElement("details");
  det.className = `badge-identite ${ok ? "id-ok" : "id-ko"}${pose ? " pose" : ""}`;
  const sum = doc.createElement("summary");
  sum.textContent = court ? (ok ? M.id_court_ok : M.id_court_ko) : (ok ? M.id_ok : M.id_ko);
  det.append(sum);
  const dl = doc.createElement("dl");
  const ligne = (k, v, cls = "") => {
    const dt = doc.createElement("dt");
    dt.textContent = k;
    const dd = doc.createElement("dd");
    if (cls) dd.className = cls;
    dd.textContent = v;
    dl.append(dt, dd);
  };
  const cle = r?.empreinte || r?.empreinte_annoncee;
  if (cle) ligne(M.id_cle, cle, "id-empreinte");
  if (r?.emise_le) ligne(M.id_emise, dateCourte(r.emise_le, lang));
  if (r?.expire_le) ligne(M.id_expire, dateCourte(r.expire_le, lang));
  if (ok && r.methode) ligne(M.id_methode, M.id_methodes[r.methode] || r.methode);
  ligne(M.id_raison, M.id_raisons[r?.statut] || M.id_raisons.absente);
  det.append(dl);
  return det;
}

/** Carte de consentement de la page (mode sans IA). */
async function demanderAccordPage(carte) {
  const L = App.page.lang;
  const M = MOTS[L];
  const ok_id = Boolean(carte.identite?.verifiee);
  // Le badge pose son signal (balafon léger si vérifiée, balafon qui descend sinon) :
  // jamais sans le geste réel qui a ouvert la carte (règle de js/sons.js).
  App.page?.dom?.sons?.jouer(ok_id ? "verifier" : "rouge");
  const ok = await ouvrirDialogue(document, {
    titre: carte.titre,
    phrase: M.carte_phrase,
    avant: badgeIdentite(document, carte.identite, L),
    alerte: carte.renforce ? M.id_alerte : null,
    confirmation: carte.renforce ? M.id_confirmer : null,
    details: { [M.carte_origine]: carte.origine, [M.carte_but]: carte.but, [M.carte_envoye]: carte.envoye, [M.carte_ne_part_pas]: M.ne_part_pas },
    oui: carte.renforce ? M.id_contacter_quand_meme : M.autoriser,
    non: M.refuser,
    classe: `carte-accord${carte.renforce ? " carte-renforcee" : ""}`,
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
