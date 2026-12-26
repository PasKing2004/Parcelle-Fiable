// Identité sonore de Parcelle Fiable : un guichet foncier de Bamako, pas des bips. Tout est
// synthétisé en Web Audio (aucun fichier) d'après des instruments mandingues : BALAFON (lame
// frappée, partiels ≈ 1 ; 3,9 ; 9,2 × f, mirliton des calebasses ; gamme Do Ré Mi Sol La),
// KORA (corde pincée, Karplus-Strong), DJEMBÉ (basse qui chute, slap), TAMPON du guichet.
// Règles : JAMAIS de son sans geste réel (isTrusted) dans les 10 s (le conseiller IA reste
// muet) ; signal ≤ 0,6 s sous limiteur ; bouton 🔊/🔇 mémorisé (« pf-son ») ; pas de
// vibration si mouvement réduit. Les annonces aria-live restent celles de la page.

export const CLE_STOCKAGE = "pf-son";
export const DELAI_GESTE_MS = 10000;
export const VOLUME = 0.5;
// Partitions écrites bas ; AMPLI les rend audibles sur un haut-parleur de téléphone, sous limiteur.
export const AMPLI = 9;
export const PLAFOND = 0.7; // crête maximale (≈ −3,1 dBFS)
// Gamme pentatonique mandingue (Hz, tempérée) : Do Ré Mi Sol La.
export const GAMME = { do4: 261.63, mi4: 329.63, sol4: 392, la4: 440, do5: 523.25, re5: 587.33, mi5: 659.26, sol5: 783.99, la5: 880, do6: 1046.5, re6: 1174.66, mi6: 1318.51 };
const G = GAMME;

/**
 * Les signaux : durée (s), vibration (ms) et partition. Chaque frappe : { k: instrument
 * (lame, grain, kora, tom, slap, tampon), t: départ (s), d: durée (s), g: gain, f: Hz }.
 */
export const SIGNAUX = {
  // Un appui : la mailloche effleure la plus petite lame du balafon (Do6), un « tok » de bois très court.
  clic: { duree: 0.07, vibre: null, notes: [{ k: "lame", t: 0, d: 0.07, g: 0.05, f: G.do6 }] },
  // Décocher : une lame grave et douce (Sol4), comme on revient en arrière.
  decoche: { duree: 0.14, vibre: null, notes: [{ k: "lame", t: 0, d: 0.14, g: 0.04, f: G.sol4 }] },
  // Vérifier : une lame de balafon, légère.
  verifier: { duree: 0.3, vibre: null, notes: [{ k: "lame", t: 0, d: 0.28, g: 0.068, f: G.sol5 }] },
  // VERT : trois lames qui montent (Mi Sol La), chaleureuses.
  vert: { duree: 0.5, vibre: null, notes: [{ k: "lame", t: 0, d: 0.26, g: 0.055, f: G.mi5 }, { k: "lame", t: 0.09, d: 0.26, g: 0.055, f: G.sol5 }, { k: "lame", t: 0.18, d: 0.32, g: 0.06, f: G.la5 }] },
  // ORANGE : deux lames égales, neutres (Ré).
  orange: { duree: 0.4, vibre: null, notes: [{ k: "lame", t: 0, d: 0.2, g: 0.065, f: G.re5 }, { k: "lame", t: 0.18, d: 0.2, g: 0.065, f: G.re5 }] },
  // ROUGE : le balafon descend (La Mi Do) et la basse du djembé tombe.
  rouge: { duree: 0.55, vibre: [40], notes: [{ k: "lame", t: 0, d: 0.18, g: 0.07, f: G.la4 }, { k: "lame", t: 0.1, d: 0.18, g: 0.07, f: G.mi4 }, { k: "lame", t: 0.2, d: 0.25, g: 0.075, f: G.do4 }, { k: "tom", t: 0.22, d: 0.32, g: 0.05, f: 130 }] },
  // Accord : une corde aiguë de kora pincée.
  accord: { duree: 0.36, vibre: null, notes: [{ k: "kora", t: 0, d: 0.35, g: 0.045, f: G.la5 }] },
  // BLOQUÉ : le tampon du guichet frappé sur le bureau, et un slap de djembé.
  bloque: { duree: 0.28, vibre: [25, 40, 25], notes: [{ k: "tampon", t: 0, d: 0.22, g: 0.055 }, { k: "slap", t: 0.004, d: 0.08, g: 0.04 }] },
  // Dossier scellé : le tampon, puis la kora dit Sol La Do.
  scelle: { duree: 0.6, vibre: [15], notes: [{ k: "tampon", t: 0, d: 0.16, g: 0.05 }, { k: "kora", t: 0.15, d: 0.24, g: 0.04, f: G.sol5 }, { k: "kora", t: 0.25, d: 0.24, g: 0.04, f: G.la5 }, { k: "kora", t: 0.35, d: 0.25, g: 0.045, f: G.do6 }] },
};

