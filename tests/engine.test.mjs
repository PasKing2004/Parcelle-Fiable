import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkDocument, normalizeDate, normalizeInput, evaluateCondition, maxSeverity, severityRank,
  requisitionTemplate, CUTOFF_DATE,
} from "../engine/parcelle-engine.mjs";

const ids = (r) => r.findings.map((f) => f.rule);
const has = (r, id) => ids(r).includes(id);

// A "clean" land-title case: every check answered and nothing wrong.
const CLEAN_TF = {
  type_document: "titre_foncier", original_vu: true, vendeur_est_titulaire: true,
  requisition_faite: true, paiement_mode: "compte_notaire", cours_eau_type: "aucun",
};

// ---------- Demo case (video "money shot") ----------
test("DEMO: permis d'occuper daté de 2022 → ROUGE citant art. 56/255", () => {
  const r = checkDocument({ type_document: "permis_occuper", date_document: "2022-03-14", signataire: "maire" });
  assert.equal(r.verdict, "ROUGE");
  const f = r.findings.find((x) => x.rule === "PS-02");
  assert.ok(f, "PS-02 must fire");
  assert.match(f.article, /art\. 56/);
  assert.match(f.article, /255/);
  assert.equal(f.source, "https://faolex.fao.org/docs/pdf/mli206289.pdf");
  assert.equal(r.findings[0].severity, "ROUGE");
  assert.equal(r.decided_by, "code");
});

test("DEMO: Moussa — permis 2022, mobile money, avance → ROUGE avec 3 règles rouges", () => {
  const r = checkDocument({ type_document: "permis_occuper", date_document: "2022", paiement_mode: "mobile_money", avance_avant_verification: true });
  assert.equal(r.verdict, "ROUGE");
  for (const id of ["PS-02", "PS-12", "PS-13"]) assert.ok(has(r, id), id);
});

// ---------- Law basics ----------
test("PS-01: titre foncier complet et vérifié → VERT", () => {
  const r = checkDocument(CLEAN_TF);
  assert.equal(r.verdict, "VERT");
  assert.deepEqual(ids(r), ["PS-01"]);
});

test("PS-01 cite l'art. 56 et son texte exact", () => {
  const f = checkDocument(CLEAN_TF).findings[0];
  assert.match(f.article, /art\. 56/);
  assert.match(f.quote, /cédés sous forme de Titre foncier/);
});

test("PS-02: lettre d'attribution 2021 → ROUGE", () => {
  assert.equal(checkDocument({ type_document: "lettre_attribution", date_document: "15/06/2021" }).verdict, "ROUGE");
});

test("PS-02: CUH daté le jour de l'ordonnance (24/12/2020) → ROUGE", () => {
  const r = checkDocument({ type_document: "cuh", date_document: "24/12/2020" });
  assert.ok(has(r, "PS-02"));
});

test("PS-03: permis d'occuper 2015 → ORANGE (valable jusqu'à transformation, art. 255/258/259)", () => {
  const r = checkDocument({ type_document: "permis_occuper", date_document: "2015-05-01" });
  assert.equal(r.verdict, "ORANGE");
  assert.ok(has(r, "PS-03"));
  assert.ok(!has(r, "PS-02"));
  assert.match(r.findings.find((f) => f.rule === "PS-03").article, /255.*258.*259/);
});

test("PS-03: la veille de l'ordonnance (23/12/2020) reste avant la réforme", () => {
  const r = checkDocument({ type_document: "crh", date_document: "2020-12-23" });
  assert.ok(has(r, "PS-03"));
  assert.ok(!has(r, "PS-02"));
});

test("PS-04: papier provisoire sans date → ORANGE « je ne sais pas »", () => {
  const r = checkDocument({ type_document: "permis_occuper" });
  assert.ok(has(r, "PS-04"));
  assert.equal(r.verdict, "ORANGE");
});

test("PS-04: date illisible → avertissement + PS-04", () => {
  const r = checkDocument({ type_document: "permis_occuper", date_document: "l'an dernier" });
  assert.ok(has(r, "PS-04"));
  assert.ok(r.warnings.some((w) => /illisible/.test(w)));
});

