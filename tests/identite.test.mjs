// Identité signée des partenaires (façon AgentFacts / NANDA) : fiche Ed25519 publiée par chaque
// partenaire dans /.well-known/agent-facts.json, vérifiée par le site principal avec la clé de
// SON registre (config/partners.json) avant la carte d'accord. Aucun appel réseau : les
// partenaires sont servis depuis dist/partners/<clé>/.
import assert from "node:assert/strict";
import { access, readFile, readdir } from "node:fs/promises";
import { createHash, generateKeyPairSync, createPublicKey, sign } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test, { before } from "node:test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.env.PARCELLE_DIST || path.join(ROOT, "dist"));
const SITE = path.join(DIST, "site");
const config = JSON.parse(await readFile(path.join(ROOT, "config/partners.json"), "utf8"));
const PARTNERS = Object.entries(config.partenaires).map(([cle, p]) => ({ cle, ...p, origin: new URL(p.base).origin, dir: path.join(DIST, "partners", cle) }));
const url = (file) => pathToFileURL(file).href;
const readJson = async (file) => JSON.parse(await readFile(file, "utf8"));
const exists = (file) => access(file).then(() => true, () => false);
const clone = (o) => JSON.parse(JSON.stringify(o));

let ID, App, badgeIdentite, ouvrirDialogue, PARTENAIRES, MOTS, SIGNAUX;

before(async () => {
  if (!(await exists(path.join(SITE, "js/identite-signee.js")))) {
    const run = spawnSync(process.execPath, [path.join(ROOT, "scripts/build-sites.mjs"), "--quiet"], { encoding: "utf8", env: process.env });
    assert.equal(run.status, 0, run.stderr || run.stdout);
  }
  ID = await import(url(path.join(SITE, "js/identite-signee.js")));
  ({ App, badgeIdentite, ouvrirDialogue } = await import(url(path.join(SITE, "js/app.js"))));
  ({ PARTENAIRES } = await import(url(path.join(SITE, "js/partners.config.js"))));
  ({ MOTS } = await import(url(path.join(SITE, "js/i18n.js"))));
  ({ SIGNAUX } = await import(url(path.join(SITE, "js/sons.js"))));
});

const fiche = (cle) => readJson(path.join(DIST, "partners", cle, ".well-known/agent-facts.json"));
const attendu = (cle) => ({ origine: new URL(config.partenaires[cle].base).origin, cle: config.partenaires[cle].cle_publique_ed25519 });

/** Sert dist/partners/<clé>/ ; `remplace` substitue une fiche (falsifiée, expirée…). */
function fetcherDist(fetched = [], remplace = {}) {
  return async (u) => {
    fetched.push(u);
    const p = PARTNERS.find((x) => u.startsWith(x.base));
    if (!p) return { ok: false, status: 404, json: async () => null };
    const rel = decodeURIComponent(u.slice(p.base.length));
    if (rel === ".well-known/agent-facts.json" && p.cle in remplace) {
      const r = remplace[p.cle];
      return r === null ? { ok: false, status: 404, json: async () => null } : { ok: true, status: 200, json: async () => clone(r) };
    }
    const file = path.join(p.dir, rel);
    if (!(await exists(file))) return { ok: false, status: 404, json: async () => null };
    return { ok: true, status: 200, json: async () => readJson(file) };
  };
}

test("fiches signées : une par partenaire, commitée, copiée dans dist/.well-known, lisible cross-origin (CORS)", async () => {
  for (const p of PARTNERS) {
    const src = path.join(ROOT, p.dossier, ".well-known/agent-facts.json");
    assert.ok(await exists(src), `${p.cle}: fiche signée commitée`);
    assert.equal(await readFile(path.join(p.dir, ".well-known/agent-facts.json"), "utf8"), await readFile(src, "utf8"), `${p.cle}: copiée telle quelle`);
    const headers = await readFile(path.join(p.dir, "_headers"), "utf8");
    assert.match(headers, /^\/\.well-known\/agent-facts\.json\n {2}Access-Control-Allow-Origin: \*$/m, `${p.cle}: CORS`);
    const id = await readJson(path.join(p.dir, "identite.json"));
    assert.equal(id.fiche_signee, new URL(".well-known/agent-facts.json", p.base).href);
  }
  // Le site principal connaît l'adresse de chaque fiche et la clé ATTENDUE de son registre.
  for (const p of PARTENAIRES) {
    assert.equal(p.fiche_signee, new URL(".well-known/agent-facts.json", p.base).href);
    assert.equal(p.cle_publique, config.partenaires[p.id].cle_publique_ed25519 || null);
  }
});