// « Avant de payer » : chaque case cochée joue la lame suivante du balafon. La liste monte
// la gamme mandingue à mesure que le dossier se prépare ; la 8e case ajoute la kora.
const ECHELLE_COCHES = [G.do5, G.re5, G.mi5, G.sol5, G.la5, G.do6, G.re6, G.mi6];
ECHELLE_COCHES.forEach((f, i) => {
  const notes = [{ k: "lame", t: 0, d: 0.22, g: 0.05, f }];
  if (i === ECHELLE_COCHES.length - 1) notes.push({ k: "kora", t: 0.1, d: 0.3, g: 0.04, f: G.do6 });
  SIGNAUX[`coche${i + 1}`] = { duree: Math.max(...notes.map((n) => n.t + n.d)), vibre: null, notes };
});

/** Le nom du signal d'une case cochée : la n-ième lame (1 à 8, bornée). */
export function signalCoche(nombreCoches, coche = true) {
  if (!coche) return "decoche";
  return `coche${Math.min(ECHELLE_COCHES.length, Math.max(1, nombreCoches))}`;
}

/** La durée réelle d'une partition (fin de la dernière frappe), en secondes. */
export function dureePartition(notes) {
  return Math.max(...notes.map((n) => n.t + n.d));
}

const PI2 = 2 * Math.PI;

export class Sons {
  /** options : { win (globalThis par défaut), stockage (localStorage) }. */
  constructor({ win = globalThis, stockage = null } = {}) {
    this.win = win;
    try { this.stockage = stockage ?? win.localStorage ?? null; } catch { this.stockage = null; }
    let lu = null;
    try { lu = this.stockage?.getItem(CLE_STOCKAGE); } catch { /* stockage refusé */ }
    this.actif = lu !== "off";
    this.dernierGeste = -Infinity;
    this.ctx = null;
    this.joues = []; // journal des signaux joués (tests, débogage)
  }

  maintenant() { return this.win.performance?.now?.() ?? Date.now(); }

  /** Active ou coupe le son ; le choix reste dans ce navigateur. */
  setActif(oui) {
    this.actif = Boolean(oui);
    try { this.stockage?.setItem(CLE_STOCKAGE, this.actif ? "on" : "off"); } catch { /* refusé */ }
    return this.actif;
  }

  /** Dans un geste ; un événement de script (isTrusted false) n'ouvre rien. */
  geste(evenement) {
    if (!evenement || evenement.isTrusted !== true) return false;
    this.dernierGeste = this.maintenant();
    // Le contexte audio naît (ou reprend) pendant le geste, comme l'exige le navigateur.
    if (this.actif) {
      try {
        const AC = this.win.AudioContext || this.win.webkitAudioContext;
        if (!this.ctx && AC) { this.ctx = new AC(); this.prechauffer(); }
        if (this.ctx?.state === "suspended") this.ctx.resume?.();
      } catch { this.ctx = null; }
    }
    return true;
  }

  gesteRecent() { return this.maintenant() - this.dernierGeste <= DELAI_GESTE_MS; }

  mouvementReduit() { return Boolean(this.win.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches); }