test("PS-05: notification seule → ROUGE avec citation DNDC", () => {
  const r = checkDocument({ type_document: "notification" });
  assert.equal(r.verdict, "ROUGE");
  const f = r.findings.find((x) => x.rule === "PS-05");
  assert.match(f.quote, /ne saurait tenir lieu de titre de propriété/);
  assert.match(f.source, /dndc\.gouv\.ml/);
});

test("PS-06: réquisition non faite → ORANGE et étape réquisition (5 000 FCFA, 2 jours)", () => {
  const r = checkDocument({ ...CLEAN_TF, requisition_faite: false });
  assert.equal(r.verdict, "ORANGE");
  assert.ok(has(r, "PS-06"));
  const step = r.checklist.find((c) => c.id === "C_REQUISITION");
  assert.match(step.text, /5 000 FCFA/);
  assert.match(step.text, /2 jours/);
});

test("PS-06: réquisition inconnue compte comme non faite", () => {
  const { requisition_faite, ...rest } = CLEAN_TF;
  assert.ok(has(checkDocument(rest), "PS-06"));
});

// ---------- Scam patterns ----------
test("PS-07: document « autre » → ORANGE (risque de double attribution)", () => {
  const r = checkDocument({ type_document: "autre" });
  assert.ok(has(r, "PS-07"));
});

test("PS-07 ne se déclenche pas pour un titre foncier", () => {
  assert.ok(!has(checkDocument(CLEAN_TF), "PS-07"));
});

test("PS-08: acte coutumier → ROUGE art. 246", () => {
  const r = checkDocument({ type_document: "acte_coutumier", signataire: "chef_village" });
  assert.equal(r.verdict, "ROUGE");
  assert.match(r.findings.find((f) => f.rule === "PS-08").article, /246/);
});

test("PS-08: attestation de vente → ROUGE", () => {
  assert.ok(has(checkDocument({ type_document: "attestation_vente" }), "PS-08"));
});

test("PS-08: convention de vente signée par un chef de quartier → ROUGE", () => {
  assert.ok(has(checkDocument({ type_document: "convention_vente", signataire: "chef_quartier" }), "PS-08"));
});

test("PS-08: convention de vente signée chez le notaire ne déclenche pas PS-08", () => {
  assert.ok(!has(checkDocument({ type_document: "convention_vente", signataire: "notaire" }), "PS-08"));
});

test("PS-09: photocopie seule → ROUGE", () => {
  const r = checkDocument({ ...CLEAN_TF, original_vu: false });
  assert.equal(r.verdict, "ROUGE");
  assert.ok(has(r, "PS-09"));
});

test("PS-10: vendeur ≠ titulaire sans mandat ni jugement → ROUGE (stellionat art. 245)", () => {
  const r = checkDocument({ ...CLEAN_TF, vendeur_est_titulaire: false });
  assert.equal(r.verdict, "ROUGE");
  assert.match(r.findings.find((f) => f.rule === "PS-10").article, /245/);
});

test("PS-10: vendeur ≠ titulaire mais mandat notarié → pas de PS-10", () => {
  assert.ok(!has(checkDocument({ ...CLEAN_TF, vendeur_est_titulaire: false, mandat_notarie: true }), "PS-10"));
});

test("PS-10: vendeur ≠ titulaire avec jugement d'hérédité → pas de PS-10", () => {
  assert.ok(!has(checkDocument({ ...CLEAN_TF, vendeur_est_titulaire: false, jugement_heredite: true }), "PS-10"));
});

test("PS-11: titulaire décédé, titre non muté → ORANGE", () => {
  const r = checkDocument({ ...CLEAN_TF, titulaire_decede: true });
  assert.ok(has(r, "PS-11"));
  assert.equal(r.verdict, "ORANGE");
});

test("PS-11: titre muté au nom des héritiers → pas de PS-11", () => {
  assert.ok(!has(checkDocument({ ...CLEAN_TF, titulaire_decede: true, titre_mute_heritiers: true }), "PS-11"));
});

