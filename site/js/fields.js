// Les champs du formulaire, tirés du commun de règles (input_fields). Libellés FR/EN.
export const ENUMS = {
  type_document: ["titre_foncier", "permis_occuper", "lettre_attribution", "cuh", "crh", "concession_urbaine", "concession_rurale", "notification", "attestation_vente", "convention_vente", "acte_coutumier", "autre"],
  signataire: ["domaines", "notaire", "gouverneur", "maire", "prefet", "sous_prefet", "chef_village", "chef_quartier", "famille_coutumiere"],
  paiement_mode: ["mobile_money", "numero_personnel", "especes", "caisse_officielle", "compte_notaire", "virement_bancaire", "cheque"],
  cours_eau_type: ["aucun", "marigot", "fleuve", "cours_eau_flottable"],
};

export const BOOLEENS = [
  "original_vu", "requisition_faite", "lot_issu_titre_mere", "plan_morcellement_approuve", "charges_signalees", "numeros_lots_incoherents",
  "vendeur_est_titulaire", "mandat_notarie", "titulaire_decede", "jugement_heredite", "titre_mute_heritiers", "vendeur_presse", "se_reclame_organisme_public", "voisins_autre_proprietaire",
  "avance_avant_verification",
  "zone_inondee", "ligne_haute_tension", "reserve_equipement_public", "emprise_route",
];

export const NOMBRES = ["distance_cours_eau_m", "surface_declaree_m2", "surface_titre_m2"];
export const TEXTES_LIBRES = ["date_document", "commune"];

export const LIBELLES = {
  fr: {
    type_document: "Type de papier", date_document: "Date de délivrance (JJ/MM/AAAA ou AAAA)", signataire: "Qui l'a signé ?",
    original_vu: "Avez-vous vu l'original (pas une photocopie) ?", requisition_faite: "Une réquisition a-t-elle été faite aux Domaines ?",
    lot_issu_titre_mere: "Le lot est-il une part d'un grand titre (titre mère) ?", plan_morcellement_approuve: "Le plan de morcellement est-il approuvé ?",
    charges_signalees: "Une hypothèque ou une saisie est-elle signalée ?", numeros_lots_incoherents: "Les numéros de lot ne concordent pas avec ceux des voisins ?",
    vendeur_est_titulaire: "Le nom sur le papier est-il celui du vendeur ?", mandat_notarie: "Le vendeur a-t-il un mandat notarié du titulaire ?",
    titulaire_decede: "Le titulaire inscrit est-il décédé ?", jugement_heredite: "Un jugement d'hérédité est-il présenté ?", titre_mute_heritiers: "Le titre a-t-il été muté au nom des héritiers ?",
    vendeur_presse: "Le vendeur vous presse (« un autre acheteur attend ») ?", se_reclame_organisme_public: "Le vendeur se présente comme l'ACI, un ministère ou une mairie ?",
    voisins_autre_proprietaire: "Les voisins parlent-ils d'un autre propriétaire ?", paiement_mode: "Comment veut-il être payé ?", avance_avant_verification: "Demande-t-il de l'argent avant toute vérification ?",
    commune: "Commune (ex. Kati, Bamako Commune VI)", cours_eau_type: "Cours d'eau proche", distance_cours_eau_m: "Distance au cours d'eau (mètres)",
    zone_inondee: "La zone est-elle inondée en saison des pluies ?", ligne_haute_tension: "Une ligne haute tension passe-t-elle au-dessus ou tout près ?",
    reserve_equipement_public: "Le terrain est-il prévu pour une école, un marché, un espace vert ?", emprise_route: "Le terrain est-il dans l'emprise d'une route prévue ?",
    surface_declaree_m2: "Surface annoncée (m²)", surface_titre_m2: "Surface écrite sur le titre (m²)",
    inconnu: "Je ne sais pas / non indiqué", oui: "Oui", non: "Non", vide: "Non indiqué par le vendeur",
  },
  en: {
    type_document: "Paper type", date_document: "Issue date (DD/MM/YYYY or YYYY)", signataire: "Who signed it?",
    original_vu: "Did you see the original (not a photocopy)?", requisition_faite: "Was a request made to the Land Registry?",
    lot_issu_titre_mere: "Is the plot part of a larger (mother) title?", plan_morcellement_approuve: "Is the subdivision plan approved?",
    charges_signalees: "Is a mortgage or seizure reported?", numeros_lots_incoherents: "Do plot numbers not match the neighbours'?",
    vendeur_est_titulaire: "Is the name on the paper the seller's?", mandat_notarie: "Does the seller hold a notarised power of attorney?",
    titulaire_decede: "Is the registered holder deceased?", jugement_heredite: "Is an inheritance judgment shown?", titre_mute_heritiers: "Was the title transferred to the heirs?",
    vendeur_presse: "Is the seller rushing you (\"another buyer is waiting\")?", se_reclame_organisme_public: "Does the seller claim to be ACI, a ministry or a town hall?",
    voisins_autre_proprietaire: "Do neighbours mention another owner?", paiement_mode: "How does he want to be paid?", avance_avant_verification: "Does he ask for money before any check?",
    commune: "Commune (e.g. Kati, Bamako Commune VI)", cours_eau_type: "Nearby watercourse", distance_cours_eau_m: "Distance to the watercourse (metres)",
    zone_inondee: "Does the area flood in the rainy season?", ligne_haute_tension: "Does a high-voltage line pass over or close by?",
    reserve_equipement_public: "Is the land reserved for a school, market or green space?", emprise_route: "Is the land inside a planned road's right-of-way?",
    surface_declaree_m2: "Announced area (m²)", surface_titre_m2: "Area written on the title (m²)",
    inconnu: "I don't know / not given", oui: "Yes", non: "No", vide: "Not given by the seller",
  },
};

