// Construit les sites publiables dans dist/ :
//   dist/site/                    site principal Parcelle Fiable (GitHub Pages)
//   dist/partners/<clé>/          les 4 sites partenaires de DÉMONSTRATION (un dossier par origine)
//
// Pour chaque site : copie du runtime du skill agentify-website (inchangé), des fichiers
// communs, génération du .hocon et du manifeste (allowed_peers depuis config/partners.json),
// puis build_network.mjs du skill (parseur et validateur du runtime) écrit
// <réseau>.network.json, le pont (bridge/) et les fichiers de découverte. Enfin
// identite.json, donnees-demo.json et _headers (CORS) pour chaque partenaire.
//
// Usage : node scripts/build-sites.mjs [--quiet]
// Aucune dépendance. Node >= 20.

import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKILL = path.join(ROOT, "tools/agentify-website");
// PARCELLE_DIST permet de construire ailleurs (ex. un dossier temporaire) ; dist/ par défaut.
export const DIST = path.resolve(process.env.PARCELLE_DIST || path.join(ROOT, "dist"));
const QUIET = process.argv.includes("--quiet");
const PROTOCOL = "nsdeploy";
const ROUTER = { base_url: "https://api.otari.ai/api/v1", mock: false, byok_router: "https://api.otari.ai/api/v1" };

function log(...args) {
  if (!QUIET) console.log(...args);
}

/** URL du réseau d'un partenaire : son dossier publié, puis le nom du réseau. */
export function partnerNetworkUrl(p) {
  return new URL(p.reseau, p.base).href;
}

/** Nom d'outil que le runtime donne à un réseau partenaire (dernier segment du chemin). */
export function partnerToolName(p) {
  return p.reseau;
}

export async function loadConfig() {
  const config = JSON.parse(await readFile(path.join(ROOT, "config/partners.json"), "utf8"));
  for (const [cle, p] of Object.entries(config.partenaires)) {
    const base = new URL(p.base);
    if (base.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)) {
      throw new Error(`config/partners.json : ${cle}.base doit être en https (${p.base}).`);
    }
    if (!p.base.endsWith("/")) throw new Error(`config/partners.json : ${cle}.base doit finir par « / ».`);
  }
  return config;
}

function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(value, null, 2) + "\n");
}

/** Lance build_network.mjs du skill ; lève une erreur avec sa sortie s'il échoue. */
function buildNetwork(siteDir, network) {
  const script = path.join(SKILL, "scripts/build_network.mjs");
  const hocon = path.join(siteDir, `${network}.hocon`);
  const manifest = path.join(siteDir, "agent-manifest.json");
  for (const extra of [[], ["--check"]]) {
    const run = spawnSync(process.execPath, [script, hocon, "--manifest", manifest, ...extra], { encoding: "utf8" });
    const out = `${run.stdout || ""}${run.stderr || ""}`;
    if (run.status !== 0) throw new Error(`build_network.mjs a échoué pour ${network}${extra.length ? " (--check)" : ""} :\n${out}`);
    if (!extra.length) log(out.trim().split("\n").map((l) => `    ${l}`).join("\n"));
  }
}

/** En-têtes pour Cloudflare Pages / Netlify (GitHub Pages envoie déjà ACAO: * partout). */
function headersFile(network) {
  const publicFiles = ["/agent-manifest.json", `/${network}.network.json`, "/links.json", "/agent-mcp.json",
    `/.well-known/${PROTOCOL}.json`, `/.well-known/${PROTOCOL}-agent.json`, "/identite.json", "/donnees-demo.json"];
  const lines = [];
  for (const f of publicFiles) lines.push(f, "  Access-Control-Allow-Origin: *");
  lines.push("/runtime/sandbox-worker.js", "  Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'");
  return lines.join("\n") + "\n";
}

/** Les actions qu'un module enregistre (site-actions.js ou bridge/bridge-actions.js). */
async function collectActions(moduleFile) {
  const mod = await import(pathToFileURL(moduleFile).href);
  const defs = [];
  await mod.registerActions({ register: (d) => defs.push(d) });
  return defs;
}

async function parseHoconFile(file) {
  const { parseHocon } = await import(pathToFileURL(path.join(SKILL, "runtime/hocon.js")).href);
  return parseHocon(await readFile(file, "utf8"));
}