test("PS-12: paiement Orange Money → ROUGE (citation ACI-SA)", () => {
  const r = checkDocument({ ...CLEAN_TF, paiement_mode: "mobile_money" });
  assert.equal(r.verdict, "ROUGE");
  assert.match(r.findings.find((f) => f.rule === "PS-12").quote, /Orange Money/);
});

test("PS-12: paiement sur numéro personnel → ROUGE", () => {
  assert.ok(has(checkDocument({ ...CLEAN_TF, paiement_mode: "numero_personnel" }), "PS-12"));
});

test("PS-12: paiement sur le compte du notaire → pas de PS-12", () => {
  assert.ok(!has(checkDocument(CLEAN_TF), "PS-12"));
});

test("PS-13: avance avant vérification → ROUGE", () => {
  assert.equal(checkDocument({ ...CLEAN_TF, avance_avant_verification: true }).verdict, "ROUGE");
});

test("PS-14: 8 m d'un marigot → ROUGE (art. 27)", () => {
  const r = checkDocument({ ...CLEAN_TF, cours_eau_type: "marigot", distance_cours_eau_m: 8 });
  assert.equal(r.verdict, "ROUGE");
  assert.match(r.findings.find((f) => f.rule === "PS-14").article, /art\. 27/);
});

test("PS-14: 10 m exactement d'un marigot → pas de PS-14", () => {
  assert.ok(!has(checkDocument({ ...CLEAN_TF, cours_eau_type: "marigot", distance_cours_eau_m: 10 }), "PS-14"));
});

test("PS-15: 20 m du fleuve → ROUGE", () => {
  assert.ok(has(checkDocument({ ...CLEAN_TF, cours_eau_type: "fleuve", distance_cours_eau_m: "20" }), "PS-15"));
});

test("PS-15: 40 m du fleuve → pas de PS-15", () => {
  const r = checkDocument({ ...CLEAN_TF, cours_eau_type: "fleuve", distance_cours_eau_m: 40 });
  assert.ok(!has(r, "PS-15"));
  assert.equal(r.verdict, "VERT");
});

test("PS-16: marigot proche, distance inconnue → ORANGE", () => {
  const r = checkDocument({ ...CLEAN_TF, cours_eau_type: "marigot" });
  assert.ok(has(r, "PS-16"));
  assert.equal(r.verdict, "ORANGE");
});

test("PS-17: lot de titre mère sans plan approuvé → ORANGE", () => {
  assert.ok(has(checkDocument({ ...CLEAN_TF, lot_issu_titre_mere: true }), "PS-17"));
});

test("PS-17: plan de morcellement approuvé → pas de PS-17", () => {
  assert.ok(!has(checkDocument({ ...CLEAN_TF, lot_issu_titre_mere: true, plan_morcellement_approuve: true }), "PS-17"));
});

test("PS-18: surface 400 m² annoncée pour 300 m² au titre → ORANGE", () => {
  const r = checkDocument({ ...CLEAN_TF, surface_declaree_m2: 400, surface_titre_m2: 300 });
  assert.ok(has(r, "PS-18"));
  assert.equal(r.facts.ecart_surface_pct, 33.3);
});

test("PS-18: écart de 2 % toléré", () => {
  assert.ok(!has(checkDocument({ ...CLEAN_TF, surface_declaree_m2: 306, surface_titre_m2: 300 }), "PS-18"));
});

test("PS-19: attestation signée par un préfet en 2023 → ROUGE", () => {
  const r = checkDocument({ type_document: "autre", signataire: "prefet", date_document: "2023-01-10" });
  assert.ok(has(r, "PS-19"));
  assert.equal(r.verdict, "ROUGE");
});

test("PS-19: signature de maire en 2018 → pas de PS-19", () => {
  assert.ok(!has(checkDocument({ type_document: "autre", signataire: "maire", date_document: "2018" }), "PS-19"));
});

test("PS-20: ligne haute tension → ROUGE", () => {
  assert.ok(has(checkDocument({ ...CLEAN_TF, ligne_haute_tension: true }), "PS-20"));
});

test("PS-21: emprise de route → ROUGE ; réserve d'école → ROUGE", () => {
  assert.equal(checkDocument({ ...CLEAN_TF, emprise_route: true }).verdict, "ROUGE");
  assert.equal(checkDocument({ ...CLEAN_TF, reserve_equipement_public: "oui" }).verdict, "ROUGE");
});