test("registre de confiance : 3 clés Ed25519 enregistrées, aucune pour le piège ; aucune clé privée dans le dépôt ni dans dist", async () => {
  for (const p of PARTNERS) {
    if (p.cle === "piege") assert.equal(p.cle_publique_ed25519, null);
    else assert.match(p.cle_publique_ed25519, /^[A-Za-z0-9_-]{43}$/);
  }
  const keys = PARTNERS.map((p) => p.cle_publique_ed25519).filter(Boolean);
  assert.equal(new Set(keys).size, keys.length, "une clé distincte par partenaire");
  const gitignore = await readFile(path.join(ROOT, ".gitignore"), "utf8");
  for (const motif of ["*.pem", "*.key", "cles_partenaires/"]) assert.ok(gitignore.split("\n").includes(motif), `.gitignore : ${motif}`);
  const fichiers = [];
  async function walk(d) {
    for (const e of await readdir(d, { withFileTypes: true })) {
      if (["node_modules", ".git"].includes(e.name)) continue;
      const f = path.join(d, e.name);
      if (e.isDirectory()) await walk(f); else fichiers.push(f);
    }
  }
  await walk(ROOT);
  const motif = ["PRIVATE", "KEY-----"].join(" ");
  for (const f of fichiers) {
    assert.ok(!/\.(pem|key)$/.test(f), `fichier de clé dans le dépôt : ${f}`);
    if (/\.(js|mjs|json|md|html|txt)$/.test(f)) assert.ok(!(await readFile(f, "utf8")).includes(motif), `clé privée dans ${f}`);
  }
});

test("contenu AgentFacts : id, rôle, origine, capacités, reçoit / ne reçoit jamais, DÉMO, version, dates (expire ≥ 31/01/2027), empreinte du réseau", async () => {
  for (const p of PARTNERS) {
    const f = await fiche(p.cle);
    const a = f.agent_facts;
    for (const k of ["id", "agent_name", "label", "role", "origin", "capabilities", "receives", "never_receives", "demo", "status", "version", "issued_at", "expires_at", "network", "publisher"]) {
      assert.ok(a[k] !== undefined, `${p.cle}: ${k}`);
    }
    assert.equal(a.origin, p.origin);
    assert.equal(a.agent_name, p.agent);
    assert.equal(a.demo, true);
    assert.match(a.status.fr, /DÉMONSTRATION/);
    assert.match(a.status.en, /DEMO/);
    assert.ok(a.never_receives.fr.includes("téléphone") && a.never_receives.en.includes("phone"));
    assert.ok(Date.parse(a.expires_at) >= Date.parse("2027-01-31T23:59:59Z"), `${p.cle}: expiration`);
    assert.ok(Date.parse(a.issued_at) <= Date.now(), `${p.cle}: émise dans le passé`);
    // La signature engage aussi le réseau d'agents : un .hocon modifié impose de re-signer.
    const net = await readFile(path.join(p.dir, `${p.reseau}.network.json`), "utf8");
    assert.equal(a.network.network_json_sha256, createHash("sha256").update(net).digest("hex"), `${p.cle}: empreinte du réseau à jour (relancez scripts/signer-fiches.mjs)`);
    assert.equal(a.network.url, new URL(p.reseau, p.base).href);
    const manifest = await readJson(path.join(p.dir, "agent-manifest.json"));
    assert.deepEqual(a.capabilities.map((c) => c.name).sort(), [...manifest.actions.agentTools].sort());
    assert.equal(f.signature.alg, "Ed25519");
    assert.match(f.signature.value, /^[A-Za-z0-9_-]{86}$/);
    assert.equal(f.signature.key_id, `ed25519:${createHash("sha256").update(Buffer.from(f.signature.public_key, "base64url")).digest("hex").slice(0, 16)}`);
  }
});