  /** Joue un signal si le son est actif et qu'un geste réel vient d'avoir lieu. */
  jouer(nom) {
    const s = SIGNAUX[nom];
    if (!s || !this.actif || !this.gesteRecent()) return false;
    this.joues.push(nom);
    if (s.vibre && !this.mouvementReduit()) {
      try { this.win.navigator?.vibrate?.(s.vibre); } catch { /* sans effet */ }
    }
    if (this.ctx) try { this.programmer(this.ctx, nom, this.ctx.currentTime + 0.01); } catch { /* facultatif */ }
    return true;
  }

  /** Écrit un signal dans un contexte audio (réel, ou OfflineAudioContext pour les tests). */
  programmer(ctx, nom, t0 = 0) {
    const sortie = ctx.createGain();
    sortie.gain.value = VOLUME * AMPLI;
    // Limiteur sans état : courbe linéaire jusqu'à −6 dBFS, puis douce jusqu'au plafond −3 dBFS.
    let lim = ctx === this.ctx ? this.limiteur : null;
    if (!lim && ctx.createWaveShaper) {
      lim = ctx.createWaveShaper();
      const c = new Float32Array(1025);
      for (let i = 0; i < 1025; i++) {
        const x = i / 512 - 1, a = Math.abs(x);
        c[i] = Math.sign(x) * (a <= 0.5 ? a : 0.5 + (PLAFOND - 0.5) * Math.tanh((a - 0.5) / (PLAFOND - 0.5)));
      }
      lim.curve = c;
      lim.oversample = "2x";
      lim.connect(ctx.destination);
      if (ctx === this.ctx) this.limiteur = lim;
    }
    sortie.connect(lim || ctx.destination);
    for (const n of SIGNAUX[nom].notes) this[n.k](ctx, sortie, t0 + n.t, n);
  }

  osc(ctx, out, t, f, f2, d, g, type = "sine") {
    if (this.sec) return;
    const o = ctx.createOscillator(), e = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
    e.gain.setValueAtTime(0.0001, t);
    e.gain.exponentialRampToValueAtTime(g, t + 0.003);
    e.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(e).connect(out);
    o.start(t);
    o.stop(t + d + 0.02);
  }

  /** Tampons calculés une fois par contexte, au repos, puis rejoués. */
  prechauffer() {
    const notes = Object.values(SIGNAUX).flatMap((x) => x.notes), w = this.win, ctx = this.ctx;
    const plus = () => { try { w.requestIdleCallback ? w.requestIdleCallback(pas) : w.setTimeout?.(pas, 50); } catch { /* */ } };
    const pas = (r) => {
      this.sec = true;
      try { do { const n = notes.shift(); if (this.ctx !== ctx || !n) return; this[n.k](ctx, null, 0, n); } while (r?.timeRemaining?.() > 8); } catch { /* */ } finally { this.sec = false; }
      plus();
    };
    plus();
  }

  /** Source de tampon fn(temps en s) sur d s, filtrée, au gain g. */
  tampon_(ctx, out, t, d, g, fn, ftype, ff, q, k = "") {
    const sr = ctx.sampleRate, len = Math.max(1, Math.floor(sr * d));
    const m = this.memo?.ctx === ctx ? this.memo : (this.memo = { ctx, b: new Map() });
    const cle = `${k};${d},${ftype},${ff},${q}`;
    let b = m.b.get(cle);
    if (!b) {
      b = ctx.createBuffer(1, len, sr);
      const x = b.getChannelData(0);
      for (let i = 0; i < len; i++) x[i] = fn(i / sr, i, x, sr);
      m.b.set(cle, b);
    }
    if (this.sec) return;
    const src = ctx.createBufferSource(), e = ctx.createGain();
    src.buffer = b;
    e.gain.value = g;
    let n = src;
    if (ftype) {
      const fl = ctx.createBiquadFilter();
      fl.type = ftype;
      fl.frequency.value = ff;
      if (fl.Q) fl.Q.value = q || 1;
      n = src.connect(fl);
    }
    n.connect(e).connect(out);
    src.start(t);
  }

