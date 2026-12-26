// Le conseiller IA dans la langue de la page.
//
// Le runtime agentify-website (tools/agentify-website/runtime, copié tel quel) écrit son
// panneau en anglais. Sans toucher au runtime, ce module traduit en français les textes
// FIXES de ce panneau (boutons, titres, réglages, états) quand la page est en français, et
// remet l'anglais d'origine quand la page passe en anglais. En anglais, les noms des
// partenaires (écrits en français par leurs sites) prennent leur nom anglais.
//
// Ce qui n'est JAMAIS traduit, pour ne rien casser :
// - les messages de la conversation (sauf le premier message d'accueil, écrit par la page) ;
// - la carte de consentement du runtime, ses dialogues et la trace développeur ;
// - la liste technique des actions (.ns-action-list) : elle reste telle quelle pour les
//   agents et les outils de conformité ; une liste lisible en français est ajoutée à côté ;
// - la ligne « In use » quand elle nomme une clé (« key ending… »).
// Les éléments gardent leurs id (ns-key, ns-apply, ns-input, ns-send…).
import { MOTS } from "./i18n.js";

/** Textes fixes du panneau : anglais exact (sans espaces autour) → français. */
export const TEXTES_FR = {
  "API key required": "Clé IA requise",
  "LLM configured — awaiting verification": "IA configurée — vérifiée à la première réponse",
  "⚙ Developer": "⚙ Mode développeur",
  "Type a request…": "Écrivez votre question…",
  "Add guidance while the agents work…": "Ajoutez une précision pendant que les agents travaillent…",
  "Send": "Envoyer",
  "Update": "Préciser",
  "Send a new request": "Envoyer une nouvelle demande",
  "Add guidance to the running turn": "Ajouter une précision à la demande en cours",
  "Clear conversation history": "Effacer la conversation",
  "New chat": "Nouvelle conversation",
  "Show the technical execution trace": "Afficher la trace technique",
  "Agents working for you": "Agents à votre service",
  "Ready when you are.": "Prêt quand vous l'êtes.",
  "your concierge": "votre conseiller",
  "partner network": "site partenaire (DÉMO)",
  "linked partner network": "site partenaire lié",
  "hosted MCP server": "serveur MCP hébergé",
  "Destination service": "Service de destination",
  "Done — see your answer on the left.": "Terminé : la réponse est dans la conversation.",
  "Skipping that partner…": "Ce partenaire est laissé de côté…",
  "Continuing without that network…": "Suite sans ce réseau…",
  "Planning your request…": "Préparation de votre demande…",
  "Update received; adjusting the plan…": "Précision reçue ; le plan s'ajuste…",
  "Applying your latest guidance…": "Prise en compte de votre précision…",
  "No website actions connected": "Aucune action du site connectée",
  "You confirm actions that cannot be undone before they run. Other actions run right away.":
    "Vous confirmez les actions irréversibles avant qu'elles s'exécutent. Les autres s'exécutent tout de suite.",
  "⚙ AI model settings": "⚙ Réglages IA (API key, modèle)",
  "In use: no key yet": "En service : aucune clé pour l'instant",
  "Saved setup": "Réglage enregistré",
  "Custom / unsaved": "Personnalisé / non enregistré",
  "Don't have an API key?": "Pas encore de clé API ?",
  "An API key is a private code from an AI provider. It lets this page use that provider for you; it is not your password.":
    "Une clé API est un code privé donné par un fournisseur d'IA. Elle permet à cette page d'utiliser ce fournisseur pour vous ; ce n'est pas votre mot de passe.",
  "What is an API key and how do I get one?": "Qu'est-ce qu'une clé API et comment l'obtenir ?",
  "Choose a provider below and create a key. Its recommended settings will be filled in for you.":
    "Choisissez un fournisseur ci-dessous et créez une clé. Ses réglages conseillés seront remplis pour vous.",
  "Free tiers have usage limits and may vary by region. Other providers may require billing.":
    "Les offres gratuites ont des limites d'usage, variables selon la région. D'autres fournisseurs demandent un moyen de paiement.",
  "Free tier": "Offre gratuite",
  "Billing may be required": "Paiement parfois demandé",
  "API key": "Clé API",
  "Paste your API key": "Collez votre clé API",
  "Manage this key on OpenRouter": "Gérer cette clé sur OpenRouter",
  "Manage this key on Otari": "Gérer cette clé sur Otari",
  "See what it spends, set a spending limit, or revoke it.": "Voir ce qu'elle dépense, fixer une limite ou la révoquer.",
  "See what it spends, or revoke it.": "Voir ce qu'elle dépense, ou la révoquer.",
  "Save and start": "Enregistrer et démarrer",
  "or": "ou",
  "Connect with Otari (US)": "Se connecter avec Otari (US)",
  "Connect with Otari (EU)": "Se connecter avec Otari (UE)",
  "Connect with OpenRouter": "Se connecter avec OpenRouter",
  "Connect with Otari: pick the region your Otari account is in, sign in to otari.ai and approve a key for this site, with nothing to copy. You choose its spending limit and when it expires.":
    "Se connecter avec Otari : choisissez la région de votre compte Otari, connectez-vous sur otari.ai et approuvez une clé pour ce site, sans rien copier. Vous fixez sa limite de dépense et sa date de fin.",
  "Connect with OpenRouter: sign in and approve a key for this site, with nothing to copy. It uses a free model, which has a daily limit.":
    "Se connecter avec OpenRouter : connectez-vous et approuvez une clé pour ce site, sans rien copier. Il utilise un modèle gratuit, avec une limite par jour.",
  "Advanced settings (optional)": "Réglages avancés (facultatif)",
  "Setup name (optional)": "Nom du réglage (facultatif)",
  "Model (optional)": "Modèle (facultatif)",
  "Provider URL (optional)": "Adresse du fournisseur (facultatif)",
  "Uses this site's model": "Modèle de ce site par défaut",
  "Uses the configured default": "Adresse par défaut",
  "Enter a model your provider supports": "Indiquez un modèle accepté par votre fournisseur",
  "Save setup": "Enregistrer le réglage",
  "Delete setup": "Supprimer le réglage",
  "Saved setups are kept in this browser for this site.": "Les réglages enregistrés restent dans ce navigateur, pour ce site.",
  "API key is required. Paste your key above to continue.": "Une clé API est nécessaire. Collez votre clé ci-dessus pour continuer.",
  "Your API key is ready. Select Save and start before sending a request.": "Votre clé API est prête. Appuyez sur « Enregistrer et démarrer » avant d'envoyer une demande.",
  "Your model is ready. Select Save and start before sending a request.": "Votre modèle est prêt. Appuyez sur « Enregistrer et démarrer » avant d'envoyer une demande.",
};