test("vérification : fiche valide → « verifiee » pour domaines, notaire, géomètre (WebCrypto et secours noble-ed25519 d'accord)", async () => {
  for (const cle of ["domaines", "notaire", "geometre"]) {
    const f = await fiche(cle);
    const r = await ID.verifierFiche(f, attendu(cle));
    assert.equal(r.statut, "verifiee", cle);
    assert.equal(r.verifiee, true);
    assert.equal(r.methode, "webcrypto");
    assert.match(r.empreinte, /^[0-9a-f]{4} [0-9a-f]{4} [0-9a-f]{4} [0-9a-f]{4}$/);
    const s = await ID.verifierFiche(f, attendu(cle), { forcerSecours: true });
    assert.equal(s.statut, "verifiee", `${cle} (secours)`);
    assert.equal(s.methode, "noble-ed25519");
  }
});

test("vérification : fiche FALSIFIÉE (modifiée après signature) → « signature_invalide », avec les deux implémentations", async () => {
  const f = await fiche("notaire");
  const g = clone(f);
  g.agent_facts.never_receives.fr = ["numéro de titre"]; // le site prétend maintenant recevoir nom et téléphone
  for (const forcerSecours of [false, true]) {
    assert.equal((await ID.verifierFiche(g, attendu("notaire"), { forcerSecours })).statut, "signature_invalide");
  }
  const h = clone(f);
  h.agent_facts.expires_at = "2030-01-01T00:00:00Z";
  assert.equal((await ID.verifierFiche(h, attendu("notaire"))).statut, "signature_invalide");
  const k = clone(f);
  k.signature.value = k.signature.value.slice(0, -2) + (k.signature.value.endsWith("AA") ? "AB" : "AA");
  assert.equal((await ID.verifierFiche(k, attendu("notaire"))).statut, "signature_invalide");
  // L'ordre des clés ne change rien (forme canonique) : la fiche relue dans un autre ordre reste valide.
  const inverse = { signature: f.signature, agent_facts: Object.fromEntries(Object.entries(f.agent_facts).reverse()) };
  assert.equal((await ID.verifierFiche(inverse, attendu("notaire"))).statut, "verifiee");
});

test("vérification : clé INCONNUE → « cle_inconnue » (piège, clé absente du registre, ou clé d'un autre partenaire)", async () => {
  const piege = await ID.verifierFiche(await fiche("piege"), attendu("piege"));
  assert.equal(piege.statut, "cle_inconnue");
  assert.equal(piege.verifiee, false);
  assert.equal(piege.signee_par_cle_annoncee, true, "le piège signe correctement… avec une clé que personne n'a enregistrée");
  const notaire = await fiche("notaire");
  assert.equal((await ID.verifierFiche(notaire, { origine: attendu("notaire").origine, cle: null })).statut, "cle_inconnue");
  assert.equal((await ID.verifierFiche(notaire, { origine: attendu("notaire").origine, cle: config.partenaires.domaines.cle_publique_ed25519 })).statut, "cle_inconnue");
  // Une fiche qui remplace sa clé par celle du registre sans la clé privée : signature invalide.
  const vol = clone(await fiche("piege"));
  vol.signature.public_key = config.partenaires.notaire.cle_publique_ed25519;
  vol.agent_facts.origin = attendu("notaire").origine;
  assert.equal((await ID.verifierFiche(vol, attendu("notaire"))).statut, "signature_invalide");
});