test("PS-22: zone inondée → ORANGE", () => {
  assert.equal(checkDocument({ ...CLEAN_TF, zone_inondee: true }).verdict, "ORANGE");
});

test("PS-23: voisins citent un autre propriétaire → ROUGE", () => {
  assert.equal(checkDocument({ ...CLEAN_TF, voisins_autre_proprietaire: true }).verdict, "ROUGE");
});

test("PS-24: numéros de lot incohérents → ORANGE", () => {
  assert.ok(has(checkDocument({ ...CLEAN_TF, numeros_lots_incoherents: true }), "PS-24"));
});

test("PS-25: vendeur pressé → ORANGE", () => {
  assert.equal(checkDocument({ ...CLEAN_TF, vendeur_presse: true }).verdict, "ORANGE");
});

test("PS-26: se réclame de l'ACI-SA, paiement en espèces → ORANGE", () => {
  assert.ok(has(checkDocument({ ...CLEAN_TF, se_reclame_organisme_public: true, paiement_mode: "especes" }), "PS-26"));
});

test("PS-26: se réclame de l'ACI-SA mais paie à la caisse officielle → pas de PS-26", () => {
  assert.ok(!has(checkDocument({ ...CLEAN_TF, se_reclame_organisme_public: true, paiement_mode: "caisse_officielle" }), "PS-26"));
});

test("PS-27: hypothèque signalée → ORANGE + étape état des charges", () => {
  const r = checkDocument({ ...CLEAN_TF, charges_signalees: true });
  assert.ok(has(r, "PS-27"));
  assert.ok(r.checklist.some((c) => c.id === "C_ETAT_CHARGES"));
});

test("PS-28: titre foncier mais original non précisé → ORANGE (pas de vert sans savoir)", () => {
  const r = checkDocument({ type_document: "titre_foncier", requisition_faite: true, vendeur_est_titulaire: true });
  assert.ok(has(r, "PS-28"));
  assert.equal(r.verdict, "ORANGE");
});

// ---------- Verdict logic ----------
test("Entrée vide → ORANGE (jamais VERT par défaut)", () => {
  const r = checkDocument({});
  assert.equal(r.verdict, "ORANGE");
  assert.ok(has(r, "PS-07"));
});

test("Entrée null ou non-objet → pas d'exception, ORANGE", () => {
  assert.equal(checkDocument(null).verdict, "ORANGE");
  assert.equal(checkDocument("permis").verdict, "ORANGE");
});

test("Les constats sont triés du plus grave au moins grave", () => {
  const r = checkDocument({ type_document: "permis_occuper", date_document: "2022", zone_inondee: true });
  const ranks = r.findings.map((f) => severityRank(f.severity));
  assert.deepEqual(ranks, [...ranks].sort((a, b) => b - a));
});