export const VALEURS = {
  fr: {
    titre_foncier: "Titre foncier", permis_occuper: "Permis d'occuper", lettre_attribution: "Lettre d'attribution", cuh: "CUH (certificat d'urbanisme et d'habitation)", crh: "CRH (certificat de résidence et d'habitation)", concession_urbaine: "Concession urbaine", concession_rurale: "Concession rurale", notification: "Notification de mairie", attestation_vente: "Attestation de vente", convention_vente: "Convention de vente", acte_coutumier: "Acte coutumier", autre: "Autre",
    domaines: "Domaines", notaire: "Notaire", gouverneur: "Gouverneur", maire: "Maire", prefet: "Préfet", sous_prefet: "Sous-préfet", chef_village: "Chef de village", chef_quartier: "Chef de quartier", famille_coutumiere: "Famille coutumière",
    mobile_money: "Mobile money (Orange Money, Moov…)", numero_personnel: "Sur un numéro personnel", especes: "En espèces", caisse_officielle: "Caisse officielle (reçu)", compte_notaire: "Compte du notaire", virement_bancaire: "Virement bancaire", cheque: "Chèque",
    aucun: "Aucun", marigot: "Marigot", fleuve: "Fleuve", cours_eau_flottable: "Cours d'eau flottable",
  },
  en: {
    titre_foncier: "Land title", permis_occuper: "Occupancy permit", lettre_attribution: "Allocation letter", cuh: "CUH (planning and housing certificate)", crh: "CRH (residence and housing certificate)", concession_urbaine: "Urban concession", concession_rurale: "Rural concession", notification: "Town-hall notification", attestation_vente: "Sale certificate", convention_vente: "Sale agreement", acte_coutumier: "Customary deed", autre: "Other",
    domaines: "Land Registry", notaire: "Notary", gouverneur: "Governor", maire: "Mayor", prefet: "Prefect", sous_prefet: "Sub-prefect", chef_village: "Village chief", chef_quartier: "Neighbourhood chief", famille_coutumiere: "Customary family",
    mobile_money: "Mobile money (Orange Money, Moov…)", numero_personnel: "To a personal number", especes: "Cash", caisse_officielle: "Official cashier (receipt)", compte_notaire: "Notary's account", virement_bancaire: "Bank transfer", cheque: "Cheque",
    aucun: "None", marigot: "Stream (marigot)", fleuve: "River", cours_eau_flottable: "Navigable watercourse",
  },
};

export const GROUPES = {
  "g-papier": ["type_document", "date_document", "signataire", "original_vu", "requisition_faite", "lot_issu_titre_mere", "plan_morcellement_approuve", "charges_signalees", "numeros_lots_incoherents"],
  "g-vendeur": ["vendeur_est_titulaire", "mandat_notarie", "titulaire_decede", "jugement_heredite", "titre_mute_heritiers", "vendeur_presse", "se_reclame_organisme_public", "voisins_autre_proprietaire"],
  "g-argent": ["paiement_mode", "avance_avant_verification"],
  "g-terrain": ["commune", "cours_eau_type", "distance_cours_eau_m", "zone_inondee", "ligne_haute_tension", "reserve_equipement_public", "emprise_route", "surface_declaree_m2", "surface_titre_m2"],
};

export const EXEMPLES = {
  "ex-moussa": { type_document: "permis_occuper", date_document: "2022", signataire: "maire", commune: "Kati", original_vu: false, paiement_mode: "mobile_money", avance_avant_verification: true, vendeur_presse: true },
  "ex-tf": { type_document: "titre_foncier", date_document: "2015", signataire: "domaines", commune: "Bamako Commune VI", original_vu: true, vendeur_est_titulaire: true, requisition_faite: true, paiement_mode: "compte_notaire", avance_avant_verification: false, cours_eau_type: "aucun", charges_signalees: false, voisins_autre_proprietaire: false },
  "ex-marigot": { type_document: "titre_foncier", date_document: "2018", signataire: "domaines", commune: "Kati", original_vu: true, vendeur_est_titulaire: true, cours_eau_type: "marigot", distance_cours_eau_m: 8, zone_inondee: true },
};