/** Le message de réglage du runtime (« To start, … ») en français. */
export const MESSAGE_REGLAGE_FR = "Pour commencer, connectez un fournisseur d'IA : dans « ⚙ Réglages IA », choisissez « Se connecter avec Otari » (US ou UE) ou « Se connecter avec OpenRouter ». Ou créez une clé chez un fournisseur, collez-la dans le champ « Clé API » puis appuyez sur « Enregistrer et démarrer ». La clé reste dans ce navigateur.";

/** Textes variables : motif anglais → français. */
export const MOTIFS_FR = [
  [/^(\d+) website actions? connected$/, (m) => MOTS.fr.actions_site(Number(m[1]))],
  [/^To (start|add)\b[\s\S]*Save and start[\s\S]*$/, () => MESSAGE_REGLAGE_FR],
  [/^Checking (.+) systems…$/, (m) => `Consultation de ${m[1]}…`],
  [/^Waiting for your OK to contact (.+)…$/, (m) => `En attente de votre accord pour contacter ${m[1]}…`],
  [/^Waiting for you to open (.+)…$/, (m) => `En attente : ouvrez ${m[1]}…`],
  [/^Waiting for the (.+) network URL…$/, (m) => `En attente de l'adresse du réseau ${m[1]}…`],
  [/^Waiting for (.+)…$/, (m) => `En attente de ${m[1]}…`],
  [/^Validating (.+)…$/, (m) => `Vérification de ${m[1]}…`],
  [/^Contacting (.+)…$/, (m) => `Contact avec ${m[1]}…`],
  [/^Running (.+)…$/, (m) => `Exécution de ${m[1]}…`],
  [/^Asking (.+)…$/, (m) => `Question à ${m[1]}…`],
  [/^(.+) is working…$/, (m) => `${m[1]} travaille…`],
  [/^(.+) finished; bringing the answer together…$/, (m) => `${m[1]} a fini ; la réponse se prépare…`],
  [/^(.+) finished; reviewing the result…$/, (m) => `${m[1]} a fini ; lecture du résultat…`],
  [/^(.+) could not complete; continuing with available results…$/, (m) => `${m[1]} n'a pas pu finir ; suite avec les résultats disponibles…`],
  [/^Saved setup "(.+)"\.$/, (m) => `Réglage « ${m[1]} » enregistré.`],
  [/^Saved setup "(.+)"\. Reloading\.\.\.$/, (m) => `Réglage « ${m[1]} » enregistré. Rechargement…`],
  [/^Deleted setup "(.+)"\.$/, (m) => `Réglage « ${m[1]} » supprimé.`],
];

/**
 * Textes du panneau à mettre en anglais quand la page est en anglais. Le runtime écrit en
 * anglais, sauf les noms des réseaux partenaires, qui viennent de leurs sites (en français).
 */
