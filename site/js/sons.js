// L'identité sonore de Parcelle Fiable : sept signaux courts d'une même famille
// (papier, encre, tampon, sceau), synthétisés en Web Audio. Aucun fichier son.
//
// Règles tenues par ce module :
// - JAMAIS de son sans un geste réel de la personne : chaque signal est lié à une action de
//   la page faite au doigt ou au clavier (event.isTrusted), dans les 10 secondes. Ce que
//   fait le conseiller IA ou un outil automatique seul reste muet ;
// - volume bas, chaque signal ≤ 0,6 s ; rien au survol ni à la frappe ;
// - bouton 🔊/🔇 mémorisé dans ce navigateur (localStorage « pf-son ») ;
// - vibration courte seulement si le mouvement n'est pas réduit (prefers-reduced-motion).
// Les annonces pour lecteurs d'écran restent celles de la page (aria-live) : le son les double,
// il ne les remplace pas.

export const CLE_STOCKAGE = "pf-son";
export const DELAI_GESTE_MS = 10000;
export const VOLUME = 0.5; // gain général (chaque signal reste lui-même très bas)
// Les partitions sont écrites à l'échelle « studio » ; un haut-parleur de téléphone en rend
// une petite part : AMPLI les ramène à un niveau audible, un limiteur évite toute saturation.
export const AMPLI = 9;

/**
 * Les signaux : durée (s), vibration (ms) et partition. Une partition est une liste de
 * notes { t: départ (s), f: fréquence (Hz), f2: fréquence d'arrivée, d: durée (s), g: gain,
 * type: forme d'onde } ou de bruits { bruit: true, t, d, g, filtre: Hz }.
 */
export const SIGNAUX = {
  // Le doigt pose le papier sur le guichet : un tapotement de papier, très léger.
  verifier: { duree: 0.06, vibre: null, notes: [{ bruit: true, t: 0, d: 0.05, g: 0.05, filtre: 2400 }, { t: 0, f: 1250, d: 0.04, g: 0.015, type: "sine" }] },
  // VERT : un accord doux qui monte (do–mi–sol).
  vert: { duree: 0.5, vibre: null, notes: [{ t: 0, f: 523.25, d: 0.42, g: 0.035, type: "sine" }, { t: 0.06, f: 659.25, d: 0.38, g: 0.03, type: "sine" }, { t: 0.12, f: 783.99, d: 0.36, g: 0.028, type: "sine" }] },
  // ORANGE : deux notes neutres, égales.
  orange: { duree: 0.38, vibre: null, notes: [{ t: 0, f: 587.33, d: 0.16, g: 0.04, type: "triangle" }, { t: 0.19, f: 587.33, d: 0.17, g: 0.04, type: "triangle" }] },
  // ROUGE : une alerte grave et courte, deux pas qui descendent.
  rouge: { duree: 0.4, vibre: [40], notes: [{ t: 0, f: 330, f2: 300, d: 0.17, g: 0.06, type: "triangle" }, { t: 0.19, f: 247, f2: 220, d: 0.2, g: 0.06, type: "triangle" }] },
  // Un appui sur un bouton : un petit clic de papier, très court.
  clic: { duree: 0.035, vibre: null, notes: [{ bruit: true, t: 0, d: 0.03, g: 0.035, filtre: 3200 }, { t: 0, f: 1600, d: 0.025, g: 0.012, type: "sine" }] },
  // Accord donné : un tic d'encre.
  accord: { duree: 0.05, vibre: null, notes: [{ t: 0, f: 1800, d: 0.03, g: 0.025, type: "sine" }, { bruit: true, t: 0, d: 0.025, g: 0.03, filtre: 4000 }] },
  // BLOQUÉ : un coup de tampon sourd.
  bloque: { duree: 0.26, vibre: [25, 40, 25], notes: [{ t: 0, f: 150, f2: 55, d: 0.2, g: 0.11, type: "sine" }, { t: 0, f: 420, f2: 200, d: 0.14, g: 0.05, type: "triangle" }, { bruit: true, t: 0, d: 0.09, g: 0.07, filtre: 1400 }] },
  // Dossier scellé : le sceau appuyé, puis une petite cloche.
  scelle: { duree: 0.6, vibre: [15], notes: [{ t: 0, f: 130, f2: 60, d: 0.16, g: 0.08, type: "sine" }, { t: 0, f: 360, f2: 180, d: 0.12, g: 0.04, type: "triangle" }, { bruit: true, t: 0, d: 0.07, g: 0.05, filtre: 600 }, { t: 0.13, f: 1318.5, d: 0.45, g: 0.03, type: "sine" }, { t: 0.13, f: 2637, d: 0.3, g: 0.008, type: "sine" }] },
};

