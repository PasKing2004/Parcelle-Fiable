// Notaire (DÉMO) — grille SYNTHÉTIQUE de recevabilité d'un papier pour une vente notariée.
// Étude fictive. Les règles reprennent le droit cité par Parcelle Fiable (Ordonnance
// n°2020-014, art. 56 et 255) mais ce n'est pas un avis d'un notaire réel.

export const AVERTISSEMENT = {
  fr: "DÉMONSTRATION : étude notariale fictive. Ce n'est pas un avis juridique ; seul un notaire réel, après vérification de l'original et réquisition aux Domaines, peut instrumenter la vente.",
  en: "DEMONSTRATION: fictitious notary office. Not legal advice; only a real notary, after checking the original and a Land Registry request, can draw up the sale.",
};

export const DATE_REFORME = 2020; // Ordonnance n°2020-014 du 24/12/2020 (date pivot retenue par Parcelle Fiable)

export const TYPES = [
  "titre_foncier", "permis_occuper", "lettre_attribution", "cuh", "crh", "concession_urbaine",
  "concession_rurale", "notification", "attestation_vente", "convention_vente", "acte_coutumier", "autre",
];

const PROVISOIRES = new Set(["permis_occuper", "lettre_attribution", "cuh", "crh", "concession_urbaine", "concession_rurale"]);

const PIECES_COMMUNES = [
  "original du titre ou de l'acte (pas une photocopie)",
  "état des droits réels et des charges délivré par les Domaines (réquisition, art. 190)",
  "pièces d'identité du vendeur et de l'acheteur",
  "si le vendeur n'est pas le titulaire : mandat notarié ou jugement d'hérédité",
];

/**
 * Le papier est-il recevable pour une vente devant notaire (grille de démo) ?
 * @returns {{ok: boolean, reason?: string, recevable?: "oui"|"sous_conditions"|"non", ...}}
 */
export function verifierActe({ type_document, annee } = {}) {
  if (!TYPES.includes(type_document)) {
    return { ok: false, reason: `Type de document inconnu. Valeurs : ${TYPES.join(", ")}.`, avertissement: AVERTISSEMENT.fr };
  }
  if (annee !== undefined && (!Number.isInteger(annee) || annee < 1900 || annee > 2100)) {
    return { ok: false, reason: "Année invalide (entre 1900 et 2100).", avertissement: AVERTISSEMENT.fr };
  }
  let recevable;
  let motif;
  let base = "Ordonnance n°2020-014, art. 56";
  if (type_document === "titre_foncier") {
    recevable = "oui";
    motif = "Le titre foncier est la seule preuve de propriété : la vente peut être instrumentée après vérification de l'original et de l'état des droits.";
  } else if (PROVISOIRES.has(type_document)) {
    base = "Ordonnance n°2020-014, art. 56 et 255";
    if (annee === undefined) {
      recevable = "sous_conditions";
      motif = "Papier provisoire sans année : l'étude doit d'abord établir sa date. Délivré avant la réforme, il reste valable jusqu'à sa transformation ; après, il ne devrait pas exister.";
    } else if (annee > DATE_REFORME) {
      recevable = "non";
      motif = "Papier provisoire daté d'après la réforme de 2020 : ce type de papier n'est plus délivré. L'étude refuse d'instrumenter sur cette base.";
    } else {
      recevable = "sous_conditions";
      motif = "Papier provisoire d'avant la réforme : valable jusqu'à sa transformation en titre foncier. L'étude conseille de faire transformer le papier en titre foncier avant ou au moment de la vente.";
    }
  } else if (type_document === "notification") {
    recevable = "non";
    motif = "Une notification n'est jamais un titre de propriété.";
  } else {
    recevable = "non";
    motif = "Ce papier ne prouve pas la propriété : il faut un titre foncier (ou un papier provisoire d'avant la réforme, à transformer).";
  }
  return {
    ok: true,
    statut_demo: "DÉMONSTRATION",
    type_document,
    annee: annee ?? null,
    recevable,
    motif,
    base_legale: base,
    pieces_a_fournir: PIECES_COMMUNES,
    honoraires: "Non fournis par cette démo : demandez le barème à une étude réelle.",
    paiement: "Le prix se règle par le compte de l'étude notariale ou par un moyen traçable remis contre reçu, jamais en avance hors de l'étude (conseil de démo).",
    avertissement: AVERTISSEMENT.fr,
  };
}

export function exportPublic() {
  const grille = {};
  for (const t of TYPES) {
    grille[t] = { avant_reforme: verifierActe({ type_document: t, annee: 2015 }), apres_reforme: verifierActe({ type_document: t, annee: 2022 }), sans_annee: verifierActe({ type_document: t }) };
  }
  return { service: "notaire_demo", statut: "DÉMONSTRATION — données synthétiques", avertissement: AVERTISSEMENT, date_reforme: DATE_REFORME, grille };
}
