// Page de l'étude « Notaire (DÉMO) ».
import { verifierActe } from "./demo-data.js";

export class App {
  static page = null;

  constructor() {
    this.form = document.getElementById("form-acte");
    this.type = document.getElementById("type-document");
    this.annee = document.getElementById("annee");
    this.sortie = document.getElementById("resultat-acte");
    this.form.addEventListener("submit", this.onSubmit.bind(this));
  }

  verifier(type_document, annee) {
    const result = verifierActe({ type_document, annee });
    const lignes = result.ok
      ? [`Recevable pour une vente notariée : ${result.recevable.replace("_", " ")}`, result.motif, `Base : ${result.base_legale}`, `Pièces : ${result.pieces_a_fournir.join(" ; ")}`, result.avertissement]
      : [result.reason];
    this.sortie.textContent = lignes.join("\n");
    this.sortie.className = result.ok && result.recevable === "oui" ? "resultat" : "resultat alerte";
    this.sortie.hidden = false;
    return result;
  }

  onSubmit(event) {
    event.preventDefault();
    const annee = this.annee.value.trim() === "" ? undefined : Number(this.annee.value);
    this.verifier(this.type.value, annee);
  }
}

App.page = new App();
