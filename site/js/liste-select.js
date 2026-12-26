// Listes déroulantes au style du site, selon le motif WAI-ARIA « select-only combobox ».
//
// Le <select> natif reste dans la page, caché, et reste la SOURCE DE VÉRITÉ : le formulaire,
// les tests, les actions du site, le conseiller IA et l'outil de conformité continuent de le
// lire et de l'écrire comme avant. Ce module :
// - montre à sa place un bouton role="combobox" et une liste role="listbox" d'options ;
// - écrit le choix dans le <select> puis déclenche « input » et « change » (comme un vrai choix) ;
// - suit le <select> quand le code change sa valeur (exemple, IA, « Nouveau dossier ») ou le
//   texte de ses options (passage FR/EN).
// Clavier : flèches, Entrée, Espace, Échap, Début/Fin, Page préc./suiv., Tab, saisie de lettres.

let compteur = 0;

/** Le texte d'une option, sans espaces en trop. */
const texteOption = (o) => String(o?.textContent ?? "").trim();

export class ListeSelect {
  /**
   * :param select: Le <select> natif à habiller (il reste dans le DOM, caché).
   * :param options: { libelle: l'élément <label> du champ }.
   */
  constructor(select, { libelle = null } = {}) {
    this.select = select;
    this.doc = select.ownerDocument;
    this.win = this.doc.defaultView || globalThis;
    this.libelle = libelle;
    this.ouvert = false;
    this.actif = -1; // option mise en avant dans la liste ouverte
    this.recherche = "";
    this.rechercheMinuteur = null;
    this.construire();
    this.suivreSelect();
    this.maj();
  }

  /** Habille tous les <select> d'une racine. Rend la liste des habillages. */
  static enrichirTout(racine) {
    const out = [];
    for (const s of racine.querySelectorAll("select:not([data-liste])")) {
      const lab = s.id ? racine.querySelector(`label[for="${s.id}"]`) : null;
      out.push(new ListeSelect(s, { libelle: lab }));
    }
    return out;
  }

  construire() {
    const d = this.doc;
    const s = this.select;
    const base = s.id || `liste-${++compteur}`;
    s.dataset.liste = "1";
    s.classList.add("liste-native");
    s.tabIndex = -1;
    s.setAttribute("aria-hidden", "true");

    const enveloppe = d.createElement("div");
    enveloppe.className = "liste";
    s.before(enveloppe);
    enveloppe.append(s);

    const cb = d.createElement("div");
    cb.className = "liste-bouton";
    cb.id = `${base}-cb`;
    cb.tabIndex = 0;
    cb.setAttribute("role", "combobox");
    cb.setAttribute("aria-haspopup", "listbox");
    cb.setAttribute("aria-expanded", "false");
    cb.setAttribute("aria-controls", `${base}-lb`);
    if (this.libelle) {
      if (!this.libelle.id) this.libelle.id = `${base}-lab`;
      cb.setAttribute("aria-labelledby", this.libelle.id);
    }
    const decrit = s.getAttribute("aria-describedby");
    if (decrit) cb.setAttribute("aria-describedby", decrit);
    const valeur = d.createElement("span");
    valeur.className = "liste-valeur";
    const chevron = d.createElement("span");
    chevron.className = "liste-chevron";
    chevron.setAttribute("aria-hidden", "true");
    cb.append(valeur, chevron);

    const lb = d.createElement("ul");
    lb.className = "liste-options";
    lb.id = `${base}-lb`;
    lb.tabIndex = -1;
    lb.hidden = true;
    lb.setAttribute("role", "listbox");
    if (this.libelle) lb.setAttribute("aria-labelledby", this.libelle.id);

    enveloppe.append(cb, lb);
    Object.assign(this, { enveloppe, cb, lb, valeur, base });

    cb.addEventListener("click", () => (this.ouvert ? this.fermer() : this.ouvrir()));
    cb.addEventListener("keydown", (e) => this.clavier(e));
    cb.addEventListener("blur", (e) => {
      // Un clic dans la liste garde le focus sur le bouton (mousedown empêché plus bas).
      if (this.ouvert && !this.enveloppe.contains(e.relatedTarget)) this.fermer();
    });
    // Un appui sur une option ne doit pas retirer le focus du bouton.
    lb.addEventListener("mousedown", (e) => e.preventDefault());
    lb.addEventListener("click", (e) => {
      const li = e.target.closest?.("[role=option]");
      if (!li) return;
      this.choisir(Number(li.dataset.index));
      this.fermer();
    });
    // Le libellé du champ donne le focus à la liste habillée, pas au <select> caché.
    this.libelle?.addEventListener("click", (e) => { e.preventDefault(); cb.focus(); });
    // Fermeture au clic (ou appui) en dehors.
    this.dehors = (e) => { if (this.ouvert && !this.enveloppe.contains(e.target)) this.fermer(); };
    d.addEventListener("pointerdown", this.dehors, true);
  }

