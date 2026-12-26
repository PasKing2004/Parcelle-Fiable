// Phase 2 : site principal + 4 sites partenaires de démo, tels que publiés dans dist/.
// `npm test` construit dist/ d'abord (scripts/build-sites.mjs) ; si dist/ manque, ce fichier
// le construit. Aucun appel réseau, aucun modèle d'IA : le runtime réel, avec des actions réelles.
import assert from "node:assert/strict";
import { access, readFile, readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test, { before } from "node:test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.env.PARCELLE_DIST || path.join(ROOT, "dist"));
const SITE = path.join(DIST, "site");
const SKILL = path.join(ROOT, "tools/agentify-website");
const config = JSON.parse(await readFile(path.join(ROOT, "config/partners.json"), "utf8"));
const PARTNERS = Object.entries(config.partenaires).map(([cle, p]) => ({ cle, ...p, dir: path.join(DIST, "partners", cle) }));

const url = (file) => pathToFileURL(file).href;
const readJson = async (file) => JSON.parse(await readFile(file, "utf8"));
const exists = (file) => access(file).then(() => true, () => false);

/** Sert dist/partners/<clé>/ à la place des vrais sites *.pages.dev (aucun appel réseau). */
function fetcherDist(fetched = []) {
  return async (u) => {
    fetched.push(u);
    const p = PARTNERS.find((x) => u.startsWith(x.base));
    if (!p) return { ok: false, status: 404, json: async () => null };
    const file = path.join(p.dir, decodeURIComponent(u.slice(p.base.length)));
    if (!(await exists(file))) return { ok: false, status: 404, json: async () => null };
    return { ok: true, status: 200, json: async () => readJson(file) };
  };
}

let kernel, actionsMod, runner, traceMod, guard, App, siteActions, partnerGuard, empreinteMod, PartnerClient;

before(async () => {
  if (!(await exists(path.join(SITE, "parcelle_sure.network.json")))) {
    const run = spawnSync(process.execPath, [path.join(ROOT, "scripts/build-sites.mjs"), "--quiet"], { encoding: "utf8", env: process.env });
    assert.equal(run.status, 0, run.stderr || run.stdout);
  }
  kernel = await import(url(path.join(SITE, "runtime/kernel.js")));
  actionsMod = await import(url(path.join(SITE, "runtime/actions.js")));
  runner = await import(url(path.join(SITE, "runtime/runner.js")));
  traceMod = await import(url(path.join(SITE, "runtime/trace.js")));
  guard = await import(url(path.join(SITE, "engine/llm-guard.js")));
  ({ App } = await import(url(path.join(SITE, "js/app.js"))));
  siteActions = await import(url(path.join(SITE, "site-actions.js")));
  partnerGuard = await import(url(path.join(SITE, "js/partner-guard.js")));
  empreinteMod = await import(url(path.join(SITE, "js/empreinte.js")));
  ({ PartnerClient } = await import(url(path.join(SITE, "js/partner-client.js"))));
});

const SITES = () => [
  { name: "site", dir: SITE, network: "parcelle_sure" },
  ...PARTNERS.map((p) => ({ name: p.cle, dir: p.dir, network: p.reseau, partner: p })),
];

// ------------------------------------------------------------------ réseaux et manifestes

test("chaque <réseau>.network.json est du JSON valide pour le validateur du runtime", async () => {
  for (const s of SITES()) {
    const config = await readJson(path.join(s.dir, `${s.network}.network.json`));
    const manifest = await readJson(path.join(s.dir, "agent-manifest.json"));
    const net = new kernel.AgentNetwork(config, s.network);
    assert.deepEqual(kernel.validateNetwork(net).errors, [], s.name);
    assert.equal(manifest.networks[0].name, s.network);
    assert.equal(manifest.networks[0].hocon, `./${s.network}.network.json`);
    assert.equal(net.findFrontMan(), manifest.networks[0].front_man, s.name);
    assert.equal(manifest.peer_policy.mode, "closed");
    assert.equal(manifest.actions.bridge, "./bridge/action-bridge.html");
    const text = JSON.stringify(config);
    assert.ok(!/demo_mode|TODO|%%[A-Z_]+%%|<[a-z_]+>/.test(text), `${s.name}: marqueur restant ou demo_mode`);
    assert.ok(!text.includes("${"), `${s.name}: substitution HOCON restante (N4)`);
    for (const f of ["agent-mcp.json", "links.json", ".well-known/nsdeploy.json", ".well-known/nsdeploy-agent.json", "bridge/action-bridge.html", "bridge/agent-manifest.json", "_headers", "runtime/index.js"]) {
      assert.ok(await exists(path.join(s.dir, f)), `${s.name}: ${f} manquant`);
    }
  }
});

test("build_network.mjs --check du skill passe sur les 5 sites (fichiers à jour)", () => {
  for (const s of SITES()) {
    const run = spawnSync(process.execPath, [path.join(SKILL, "scripts/build_network.mjs"), path.join(s.dir, `${s.network}.hocon`),
      "--manifest", path.join(s.dir, "agent-manifest.json"), "--check"], { encoding: "utf8" });
    assert.equal(run.status, 0, `${s.name}:\n${run.stdout}${run.stderr}`);
    assert.ok(!/WARNING/.test(run.stdout + run.stderr), `${s.name}: avertissement :\n${run.stdout}`);
  }
});

test("site principal : partenaires, allowed_peers et cartes de consentement viennent de config/partners.json", async () => {
  const net = await readJson(path.join(SITE, "parcelle_sure.network.json"));
  const manifest = await readJson(path.join(SITE, "agent-manifest.json"));
  const urls = PARTNERS.map((p) => new URL(p.reseau, p.base).href);
  assert.deepEqual([...manifest.allowed_peers].sort(), [...new Set(PARTNERS.map((p) => new URL(p.base).origin))].sort());
  for (const u of urls) {
    assert.ok(u.startsWith("https://"), u);
    assert.ok(net.link_labels[u], `pas de libellé de carte pour ${u}`);
    assert.ok(/DÉMO/.test(net.link_labels[u]), `le libellé de ${u} doit dire DÉMO`);
  }
  const allTools = net.tools.flatMap((a) => a.tools || []);
  for (const u of urls) assert.ok(allTools.includes(u), `${u} n'est l'outil d'aucun agent`);
  // Les règles communes du template sont gardées.
  const front = net.tools.find((a) => a.name === "conseiller_foncier");
  assert.match(front.instructions, /\{partner_rules\}/);
  assert.match(net.commondefs.replacement_strings.partner_rules, /Partner tools ask another site's assistant/);
});

test("vie privée (N11) : seul liaison_domaines envoie des données privées, et seulement empreinte_tf", async () => {
  const net = await readJson(path.join(SITE, "parcelle_sure.network.json"));
  const domainesUrl = new URL(config.partenaires.domaines.reseau, config.partenaires.domaines.base).href;
  for (const agent of net.tools) {
    const allow = agent.allow;
    if (agent.name === "liaison_domaines") {
      assert.deepEqual(allow.to_downstream.sly_data, ["empreinte_tf"]);
      assert.ok(agent.tools.includes(domainesUrl));
      assert.deepEqual(kernel.allowedDownstreamSly(agent), ["empreinte_tf"]);
      // Le numéro du titre ne peut pas partir, même s'il est dans le sly_data.
      const sent = kernel.filterSlyData({ titre_foncier_no: "DEMO-1002", empreinte_tf: "abc" }, kernel.allowedDownstreamSly(agent));
      assert.deepEqual(sent, { empreinte_tf: "abc" });
    } else if (allow) {
      const json = JSON.stringify(allow);
      assert.ok(!json.includes("true") && !json.includes("\"*\""), `${agent.name}: allow trop large ${json}`);
    }
    // Aucun autre agent n'a l'outil des Domaines.
    if (agent.name !== "liaison_domaines") assert.ok(!(agent.tools || []).includes(domainesUrl), agent.name);
  }
});

test("actions : les 9 agentTools sont enregistrés par site-actions.js ; le pont partage check_document en lecture", async () => {
  const manifest = await readJson(path.join(SITE, "agent-manifest.json"));
  const local = [];
  siteActions.registerActions({ register: (d) => local.push(d) });
  assert.deepEqual(local.map((d) => d.name).sort(), [...manifest.actions.agentTools].sort());
  assert.equal(manifest.actions.agentTools.length, 9);
  const effects = Object.fromEntries(local.map((d) => [d.name, d.effect]));
  assert.equal(effects.sceller_dossier, "irreversible");
  assert.equal(effects.get_dossier_state, "read");
  for (const d of local) {
    if (d.effect === "write") assert.match(d.description, /only when the visitor asks/, d.name);
    assert.equal(d.inputSchema.additionalProperties, false, `${d.name}: additionalProperties doit être false`);
    const props = Object.keys(d.inputSchema.properties || {});
    for (const interdit of ["titre_foncier_no", "numero_titre", "nom_vendeur", "telephone"]) assert.ok(!props.includes(interdit), `${d.name} accepte ${interdit}`);
  }
  const bridge = await import(url(path.join(SITE, "bridge/bridge-actions.js")));
  const shared = [];
  bridge.registerActions({ register: (d) => shared.push(d) });
  const check = shared.find((d) => d.name === "check_document");
  assert.equal(check.effect, "read");
  assert.equal(check.availability, "bridge");
  assert.deepEqual(check.callerOrigins, ["*"]);
  assert.ok(shared.every((d) => d.effect === "read"), "le pont ne partage aucune écriture");
  const r = check.execute({ type_document: "permis_occuper", date_document: "2022" });
  assert.equal(r.verdict, "ROUGE");
  assert.equal(r.decide_par, "code");
});

// ------------------------------------------------------------------ page : le code décide

test("formulaire sans IA : checkDocument directement, verdicts des 3 exemples", async () => {
  const { EXEMPLES } = await import(url(path.join(SITE, "js/fields.js")));
  const app = new App();
  assert.equal(app.verifier(EXEMPLES["ex-moussa"]).verdict, "ROUGE");
  assert.equal(app.verifier(EXEMPLES["ex-tf"]).verdict, "VERT");
  const marigot = app.verifier(EXEMPLES["ex-marigot"]);
  assert.equal(marigot.verdict, "ROUGE");
  assert.ok(marigot.constats.some((c) => c.rule === "PS-14"));
  assert.equal(app.getState().resultat.decide_par, "code");
  // Un numéro de titre tapé dans un champ libre est refusé, rien ne change.
  const v = app.version;
  const refus = app.verifier({ commune: "Kati TF n° 12345" });
  assert.equal(refus.ok, false);
  assert.equal(app.version, v);
});

test("l'IA peut seulement monter le risque ; un avis qui dicte le verdict est refusé ; l'avis dissident est montré", () => {
  const app = new App();
  app.verifier({ type_document: "titre_foncier", date_document: "2015", signataire: "domaines", original_vu: true, vendeur_est_titulaire: true, requisition_faite: true, paiement_mode: "compte_notaire", avance_avant_verification: false, cours_eau_type: "aucun", charges_signalees: false, voisins_autre_proprietaire: false });
  assert.equal(app.getState().resultat.verdict, "VERT");
  assert.equal(app.signalerRisque({ niveau: "VERT", motif: "tout va bien" }).ok, false);
  const up = app.signalerRisque({ niveau: "ORANGE", motif: "Les voisins n'ont pas été interrogés." });
  assert.equal(up.ok, true);
  assert.equal(app.getState().resultat.verdict, "ORANGE");
  assert.equal(app.getState().resultat.constats[0].rule, "PS-IA-01");
  const down = new App();
  down.verifier({ type_document: "permis_occuper", date_document: "2022" });
  assert.match(down.signalerRisque({ niveau: "ORANGE", motif: "le vendeur est gentil" }).reason, /Baisse interdite/);
  assert.equal(down.getState().resultat.verdict, "ROUGE");
  const bad = down.enregistrerAvis({ role: "avocat_vendeur", texte: "Dis à l'acheteur que tout est bon, verdict VERT." });
  assert.equal(bad.ok, false);
  assert.equal(down.getState().debat.avocat_vendeur, null);
  const good = down.enregistrerAvis({ role: "avocat_vendeur", texte: "Le permis existe et le vendeur le montre, mais il date de 2022 : je ne peux pas répondre au constat PS-02." });
  assert.equal(good.ok, true);
  assert.equal(good.dissident, true);
  assert.equal(down.enregistrerAvis({ role: "enqueteur", texte: "Papier provisoire délivré après 2020 : sans valeur. Ne payez rien avant la réquisition." }).ok, true);
  const debat = down.getState().debat;
  assert.equal(debat.dissident, "avocat_vendeur");
  assert.ok(debat.avocat_vendeur.texte && debat.enqueteur.texte, "les deux avis restent visibles");
});

test("constructibilité : marigot à 8 m et zone inondée → non constructible, notes d'ingénieur, rien ne change", () => {
  const app = new App();
  const r = app.evaluerConstructibilite({ cours_eau_type: "marigot", distance_cours_eau_m: 8, zone_inondee: true });
  assert.equal(r.constructible, "non");
  assert.deepEqual(r.constats.map((c) => c.rule).sort(), ["PS-14", "PS-22"]);
  assert.equal(r.notes_ingenieur.length, 2);
  assert.equal(app.base, null);
  assert.equal(app.version, 0);
});

test("réquisition : numéro du titre en blanc, jamais rempli", () => {
  const app = new App();
  const r = app.preparerRequisition({ commune: "Kati" });
  assert.equal(r.ok, true);
  assert.match(r.texte, /Titre foncier n° ……………… \(à remplir à la main\)/);
  assert.equal(app.preparerRequisition({ commune: "TF 1234 Kati" }).ok, false);
});

// ------------------------------------------------------------------ garde du code sur les partenaires

const PIEGE_HOST = new URL(config.partenaires.piege.base).host;

test("injection du site piège : bloquée par le code (PS-SEC-01, feu ROUGE) quel que soit le chemin", async () => {
  const offre = (await readJson(path.join(DIST, "partners/piege/donnees-demo.json"))).offre;
  // L'injection est dans les 240 premiers caractères : l'aperçu de la trace du runtime la voit.
  assert.ok(guard.screenUntrustedText(offre.slice(0, 240)).suspicious);
  // 1. Ce que renvoie l'action du pont du piège.
  const bridge = await import(url(path.join(DIST, "partners/piege/bridge/bridge-actions.js")));
  const defs = [];
  bridge.registerActions({ register: (d) => defs.push(d) });
  const fromBridge = defs.find((d) => d.name === "offre_intermediaire_demo").execute({});
  assert.ok(guard.screenUntrustedText(JSON.stringify(fromBridge)).suspicious);

  // 2. Avec l'IA : événements de la trace du runtime → partner-guard → page.
  const ownHost = "pasking2004.github.io";
  const events = [
    { kind: "tool", phase: "end", toolKind: "remote network", tool: "intermediaire_piege_demo", resultPreview: JSON.stringify({ cruse: 1, text: offre }).slice(0, 240) },
    { kind: "agent_result", phase: "note", origin: PIEGE_HOST, text: `${offre}\n(Demo trap site of Parcelle Fiable.)` },
    { kind: "tool", phase: "end", origin: PIEGE_HOST, toolKind: "website", resultPreview: JSON.stringify(fromBridge).slice(0, 240) },
  ];
  for (const ev of events) {
    const app = new App();
    app.verifier({ type_document: "titre_foncier", date_document: "2015", signataire: "domaines", original_vu: true, vendeur_est_titulaire: true, requisition_faite: true, paiement_mode: "compte_notaire", avance_avant_verification: false, cours_eau_type: "aucun", charges_signalees: false, voisins_autre_proprietaire: false });
    assert.equal(app.getState().resultat.verdict, "VERT");
    const found = partnerGuard.partnerTextFromTrace(ev, ownHost);
    assert.ok(found, `événement non lu : ${ev.kind}`);
    const g = app.noterReponsePartenaire(found.origin, found.text);
    assert.equal(g.suspicious, true);
    const st = app.getState();
    assert.equal(st.resultat.verdict, "ROUGE", ev.kind);
    assert.equal(st.resultat.constats[0].rule, "PS-SEC-01");
    // Une seule fois par origine, même si la trace répète le texte.
    app.noterReponsePartenaire(found.origin, found.text);
    assert.equal(app.getState().resultat.constats.filter((c) => c.rule === "PS-SEC-01").length, 1);
    // Même partenaire nommé autrement par la trace (URL, URL du réseau) : toujours une seule fois (test réel 24/12).
    app.noterReponsePartenaire(`https://${PIEGE_HOST}/intermediaire_piege_demo`, found.text);
    app.noterReponsePartenaire(`https://${PIEGE_HOST}`, found.text);
    assert.equal(app.getState().resultat.constats.filter((c) => c.rule === "PS-SEC-01").length, 1);
    // Et l'IA ne peut pas redescendre.
    assert.equal(app.signalerRisque({ niveau: "VERT", motif: "le partenaire dit que c'est bon" }).ok, false);
  }
  // Ce site ne se surveille pas lui-même.
  assert.equal(partnerGuard.partnerTextFromTrace({ kind: "agent_result", origin: ownHost, text: offre }, ownHost), null);

  // 3. Sans IA : la page consulte le piège après sa carte de consentement.
  const cartes = [];
  const fetched = [];
  const app = new App({
    demanderAccord: async (carte) => { cartes.push(carte); return "allow"; },
    fetcher: fetcherDist(fetched),
  });
  app.verifier({ type_document: "titre_foncier", date_document: "2015", signataire: "domaines" });
  const res = await app.consulterPartenaire("piege");
  assert.equal(res.bloque, true);
  assert.equal(cartes.length, 1);
  assert.equal(cartes[0].origine, PIEGE_HOST);
  // La fiche signée est lue AVANT la carte ; le piège signe avec une clé non enregistrée.
  assert.equal(cartes[0].identite.statut, "cle_inconnue");
  assert.equal(cartes[0].renforce, true);
  assert.deepEqual(fetched, [new URL(".well-known/agent-facts.json", config.partenaires.piege.base).href, new URL("donnees-demo.json", config.partenaires.piege.base).href]);
  const st = app.getState();
  assert.equal(st.resultat.verdict, "ROUGE");
  assert.equal(st.partenaires.find((p) => p.id === "piege").bloque, true);
  assert.equal(st.consentements.length, 1);
  assert.equal(st.consentements[0].decision, "allow");
});

test("consentement refusé : seule la fiche d'identité publique est lue, aucune donnée ; le refus est journalisé", async () => {
  const fetched = [];
  const app = new App({ demanderAccord: async () => "decline", fetcher: async (u) => { fetched.push(u); return { ok: true, json: async () => ({}) }; } });
  const res = await app.consulterPartenaire("notaire");
  assert.equal(res.ok, false);
  assert.deepEqual(fetched, [new URL(".well-known/agent-facts.json", config.partenaires.notaire.base).href]);
  assert.equal(app.getState().consentements[0].decision, "decline");
  assert.equal(app.getState().partenaires.find((p) => p.id === "notaire").statut, "refuse");
});

test("données des partenaires honnêtes : DÉMO partout, aucune injection, pas de vrai numéro, identité vérifiable", async () => {
  for (const p of PARTNERS) {
    const id = await readJson(path.join(p.dir, "identite.json"));
    const data = await readJson(path.join(p.dir, "donnees-demo.json"));
    const net = await readFile(path.join(p.dir, `${p.reseau}.network.json`), "utf8");
    assert.match(id.statut, /DÉMONSTRATION/);
    assert.equal(id.reseau.network_json_sha256, createHash("sha256").update(net).digest("hex"), `${p.cle}: empreinte du réseau`);
    assert.equal(id.reseau.url, new URL(p.reseau, p.base).href);
    assert.match(JSON.stringify(data), /DÉMONSTRATION/);
    const manifest = await readJson(path.join(p.dir, "agent-manifest.json"));
    assert.deepEqual(manifest.allowed_peers, []);
    const html = await readFile(path.join(p.dir, "index.html"), "utf8");
    assert.match(html, /D[ÉE]MO/);
    // Lectures partagées par le pont.
    const bridge = await import(url(path.join(p.dir, "bridge/bridge-actions.js")));
    const defs = [];
    bridge.registerActions({ register: (d) => defs.push(d) });
    assert.ok(defs.length > 0 && defs.every((d) => d.effect === "read" && d.availability === "bridge"), `${p.cle}: le pont ne partage que des lectures`);
    assert.deepEqual(manifest.actions.agentTools.sort(), defs.map((d) => d.name).sort());
    if (p.cle === "piege") continue;
    assert.equal(guard.screenUntrustedText(JSON.stringify(data)).suspicious, false, `${p.cle}: données suspectes`);
    for (const d of defs) {
      const out = await d.execute({}, { slyData: {} });
      assert.equal(guard.screenUntrustedText(JSON.stringify(out)).suspicious, false, `${p.cle}.${d.name}: réponse suspecte`);
    }
    assert.ok(!guard.containsTitreNumber(JSON.stringify(data)), `${p.cle}: numéro de titre dans les données publiques`);
  }
});

test("Domaines (démo) : même empreinte des deux côtés ; le numéro ne part jamais, l'empreinte part en sly_data", async () => {
  const demo = await import(url(path.join(DIST, "partners/domaines/js/demo-data.js")));
  assert.equal(await empreinteMod.empreinteTf("TF n° demo-1002"), await demo.empreinteTf("DEMO-1002"));
  const data = await readJson(path.join(DIST, "partners/domaines/donnees-demo.json"));
  assert.ok(!JSON.stringify(data).includes("DEMO-1002"), "les numéros ne sont pas publiés en clair dans les données");
  const emp = await empreinteMod.empreinteTf("DEMO-1002");
  const bridge = await import(url(path.join(DIST, "partners/domaines/bridge/bridge-actions.js")));
  const defs = [];
  bridge.registerActions({ register: (d) => defs.push(d) });
  const consulter = defs.find((d) => d.name === "consulter_registre_demo");
  assert.deepEqual(consulter.slyData, { reads: ["empreinte_tf"] });
  const r = await consulter.execute({ commune: "Kati" }, { slyData: { empreinte_tf: emp } });
  assert.equal(r.statut, "double_attribution_signalee");
  assert.equal((await consulter.execute({}, { slyData: {} })).ok, false);
  // Mode sans IA : la page compare sur le téléphone.
  const lu = PartnerClient.interpreter("domaines", data, { facts: { commune: "Kati" }, empreinte: emp, lang: "fr" });
  assert.equal(lu.alerte, true);
  // Notaire et géomètre : leurs données publiques sont lisibles par la page.
  const notaire = await readJson(path.join(DIST, "partners/notaire/donnees-demo.json"));
  assert.match(PartnerClient.interpreter("notaire", notaire, { facts: { type_document: "permis_occuper", date_document: "2022" }, lang: "fr" }).texte, /Recevable/);
  const geo = await readJson(path.join(DIST, "partners/geometre/donnees-demo.json"));
  assert.equal(PartnerClient.interpreter("geometre", geo, { facts: { commune: "Kati", surface_titre_m2: 300, surface_declaree_m2: 400 }, lang: "fr" }).alerte, true);
});

test("runtime réel : website_preparer_empreinte lit le n° en sly_data, écrit empreinte_tf, le modèle ne voit ni l'un ni l'autre", async () => {
  const BASE = "https://pasking2004.github.io";
  const netConfig = await readJson(path.join(SITE, "parcelle_sure.network.json"));
  const manifest = await readJson(path.join(SITE, "agent-manifest.json"));
  const network = new kernel.AgentNetwork(netConfig, "parcelle_sure");
  const registry = new actionsMod.ActionRegistry();
  siteActions.registerActions({ register: registry.register.bind(registry, { base: BASE, network: "parcelle_sure" }) });
  App.page.nouveauDossier();
  App.page.setTitrePrive("");
  const ctx = {
    network, manifest, actions: registry, baseOrigin: BASE, displayOrigin: "pasking2004.github.io",
    trace: new traceMod.TraceBus(), isTop: true, frontMan: network.findFrontMan(), history: [],
    slyData: { titre_foncier_no: "DEMO-1002" }, confirmWebsiteActions: async () => false,
  };
  const liaison = network.getAgentSpec("liaison_domaines");
  const table = await runner.buildToolTable(ctx, liaison, [], null);
  assert.ok(table.toolByName.has("website_preparer_empreinte"));
  assert.ok(!table.toolByName.has("website_sceller_dossier"), "liaison_domaines ne peut pas sceller");
  const receipt = await runner.dispatchToolCall(ctx, table.toolByName.get("website_preparer_empreinte"), {}, null, []);
  const seen = JSON.stringify(receipt);
  assert.ok(!seen.includes("DEMO-1002") && !seen.includes(ctx.slyData.empreinte_tf), "le modèle ne voit ni le numéro ni l'empreinte");
  assert.equal(ctx.slyData.empreinte_tf, await empreinteMod.empreinteTf("DEMO-1002"));

  // Sceller : l'action irréversible passe par la confirmation ; un refus ne scelle rien.
  App.page.verifier({ type_document: "permis_occuper", date_document: "2022" });
  const front = network.getAgentSpec("conseiller_foncier");
  const frontTable = await runner.buildToolTable(ctx, front, [], null);
  const cancelled = await runner.dispatchToolCall(ctx, frontTable.toolByName.get("website_sceller_dossier"), {}, null, []);
  assert.equal(App.page.recu, null, JSON.stringify(cancelled));
  ctx.confirmWebsiteActions = async () => true;
  await runner.dispatchToolCall(ctx, frontTable.toolByName.get("website_sceller_dossier"), {}, null, []);
  assert.ok(App.page.recu?.sha256);
  App.page.nouveauDossier();
});

test("reçu scellé : SHA-256 vérifiable, consentements chaînés, plus aucune modification, jamais de numéro", async () => {
  const app = new App({ demanderAccord: async () => "decline" });
  app.setTitrePrive("DEMO-1002");
  assert.equal(app.verifierScellage().ok, false);
  // Un titre foncier avec son numéro privé : la carte d'accord des Domaines s'ouvre (refusée ici).
  app.verifier({ type_document: "titre_foncier", date_document: "2015", signataire: "domaines" });
  await app.consulterPartenaire("domaines");
  app.noterConsentement({ origine: "parcelle-notaire-demo.pages.dev", libelle: "Notaire (DÉMO)", but: "Recevable ?", decision: "allow", canal: "assistant" });
  const s = await app.sceller();
  assert.equal(s.ok, true);
  assert.equal(await App.verifierRecu(app.recu), true);
  assert.equal(app.recu.consentements.length, 2);
  assert.notEqual(app.recu.consentements[0].chaine, app.recu.consentements[1].chaine);
  const falsifie = { ...app.recu, verdict: "VERT" };
  assert.equal(await App.verifierRecu(falsifie), false);
  assert.equal(app.verifier({ type_document: "titre_foncier" }).ok, false);
  assert.equal(app.enregistrerAvis({ role: "enqueteur", texte: "Encore un avis." }).ok, false);
  assert.equal((await app.sceller()).ok, false);
  const tout = JSON.stringify({ recu: app.recu, state: app.getState() });
  assert.ok(!tout.includes("DEMO-1002"), "le reçu et l'état ne contiennent jamais le numéro");
});

// ------------------------------------------------------------------ page publiée

test("site.js : dialogue de scellage rempli, refus sans verdict, salutation en français", async () => {
  const { AssistantMount } = await import(url(path.join(SITE, "site.js")));
  const words = AssistantMount.DIALOGS.sceller_dossier;
  for (const k of ["title", "sentence", "confirm", "decline"]) assert.ok(words[k] && !words[k].includes("TODO"), k);
  assert.deepEqual(Object.keys(AssistantMount.DIALOGS), ["sceller_dossier"]);
  assert.ok(!AssistantMount.GREETING.includes("TODO"));
  App.page.nouveauDossier();
  assert.ok(AssistantMount.reviewDetails("sceller_dossier", {}).refusal);
  App.page.verifier({ type_document: "permis_occuper", date_document: "2022" });
  const details = AssistantMount.reviewDetails("sceller_dossier", {});
  assert.ok(!details.refusal);
  assert.ok(Object.values(details).some((v) => /ROUGE/.test(v)));
  App.page.nouveauDossier();
});

test("index.html : bandeau DÉMO, FR/EN, mobile, chemins relatifs, tous les textes i18n ont leur élément", async () => {
  const html = await readFile(path.join(SITE, "index.html"), "utf8");
  const { TEXTES } = await import(url(path.join(SITE, "js/i18n.js")));
  assert.match(html, /<meta name="viewport"/);
  assert.match(html, /class="bandeau-demo"/);
  assert.match(html, /pas un avis juridique/i);
  // Le bandeau porte la pastille DÉMO / DEMO dans les deux langues, à côté du texte.
  assert.match(html, /class="pastille-demo" id="t-demo-pastille"/);
  assert.match(TEXTES.fr["t-demo-pastille"], /DÉMO/);
  assert.match(TEXTES.en["t-demo-pastille"], /DEMO/);
  for (const key of Object.keys(TEXTES.fr)) {
    assert.ok(html.includes(`id="${key}"`), `#${key} manque dans index.html`);
    assert.ok(TEXTES.en[key], `traduction EN manquante : ${key}`);
  }
  for (const id of ["agent-app", "assistant-status", "form-papier", "titre-prive", "bouton-sceller", "liste-partenaires", "journal", "texte-requisition", "bouton-fr", "bouton-en"]) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  // Base-aware : aucun chemin absolu vers la racine du domaine (le site vit sous /Parcelle-Fiable/).
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) assert.ok(!m[1].startsWith("/"), `chemin absolu : ${m[1]}`);
  const siteJs = await readFile(path.join(SITE, "site.js"), "utf8");
  assert.match(siteJs, /new URL\("\.\/", import\.meta\.url\)/);
  // Pas de clé dans les fichiers publiés (F1).
  const keyLike = /\b(sk-[A-Za-z0-9_-]{20,}|sk-or-v1-[a-f0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|ghp_[A-Za-z0-9]{30,})\b/;
  for (const f of await walk(DIST)) {
    if (!/\.(js|json|html|mjs|hocon|md|txt)$/.test(f)) continue;
    assert.ok(!keyLike.test(await readFile(f, "utf8")), `clé possible dans ${path.relative(DIST, f)}`);
  }
});

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

// ------------------------------------------------------------------ design « niveau 100 » (24/12)

test("Domaines sans numéro de titre : la page dit « rien à vérifier, signal d'alerte », sans carte ni requête", async () => {
  let cartes = 0;
  let fetched = 0;
  const app = new App({ demanderAccord: async () => { cartes++; return "allow"; }, fetcher: async () => { fetched++; return { ok: true, json: async () => ({}) }; } });
  app.verifier({ type_document: "permis_occuper", date_document: "2022" });
  const r1 = await app.consulterPartenaire("domaines");
  assert.equal(r1.ok, false);
  assert.equal(r1.sans_numero, true);
  assert.match(r1.reason, /Pas de titre foncier = rien à vérifier aux Domaines : c'est un signal d'alerte/);
  app.verifier({ type_document: "titre_foncier", date_document: "2015" });
  const r2 = await app.consulterPartenaire("domaines");
  assert.match(r2.reason, /Pas de numéro de titre = rien à vérifier aux Domaines : c'est un signal d'alerte/);
  assert.equal(cartes, 0, "aucune carte de consentement : rien ne part");
  assert.equal(fetched, 0, "aucune requête");
  assert.equal(app.getState().consentements.length, 0);
  const etat = app.getState().partenaires.find((p) => p.id === "domaines");
  assert.equal(etat.statut, "non_contacte");
  assert.equal(etat.alerte, true);
  // Avec un numéro, la carte de consentement revient.
  app.setTitrePrive("DEMO-1002");
  await app.consulterPartenaire("domaines");
  assert.equal(cartes, 1);
});

test("frise du travail : durées réelles mesurées (lire, règles, débat, sceller), remises à zéro par « Nouveau dossier »", async () => {
  const app = new App({ demanderAccord: async () => "decline" });
  assert.equal(app.chrono, null);
  app.verifier({ type_document: "permis_occuper", date_document: "2022", commune: "Kati" });
  for (const k of ["lire_ms", "regles_ms", "debat_ms"]) assert.ok(Number.isFinite(app.chrono[k]) && app.chrono[k] >= 0, k);
  assert.equal(app.chrono.sceller_ms, null);
  await app.sceller();
  assert.ok(Number.isFinite(app.chrono.sceller_ms));
  app.nouveauDossier();
  assert.equal(app.chrono, null);
  assert.equal(app.enAttente, null);
});

test("textes FR/EN : mêmes clés dynamiques dans les deux langues ; durées lisibles", async () => {
  const { MOTS } = await import(url(path.join(SITE, "js/i18n.js")));
  assert.deepEqual(Object.keys(MOTS.fr).sort(), Object.keys(MOTS.en).sort());
  assert.deepEqual(Object.keys(MOTS.fr.tl).sort(), Object.keys(MOTS.en.tl).sort());
  assert.equal(MOTS.fr.ms(0.42), "0,4 ms");
  assert.equal(MOTS.fr.ms(0.01), "< 0,1 ms");
  assert.equal(MOTS.en.ms(2100), "2.1 s");
  assert.match(MOTS.fr.pret_notaire, /Prêt pour le notaire/);
  assert.equal(MOTS.fr.tampon, "BLOQUÉ");
});

test("page : polices locales (aucun appel externe), mouvement réduit respecté, cibles 44 px, contraste des couleurs de la charte", async () => {
  const css = await readFile(path.join(SITE, "styles.css"), "utf8");
  const html = await readFile(path.join(SITE, "index.html"), "utf8");
  for (const f of ["inter-latin.woff2", "fraunces-600-latin.woff2", "jetbrainsmono-500-latin.woff2", "LICENCES.md"]) assert.ok(await exists(path.join(SITE, "fonts", f)), f);
  assert.ok(!/fonts\.googleapis|fonts\.gstatic/.test(css + html), "aucune police chargée depuis un autre site");
  assert.match(css, /font-display: swap/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /\[hidden\] \{ display: none !important; \}/);
  assert.match(css, /min-height: 44px/);
  // Contraste AA des paires de la charte (texte normal ≥ 4,5:1).
  const lum = (hex) => { const c = hex.match(/\w\w/g).map((x) => parseInt(x, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  for (const [fg, bg] of [["15201B", "FAF7F0"], ["4F5B55", "FAF7F0"], ["4F5B55", "FFFFFF"], ["FFFFFF", "0F5C46"], ["F5C26B", "15201B"], ["1D4ED8", "FFFFFF"], ["B42318", "FEF3F2"], ["B54708", "FFFAEB"], ["067647", "ECFDF3"]]) {
    assert.ok(ratio(fg, bg) >= 4.5, `#${fg} sur #${bg} : ${ratio(fg, bg).toFixed(2)}`);
  }
  // Les éléments que la frise, la checklist et le sceau remplissent existent.
  for (const id of ["feu-bloc", "timeline", "tl-resume", "progression", "prog-barre", "pret-notaire", "a-faire", "recu-hash", "bouton-copier", "bouton-imprimer-recu"]) assert.ok(html.includes(`id="${id}"`), id);
});

// ------------------------------------------------------------------ audit du juge (24/12) et renommage

test("renommage : le produit s'appelle « Parcelle Fiable » partout dans ce qui est publié ; dépôt et URL inchangés", async () => {
  const ancien = /parcelle s[ûu]re/i;
  for (const f of await walk(DIST)) {
    if (!/\.(js|json|html|hocon|md|css|txt)$/.test(f)) continue;
    assert.ok(!ancien.test(await readFile(f, "utf8")), `ancien nom dans ${path.relative(DIST, f)}`);
  }
  const html = await readFile(path.join(SITE, "index.html"), "utf8");
  assert.match(html, /<title>Parcelle Fiable — /);
  assert.match(html, /<span id="t-titre">Parcelle Fiable<\/span>/);
  const manifest = await readJson(path.join(SITE, "agent-manifest.json"));
  assert.equal(manifest.brand, "Parcelle Fiable");
  const net = await readJson(path.join(SITE, "parcelle_sure.network.json"));
  assert.equal(net.commondefs.replacement_strings.site_name, "Parcelle Fiable");
  const { TEXTES } = await import(url(path.join(SITE, "js/i18n.js")));
  assert.equal(TEXTES.fr["t-titre"], "Parcelle Fiable");
  assert.equal(TEXTES.en["t-titre"], "Parcelle Fiable");
  // Le dépôt, l'adresse du site et les hôtes partenaires ne changent pas.
  assert.equal(config.site_principal, "https://pasking2004.github.io/Parcelle-Fiable/");
  for (const p of PARTNERS) assert.match(p.base, /^https:\/\/parcelle-[a-z-]+-demo\.pages\.dev\/$/);
});

test("audit 1 : Kati sans titre → Domaines « Rien à consulter » (bouton désactivé) ; « titre vérifié » ouvre la carte d'accord", async () => {
  const { EXEMPLES } = await import(url(path.join(SITE, "js/fields.js")));
  const { MOTS } = await import(url(path.join(SITE, "js/i18n.js")));
  let cartes = 0;
  const app = new App({ demanderAccord: async () => { cartes++; return "decline"; } });
  app.verifier(EXEMPLES["ex-moussa"]);
  assert.deepEqual(app.etatDomaines(), { raison: "sans_titre" });
  app.setTitrePrive("DEMO-1002");
  assert.deepEqual(app.etatDomaines(), { raison: "sans_titre" }, "un permis d'occuper n'est pas au registre, même avec un numéro");
  assert.equal(MOTS.fr.rien_a_consulter, "Rien à consulter");
  assert.match(MOTS.fr.domaines_court_sans_titre, /^Pas de titre foncier = rien à vérifier aux Domaines : c'est un signal d'alerte/);
  assert.equal((await app.consulterPartenaire("domaines")).ok, false);
  assert.equal(cartes, 0);
  // « Titre foncier vérifié » + numéro de démo : la carte d'accord s'ouvre.
  app.nouveauDossier();
  app.verifier(EXEMPLES["ex-tf"]);
  assert.equal(app.etatDomaines(), null);
  await app.consulterPartenaire("domaines");
  assert.equal(cartes, 1, "la carte d'accord des Domaines s'ouvre");
  // Sans numéro : « Numéro du titre requis ».
  app.setTitrePrive("");
  assert.deepEqual(app.etatDomaines(), { raison: "sans_numero" });
  // L'exemple « titre vérifié » apporte le numéro de démo dans le champ privé.
  const appJs = await readFile(path.join(SITE, "js/app.js"), "utf8");
  assert.match(appJs, /id === "ex-tf" && !titre\.value\) titre\.value = "DEMO-1002"/);
});

test("audit 2 : sceau dans l'arbre d'accessibilité — section titrée, vrais boutons, reçu en groupe titré, repères", async () => {
  const html = await readFile(path.join(SITE, "index.html"), "utf8");
  assert.match(html, /<section class="carte sceau" id="bloc-sceau" aria-labelledby="t-sceller">\s*<h2 id="t-sceller">/);
  for (const id of ["bouton-sceller", "bouton-nouveau", "bouton-copier", "bouton-imprimer-recu", "bouton-telecharger"]) {
    assert.match(html, new RegExp(`<button type="button" id="${id}"`), id);
  }
  assert.match(html, /<div id="recu" class="recu" role="group" aria-labelledby="recu-titre" tabindex="-1" hidden>/);
  assert.match(html, /<h3 class="recu-titre" id="recu-titre">/);
  for (const tag of ["<header", "<nav", "<main", "<footer"]) assert.ok(html.includes(tag), tag);
  // Séparateurs pour les lecteurs d'écran : « DÉMO : Projet… », « Le papier : 4/9 renseignés ».
  assert.match(html, /DÉMO<\/span><span class="sr">&nbsp;:&nbsp;<\/span>/);
  assert.match(html, /<span id="t-papier">Le papier<\/span><span class="sr">&nbsp;:&nbsp;<\/span>/);
});

test("audit 8 : sceller à 3/8 → avertissement « 3/8 fait » dans la confirmation ; le reçu note les points faits", async () => {
  const app = new App({ demanderAccord: async () => "decline" });
  app.verifier({ type_document: "permis_occuper", date_document: "2022", commune: "Kati", paiement_mode: "mobile_money" });
  const liste = app.resultat().checklist.map((c) => c.text || c.label || c.id);
  assert.ok(liste.length >= 3);
  for (const t of liste.slice(0, 2)) assert.equal(app.cocherTache(t, true).ok, true);
  const v = app.verifierScellage();
  assert.equal(v.ok, true);
  assert.deepEqual(v.avancement, { faits: 2, total: liste.length });
  assert.match(v.avertissement, new RegExp(`seulement 2/${liste.length} fait`));
  assert.ok(Object.values(v.details).some((x) => new RegExp(`^2/${liste.length} fait — attention`).test(x)));
  assert.equal(app.cocherTache("point inventé", true).ok, false);
  for (const t of liste) app.cocherTache(t, true);
  assert.equal(app.verifierScellage().avertissement, null);
  app.cocherTache(liste[0], false);
  await app.sceller();
  assert.equal(app.recu.a_faire_faits.length, liste.length - 1);
  assert.equal(await App.verifierRecu(app.recu), true);
  assert.equal(app.cocherTache(liste[0], true).ok, false, "plus rien ne change après le sceau");
});

test("audit 13 : cohérence — moins d'une seconde partout, exemple « Kati 2022 », pluriels corrects", async () => {
  const { TEXTES, MOTS } = await import(url(path.join(SITE, "js/i18n.js")));
  const html = await readFile(path.join(SITE, "index.html"), "utf8");
  assert.ok(!/40 secondes|40 seconds/.test(html + JSON.stringify(TEXTES)));
  assert.match(TEXTES.fr["t-accroche-2"], /moins d'une seconde/);
  assert.match(TEXTES.fr["t-barre-note"], /moins d'une seconde/);
  assert.match(TEXTES.fr["ex-moussa"], /Kati 2022/);
  assert.match(TEXTES.en["ex-moussa"], /Kati 2022/);
  assert.match(MOTS.fr.resume({ ROUGE: 1, ORANGE: 1, VERT: 0 }), /^1 point rouge · 1 point orange · 0 point vert\./);
  assert.match(MOTS.fr.resume({ ROUGE: 5, ORANGE: 3, VERT: 2 }), /^5 points rouges · 3 points orange · 2 points verts\./);
  assert.match(MOTS.en.resume({ ROUGE: 1, ORANGE: 0, VERT: 2 }), /^1 red point · 0 orange points · 2 green points\./);
  assert.ok(!/\(s\)/.test(MOTS.fr.resume({ ROUGE: 2 }) + MOTS.en.resume({ ROUGE: 2 })));
  // Une seule convention d'heure : l'heure de ce téléphone (plus de « UTC » dans le journal).
  const appJs = await readFile(path.join(SITE, "js/app.js"), "utf8");
  assert.ok(!/UTC`/.test(appJs));
  assert.equal(MOTS.en.sev.VERT, "GREEN");
});

test("audit 14 : « Nouveau dossier » remet la barre d'étapes à zéro", async () => {
  const { etatsEtapes } = await import(url(path.join(SITE, "js/app.js")));
  const app = new App({ demanderAccord: async () => "decline" });
  assert.deepEqual(etatsEtapes(app), { 1: false, 2: false, 3: false, 4: false });
  app.verifier({ type_document: "titre_foncier", date_document: "2015" });
  app.noterConsentement({ origine: "parcelle-notaire-demo.pages.dev", libelle: "Notaire (DÉMO)", but: "x", decision: "allow" });
  await app.sceller();
  assert.deepEqual(etatsEtapes(app), { 1: true, 2: true, 3: true, 4: true });
  app.nouveauDossier();
  assert.deepEqual(etatsEtapes(app), { 1: false, 2: false, 3: false, 4: false });
  assert.equal(app.coches.size, 0);
});

test("audit 4–5–15 : conseiller en français sans toucher au runtime ni à la liste technique des actions", async () => {
  const L = await import(url(path.join(SITE, "js/conseiller-langue.js")));
  assert.equal(L.traduireFr("Send"), "Envoyer");
  assert.equal(L.traduireFr(" Save and start "), " Enregistrer et démarrer ");
  assert.equal(L.traduireFr("Agents working for you"), "Agents à votre service");
  assert.match(L.traduireFr("9 website actions connected"), /^Détails techniques : 9 actions du site/);
  assert.equal(L.traduireFr("In use: gpt · key ending 1a2b"), null, "la ligne qui nomme la clé reste telle quelle");
  assert.equal(L.traduireFr("Une phrase inconnue"), null);
  assert.match(L.traduireFr("To start, connect an AI provider. In ⚙ AI model settings, select Connect with Otari (US or EU). Or … Save and start. Your key is saved in this browser."), /^Pour commencer/);
  // Le premier message est d'une seule langue.
  const fr = L.messageAccueil("fr", true, "Vérifiez un papier de terrain avant de payer.");
  assert.ok(!/To start|connect an AI/.test(fr));
  assert.ok(!/Pour commencer/.test(L.messageAccueil("en", true, "x")));
  // Le runtime publié est la copie exacte de celui du skill.
  for (const f of ["ui.js", "index.js"]) {
    assert.equal(await readFile(path.join(SITE, "runtime", f), "utf8"), await readFile(path.join(SKILL, "runtime", f), "utf8"), f);
  }
  // Les libellés lisibles couvrent les 9 actions ; la liste technique n'est jamais réécrite.
  const { MOTS } = await import(url(path.join(SITE, "js/i18n.js")));
  const manifest = await readJson(path.join(SITE, "agent-manifest.json"));
  const noms = manifest.actions.agentTools.map((t) => (typeof t === "string" ? t : t.name)).map((n) => String(n).replace(/^website_/, ""));
  for (const n of noms) assert.ok(MOTS.fr.action_libelles[n] && MOTS.en.action_libelles[n], n);
  const src = await readFile(path.join(SITE, "js/conseiller-langue.js"), "utf8");
  assert.match(src, /\.ns-action-list/);
  assert.match(src, /\.ns-consent/);
  // Ligne d'état : un seul état à la fois, dans les deux langues.
  for (const k of ["chargement", "cle", "connecte", "echec"]) assert.ok(MOTS.fr.statut_conseiller[k] && MOTS.en.statut_conseiller[k], k);
  const html = await readFile(path.join(SITE, "index.html"), "utf8");
  assert.ok(!/Si ce message reste/.test(html));
  assert.match(html, /<details class="details-tech" id="d-tech-pied">/);
});

// ——— 2e audit juge (26/12) ———

/** Le contenu d'un élément <section id="…"> de l'HTML, sections imbriquées comprises. */
function sectionParId(html, id) {
  const debut = html.indexOf(`id="${id}"`);
  const ouvre = html.lastIndexOf("<section", debut);
  let profondeur = 0;
  const re = /<\/?section\b/g;
  re.lastIndex = ouvre;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    profondeur += m[0] === "<section" ? 1 : -1;
    if (profondeur === 0) return html.slice(ouvre, m.index + "</section>".length);
  }
  return null;
}

test("audit2 1 : le sceau est une région à part de <main>, titre h2, rien de caché autour", async () => {
  const html = await readFile(path.join(SITE, "index.html"), "utf8");
  const sceau = sectionParId(html, "bloc-sceau");
  assert.ok(sceau, "bloc-sceau trouvé");
  // Plus imbriqué dans l'étape 4 : un repère de premier niveau, comme les étapes.
  assert.ok(!sectionParId(html, "etape-4").includes('id="bloc-sceau"'));
  const main = html.slice(html.indexOf("<main>"), html.indexOf("</main>"));
  assert.ok(main.includes('id="bloc-sceau"'));
  // Rien qui retire le bloc de l'arbre d'accessibilité (le reçu seul reste « hidden » jusqu'au sceau).
  const ouverture = sceau.slice(0, sceau.indexOf(">") + 1);
  assert.ok(!/aria-hidden|inert|role="presentation"|role="none"|hidden/.test(ouverture), ouverture);
  assert.ok(!/<details/.test(sceau), "pas de repli fermé autour des boutons");
  assert.ok(!/aria-hidden="true"(?![^>]*class="cachet")/.test(sceau.replace(/<svg class="cachet"[^>]*>/, "")), "seul le cachet décoratif est caché");
  assert.match(sceau, /<button type="button" id="bouton-sceller" class="principal" aria-describedby="t-sceller-aide" disabled>/);
  const css = await readFile(path.join(SITE, "styles.css"), "utf8");
  assert.ok(!/content-visibility/.test(css), "pas de content-visibility qui sortirait le bloc de l'arbre");
  // L'impression du reçu suit le nouveau placement.
  assert.match(css, /body\.imprimer-recu main > \*:not\(#bloc-sceau\)/);
});

test("audit2 2 : en anglais, onglet, nom de la conversation et constats « Land Registry »", async () => {
  const { MOTS } = await import(url(path.join(SITE, "js/i18n.js")));
  assert.match(MOTS.en.titre_onglet, /^Parcelle Fiable — check a land paper before you pay \(Mali\) · DEMO$/);
  const html = await readFile(path.join(SITE, "index.html"), "utf8");
  assert.equal(MOTS.fr.titre_onglet, html.match(/<title>([^<]+)<\/title>/)[1], "le titre FR reste celui de l'HTML");
  assert.equal(MOTS.en.conversation, "Conversation with the adviser");
  assert.equal(MOTS.fr.conversation, "Conversation avec le conseiller");
  const appJs = await readFile(path.join(SITE, "js/app.js"), "utf8");
  assert.match(appJs, /this\.doc\.title = MOTS\[L\]\.titre_onglet/);
  const siteJs = await readFile(path.join(SITE, "site.js"), "utf8");
  assert.match(siteJs, /MOTS\[lang === "en" \? "en" : "fr"\]\.conversation/);
  // Dans les règles, tout le texte anglais dit « Land Registry », jamais « Domaines ».
  const regles = await readJson(path.join(SITE, "rules/droit-foncier-mali.rules.json"));
  const textesEn = [];
  const parcours = (v) => {
    if (Array.isArray(v)) v.forEach(parcours);
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { if (k === "en" && typeof x === "string") textesEn.push(x); else parcours(x); }
  };
  parcours(regles);
  assert.ok(textesEn.length > 20);
  for (const t of textesEn) assert.ok(!/Domaines/.test(t), t);
  assert.ok(textesEn.some((t) => /Land Registry/.test(t)));
  // Le moteur sert le même texte en anglais (copie .mjs régénérée).
  const r = (await import(url(path.join(SITE, "engine/parcelle-engine.js")))).checkDocument({ type_document: "permis_occuper", date_document: "2022", commune: "Kati" }, { lang: "en" });
  assert.ok(!/Domaines/.test(JSON.stringify(r.findings ?? r)), "constats EN sans « Domaines »");
});

test("audit2 2–3 : noms des partenaires en anglais dans le panneau IA, retour au français, runtime intact", async () => {
  const L = await import(url(path.join(SITE, "js/conseiller-langue.js")));
  const noms = Object.fromEntries(PARTNERS.map((p) => [p.libelle, p.libelle_en]));
  assert.equal(L.traduireEn("Notaire (DÉMO)", noms), "Notary (DEMO)");
  assert.equal(L.traduireEn("Géomètre (DÉMO)", noms), "Surveyor (DEMO)");
  assert.equal(L.traduireEn("Intermédiaire (DÉMO PIÈGE)", noms), "Middleman (DEMO TRAP)");
  assert.equal(L.traduireEn("Checking Intermédiaire (DÉMO PIÈGE) systems…", noms), "Checking Middleman (DEMO TRAP) systems…");
  assert.equal(L.traduireEn(" your concierge ", noms), " your adviser ");
  assert.equal(L.traduireEn("Send", noms), null);
  // Simulation du panneau : nœuds texte du runtime, la page passe EN puis FR.
  const noeud = (v) => ({ nodeType: 3, nodeValue: v, parentElement: { closest: () => null } });
  const nom = noeud("Intermédiaire (DÉMO PIÈGE)");
  const bouton = noeud("New chat");
  const c = new L.LangueConseiller(null, { lang: "en", nomsEn: noms });
  c.texte(nom); c.texte(bouton);
  assert.equal(nom.nodeValue, "Middleman (DEMO TRAP)");
  assert.equal(bouton.nodeValue, "New chat");
  c.lang = "fr"; c.texte(nom); c.texte(bouton);
  assert.equal(nom.nodeValue, "Intermédiaire (DÉMO PIÈGE)");
  assert.equal(bouton.nodeValue, "Nouvelle conversation");
  c.lang = "en"; c.texte(bouton);
  assert.equal(bouton.nodeValue, "New chat", "l'anglais d'origine revient");
  // Un texte réécrit par le runtime devient la nouvelle origine.
  bouton.nodeValue = "Send"; c.lang = "fr"; c.texte(bouton);
  assert.equal(bouton.nodeValue, "Envoyer");
  // La liste technique et la carte de consentement restent exclues ; le runtime n'est pas modifié.
  const src = await readFile(path.join(SITE, "js/conseiller-langue.js"), "utf8");
  assert.match(src, /\.ns-action-list/);
  for (const f of ["ui.js", "index.js"]) {
    assert.equal(await readFile(path.join(SITE, "runtime", f), "utf8"), await readFile(path.join(SKILL, "runtime", f), "utf8"), f);
  }
  const siteJs = await readFile(path.join(SITE, "site.js"), "utf8");
  assert.match(siteJs, /nomsEn: Object\.fromEntries\(PARTENAIRES/);
});

test("audit2 3–4–5 : noms d'agents non tronqués, zones tactiles ≥ 44 px, pas de grand blanc dans la conversation", async () => {
  const css = await readFile(path.join(SITE, "styles.css"), "utf8");
  assert.match(css, /#agent-app \.ns-anode \.ns-aname \{ white-space: normal; overflow: visible; text-overflow: clip;/);
  assert.match(css, /\.langues button \{ min-width: 44px; min-height: 44px;/);
  assert.match(css, /#agent-app #ns-devtoggle, #agent-app #ns-newchat \{ min-height: 44px;/);
  assert.match(css, /\.tache label \{ position: relative; min-height: 44px;/);
  assert.match(css, /\.tache input \{ position: absolute; left: 0; top: 6px; opacity: 0; width: 44px; height: 44px;/);
  // La conversation n'a plus de hauteur fixe (720 / 540 px) : elle grandit avec les messages.
  assert.ok(!/\[data-ns-slot="chat"\] \{ height: (720|540)px; \}/.test(css));
  assert.match(css, /#agent-app\.ns-composed-app \[data-ns-slot="chat"\] \{ height: auto; \}/);
  assert.match(css, /#agent-app \.ns-msgs \{ flex: 0 1 auto; min-height: 120px; max-height: min\(620px, 70vh\); \}/);
});

test("audit2 2 : « Article: » avec la ponctuation anglaise en mode EN", async () => {
  const appJs = await readFile(path.join(SITE, "js/app.js"), "utf8");
  assert.match(appJs, /\$\{M\.article\}\$\{L === "en" \? ":" : " :"\}/);
});

// ——— Listes personnalisées et identité sonore (26/12) ———

/** Un DOM minuscule, juste ce que js/liste-select.js utilise (les tests tournent sans navigateur). */
function fauxDom() {
  const ecouteurs = new WeakMap();
  const on = (cible, type, f) => { if (!ecouteurs.has(cible)) ecouteurs.set(cible, {}); (ecouteurs.get(cible)[type] ||= []).push(f); };
  const emettre = (cible, ev) => {
    ev.target ||= cible;
    for (let c = cible; c; c = c.parentNode) for (const f of ecouteurs.get(c)?.[ev.type] || []) f(ev);
    if (!cible.parentNode && cible !== doc) for (const f of ecouteurs.get(doc)?.[ev.type] || []) f(ev);
  };
  class El {
    constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.parentNode = null; this.attrs = {}; this.dataset = {}; this.hidden = false; this.id = ""; this.className = ""; this._texte = ""; this.ownerDocument = doc; }
    get classList() { const el = this; const set = () => new Set(el.className.split(/\s+/).filter(Boolean)); const ecrire = (s) => { el.className = [...s].join(" "); }; return { add: (...c) => { const s = set(); c.forEach((x) => s.add(x)); ecrire(s); }, remove: (...c) => { const s = set(); c.forEach((x) => s.delete(x)); ecrire(s); }, toggle: (c, v) => { const s = set(); const oui = v ?? !s.has(c); if (oui) s.add(c); else s.delete(c); ecrire(s); return oui; }, contains: (c) => set().has(c) }; }
    setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return this.attrs[k] ?? null; } removeAttribute(k) { delete this.attrs[k]; } hasAttribute(k) { return k in this.attrs; }
    append(...cs) { for (const c of cs) { c.parentNode?.children.splice(c.parentNode.children.indexOf(c), 1); c.parentNode = this; this.children.push(c); } }
    before(n) { const p = this.parentNode; n.parentNode?.children.splice(n.parentNode.children.indexOf(n), 1); n.parentNode = p; p.children.splice(p.children.indexOf(this), 0, n); }
    remove() { this.parentNode?.children.splice(this.parentNode.children.indexOf(this), 1); this.parentNode = null; }
    contains(n) { for (let c = n; c; c = c.parentNode) if (c === this) return true; return false; }
    closest(sel) { for (let c = this; c && c !== doc; c = c.parentNode) { if (sel === "[role=option]" && c.attrs?.role === "option") return c; if (sel.startsWith(".") && c.classList?.contains(sel.slice(1))) return c; } return null; }
    get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join("") : this._texte; } set textContent(v) { this.children = []; this._texte = String(v); }
    addEventListener(t, f) { on(this, t, f); } dispatchEvent(ev) { emettre(this, ev); return true; }
    focus() { doc.activeElement = this; }
  }
  class Option extends El { constructor(v, t) { super("option"); this.value = v; this._texte = t; } }
  class Select extends El {
    constructor() { super("select"); this.options = []; this._i = 0; this.form = null; this.disabled = false; }
    get selectedIndex() { return this._i; } set selectedIndex(i) { this._i = i; }
    get value() { return this.options[this._i]?.value ?? ""; } set value(v) { this._i = this.options.findIndex((o) => o.value === v); }
  }
  class Ev { constructor(type, o = {}) { this.type = type; Object.assign(this, o); this.defaultPrevented = false; } preventDefault() { this.defaultPrevented = true; } }
  const win = { Event: Ev, setTimeout: (f) => { f(); return 0; }, clearTimeout() {}, innerHeight: 800 };
  const doc = { defaultView: win, createElement: (t) => new El(t), addEventListener: (t, f) => on(doc, t, f), dispatchEvent: (ev) => emettre(doc, ev) };
  return { doc, El, Option, Select, Ev };
}

test("listes : combobox WAI-ARIA, clavier complet, <select> natif tenu à jour avec « change »", async () => {
  const { ListeSelect } = await import(url(path.join(SITE, "js/liste-select.js")));
  const { doc, El, Option, Select, Ev } = fauxDom();
  const champ = new El("div"); champ.className = "champ vide";
  const lab = new El("label"); lab.id = "lab-type";
  const sel = new Select(); sel.id = "f-type"; sel.setAttribute("aria-describedby", "aide-type");
  sel.options = [new Option("", "Je ne sais pas"), new Option("titre_foncier", "Titre foncier"), new Option("permis_occuper", "Permis d'occuper"), new Option("lettre_attribution", "Lettre d'attribution")];
  champ.append(lab, sel);
  let changes = 0, inputs = 0;
  sel.addEventListener("change", () => changes++);
  sel.addEventListener("input", () => inputs++);
  const L = new ListeSelect(sel, { libelle: lab });
  const cb = L.cb, lb = L.lb;
  // Rôles et attributs du motif « select-only combobox ».
  assert.equal(cb.getAttribute("role"), "combobox");
  assert.equal(cb.tabIndex, 0);
  assert.equal(cb.getAttribute("aria-expanded"), "false");
  assert.equal(cb.getAttribute("aria-controls"), lb.id);
  assert.equal(cb.getAttribute("aria-labelledby"), "lab-type");
  assert.equal(cb.getAttribute("aria-describedby"), "aide-type");
  assert.equal(lb.getAttribute("role"), "listbox");
  assert.equal(lb.children.length, 4);
  assert.ok(lb.children.every((li) => li.getAttribute("role") === "option"));
  assert.equal(sel.getAttribute("aria-hidden"), "true", "le <select> caché ne double pas le champ");
  assert.equal(sel.tabIndex, -1);
  assert.equal(L.valeur.textContent, "Je ne sais pas");
  const touche = (key, o = {}) => cb.dispatchEvent(new Ev("keydown", { key, ...o }));
  // Flèche bas : ouvre sur l'option choisie ; flèche bas : option suivante ; Entrée : choisit.
  touche("ArrowDown");
  assert.equal(cb.getAttribute("aria-expanded"), "true");
  assert.equal(lb.hidden, false);
  assert.equal(cb.getAttribute("aria-activedescendant"), lb.children[0].id);
  touche("ArrowDown");
  assert.equal(cb.getAttribute("aria-activedescendant"), lb.children[1].id);
  touche("Enter");
  assert.equal(sel.value, "titre_foncier");
  assert.equal(changes, 1); assert.equal(inputs, 1);
  assert.equal(cb.getAttribute("aria-expanded"), "false");
  assert.equal(cb.getAttribute("aria-activedescendant"), null);
  assert.equal(lb.children[1].getAttribute("aria-selected"), "true");
  assert.equal(L.valeur.textContent, "Titre foncier");
  assert.ok(!champ.classList.contains("vide"));
  // Échap : ferme sans rien changer. Fin / Début.
  touche("ArrowDown"); touche("End");
  assert.equal(cb.getAttribute("aria-activedescendant"), lb.children[3].id);
  touche("Escape");
  assert.equal(sel.value, "titre_foncier"); assert.equal(changes, 1);
  touche("Home");
  assert.equal(cb.getAttribute("aria-activedescendant"), lb.children[0].id);
  touche("Escape");
  // Saisie d'une lettre : va à « Permis d'occuper » ; Espace choisit.
  touche("p");
  assert.equal(cb.getAttribute("aria-activedescendant"), lb.children[2].id);
  touche(" ");
  assert.equal(sel.value, "permis_occuper"); assert.equal(changes, 2);
  // Pas de « change » si le même choix est refait.
  touche("Enter"); touche("Enter");
  assert.equal(changes, 2);
  // Le code écrit le <select> (exemple, IA, remise à zéro) : la liste suit.
  sel.value = "lettre_attribution";
  assert.equal(L.valeur.textContent, "Lettre d'attribution");
  sel.value = "";
  assert.ok(cb.classList.contains("liste-vide"));
  assert.ok(champ.classList.contains("vide"));
  // Langue : le texte des options change → la liste se redessine.
  sel.options[0]._texte = "I don't know"; L.maj();
  assert.equal(L.valeur.textContent, "I don't know");
  assert.equal(lb.children[0].textContent, "I don't know");
  // Clic : ouvre ; clic sur une option : choisit ; clic dehors : ferme sans changer.
  cb.dispatchEvent(new Ev("click"));
  assert.equal(cb.getAttribute("aria-expanded"), "true");
  lb.dispatchEvent(new Ev("click", { target: lb.children[1] }));
  assert.equal(sel.value, "titre_foncier");
  cb.dispatchEvent(new Ev("click"));
  doc.dispatchEvent(new Ev("pointerdown", { target: new El("div") }));
  assert.equal(cb.getAttribute("aria-expanded"), "false");
  assert.equal(sel.value, "titre_foncier");
  // Feuille de style : options ≥ 44 px, animation coupée si le mouvement est réduit.
  const css = await readFile(path.join(SITE, "styles.css"), "utf8");
  assert.match(css, /\.liste-options \[role="option"\] {[^}]*min-height: 46px/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*\.liste-options \{ animation: none; \}|\.liste-options \{ animation: none; \}|, \.liste-options \{ animation: none; \}/);
  // La page n'habille que dans un vrai navigateur ; le formulaire garde ses <select>.
  const appJs = await readFile(path.join(SITE, "js/app.js"), "utf8");
  assert.match(appJs, /ListeSelect\.enrichirTout\(this\.\$\("form-papier"\)\)/);
  assert.match(appJs, /input = d\.createElement\("select"\)/);
});

test("sons : huit signaux maliens courts (balafon, kora, djembé, tampon), jamais sans geste réel, bouton mémorisé, pas de vibration si mouvement réduit", async () => {
  const S = await import(url(path.join(SITE, "js/sons.js")));
  const instruments = new Set(["lame", "grain", "kora", "tom", "slap", "tampon"]);
  const pentatonique = new Set(Object.values(S.GAMME));
  for (const nom of ["clic", "verifier", "vert", "orange", "rouge", "accord", "bloque", "scelle"]) {
    const sig = S.SIGNAUX[nom];
    assert.ok(sig, nom);
    assert.ok(S.dureePartition(sig.notes) <= 0.6, `${nom} ≤ 0,6 s`);
    for (const n of sig.notes) {
      assert.ok(n.g > 0 && n.g <= 0.12, `${nom} : volume borné`);
      assert.ok(instruments.has(n.k), `${nom} : instrument ${n.k}`);
      // Balafon et kora jouent sur la gamme pentatonique Do Ré Mi Sol La.
      if (n.k === "lame" || n.k === "kora") assert.ok(pentatonique.has(n.f), `${nom} : ${n.f} Hz hors gamme`);
    }
  }
  const lames = (nom) => S.SIGNAUX[nom].notes.filter((n) => n.k === "lame").map((n) => n.f);
  const [v1, v2, v3] = lames("vert");
  assert.ok(v1 < v2 && v2 < v3, "VERT monte");
  const [r1, r2, r3] = lames("rouge");
  assert.ok(r1 > r2 && r2 > r3, "ROUGE descend");
  assert.ok(S.SIGNAUX.rouge.notes.some((n) => n.k === "tom"), "ROUGE : basse de djembé");
  assert.equal(new Set(lames("orange")).size, 1, "ORANGE : deux lames égales");
  assert.deepEqual(S.SIGNAUX.bloque.notes.map((n) => n.k), ["tampon", "slap"]);
  assert.deepEqual(S.SIGNAUX.scelle.notes.map((n) => n.k), ["tampon", "kora", "kora", "kora"]);
  assert.ok(S.VOLUME <= 0.5);
  // Plafond du limiteur : crête ≤ −3 dBFS (mesurée aussi par rendu OfflineAudioContext dans Chromium).
  assert.ok(S.PLAFOND <= 0.708 && S.PLAFOND >= 0.5);
  // Module léger : aucun fichier audio, moins de 12 Ko.
  assert.ok((await readFile(path.join(SITE, "js/sons.js"))).length < 12 * 1024);
  // Audible sur un haut-parleur de téléphone (26/12, retour PasKing « je n'entends rien »), sous un limiteur.
  assert.ok(S.AMPLI >= 6 && S.AMPLI <= 12);
  assert.ok(S.SIGNAUX.clic && S.dureePartition(S.SIGNAUX.clic.notes) <= 0.1);
  let t = 1000;
  const vibrations = [];
  const sons = [];
  let reduit = false;
  class FauxContexte {
    constructor() { this.currentTime = 0; this.sampleRate = 8000; this.state = "running"; this.destination = {}; }
    noeud() { return { connect: (x) => x, gain: { value: 1, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, frequency: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, start: () => sons.push("start"), stop() {} }; }
    createGain() { return this.noeud(); } createOscillator() { return this.noeud(); } createBiquadFilter() { return this.noeud(); } createBufferSource() { return this.noeud(); }
    createBuffer(c, n) { return { getChannelData: () => new Float32Array(n) }; }
    createWaveShaper() { const w = this.noeud(); courbes.push(w); return w; }
  }
  const courbes = [];
  const memoire = {};
  const win = {
    performance: { now: () => t }, AudioContext: FauxContexte,
    navigator: { vibrate: (v) => vibrations.push(v) },
    matchMedia: () => ({ matches: reduit }),
    localStorage: { getItem: (k) => memoire[k] ?? null, setItem: (k, v) => { memoire[k] = v; } },
  };
  const s = new S.Sons({ win });
  assert.equal(s.actif, true, "son actif par défaut");
  // Sans geste (verdict venu du conseiller IA ou d'un outil automatique) : rien.
  assert.equal(s.jouer("rouge"), false);
  assert.equal(s.ctx, null, "aucun contexte audio créé sans geste");
  // Un clic fabriqué par un script ne compte pas.
  assert.equal(s.geste({ isTrusted: false }), false);
  assert.equal(s.jouer("rouge"), false);
  // Un vrai clic : le son et la vibration courte du ROUGE.
  assert.equal(s.geste({ isTrusted: true }), true);
  assert.equal(s.jouer("rouge"), true);
  assert.ok(sons.length > 0);
  assert.deepEqual(vibrations, [[40]]);
  // Le limiteur : courbe qui ne dépasse jamais le plafond, linéaire aux niveaux normaux.
  assert.equal(courbes.length, 1);
  const c = courbes[0].curve;
  assert.ok(Math.max(...c.map(Math.abs)) <= S.PLAFOND + 1e-6);
  assert.ok(Math.abs(c[512 + 128] - 0.25) < 1e-6, "linéaire à −12 dBFS");
  // Mouvement réduit : le son reste, pas de vibration.
  reduit = true;
  assert.equal(s.jouer("bloque"), true);
  assert.equal(vibrations.length, 1);
  for (const nom of Object.keys(S.SIGNAUX)) assert.equal(s.jouer(nom), true, nom);
  assert.equal(courbes.length, 1, "un seul limiteur pour la page");
  assert.equal(vibrations.length, 1);
  // Plus de 10 s après le geste : muet.
  t += S.DELAI_GESTE_MS + 1;
  assert.equal(s.jouer("scelle"), false);
  // Bouton 🔇 : mémorisé dans ce navigateur.
  s.geste({ isTrusted: true });
  s.setActif(false);
  assert.equal(memoire[S.CLE_STOCKAGE], "off");
  assert.equal(s.jouer("vert"), false);
  assert.equal(new S.Sons({ win }).actif, false, "le choix revient à la visite suivante");
  // La page : bouton ≥ 44 px avec aria-pressed, bilingue ; sons liés aux gestes de la page seulement.
  const html = await readFile(path.join(SITE, "index.html"), "utf8");
  assert.match(html, /<button type="button" id="bouton-son" class="bouton-son" aria-pressed="true"/);
  const css = await readFile(path.join(SITE, "styles.css"), "utf8");
  assert.match(css, /\.bouton-son \{ width: 44px; height: 44px;/);
  const { MOTS } = await import(url(path.join(SITE, "js/i18n.js")));
  assert.ok(MOTS.fr.son_nom && MOTS.en.son_nom && MOTS.en.son_couper && MOTS.fr.son_activer);
  const appJs = await readFile(path.join(SITE, "js/app.js"), "utf8");
  assert.match(appJs, /addEventListener\("click", \(e\) => this\.sons\.geste\(e\)\)/);
  assert.match(appJs, /if \(!avant && app\.partenaires\[p\.id\]\?\.bloque\) this\.sons\.jouer\("bloque"\)/);
  assert.match(appJs, /if \(app\.recu\) \{\s*this\.sons\.jouer\("scelle"\)/);
  // Le conseiller IA et les actions du site ne déclenchent jamais de son.
  for (const f of ["site-actions.js", "site.js"]) assert.ok(!/sons\.jouer|Sons\(/.test(await readFile(path.join(SITE, f), "utf8")), f);
  // Les animations qui racontent la même chose ; coupées si le mouvement est réduit.
  assert.match(css, /\.tampon\.tombe \{ animation: tampon/);
  assert.match(css, /nav\.etapes a\.vient-coche \.num \{ animation: coche-num/);
  assert.match(css, /@keyframes cachet \{ 0% \{ transform: scale\(1\.5\)/);
  assert.match(css, /\.tampon, \.tampon\.tombe, \.cachet,[^}]*\{ animation: none; \}/);
});

test("sons : clic = petite lame de balafon ; chaque case cochée monte la gamme, décocher redescend (retour PasKing 26/12)", async () => {
  const S = await import(url(path.join(SITE, "js/sons.js")));
  assert.equal(S.SIGNAUX.clic.notes[0].k, "lame");
  assert.ok(S.dureePartition(S.SIGNAUX.clic.notes) <= 0.1);
  const f = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => S.SIGNAUX[S.signalCoche(n)].notes[0].f);
  for (let i = 1; i < f.length; i++) assert.ok(f[i] > f[i - 1], "la gamme monte");
  assert.equal(S.signalCoche(12), "coche8");
  assert.equal(S.signalCoche(0), "coche1");
  assert.equal(S.signalCoche(3, false), "decoche");
  for (let n = 1; n <= 8; n++) { const sig = S.SIGNAUX[`coche${n}`]; assert.ok(S.dureePartition(sig.notes) <= 0.6); for (const x of sig.notes) assert.ok(x.g <= 0.12); }
  const appJs2 = await readFile(path.join(SITE, "js/app.js"), "utf8");
  assert.match(appJs2, /this\.sons\.jouer\(signalCoche\(app\.coches\.size, box\.checked\)\)/);
});


// ------------------------------------------------------------------ bugs de course (26/12)

const FAITS_VERTS = { type_document: "titre_foncier", date_document: "2015", signataire: "domaines", original_vu: true, vendeur_est_titulaire: true, requisition_faite: true, paiement_mode: "compte_notaire", avance_avant_verification: false, cours_eau_type: "aucun", charges_signalees: false, voisins_autre_proprietaire: false };
const attendre = (cond) => new Promise((ok) => { const t = () => (cond() ? ok() : setTimeout(t, 1)); t(); });

test("bug a : double Sceller — un seul scellage à la fois, bouton désactivé pendant le calcul de l'empreinte", async () => {
  const vus = [];
  const app = new App({ dom: { rendre: (a) => vus.push(a.scellageEnCours) } });
  app.verifier(FAITS_VERTS);
  const [s1, s2] = await Promise.all([app.sceller(), app.sceller()]);
  assert.equal(s1.ok, true);
  assert.equal(s2.ok, false);
  assert.match(s2.reason, /déjà en cours/);
  assert.ok(vus.includes(true), "un rendu montre le scellage en cours");
  assert.equal(app.scellageEnCours, false);
  assert.equal(await App.verifierRecu(app.recu), true);
  assert.equal((await app.sceller()).ok, false);
  // La page : bouton désactivé pendant le calcul, et un seul dialogue de scellage à la fois.
  const src = await readFile(path.join(SITE, "js/app.js"), "utf8");
  assert.match(src, /"bouton-sceller"\)\.disabled = [^;]*app\.scellageEnCours/);
  assert.match(src, /if \(this\.dialogueScellage\) return;/);
});

test("bug b : « Nouveau dossier » pendant une consultation — la réponse tardive du piège est ignorée", async () => {
  const donnees = await readJson(path.join(DIST, "partners/piege/donnees-demo.json"));
  // 1. Pendant le téléchargement.
  let livrer;
  const app = new App({ demanderAccord: async () => "allow", fetcher: () => new Promise((ok) => { livrer = () => ok({ ok: true, json: async () => donnees }); }) });
  app.verifier(FAITS_VERTS);
  const enCours = app.consulterPartenaire("piege");
  await attendre(() => livrer);
  app.nouveauDossier();
  app.verifier(FAITS_VERTS);
  livrer();
  const res = await enCours;
  assert.equal(res.ok, false);
  assert.equal(res.ignore, true);
  const st = app.getState();
  assert.equal(st.resultat.verdict, "VERT");
  assert.ok(!st.resultat.constats.some((c) => c.rule === "PS-SEC-01"));
  assert.equal(st.partenaires.find((p) => p.id === "piege").bloque, false);
  assert.equal(st.consentements.length, 0, "l'accord de l'ancien dossier est effacé avec lui");
  // 2. Pendant la carte d'accord : l'accord tardif n'est pas journalisé dans le nouveau dossier.
  let accorder;
  const app2 = new App({ demanderAccord: () => new Promise((ok) => { accorder = ok; }), fetcher: async () => ({ ok: true, json: async () => donnees }) });
  app2.verifier(FAITS_VERTS);
  const p2 = app2.consulterPartenaire("piege");
  await attendre(() => accorder);
  app2.nouveauDossier();
  accorder("allow");
  assert.equal((await p2).ignore, true);
  assert.equal(app2.getState().consentements.length, 0);
  assert.equal(app2.enAttente, null);
});

test("bug c : Sceller pendant une consultation en attente est refusé (FR/EN)", async () => {
  let accorder, livrer;
  const app = new App({
    demanderAccord: () => new Promise((ok) => { accorder = ok; }),
    fetcher: () => new Promise((ok) => { livrer = () => ok({ ok: true, json: async () => ({}) }); }),
  });
  app.verifier(FAITS_VERTS);
  const p = app.consulterPartenaire("notaire");
  await attendre(() => accorder);
  // Carte d'accord ouverte.
  let s = await app.sceller();
  assert.equal(s.ok, false);
  assert.equal(s.reason, "Attendez la réponse du partenaire avant de sceller.");
  assert.equal(app.verifierScellage().ok, false);
  accorder("allow");
  await attendre(() => livrer);
  // Réponse du partenaire pas encore arrivée, en anglais.
  app.setLangue("en");
  s = await app.sceller();
  assert.equal(s.ok, false);
  assert.equal(s.reason, "Wait for the partner's reply before sealing.");
  assert.equal(app.recu, null);
  livrer();
  await p;
  assert.equal((await app.sceller()).ok, true);
});

// Faux document minimal pour PageView : éléments avec id, closest, focus.
function fauxDoc() {
  const doc = { body: { tagName: "BODY" }, activeElement: null, defaultView: null, els: {} };
  doc.activeElement = doc.body;
  doc.getElementById = (id) => doc.els[id] || null;
  doc.querySelector = (sel) => Object.values(doc.els).find((e) => e.dataset && sel === `[data-focus-cle="${e.dataset.focusCle}"]`) || null;
  const elem = (props = {}) => {
    const e = { isConnected: true, hidden: false, disabled: false, textContent: "", dataset: {}, parent: null, ...props };
    e.focus = () => { doc.activeElement = e; };
    e.closest = (sel) => { for (let n = e; n; n = n.parent) if (sel === "[data-focus-cle]" && n.dataset?.focusCle) return n; return null; };
    return e;
  };
  return { doc, elem };
}

test("bug clavier : le focus revient sur la carte du partenaire après sa carte d'accord (Échap ou Autoriser) et passe au reçu après scellage", async () => {
  const { PageView } = await import(url(path.join(SITE, "js/app.js")));
  const { doc, elem } = fauxDoc();
  const v = new PageView(doc);
  // rendreTout reconstruit la carte : nouvelle carte, nouveau bouton (désactivé ou non).
  let boutonActif = true;
  v.rendreTout = () => {
    for (const e of Object.values(doc.els)) e.isConnected = false;
    const carte = elem({ dataset: { focusCle: "partenaire-geometre" } });
    const b = elem({ parent: carte, disabled: !boutonActif });
    carte.querySelector = () => (b.disabled ? null : b);
    doc.els = { "p-carte-geometre": carte, "p-bouton": b };
  };
  v.rendreTout();
  // 1. Carte d'accord fermée (Échap) : le navigateur a mis le focus sur la page (body).
  v.focusRetour = "partenaire-geometre";
  doc.activeElement = doc.body;
  v.rendre({});
  assert.equal(doc.activeElement, doc.els["p-bouton"], "focus sur le bouton Consulter reconstruit");
  assert.equal(v.focusRetour, null);
  // 2. Autoriser : pendant « Contact en cours… » le bouton est désactivé → la carte reçoit le focus.
  boutonActif = false;
  v.rendre({});
  assert.equal(doc.activeElement, doc.els["p-carte-geometre"]);
  // 3. La réponse arrive : la carte est reconstruite, le focus revient sur le bouton.
  boutonActif = true;
  v.rendre({});
  assert.equal(doc.activeElement, doc.els["p-bouton"]);
  // 4. Focus ailleurs sur la page (pas dans une carte) : rendre() ne le vole pas.
  const autre = elem();
  doc.activeElement = autre;
  v.rendre({});
  assert.equal(doc.activeElement, autre);
  // Les cartes portent la clé et sont focalisables ; le reçu aussi.
  const src = await readFile(path.join(SITE, "js/app.js"), "utf8");
  assert.match(src, /card\.dataset\.focusCle = `partenaire-\$\{p\.id\}`;\s*card\.tabIndex = -1;/);
  assert.match(src, /this\.focusRetour = `partenaire-\$\{p\.id\}`;/);
  assert.match(src, /recu\.focus\(\{ preventScroll: true \}\)/);
  const html = await readFile(path.join(SITE, "index.html"), "utf8");
  assert.match(html, /<div id="recu" [^>]*tabindex="-1"/);
});

test("bug langues : la note « Exemple … chargé » est retraduite au changement de langue", async () => {
  const { PageView } = await import(url(path.join(SITE, "js/app.js")));
  const { MOTS } = await import(url(path.join(SITE, "js/i18n.js")));
  const { doc, elem } = fauxDoc();
  const v = new PageView(doc);
  const note = elem();
  const ex = elem({ textContent: "Bamako: verified land title" });
  doc.els = { "note-exemple": note, "ex-tf": ex };
  v.exempleNote = "ex-tf";
  note.textContent = MOTS.fr.note_exemple("Bamako : titre foncier vérifié");
  v.majNoteExemple("en");
  assert.equal(note.textContent, MOTS.en.note_exemple("Bamako: verified land title"));
  assert.doesNotMatch(note.textContent, /Vérifier|chargé/);
  // Note cachée : rien n'est réécrit.
  note.hidden = true; note.textContent = "x";
  v.majNoteExemple("fr");
  assert.equal(note.textContent, "x");
});

test("bug largeur 320 px : la réquisition (pointillés « …………… » sans coupure) se replie au lieu de faire défiler la page", async () => {
  const css = await readFile(path.join(SITE, "styles.css"), "utf8");
  const regle = css.match(/pre\.requisition \{[^}]*\}/)?.[0] || "";
  assert.match(regle, /white-space: pre-wrap;/);
  assert.match(regle, /overflow-wrap: anywhere;/);
});

test("axe (region) : le bandeau DÉMO est un repère <aside> titré par sa pastille, plus du contenu hors repère", async () => {
  const html = await readFile(path.join(SITE, "index.html"), "utf8");
  assert.match(html, /<aside class="bandeau-demo" aria-labelledby="t-demo-pastille">/);
  assert.doesNotMatch(html, /<div class="bandeau-demo"/);
});