test("vérification : fiche EXPIRÉE → « expiree » ; pas encore valide ; mauvaise origine ; absente ou injoignable", async () => {
  const f = await fiche("notaire");
  assert.equal((await ID.verifierFiche(f, attendu("notaire"), { maintenant: new Date("2027-04-01T00:00:00Z") })).statut, "expiree");
  assert.equal((await ID.verifierFiche(f, attendu("notaire"), { maintenant: new Date("2026-12-25T00:00:00Z") })).statut, "pas_encore_valide");
  assert.equal((await ID.verifierFiche(f, { origine: attendu("geometre").origine, cle: attendu("notaire").cle })).statut, "origine_differente");
  assert.equal((await ID.verifierFiche(null, attendu("notaire"))).statut, "absente");
  assert.equal((await ID.verifierFiche({ bonjour: 1 }, attendu("notaire"))).statut, "illisible");
  const p = PARTENAIRES.find((x) => x.id === "notaire");
  assert.equal((await ID.lireEtVerifierFiche(p, async () => ({ ok: false, status: 404 }))).statut, "absente");
  assert.equal((await ID.lireEtVerifierFiche(p, async () => { throw new Error("réseau"); })).statut, "absente");
  const lent = await ID.lireEtVerifierFiche(p, () => new Promise(() => {}), { delaiMs: 30 });
  assert.equal(lent.statut, "absente", "délai dépassé : non vérifiée, rien de bloqué en silence");
  // Une fiche fraîchement signée par une clé du test, au même format, est acceptée par la même règle.
  const { privateKey } = generateKeyPairSync("ed25519");
  const pub = createPublicKey(privateKey).export({ type: "spki", format: "der" }).subarray(-32).toString("base64url");
  const faits = { ...clone(f.agent_facts), issued_at: "2026-01-01T00:00:00Z", expires_at: "2027-01-31T23:59:59Z" };
  const neuve = { agent_facts: faits, signature: { alg: "Ed25519", public_key: pub, value: sign(null, Buffer.from(ID.canonique(faits)), privateKey).toString("base64url") } };
  assert.equal((await ID.verifierFiche(neuve, { origine: faits.origin, cle: pub }, { maintenant: new Date("2027-01-31T12:00:00Z") })).statut, "verifiee");
  assert.equal((await ID.verifierFiche(neuve, { origine: faits.origin, cle: pub }, { maintenant: new Date("2027-02-01T00:00:01Z") })).statut, "expiree");
});

test("page : la fiche est vérifiée AVANT la carte d'accord ; notaire vérifié → carte normale, badge, journal et reçu notent « verifiee »", async () => {
  const fetched = [];
  const cartes = [];
  const app = new App({ demanderAccord: async (c) => { cartes.push(c); return "allow"; }, fetcher: fetcherDist(fetched) });
  app.verifier({ type_document: "titre_foncier", date_document: "2015", signataire: "domaines" });
  const res = await app.consulterPartenaire("notaire");
  assert.equal(res.ok, true);
  assert.equal(fetched[0], new URL(".well-known/agent-facts.json", config.partenaires.notaire.base).href, "fiche lue en premier");
  assert.equal(cartes[0].identite.statut, "verifiee");
  assert.equal(cartes[0].renforce, false);
  const st = app.getState();
  const n = st.partenaires.find((p) => p.id === "notaire");
  assert.equal(n.identite.statut, "verifiee");
  assert.equal(n.identite.verifiee, true);
  assert.match(n.identite.empreinte_cle, /^[0-9a-f ]{19}$/);
  assert.equal(st.consentements[0].identite, "verifiee");
  const sc = await app.sceller();
  assert.equal(sc.ok, true);
  assert.equal(app.recu.partenaires.find((p) => p.id === "notaire").identite, "verifiee");
  assert.equal(await App.verifierRecu(app.recu), true);
  app.nouveauDossier();
  assert.equal(app.getState().partenaires.find((p) => p.id === "notaire").identite, null);
});

test("page : fiche falsifiée ou absente → « non vérifiée », confirmation renforcée, mais jamais bloqué en silence", async () => {
  const f = await fiche("geometre");
  const falsifiee = clone(f);
  falsifiee.agent_facts.receives.fr.push("téléphone");
  for (const [nom, remplace, statut] of [["falsifiée", falsifiee, "signature_invalide"], ["absente", null, "absente"]]) {
    const cartes = [];
    const app = new App({ demanderAccord: async (c) => { cartes.push(c); return "allow"; }, fetcher: fetcherDist([], { geometre: remplace }) });
    app.verifier({ type_document: "titre_foncier", date_document: "2015", signataire: "domaines", commune: "Kati" });
    const res = await app.consulterPartenaire("geometre");
    assert.equal(cartes[0].identite.statut, statut, nom);
    assert.equal(cartes[0].renforce, true, `${nom}: confirmation renforcée`);
    assert.equal(res.ok, true, `${nom}: le visiteur qui confirme peut contacter quand même`);
    assert.equal(app.getState().consentements[0].identite, statut);
  }
  // Refus sur la carte renforcée : rien d'autre que la fiche n'est lu.
  const fetched = [];
  const app = new App({ demanderAccord: async () => "decline", fetcher: fetcherDist(fetched) });
  await app.consulterPartenaire("piege");
  assert.deepEqual(fetched, [new URL(".well-known/agent-facts.json", config.partenaires.piege.base).href]);
  assert.equal(app.getState().partenaires.find((p) => p.id === "piege").identite.statut, "cle_inconnue");
});