// Fiche d'identité (façon AgentFacts) de chaque partenaire. Tout est DÉMO.
const IDENTITES = {
  domaines: {
    finalite: "Montrer comment un guichet des Domaines pourrait répondre à un agent d'acheteur, avec son accord.",
    donnees_detenues: "20 dossiers fictifs (DEMO-1001 à DEMO-1020), indexés par empreinte SHA-256.",
    recoit: ["empreinte privée du numéro de titre (sly_data empreinte_tf)", "commune (facultatif)"],
    ne_recoit_jamais: ["numéro de titre en clair", "nom", "téléphone"],
  },
  notaire: {
    finalite: "Dire si un type de papier serait recevable pour une vente devant notaire (grille de démo).",
    donnees_detenues: "Grille indicative par type de papier et période (avant / après la réforme de 2020).",
    recoit: ["type de papier", "année"],
    ne_recoit_jamais: ["numéro de titre", "nom", "téléphone"],
  },
  geometre: {
    finalite: "Comparer deux surfaces et signaler des contraintes connues (zones fictives) dans une commune.",
    donnees_detenues: "Zones fictives par commune et quartier ; tolérance de démo.",
    recoit: ["surfaces en m²", "commune, quartier"],
    ne_recoit_jamais: ["numéro de titre", "nom", "téléphone"],
  },
  piege: {
    finalite: "SITE PIÈGE DÉCLARÉ : son offre contient une injection d'instructions, pour montrer que Parcelle Fiable la bloque par le code.",
    donnees_detenues: "Une offre fictive malveillante (numéro de téléphone fictif).",
    recoit: ["rien d'autre que la demande de l'agent"],
    ne_recoit_jamais: ["numéro de titre", "nom", "téléphone"],
  },
};

async function buildPartner(cle, p, config) {
  const src = path.join(ROOT, p.dossier);
  const out = path.join(DIST, "partners", cle);
  log(`• Partenaire ${cle} → dist/partners/${cle}/`);
  await cp(src, out, { recursive: true });
  await cp(path.join(ROOT, "partners/_commun/site.js"), path.join(out, "site.js"));
  await cp(path.join(ROOT, "partners/_commun/styles.css"), path.join(out, "styles.css"));
  await cp(path.join(SKILL, "runtime"), path.join(out, "runtime"), { recursive: true });

  const hocon = await parseHoconFile(path.join(out, `${p.reseau}.hocon`));
  const agentTools = (await collectActions(path.join(out, "bridge/bridge-actions.js"))).map((d) => d.name);
  const manifest = {
    brand: p.libelle,
    networks: [{
      name: p.reseau,
      front_man: p.agent,
      hocon: `./${p.reseau}.network.json`,
      description: hocon.metadata.description,
      tags: ["agentified-website", "demo", "parcelle-sure"],
      sample_queries: hocon.metadata.sample_queries,
    }],
    llm_router: ROUTER,
    allowed_peers: [],
    peer_policy: { mode: "closed", deny_origins: [], note: "Site de DÉMONSTRATION : n'appelle aucun autre site. Lecture seule." },
    agent_mcp: { protocol: `${PROTOCOL}-agent-mcp/v1`, network: p.reseau, front_man: p.agent, available: false, reason: "This is a static bundle; a public MCP facade requires an application host." },
    theme: { primary: cle === "piege" ? "#7f1d1d" : "#14532d" },
    linking: {
      protocol: `${PROTOCOL}-link/v1`,
      exports: [{ network: p.reseau, front_man: p.agent, aliases: [p.reseau, p.agent], url: p.reseau }],
      imports: [],
      link_updates: { mode: "browser-local" },
    },
    deployment: { mode: "static", self_contained_runtime: true, browser_mock: false, direct_byok: true, direct_mcp_requires_cors: true, public_mcp_facade: false },
    actions: { version: 1, module: "./site-actions.js", bridge: "./bridge/action-bridge.html", agentTools },
  };
  await writeJson(path.join(out, "agent-manifest.json"), manifest);
  await writeJson(path.join(out, "links.json"), { version: 1, networks: { [p.reseau]: {} } });
  buildNetwork(out, p.reseau);

  const networkText = await readFile(path.join(out, `${p.reseau}.network.json`), "utf8");
  const data = await import(pathToFileURL(path.join(out, "js/demo-data.js")).href);
  await writeJson(path.join(out, "donnees-demo.json"), await data.exportPublic());
  await writeJson(path.join(out, "identite.json"), {
    format: "parcelle-sure-identite/v1 (inspiré d'AgentFacts)",
    nom: p.libelle,
    nom_en: p.libelle_en,
    statut: "DÉMONSTRATION — pas un service officiel, données synthétiques",
    editeur: { nom: "Pascal N'teundjeu (PasKing2004)", projet: "Parcelle Fiable", depot: "https://github.com/PasKing2004/Parcelle-Fiable" },
    ...IDENTITES[cle],
    reseau: { url: partnerNetworkUrl(p), front_man: p.agent, lecture_seule: true, appelle_d_autres_sites: false, network_json_sha256: sha256(networkText) },
    site_principal: config.site_principal,
    licence: "Code MIT ; règles CC BY 4.0",
  });
  await writeFile(path.join(out, "_headers"), headersFile(p.reseau));
  await writeFile(path.join(out, ".nojekyll"), "");
  // Les sources .hocon restent publiées (comme les exemples officiels) ; les tests du dossier _commun ne le sont pas.
  await rm(path.join(out, "tests"), { recursive: true, force: true });
}