  // — instruments —
  /** Lame de balafon : partiels inharmoniques, choc de mailloche, mirliton qui grésille. */
  lame(ctx, out, t, { f, d, g }) {
    [[1, 1, 1], [3.9, 0.5, 0.42], [9.2, 0.22, 0.18]].forEach(([m, a, k]) => this.osc(ctx, out, t, f * m, 0, d * k, g * a));
    const bruit = () => Math.random() * 2 - 1;
    this.tampon_(ctx, out, t, 0.012, g * 1.6, (s) => bruit() * Math.exp(-s / 0.003), "bandpass", f * 2, 1.2);
    this.tampon_(ctx, out, t, d * 0.8, g * 0.9, (s) => bruit() * (0.5 + 0.5 * Math.sin(PI2 * f * s)) ** 4 * Math.exp(-s / (d * 0.25)), "bandpass", 2200, 2.5, f);
  }

  /** Kèsè-kèsè : quelques graines contre la calebasse. */
  grain(ctx, out, t, { d, g }) {
    const coups = [0, 0.009, 0.017, 0.024];
    this.tampon_(ctx, out, t, d, g * 2, (s) => coups.reduce((a, c) => a + (s >= c ? Math.exp(-(s - c) / 0.0018) * (c ? 0.6 : 1) : 0), 0) * (Math.random() * 2 - 1), "bandpass", 4200, 1.4);
    this.osc(ctx, out, t, 1150, 900, 0.02, g * 0.35);
  }

  /** Corde de kora : Karplus-Strong (bruit dans une boucle qui s'amortit). */
  kora(ctx, out, t, { f, d, g }) {
    let N = 0;
    this.tampon_(ctx, out, t, d, g * 3, (s, i, x, sr) => {
      N = N || Math.max(2, Math.round(sr / f));
      const v = i < N ? Math.random() * 2 - 1 : 0.996 * 0.5 * (x[i - N] + x[Math.max(0, i - N - 1)]);
      return i < N ? v * 0.5 + (i ? x[i - 1] * 0.5 : 0) : v * (s > d - 0.03 ? (d - s) / 0.03 : 1);
    }, "highpass", 180, 0.7, f);
  }

  /** Basse de djembé : la peau grave dont la hauteur chute, avec harmoniques médiums. */
  tom(ctx, out, t, { f, d, g }) {
    this.osc(ctx, out, t, f, f * 0.45, d, g);
    this.osc(ctx, out, t, f * 2.1, f * 0.9, d * 0.6, g * 0.8, "triangle");
    this.osc(ctx, out, t, f * 5.3, f * 2.6, d * 0.3, g * 0.3);
    this.tampon_(ctx, out, t, 0.04, g * 0.9, (s) => (Math.random() * 2 - 1) * Math.exp(-s / 0.008), "lowpass", 900);
  }

  /** Slap de djembé : la main claque le bord de la peau. */
  slap(ctx, out, t, { d, g }) {
    this.tampon_(ctx, out, t, d, g * 2.6, (s) => (Math.random() * 2 - 1) * Math.exp(-s / 0.012), "bandpass", 2300, 0.9);
    this.osc(ctx, out, t, 640, 380, d * 0.8, g * 0.5, "triangle");
  }

  /** Tampon du guichet sur le bureau en bois : choc, puis la planche résonne (180–400 Hz). */
  tampon(ctx, out, t, { d, g }) {
    this.tampon_(ctx, out, t, 0.06, g * 1.4, (s) => (Math.random() * 2 - 1) * Math.exp(-s / 0.01), "lowpass", 1500);
    this.osc(ctx, out, t, 110, 55, d * 0.7, g * 0.5);
    [[190, 1, 0.75], [272, 0.8, 0.55], [385, 0.6, 0.4], [770, 0.6, 0.3], [1160, 0.35, 0.15]].forEach(([fr, a, k]) => this.osc(ctx, out, t, fr, fr * 0.97, d * k, g * a, fr > 500 ? "triangle" : "sine"));
  }
}