test("Chaque constat porte règle, article, source https et explication", () => {
  const r = checkDocument({ type_document: "notification", paiement_mode: "mobile_money", original_vu: false });
  for (const f of r.findings) {
    assert.ok(f.rule && f.article && f.explanation, f.rule);
    assert.match(f.source, /^https:\/\//, f.rule);
  }
});

test("La liste « à faire » contient toujours les 4 étapes de base", () => {
  const r = checkDocument(CLEAN_TF);
  for (const id of ["C_REQUISITION", "C_NE_RIEN_PAYER", "C_NOTAIRE", "C_GEOMETRE"]) {
    assert.ok(r.checklist.some((c) => c.id === id), id);
  }
});

test("La liste « à faire » n'a pas de doublons", () => {
  const r = checkDocument({ type_document: "permis_occuper", date_document: "2022", requisition_faite: false });
  const list = r.checklist.map((c) => c.id);
  assert.equal(new Set(list).size, list.length);
});

test("Résultat en anglais avec lang=en", () => {
  const r = checkDocument({ type_document: "permis_occuper", date_document: "2022" }, { lang: "en" });
  assert.match(r.findings[0].title, /reform/i);
  assert.match(r.disclaimer, /not legal advice/);
});

test("L'avertissement « pas un avis juridique » est toujours présent", () => {
  assert.match(checkDocument(CLEAN_TF).disclaimer, /pas un avis juridique/);
});

test("Déterministe : même entrée, même sortie", () => {
  const input = { type_document: "permis_occuper", date_document: "2022", paiement_mode: "mobile_money" };
  assert.deepEqual(checkDocument(input), checkDocument(input));
});

test("Le moteur ne modifie pas l'objet d'entrée", () => {
  const input = Object.freeze({ type_document: "permis_occuper", date_document: "2022" });
  assert.doesNotThrow(() => checkDocument(input));
});

// ---------- Privacy ----------
test("Un numéro de titre dans l'entrée est ignoré et signalé, jamais renvoyé", () => {
  const r = checkDocument({ ...CLEAN_TF, numero_titre: "TF 12345" });
  assert.ok(r.warnings.some((w) => /numero_titre/.test(w)));
  assert.ok(!JSON.stringify(r).includes("12345"));
});

test("Nom du vendeur et téléphone ignorés", () => {
  const r = checkDocument({ ...CLEAN_TF, nom_vendeur: "Ali Traoré", telephone: "+22370000000" });
  assert.ok(!JSON.stringify(r).includes("Traoré"));
  assert.ok(!JSON.stringify(r).includes("70000000"));
});

// ---------- Normalisation ----------
test("normalizeDate: formats acceptés", () => {
  assert.equal(normalizeDate("2022-03-14"), "2022-03-14");
  assert.equal(normalizeDate("14/03/2022"), "2022-03-14");
  assert.equal(normalizeDate("14-03-2022"), "2022-03-14");
  assert.equal(normalizeDate("2022"), "2022-01-01");
  assert.equal(normalizeDate(2019), "2019-01-01");
});

test("normalizeDate: dates impossibles refusées", () => {
  assert.equal(normalizeDate("31/02/2022"), null);
  assert.equal(normalizeDate("2022-13-01"), null);
  assert.equal(normalizeDate("hier"), null);
  assert.equal(normalizeDate(""), null);
});

test("Alias de types : « TF », « permis d'occuper »", () => {
  assert.equal(normalizeInput({ type_document: "TF" }).facts.type_document, "titre_foncier");
  assert.equal(normalizeInput({ type_document: "Permis d'occuper" }).facts.type_document, "permis_occuper");
});

test("Type inconnu → « inconnu » avec avertissement", () => {
  const { facts, warnings } = normalizeInput({ type_document: "papier magique" });
  assert.equal(facts.type_document, "inconnu");
  assert.equal(warnings.length, 1);
});

test("Booléens en texte : oui/non", () => {
  const { facts } = normalizeInput({ original_vu: "non", requisition_faite: "Oui", zone_inondee: "peut-être" });
  assert.equal(facts.original_vu, false);
  assert.equal(facts.requisition_faite, true);
  assert.equal(facts.zone_inondee, null);
});

test("evaluateCondition: opérateur inconnu → erreur", () => {
  assert.throws(() => evaluateCondition({ field: "x", foo: 1 }, { x: 1 }));
});

test("evaluateCondition: comparaison avec valeur manquante → faux", () => {
  assert.equal(evaluateCondition({ field: "distance_cours_eau_m", lt: 10 }, { distance_cours_eau_m: null }), false);
});

test("maxSeverity / severityRank", () => {
  assert.equal(maxSeverity("VERT", "ROUGE"), "ROUGE");
  assert.equal(maxSeverity("ORANGE", "VERT"), "ORANGE");
  assert.equal(severityRank("rouge"), 2);
});

test("Date pivot = date de l'ordonnance 2020-014", () => {
  assert.equal(CUTOFF_DATE, "2020-12-24");
});

test("Modèle de réquisition : numéro TF laissé en blanc, art. 190", () => {
  const t = requisitionTemplate({ commune: "Kalaban-Coro" });
  assert.match(t, /Titre foncier n° ……………… \(à remplir à la main\)/);
  assert.match(t, /art\. 190/);
  assert.match(t, /Kalaban-Coro/);
  assert.doesNotMatch(t, /Titre foncier n° \d/);
});