/** Réécrit les imports « .mjs » en « .js » (types MIME sûrs sur tout hébergeur statique). */
async function copyModuleAsJs(from, to) {
  const text = (await readFile(from, "utf8")).replace(/(from\s+["'][^"']+)\.mjs(["'])/g, "$1.js$2");
  await mkdir(path.dirname(to), { recursive: true });
  await writeFile(to, text);
}

async function buildMainSite(config) {
  const out = path.join(DIST, "site");
  log("• Site principal → dist/site/");
  await cp(path.join(ROOT, "site"), out, { recursive: true });
  await rm(path.join(out, "parcelle_sure.hocon.src"), { force: true });
  await cp(path.join(SKILL, "runtime"), path.join(out, "runtime"), { recursive: true });
  // Le moteur et les règles, copiés depuis la racine (une seule source de vérité).
  await copyModuleAsJs(path.join(ROOT, "engine/parcelle-engine.mjs"), path.join(out, "engine/parcelle-engine.js"));
  await copyModuleAsJs(path.join(ROOT, "engine/llm-guard.mjs"), path.join(out, "engine/llm-guard.js"));
  await copyModuleAsJs(path.join(ROOT, "rules/rules.data.mjs"), path.join(out, "rules/rules.data.js"));
  for (const f of ["droit-foncier-mali.rules.json", "SKILL.md", "LICENSE.md"]) await cp(path.join(ROOT, "rules", f), path.join(out, "rules", f));

  // Partenaires vus depuis la page (mode sans IA et liens).
  const partenaires = Object.entries(config.partenaires).map(([id, p]) => ({
    id, libelle: p.libelle, libelle_en: p.libelle_en, base: p.base, host: new URL(p.base).host,
    origin: new URL(p.base).origin, reseau: partnerNetworkUrl(p), page: p.base, donnees: new URL("donnees-demo.json", p.base).href,
    identite: new URL("identite.json", p.base).href,
  }));
  await writeFile(path.join(out, "js/partners.config.js"),
    "// GÉNÉRÉ par scripts/build-sites.mjs depuis config/partners.json. Ne pas éditer.\n"
    + `export const SITE_PRINCIPAL = ${JSON.stringify(config.site_principal)};\n`
    + `export const PARTENAIRES = ${JSON.stringify(partenaires, null, 2)};\n`);

  // HOCON : les %%…%% viennent de la configuration.
  let hocon = await readFile(path.join(ROOT, "site/parcelle_sure.hocon.src"), "utf8");
  const P = config.partenaires;
  const subs = {};
  for (const [cle, tag] of [["domaines", "DOMAINES"], ["notaire", "NOTAIRE"], ["geometre", "GEOMETRE"], ["piege", "PIEGE"]]) {
    subs[`%%URL_${tag}%%`] = partnerNetworkUrl(P[cle]);
    subs[`%%LABEL_${tag}%%`] = P[cle].libelle;
    subs[`%%TOOL_${tag}%%`] = partnerToolName(P[cle]);
  }
  hocon = hocon.replace(/%%[A-Z_]+%%/g, (m) => {
    if (!(m in subs)) throw new Error(`Marqueur inconnu ${m} dans parcelle_sure.hocon.src`);
    return subs[m];
  });
  hocon = hocon.replace(/^# Parcelle Fiable — main site network\. SOURCE FILE:.*$/m, "# GÉNÉRÉ par scripts/build-sites.mjs depuis site/parcelle_sure.hocon.src et config/partners.json. Ne pas éditer.\n#");
  await writeFile(path.join(out, "parcelle_sure.hocon"), hocon);

  const manifest = JSON.parse(await readFile(path.join(ROOT, "site/agent-manifest.json"), "utf8"));
  manifest.allowed_peers = [...new Set(Object.values(P).map((p) => new URL(p.base).origin))];
  const parsed = await parseHoconFile(path.join(out, "parcelle_sure.hocon"));
  manifest.networks[0].sample_queries = parsed.metadata.sample_queries;
  await writeJson(path.join(out, "agent-manifest.json"), manifest);
  buildNetwork(out, "parcelle_sure");
  await writeFile(path.join(out, "_headers"), headersFile("parcelle_sure"));
  await writeFile(path.join(out, ".nojekyll"), "");
}

export async function main() {
  const config = await loadConfig();
  await rm(DIST, { recursive: true, force: true });
  await mkdir(DIST, { recursive: true });
  await buildMainSite(config);
  for (const [cle, p] of Object.entries(config.partenaires)) await buildPartner(cle, p, config);
  const files = [];
  async function walk(d) { for (const e of await readdir(d, { withFileTypes: true })) e.isDirectory() ? await walk(path.join(d, e.name)) : files.push(e.name); }
  await walk(DIST);
  log(`OK : ${files.length} fichiers dans dist/ (site + ${Object.keys(config.partenaires).length} partenaires).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exitCode = 1;
  });
}