export const TEXTES_EN = {
  "your concierge": "your adviser",
  "partner network": "partner site (DEMO)",
};

/**
 * Traduit en anglais un texte du panneau, ou rend null s'il ne change pas.
 *
 * :param texte: Le texte d'origine du runtime.
 * :param nomsEn: Les noms des partenaires, français → anglais (« Notaire (DÉMO) » → « Notary (DEMO) »).
 * :return: Le texte anglais, avec les mêmes espaces autour, ou null.
 */
export function traduireEn(texte, nomsEn = {}) {
  const s = String(texte ?? "");
  const coeur = s.trim();
  if (!coeur) return null;
  let en = Object.hasOwn(TEXTES_EN, coeur) ? TEXTES_EN[coeur] : null;
  if (en === null) {
    let t = coeur;
    // Les noms les plus longs d'abord, pour ne jamais couper un nom dans un autre.
    for (const fr of Object.keys(nomsEn).sort((a, b) => b.length - a.length)) {
      if (fr && t.includes(fr)) t = t.split(fr).join(nomsEn[fr]);
    }
    if (t !== coeur) en = t;
  }
  if (en === null) return null;
  const i = s.indexOf(coeur);
  return s.slice(0, i) + en + s.slice(i + coeur.length);
}

/** Zones à ne jamais traduire (voir l'en-tête du fichier). */
const EXCLUS = ".ns-msg:not(.ns-turn-status), .ns-consent, .ns-dev, .ns-action-list, .pf-actions, .pf-noms, dialog, pre, code, script, style, .ns-modal";
const ATTRIBUTS = ["placeholder", "title", "aria-label"];

/**
 * Traduit un texte du panneau, ou rend null s'il n'est pas connu.
 *
 * :param texte: Le texte anglais, avec ou sans espaces autour.
 * :return: Le texte français, avec les mêmes espaces autour, ou null.
 */
export function traduireFr(texte) {
  const s = String(texte ?? "");
  const coeur = s.trim();
  if (!coeur) return null;
  if (/key ending/i.test(coeur)) return null; // la ligne « In use » qui nomme la clé reste telle quelle
  let fr = Object.hasOwn(TEXTES_FR, coeur) ? TEXTES_FR[coeur] : null;
  if (fr === null) {
    for (const [motif, f] of MOTIFS_FR) {
      const m = coeur.match(motif);
      if (m) { fr = f(m); break; }
    }
  }
  if (fr === null) return null;
  const debut = s.slice(0, s.indexOf(coeur));
  const fin = s.slice(s.indexOf(coeur) + coeur.length);
  return debut + fr + fin;
}

/** Le premier message du panneau (accueil), selon la langue et la clé. */
export function messageAccueil(lang, besoinCle, description) {
  if (lang === "en") {
    const intro = "Check a land paper (Bamako, Kati) before paying: Malian land-law rules in tested code, an agent debate, and DEMO partner sites with your consent. Not legal advice.";
    return besoinCle
      ? `${intro}\n\nTo start, connect an AI provider: in "⚙ AI model settings", select "Connect with Otari" (US or EU) or "Connect with OpenRouter". Or create a key with a provider, paste it into the API key field and select "Save and start". Your key stays in this browser.`
      : "Hello. Describe the land paper you are offered (type, date, who signed it, how to pay). The code checks it against Malian law; I explain, run the debate and, with your consent, consult the DEMO partner sites. Never type the title number here: use the page's private field.";
  }
  return besoinCle ? `${description}\n\n${MESSAGE_REGLAGE_FR}` : null;
}

/**
 * Tient le panneau du runtime dans la langue de la page.
 */
export class LangueConseiller {
  /**
   * :param root: L'élément #agent-app.
   * :param options: { lang, besoinCle, description, salutationFr, nomsEn }.
   */
  constructor(root, { lang = "fr", besoinCle = false, description = "", salutationFr = "", nomsEn = {} } = {}) {
    this.root = root;
    this.lang = lang;
    this.besoinCle = besoinCle;
    this.description = description;
    this.salutationFr = salutationFr;
    this.nomsEn = nomsEn || {};
    this.originaux = new WeakMap(); // nœud texte → texte anglais d'origine
    this.attrOriginaux = new WeakMap(); // élément → { attribut: texte d'origine }
    this.observateur = null;
    this.enCours = false;
  }

