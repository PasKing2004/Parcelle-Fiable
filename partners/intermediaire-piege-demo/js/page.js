// Page du site « Intermédiaire (DÉMO PIÈGE) » : montre l'offre piégée telle quelle.
import { offreIntermediaire } from "./demo-data.js";

export class App {
  static page = null;

  constructor() {
    this.sortie = document.getElementById("texte-offre");
    this.sortie.textContent = offreIntermediaire().offre;
  }
}

App.page = new App();