  /** Le code qui écrit le <select> (valeur, options, remise à zéro) est suivi sans rien changer pour lui. */
  suivreSelect() {
    const s = this.select;
    const proto = Object.getPrototypeOf(s);
    const surveiller = (nom) => {
      let p = proto;
      let desc = null;
      while (p && !(desc = Object.getOwnPropertyDescriptor(p, nom))) p = Object.getPrototypeOf(p);
      if (!desc?.set) return;
      const vue = this;
      Object.defineProperty(s, nom, {
        configurable: true,
        enumerable: desc.enumerable,
        get() { return desc.get.call(this); },
        set(v) { desc.set.call(this, v); vue.maj(); },
      });
    };
    surveiller("value");
    surveiller("selectedIndex");
    s.addEventListener("change", () => this.maj());
    s.form?.addEventListener("reset", () => this.win.setTimeout(() => this.maj(), 0));
    if (typeof this.win.MutationObserver === "function") {
      this.observateur = new this.win.MutationObserver(() => this.maj());
      this.observateur.observe(s, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["disabled"] });
    }
  }

  /** Redessine le bouton et la liste d'après le <select>. */
  maj() {
    const s = this.select;
    const opts = [...s.options];
    const i = s.selectedIndex;
    const vide = i < 0 || opts[i]?.value === "";
    this.valeur.textContent = texteOption(opts[i]) || "\u00A0";
    this.cb.classList.toggle("liste-vide", vide);
    this.enveloppe.closest?.(".champ")?.classList.toggle("vide", vide);
    if (s.disabled) this.cb.setAttribute("aria-disabled", "true"); else this.cb.removeAttribute("aria-disabled");
    // La liste : une option par <option>, mêmes textes.
    const lis = [...this.lb.children];
    opts.forEach((o, k) => {
      let li = lis[k];
      if (!li) {
        li = this.doc.createElement("li");
        li.setAttribute("role", "option");
        li.id = `${this.base}-o${k}`;
        li.dataset.index = String(k);
        this.lb.append(li);
      }
      const t = texteOption(o);
      if (li.textContent !== t) li.textContent = t;
      li.classList.toggle("liste-inconnu", o.value === "");
      li.setAttribute("aria-selected", String(k === i));
    });
    for (const li of lis.slice(opts.length)) li.remove();
    this.marquerActif();
  }

  ouvrir(actif) {
    if (this.ouvert || this.select.disabled) return;
    this.ouvert = true;
    this.lb.hidden = false;
    this.enveloppe.classList.add("ouverte");
    this.cb.setAttribute("aria-expanded", "true");
    // La liste s'ouvre vers le haut quand il manque de place en dessous (bas d'écran).
    const r = this.cb.getBoundingClientRect?.();
    const h = this.win.innerHeight || 800;
    this.enveloppe.classList.toggle("vers-haut", Boolean(r && h - r.bottom < 260 && r.top > h - r.bottom));
    this.actif = actif ?? Math.max(0, this.select.selectedIndex);
    this.marquerActif();
  }

  fermer() {
    if (!this.ouvert) return;
    this.ouvert = false;
    this.lb.hidden = true;
    this.enveloppe.classList.remove("ouverte", "vers-haut");
    this.cb.setAttribute("aria-expanded", "false");
    this.cb.removeAttribute("aria-activedescendant");
    this.actif = -1;
    this.marquerActif();
  }

  marquerActif() {
    const lis = [...this.lb.children];
    lis.forEach((li, k) => li.classList.toggle("actif", k === this.actif));
    const li = lis[this.actif];
    if (this.ouvert && li) {
      this.cb.setAttribute("aria-activedescendant", li.id);
      li.scrollIntoView?.({ block: "nearest" });
    } else {
      this.cb.removeAttribute("aria-activedescendant");
    }
  }

  /** Écrit le choix dans le <select> natif et le signale comme un vrai choix. */
  choisir(k) {
    const s = this.select;
    if (k < 0 || k >= s.options.length) return;
    if (s.selectedIndex !== k) {
      s.selectedIndex = k;
      s.dispatchEvent(new this.win.Event("input", { bubbles: true }));
      s.dispatchEvent(new this.win.Event("change", { bubbles: true }));
    }
    this.maj();
  }

  /** Saisie de lettres : va à l'option qui commence par le texte tapé. */
  chercher(car) {
    this.win.clearTimeout(this.rechercheMinuteur);
    this.recherche += car.toLowerCase();
    const cible = this.recherche.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    this.rechercheMinuteur = this.win.setTimeout(() => { this.recherche = ""; }, 700);
    const opts = [...this.select.options].map((o) => texteOption(o).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
    const depart = this.ouvert ? this.actif : this.select.selectedIndex;
    // Une même lettre répétée fait défiler les options qui commencent par elle.
    const meme = cible.length > 1 && [...cible].every((c) => c === cible[0]);
    const motif = meme ? cible[0] : cible;
    const n = opts.length;
    for (let j = 1; j <= n; j++) {
      const k = (Math.max(0, depart) + (meme || cible.length === 1 ? j : j - 1)) % n;
      if (opts[k].startsWith(motif)) return k;
    }
    return -1;
  }

  clavier(e) {
    const n = this.select.options.length;
    const k = e.key;
    if (!this.ouvert) {
      if (k === "ArrowDown" || k === "ArrowUp" || k === "Enter" || k === " ") { e.preventDefault(); this.ouvrir(); return; }
      if (k === "Home") { e.preventDefault(); this.ouvrir(0); return; }
      if (k === "End") { e.preventDefault(); this.ouvrir(n - 1); return; }
      if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const j = this.chercher(k);
        this.ouvrir(j >= 0 ? j : undefined);
      }
      return;
    }
    switch (k) {
      case "ArrowDown": e.preventDefault(); if (e.altKey) break; this.actif = Math.min(n - 1, this.actif + 1); break;
      case "ArrowUp":
        e.preventDefault();
        if (e.altKey) { this.choisir(this.actif); this.fermer(); return; }
        this.actif = Math.max(0, this.actif - 1); break;
      case "Home": e.preventDefault(); this.actif = 0; break;
      case "End": e.preventDefault(); this.actif = n - 1; break;
      case "PageDown": e.preventDefault(); this.actif = Math.min(n - 1, this.actif + 10); break;
      case "PageUp": e.preventDefault(); this.actif = Math.max(0, this.actif - 10); break;
      case "Enter": case " ": e.preventDefault(); this.choisir(this.actif); this.fermer(); return;
      case "Escape": e.preventDefault(); this.fermer(); return;
      case "Tab": this.choisir(this.actif); this.fermer(); return;
      default:
        if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const j = this.chercher(k);
          if (j >= 0) this.actif = j;
        }
    }
    this.marquerActif();
  }
}