/** La durée réelle d'une partition (fin de la dernière note), en secondes. */
export function dureePartition(notes) {
  return Math.max(...notes.map((n) => n.t + n.d));
}

export class Sons {
  /**
   * :param options: { win: la fenêtre (globalThis par défaut), stockage: localStorage }.
   */
  constructor({ win = globalThis, stockage = null } = {}) {
    this.win = win;
    try { this.stockage = stockage ?? win.localStorage ?? null; } catch { this.stockage = null; }
    let lu = null;
    try { lu = this.stockage?.getItem(CLE_STOCKAGE); } catch { /* stockage refusé */ }
    this.actif = lu !== "off";
    this.dernierGeste = -Infinity;
    this.ctx = null;
    this.joues = []; // journal des signaux joués (pour les tests et le débogage)
  }

  maintenant() {
    return this.win.performance?.now?.() ?? Date.now();
  }

  /** Active ou coupe le son ; le choix reste dans ce navigateur. */
  setActif(oui) {
    this.actif = Boolean(oui);
    try { this.stockage?.setItem(CLE_STOCKAGE, this.actif ? "on" : "off"); } catch { /* stockage refusé */ }
    return this.actif;
  }

  /**
   * À appeler dans le gestionnaire d'un clic, d'un appui ou d'une touche sur la page.
   * Un événement fabriqué par un script (isTrusted false) n'ouvre rien.
   *
   * :return: True si le geste est réel.
   */
  geste(evenement) {
    if (!evenement || evenement.isTrusted !== true) return false;
    this.dernierGeste = this.maintenant();
    // Le contexte audio naît (ou reprend) pendant le geste, comme l'exigent les navigateurs.
    if (this.actif) {
      try {
        const AC = this.win.AudioContext || this.win.webkitAudioContext;
        if (!this.ctx && AC) this.ctx = new AC();
        if (this.ctx?.state === "suspended") this.ctx.resume?.();
      } catch { this.ctx = null; }
    }
    return true;
  }

  /** Un geste réel a eu lieu il y a moins de DELAI_GESTE_MS. */
  gesteRecent() {
    return this.maintenant() - this.dernierGeste <= DELAI_GESTE_MS;
  }

  mouvementReduit() {
    return Boolean(this.win.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
  }

  /**
   * Joue un signal, seulement si le son est actif et qu'un geste réel vient d'avoir lieu.
   *
   * :return: True si le signal a été joué.
   */
  jouer(nom) {
    const s = SIGNAUX[nom];
    if (!s || !this.actif || !this.gesteRecent()) return false;
    this.joues.push(nom);
    if (s.vibre && !this.mouvementReduit()) {
      try { this.win.navigator?.vibrate?.(s.vibre); } catch { /* sans effet */ }
    }
    const ctx = this.ctx;
    if (!ctx) return true;
    try {
      const t0 = ctx.currentTime + 0.01;
      const sortie = ctx.createGain();
      sortie.gain.value = VOLUME * AMPLI;
      if (!this.limiteur && ctx.createDynamicsCompressor) {
        this.limiteur = ctx.createDynamicsCompressor();
        this.limiteur.threshold.value = -10;
        this.limiteur.knee.value = 6;
        this.limiteur.ratio.value = 12;
        this.limiteur.attack.value = 0.002;
        this.limiteur.release.value = 0.12;
        this.limiteur.connect(ctx.destination);
      }
      sortie.connect(this.limiteur || ctx.destination);
      for (const n of s.notes) (n.bruit ? this.bruit : this.note).call(this, ctx, sortie, t0, n);
    } catch { /* le son est facultatif */ }
    return true;
  }

  /** Une note avec une enveloppe percussive (attaque 5 ms, chute exponentielle). */
  note(ctx, sortie, t0, n) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = n.type || "sine";
    o.frequency.setValueAtTime(n.f, t0 + n.t);
    if (n.f2) o.frequency.exponentialRampToValueAtTime(n.f2, t0 + n.t + n.d);
    g.gain.setValueAtTime(0.0001, t0 + n.t);
    g.gain.exponentialRampToValueAtTime(n.g, t0 + n.t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.t + n.d);
    o.connect(g).connect(sortie);
    o.start(t0 + n.t);
    o.stop(t0 + n.t + n.d + 0.02);
  }

  /** Un bruit bref filtré : le grain du papier, le choc du tampon. */
  bruit(ctx, sortie, t0, n) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * n.d));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filtre = ctx.createBiquadFilter();
    filtre.type = "lowpass";
    filtre.frequency.value = n.filtre || 1000;
    const g = ctx.createGain();
    g.gain.value = n.g;
    src.connect(filtre).connect(g).connect(sortie);
    src.start(t0 + n.t);
  }
}