// ------------------------------------------------------------------ affichage (faux DOM minimal)

function fauxDoc() {
  const creer = (tag) => {
    const e = {
      tagName: tag.toUpperCase(), children: [], className: "", textContent: "", disabled: false, checked: false, type: "", ecoute: {},
      append(...c) { this.children.push(...c); },
      setAttribute(k, v) { this[k] = v; },
      addEventListener(t, f) { (this.ecoute[t] ||= []).push(f); },
      emettre(t, ev = {}) { for (const f of this.ecoute[t] || []) f(ev); },
      showModal() { this.ouvert = true; },
      close(v) { this.returnValue = v; this.emettre("close"); },
      remove() { this.retire = true; },
    };
    return e;
  };
  const tous = (e) => [e, ...e.children.flatMap(tous)];
  const body = creer("body");
  return { createElement: creer, body, tous };
}

test("badge : « Identité vérifiée ✓ » (vert) / « Identité non vérifiée » (rouge), FR/EN ; clic = empreinte courte, émise le, expire le", async () => {
  const doc = fauxDoc();
  const ok = await ID.verifierFiche(await fiche("notaire"), attendu("notaire"));
  const b = badgeIdentite(doc, ok, "fr");
  assert.equal(b.tagName, "DETAILS");
  assert.match(b.className, /badge-identite id-ok/);
  const textes = doc.tous(b).map((e) => e.textContent);
  assert.equal(b.children[0].tagName, "SUMMARY");
  assert.equal(b.children[0].textContent, "Identité vérifiée ✓");
  assert.ok(textes.includes(ok.empreinte));
  assert.ok(textes.includes("26 décembre 2026") && textes.includes("31 mars 2027"), textes.join(" | "));
  const en = badgeIdentite(doc, ok, "en");
  assert.equal(en.children[0].textContent, "Identity verified ✓");
  assert.ok(doc.tous(en).some((e) => e.textContent === "31 March 2027"));
  const ko = badgeIdentite(doc, await ID.verifierFiche(await fiche("piege"), attendu("piege")), "fr");
  assert.match(ko.className, /id-ko/);
  assert.equal(ko.children[0].textContent, "Identité non vérifiée");
  assert.ok(doc.tous(ko).some((e) => /PAS enregistrée/.test(e.textContent)));
  assert.equal(badgeIdentite(doc, ok, "fr", { court: true }).children[0].textContent, "✓ Identité vérifiée");
  // Mêmes clés de textes en français et en anglais.
  assert.deepEqual(Object.keys(MOTS.fr.id_raisons).sort(), Object.keys(MOTS.en.id_raisons).sort());
  // Signaux sonores existants réutilisés (aucun nouveau son, aucun fichier audio).
  const app = await readFile(path.join(SITE, "js/app.js"), "utf8");
  const site = await readFile(path.join(SITE, "site.js"), "utf8");
  assert.match(app, /sons\?\.jouer\(ok_id \? "verifier" : "rouge"\)/);
  assert.match(site, /sons\?\.jouer\(identite\.verifiee \? "verifier" : "rouge"\)/);
  assert.ok(SIGNAUX.verifier && SIGNAUX.rouge);
  const css = await readFile(path.join(SITE, "styles.css"), "utf8");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.badge-identite\.pose[^{]*\{ animation: none/);
});

test("confirmation renforcée : « Contacter quand même » reste grisé tant que la case n'est pas cochée", async () => {
  const doc = fauxDoc();
  const promesse = ouvrirDialogue(doc, { titre: "Contacter ?", phrase: "…", alerte: MOTS.fr.id_alerte, confirmation: MOTS.fr.id_confirmer, oui: MOTS.fr.id_contacter_quand_meme, non: "Refuser", classe: "carte-accord carte-renforcee" });
  const dialog = doc.body.children[0];
  const tous = doc.tous(dialog);
  const oui = tous.find((e) => e.tagName === "BUTTON" && e.textContent === "Contacter quand même");
  const caseC = tous.find((e) => e.tagName === "INPUT" && e.type === "checkbox");
  assert.equal(oui.disabled, true);
  caseC.checked = true;
  caseC.emettre("change");
  assert.equal(oui.disabled, false);
  oui.emettre("click", { isTrusted: true });
  assert.equal(await promesse, true);
  // Sans confirmation demandée (identité vérifiée) : pas de case, bouton actif.
  const doc2 = fauxDoc();
  ouvrirDialogue(doc2, { titre: "t", phrase: "p", oui: "Autoriser", non: "Refuser" });
  const t2 = doc2.tous(doc2.body.children[0]);
  assert.ok(!t2.some((e) => e.tagName === "INPUT"));
  assert.equal(t2.find((e) => e.textContent === "Autoriser").disabled, false);
});

test("conseiller IA : fiche vérifiée après le « oui » de la carte du runtime et avant le contact (P5), badge, confirmation renforcée ; runtime et manifeste inchangés", async () => {
  const site = await readFile(path.join(SITE, "site.js"), "utf8");
  const corps = site.slice(site.indexOf("static async consent(info)"));
  // Rien ne part vers un partenaire avant la question (§3.2) ; un « non » ne lit même pas la fiche.
  assert.ok(corps.indexOf("defaultConsent(info)") < corps.indexOf("verifierIdentite(info?.peerOrigin)"), "question d'abord");
  assert.match(corps, /if \(decision !== "decline"\) \{\s*try \{\s*identite = await App\.page\.verifierIdentite/);
  assert.match(corps, /badgeOnConsentCard\(identite\)/);
  assert.match(corps, /if \(identite && !identite\.verifiee && decision !== "decline"\)/);
  // Le runtime publié est celui du skill, octet pour octet.
  const skill = path.join(ROOT, "tools/agentify-website/runtime");
  for (const f of await readdir(skill)) {
    if (!f.endsWith(".js")) continue;
    assert.equal(await readFile(path.join(SITE, "runtime", f), "utf8"), await readFile(path.join(skill, f), "utf8"), f);
  }
  // Aucune nouvelle origine ni nouvel outil dans le manifeste (règles M5 / N9 inchangées).
  const m = await readJson(path.join(SITE, "agent-manifest.json"));
  assert.deepEqual(m.allowed_peers.sort(), PARTNERS.map((p) => p.origin).sort());
  assert.equal(m.actions.agentTools.length, 9);
  assert.equal(m.peer_policy.mode, "closed");
  // L'implémentation de secours est vendored sous licence MIT, chargée seulement si besoin.
  const vendor = await readFile(path.join(SITE, "js/vendor/noble-ed25519.js"), "utf8");
  assert.match(vendor, /MIT License/);
  assert.match(await readFile(path.join(SITE, "js/vendor/LICENSE-noble-ed25519.txt"), "utf8"), /Paul Miller/);
  const mod = await readFile(path.join(SITE, "js/identite-signee.js"), "utf8");
  assert.match(mod, /import\("\.\/vendor\/noble-ed25519\.js"\)/);
  assert.ok(!/^import .*noble/m.test(mod), "pas d'import statique du secours");
});

test("signer-fiches.mjs : exige un dossier de clés HORS du dépôt ; le build n'en a pas besoin", async () => {
  const sans = spawnSync(process.execPath, [path.join(ROOT, "scripts/signer-fiches.mjs")], { encoding: "utf8", env: { ...process.env, PARCELLE_CLES: "" } });
  assert.notEqual(sans.status, 0);
  assert.match(sans.stderr, /dossier des clés privées/);
  const dedans = spawnSync(process.execPath, [path.join(ROOT, "scripts/signer-fiches.mjs"), "--cles", path.join(ROOT, "config")], { encoding: "utf8" });
  assert.notEqual(dedans.status, 0);
  assert.match(dedans.stderr, /HORS du dépôt/);
  const build = await readFile(path.join(ROOT, "scripts/build-sites.mjs"), "utf8");
  assert.ok(!/\.pem|createPrivateKey|PARCELLE_CLES/.test(build), "le build ne lit aucune clé privée");
});