export const TOUS_LES_CHAMPS = Object.values(GROUPES).flat();

// Une ligne d'aide sous chaque champ : où trouver l'information, pourquoi elle compte.
export const AIDES = {
  fr: {
    type_document: "Le nom écrit en haut du papier.",
    date_document: "La date de signature ou de délivrance. L'année suffit.",
    signataire: "Regardez le tampon et la signature en bas du papier.",
    original_vu: "Une photocopie ou une photo ne suffit pas : demandez l'original.",
    requisition_faite: "La réquisition demande l'état du titre au Bureau des Domaines (environ 5 000 FCFA).",
    lot_issu_titre_mere: "Souvent écrit « morcellement du TF n° … ».",
    plan_morcellement_approuve: "Le plan doit porter le visa des Domaines et du Cadastre.",
    charges_signalees: "Elles figurent sur l'état délivré par les Domaines.",
    numeros_lots_incoherents: "Comparez avec les papiers des voisins ou le plan de lotissement.",
    vendeur_est_titulaire: "Comparez le nom avec sa pièce d'identité.",
    mandat_notarie: "Utile seulement si le vendeur n'est pas le titulaire.",
    titulaire_decede: "Si oui, il faut un jugement d'hérédité.",
    jugement_heredite: "Délivré par le tribunal : demandez-en une copie.",
    titre_mute_heritiers: "Sans mutation, les héritiers ne peuvent pas vendre seuls.",
    vendeur_presse: "La pression est une technique courante d'arnaque.",
    se_reclame_organisme_public: "Un vrai organisme ne vend pas en dehors de ses bureaux.",
    voisins_autre_proprietaire: "Demandez aux voisins et au chef de quartier.",
    paiement_mode: "Payer sur le compte d'un notaire protège l'acheteur.",
    avance_avant_verification: "Acompte, « frais de dossier »… avant toute vérification.",
    commune: "Où se trouve le terrain.",
    cours_eau_type: "Marigot, fleuve… même à sec une partie de l'année.",
    distance_cours_eau_m: "Mesurée par un géomètre. Sous 10 m (marigot) ou 25 m (fleuve), on ne construit pas.",
    zone_inondee: "Demandez aux voisins ce qui se passe en août.",
    ligne_haute_tension: "Regardez au-dessus du terrain et autour.",
    reserve_equipement_public: "Le plan d'urbanisme de la mairie le dit.",
    emprise_route: "Le plan d'urbanisme de la mairie le dit.",
    surface_declaree_m2: "La surface que le vendeur annonce.",
    surface_titre_m2: "Le chiffre écrit sur le titre. Un grand écart demande un bornage.",
  },
  en: {
    type_document: "The name written at the top of the paper.",
    date_document: "The signing or issue date. The year is enough.",
    signataire: "Look at the stamp and signature at the bottom of the paper.",
    original_vu: "A photocopy or photo is not enough: ask for the original.",
    requisition_faite: "The request asks the Land Registry for the title's status (about 5,000 FCFA).",
    lot_issu_titre_mere: "Often written \"subdivision of TF no. …\".",
    plan_morcellement_approuve: "The plan must carry the Land Registry's approval.",
    charges_signalees: "They appear on the status issued by the Land Registry.",
    numeros_lots_incoherents: "Compare with the neighbours' papers or the subdivision plan.",
    vendeur_est_titulaire: "Compare the name with their ID card.",
    mandat_notarie: "Only useful if the seller is not the holder.",
    titulaire_decede: "If yes, an inheritance judgment is needed.",
    jugement_heredite: "Issued by the court: ask for a copy.",
    titre_mute_heritiers: "Without a transfer, the heirs cannot sell alone.",
    vendeur_presse: "Pressure is a common scam technique.",
    se_reclame_organisme_public: "A real public body does not sell outside its offices.",
    voisins_autre_proprietaire: "Ask the neighbours and the neighbourhood chief.",
    paiement_mode: "Paying into a notary's account protects the buyer.",
    avance_avant_verification: "Deposit, \"file fees\"… before any check.",
    commune: "Where the plot is.",
    cours_eau_type: "Stream, river… even if dry part of the year.",
    distance_cours_eau_m: "Measured by a surveyor. Under 10 m (stream) or 25 m (river), you cannot build.",
    zone_inondee: "Ask the neighbours what happens in August.",
    ligne_haute_tension: "Look above the plot and around it.",
    reserve_equipement_public: "The town hall's planning map says so.",
    emprise_route: "The town hall's planning map says so.",
    surface_declaree_m2: "The area the seller announces.",
    surface_titre_m2: "The figure written on the title. A big gap calls for a boundary survey.",
  },
};

// Les faits qui comptent le plus : laissés vides, ils restent un point à demander avant de payer.
export const CHAMPS_CLES = ["type_document", "date_document", "signataire", "original_vu", "vendeur_est_titulaire", "paiement_mode", "commune", "cours_eau_type", "distance_cours_eau_m", "surface_declaree_m2", "surface_titre_m2"];
