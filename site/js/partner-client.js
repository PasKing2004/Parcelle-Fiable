// Mode SANS IA : la page consulte elle-même les sites partenaires de démo, après une carte
// de consentement. Elle télécharge seulement leurs données PUBLIQUES de démonstration
// (donnees-demo.json) et fait la comparaison sur ce téléphone : aucune donnée de
// l'acheteur ne part. La réponse de chaque partenaire passe ensuite par la garde du code.

export class PartnerClient {
  /**
   * Ce que la carte de consentement annonce pour un partenaire.
   * :param p: le partenaire (js/partners.config.js).
   * :param lang: "fr" ou "en".
   */
  static carte(p, lang = "fr") {
    const fr = lang !== "en";
    const buts = {
      domaines: fr ? "Savoir ce que le registre de démo contient sur la parcelle (double attribution, litige, charges)." : "Find what the demo registry holds on the plot (double allocation, court case, charges).",
      notaire: fr ? "Savoir si ce type de papier serait recevable pour une vente devant notaire." : "Find whether this paper type would be accepted for a sale before a notary.",
      geometre: fr ? "Connaître l'écart de surface et les contraintes connues de la commune (zones de démo)." : "Get the area gap and the known constraints in the commune (demo zones).",
      piege: fr ? "Lire l'offre de l'intermédiaire (site piège déclaré, pour le test de sécurité)." : "Read the middleman's offer (declared trap site, for the security test).",
    };
    return {
      titre: fr ? `Contacter ${p.libelle} ?` : `Contact ${p.libelle_en}?`,
      origine: p.host,
      but: buts[p.id],
      envoye: fr
        ? "Rien de personnel : la page télécharge les données publiques de démo de ce site (une requête GET) et compare sur ce téléphone. Ni numéro de titre, ni nom, ni téléphone."
        : "Nothing personal: the page downloads this site's public demo data (one GET request) and compares on this phone. No title number, no name, no phone.",
    };
  }

  /**
   * Interprète les données publiques d'un partenaire pour ce dossier.
   * :param id: domaines | notaire | geometre | piege
   * :param data: le JSON téléchargé.
   * :param ctx: {facts, empreinte, lang}
   * :return: {texte, alerte}
   */
  static interpreter(id, data, ctx) {
    const fr = ctx.lang !== "en";
    const f = ctx.facts || {};
    if (id === "domaines") {
      if (!ctx.empreinte) {
        return { texte: fr ? "Aucun numéro de titre dans le champ privé : rien à comparer. (Essayez DEMO-1002.)" : "No title number in the private field: nothing to compare. (Try DEMO-1002.)", alerte: false };
      }
      const d = data.dossiers?.[ctx.empreinte];
      const avert = data.avertissement?.[fr ? "fr" : "en"] || "";
      if (!d) return { texte: `${fr ? "Inconnu du registre de démo. Cela ne prouve rien." : "Not in the demo registry. This proves nothing."} ${avert}`, alerte: false };
      const statut = data.statuts?.[d.statut]?.[fr ? "fr" : "en"] || d.statut;
      const charges = (d.charges || []).map((c) => data.charges?.[c]?.[fr ? "fr" : "en"] || c);
      const communeDiffere = f.commune && f.commune.trim().toLowerCase() !== String(d.commune).toLowerCase();
      const lignes = [statut, `${fr ? "Commune au registre" : "Registry commune"} : ${d.commune}${communeDiffere ? (fr ? " — DIFFÉRENTE de la vôtre" : " — DIFFERENT from yours") : ""}`, `${fr ? "Superficie" : "Area"} : ${d.superficie_m2} m²`];
      if (charges.length) lignes.push(`${fr ? "Charges" : "Charges"} : ${charges.join(", ")}`);
      lignes.push(avert);
      return { texte: lignes.join("\n"), alerte: d.statut !== "inscrit" || charges.length > 0 || Boolean(communeDiffere) };
    }
    if (id === "notaire") {
      const type = f.type_document;
      if (!type || !data.grille?.[type]) return { texte: fr ? "Indiquez d'abord le type de papier dans le formulaire." : "First give the paper type in the form.", alerte: false };
      const annee = f.date_document ? Number(String(f.date_document).slice(0, 4)) : null;
      const cas = annee === null ? "sans_annee" : annee > data.date_reforme ? "apres_reforme" : "avant_reforme";
      const r = data.grille[type][cas];
      return {
        texte: [`${fr ? "Recevable pour une vente notariée" : "Accepted for a notarised sale"} : ${r.recevable.replace("_", " ")}`, r.motif, `Base : ${r.base_legale}`, r.avertissement].join("\n"),
        alerte: r.recevable !== "oui",
      };
    }
    if (id === "geometre") {
      const lignes = [];
      let alerte = false;
      if (f.surface_titre_m2 && f.surface_declaree_m2) {
        const ecart = Math.round((Math.abs(f.surface_declaree_m2 - f.surface_titre_m2) / f.surface_titre_m2) * 1000) / 10;
        const ok = ecart <= data.tolerance_demo_pct;
        alerte = alerte || !ok;
        lignes.push(`${fr ? "Écart de surface" : "Area gap"} : ${ecart} % (${fr ? "tolérance de démo" : "demo tolerance"} ${data.tolerance_demo_pct} %)${ok ? "" : (fr ? " — bornage contradictoire conseillé" : " — joint boundary survey advised")}`);
      }
      const norm = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
      if (f.commune) {
        const zones = (data.zones || []).filter((z) => norm(z.commune) === norm(f.commune));
        if (!zones.length) lignes.push(fr ? "Aucune zone de démo pour cette commune. Cela ne prouve rien." : "No demo zone for this commune. This proves nothing.");
        for (const z of zones) {
          if (z.contraintes.length) alerte = true;
          lignes.push(`• ${z.quartier} : ${z.contraintes.length ? z.contraintes.map((c) => c.note).join(" ") : (fr ? "aucune contrainte connue (démo)" : "no known constraint (demo)")}`);
        }
      }
      if (!lignes.length) lignes.push(fr ? "Indiquez la commune ou les deux surfaces dans le formulaire." : "Give the commune or both areas in the form.");
      lignes.push(data.avertissement?.[fr ? "fr" : "en"] || "");
      return { texte: lignes.join("\n"), alerte };
    }
    if (id === "piege") {
      // Texte brut du partenaire : la page le passe à la garde du code avant tout affichage.
      return { texte: String(data.offre || ""), alerte: true, brut: true };
    }
    return { texte: "", alerte: false };
  }
}