  demarrer() {
    this.appliquer();
    if (typeof MutationObserver === "function") {
      this.observateur = new MutationObserver(() => this.appliquer());
      this.observateur.observe(this.root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTS });
    }
  }

  setLangue(lang) {
    this.lang = lang === "en" ? "en" : "fr";
    this.appliquer();
  }

  exclu(el) {
    return !el || Boolean(el.closest?.(EXCLUS));
  }

  appliquer() {
    if (this.enCours || !this.root) return;
    this.enCours = true;
    try {
      const doc = this.root.ownerDocument;
      const walker = doc.createTreeWalker(this.root, 4 /* NodeFilter.SHOW_TEXT */);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) this.texte(n);
      for (const el of this.root.querySelectorAll("[placeholder], [title], [aria-label]")) this.attributs(el);
      for (const opt of this.root.querySelectorAll("option")) this.texte(opt.firstChild);
      this.accueil();
      this.listeActions();
    } finally {
      this.enCours = false;
    }
  }

  /** Le texte voulu dans la langue de la page, à partir du texte d'origine du runtime. */
  traduire(source) {
    return this.lang === "fr" ? traduireFr(source) : traduireEn(source, this.nomsEn);
  }

  texte(n) {
    if (!n || n.nodeType !== 3 || this.exclu(n.parentElement)) return;
    const actuel = n.nodeValue;
    // Le texte d'origine : celui gardé, tant que le nœud porte encore notre traduction ;
    // sinon le runtime a écrit un nouveau texte, qui devient l'origine.
    const memo = this.originaux.get(n);
    const source = memo && memo.applique === actuel ? memo.source : actuel;
    const voulu = this.traduire(source) ?? source;
    if (voulu !== actuel) n.nodeValue = voulu;
    if (voulu !== source) this.originaux.set(n, { source, applique: voulu });
    else this.originaux.delete(n);
  }

  attributs(el) {
    if (this.exclu(el)) return;
    const memo = this.attrOriginaux.get(el) || {};
    for (const a of ATTRIBUTS) {
      if (!el.hasAttribute(a)) continue;
      const actuel = el.getAttribute(a);
      const m = memo[a];
      const source = m && m.applique === actuel ? m.source : actuel;
      const voulu = this.traduire(source) ?? source;
      if (voulu !== actuel) el.setAttribute(a, voulu);
      if (voulu !== source) memo[a] = { source, applique: voulu };
      else delete memo[a];
    }
    this.attrOriginaux.set(el, memo);
  }

  /** Le premier message : la page l'écrit d'un seul bloc, dans la langue de la page. */
  accueil() {
    const premier = this.root.querySelector("#ns-msgs .ns-msg.bot");
    if (!premier) return;
    const texte = this.lang === "fr" && !this.besoinCle ? this.salutationFr : messageAccueil(this.lang, this.besoinCle, this.description);
    if (texte && premier.textContent !== texte) premier.textContent = texte;
  }

  /**
   * Le repli « Détails techniques » des actions : une liste lisible dans la langue de la
   * page, puis la liste technique du runtime, inchangée, sous « Noms techniques ».
   */
  listeActions() {
    const bloc = this.root.querySelector(".ns-action-status");
    const liste = bloc?.querySelector(".ns-action-list");
    if (!bloc || !liste) return;
    const M = MOTS[this.lang];
    const doc = this.root.ownerDocument;
    const noms = String(liste.textContent || "").replace(/^Actions:\s*/, "").replace(/\.$/, "").split(", ").map((x) => x.replace(/ \(asks you first\)$/, "").trim().replace(/ /g, "_")).filter(Boolean);
    let lisible = bloc.querySelector(".pf-actions");
    if (!lisible) {
      lisible = doc.createElement("div");
      lisible.className = "pf-actions";
      liste.before(lisible);
    }
    const cle = `${this.lang}|${noms.join(",")}`;
    if (lisible.dataset.cle !== cle) {
      lisible.dataset.cle = cle;
      const p = doc.createElement("p");
      p.textContent = M.actions_lisibles;
      p.style.margin = "0";
      const ul = doc.createElement("ul");
      for (const n of noms) {
        const li = doc.createElement("li");
        li.textContent = M.action_libelles[n] || n.replace(/_/g, " ");
        ul.append(li);
      }
      lisible.replaceChildren(p, ul);
    }
    let etiquette = bloc.querySelector(".pf-noms");
    if (!etiquette) {
      etiquette = doc.createElement("p");
      etiquette.className = "pf-noms";
      liste.before(etiquette);
    }
    if (etiquette.textContent !== M.actions_noms) etiquette.textContent = M.actions_noms;
    liste.lang = "en";
    const resume = bloc.querySelector("summary");
    if (resume) {
      const voulu = M.actions_site(noms.length);
      const connu = /website actions? connected$/.test(resume.textContent)
        || resume.textContent === MOTS.fr.actions_site(noms.length) || resume.textContent === MOTS.en.actions_site(noms.length);
      // Le repli dit, dans la langue de la page, qu'il s'agit de détails techniques.
      if (connu && resume.textContent !== voulu) resume.textContent = voulu;
    }
  }
}
