// Page du guichet « Domaines et Cadastre (DÉMO) ». Le formulaire calcule l'empreinte du
// numéro DANS ce navigateur (le numéro ne part nulle part) et lit le registre fictif.
import { consulterRegistre, empreinteTf, DOSSIERS } from "./demo-data.js";

export class App {
  static page = null;

  constructor() {
    this.form = document.getElementById("form-registre");
    this.numero = document.getElementById("numero-demo");
    this.commune = document.getElementById("commune");
    this.sortie = document.getElementById("resultat-registre");
    this.liste = document.getElementById("liste-demo");
    this.form.addEventListener("submit", this.onSubmit.bind(this));
    this.liste.textContent = DOSSIERS.map((d) => d.numero_demo).join(", ");
  }

  /** Consulter depuis le formulaire de la page : empreinte calculée ici, rien n'est envoyé. */
  async consulter(numero, commune) {
    const empreinte = await empreinteTf(numero);
    const result = await consulterRegistre({ empreinte_tf: empreinte || "", commune });
    this.afficher(result);
    return result;
  }

  afficher(result) {
    const lignes = [];
    if (!result.ok) lignes.push(result.reason);
    else if (!result.trouve) lignes.push(result.resultat);
    else {
      lignes.push(result.resultat);
      lignes.push(`Commune au registre (démo) : ${result.commune_registre}${result.commune_differe ? " — DIFFÉRENTE de celle indiquée" : ""}`);
      lignes.push(`Superficie (démo) : ${result.superficie_m2} m²`);
      if (result.charges.length) lignes.push(`Charges : ${result.charges.join(", ")}`);
    }
    lignes.push(result.avertissement);
    this.sortie.textContent = lignes.join("\n");
    this.sortie.className = result.alerte || result.commune_differe ? "resultat alerte" : "resultat";
    this.sortie.hidden = false;
  }

  async onSubmit(event) {
    event.preventDefault();
    await this.consulter(this.numero.value, this.commune.value);
  }
}

App.page = new App();
