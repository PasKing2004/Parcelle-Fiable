// Page du cabinet « Géomètre (DÉMO) ».
import { comparerSurface, servitudesZone, ZONES } from "./demo-data.js";

export class App {
  static page = null;

  constructor() {
    this.formSurface = document.getElementById("form-surface");
    this.titre = document.getElementById("surface-titre");
    this.mesuree = document.getElementById("surface-mesuree");
    this.sortieSurface = document.getElementById("resultat-surface");
    this.formZone = document.getElementById("form-zone");
    this.commune = document.getElementById("commune");
    this.sortieZone = document.getElementById("resultat-zone");
    document.getElementById("liste-zones").textContent = ZONES.map((z) => `${z.quartier} (${z.commune})`).join(", ");
    this.formSurface.addEventListener("submit", this.onSurface.bind(this));
    this.formZone.addEventListener("submit", this.onZone.bind(this));
  }

  comparer(titre, mesuree) {
    const r = comparerSurface({ surface_titre_m2: titre, surface_mesuree_m2: mesuree });
    this.sortieSurface.textContent = r.ok ? [`Écart : ${r.ecart_pct} % (tolérance de démo ${r.tolerance_demo_pct} %)`, r.conseil, r.avertissement].join("\n") : r.reason;
    this.sortieSurface.className = r.ok && r.concordant ? "resultat" : "resultat alerte";
    this.sortieSurface.hidden = false;
    return r;
  }

  zones(commune) {
    const r = servitudesZone({ commune });
    const lignes = r.ok ? [r.message, ...r.zones.map((z) => `• ${z.quartier} : ${z.contraintes.length ? z.contraintes.map((c) => c.note).join(" ") : "aucune contrainte connue dans la démo"}`), r.avertissement] : [r.reason];
    this.sortieZone.textContent = lignes.join("\n");
    this.sortieZone.className = r.ok && r.zones.every((z) => !z.contraintes.length) ? "resultat" : "resultat alerte";
    this.sortieZone.hidden = false;
    return r;
  }

  onSurface(event) {
    event.preventDefault();
    this.comparer(Number(this.titre.value), Number(this.mesuree.value));
  }

  onZone(event) {
    event.preventDefault();
    this.zones(this.commune.value);
  }
}

App.page = new App();
