// Signe la fiche d'identité (façon AgentFacts) de chaque partenaire de DÉMO :
//   partners/<dossier>/.well-known/agent-facts.json = { agent_facts, signature }
// Signature Ed25519 (node:crypto) sur la forme canonique de agent_facts (clés triées, aucun
// espace : js/identite-signee.js). Les fiches signées sont COMMITÉES ; le build les copie et
// n'a jamais besoin des clés privées.
//
// LES CLÉS PRIVÉES NE VONT JAMAIS DANS LE DÉPÔT. Elles sont lues dans un dossier hors dépôt :
//   node scripts/signer-fiches.mjs --cles /chemin/vers/cles_partenaires
//   PARCELLE_CLES=/chemin node scripts/signer-fiches.mjs
// Le dossier contient <clé>.pem (PKCS#8, chmod 600) : domaines.pem, notaire.pem, ...
//
// Options :
//   --generer            crée les clés manquantes (jamais d'écrasement) et affiche les clés
//                        publiques à mettre dans config/partners.json (cle_publique_ed25519)
//   --emis-le <ISO>      date d'émission (défaut : maintenant)
//   --expire-le <ISO>    date d'expiration (défaut : 2027-03-31T23:59:59Z ; ≥ 2027-01-31 exigé)
//   --seulement <clé>    ne signer qu'un partenaire
//
// Le site piège est signé avec SA clé, que le registre (config/partners.json) n'enregistre
// pas : le site principal l'affiche « Identité non vérifiée ». C'est voulu.

import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { agentFacts } from "./identites.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXPIRATION_MINIMALE = Date.parse("2027-01-31T23:59:59Z");

function arg(nom) {
  const i = process.argv.indexOf(nom);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function existe(f) {
  return stat(f).then(() => true, () => false);
}

function publiqueBrute(cleObjet) {
  return createPublicKey(cleObjet).export({ type: "spki", format: "der" }).subarray(-32);
}

async function main() {
  const dossierCles = arg("--cles") || process.env.PARCELLE_CLES;
  if (!dossierCles) throw new Error("Indiquez le dossier des clés privées : --cles <chemin> ou PARCELLE_CLES=<chemin>.");
  const clesAbs = path.resolve(dossierCles);
  if (clesAbs === ROOT || clesAbs.startsWith(ROOT + path.sep)) throw new Error("Le dossier des clés privées doit être HORS du dépôt.");
  const config = JSON.parse(await readFile(path.join(ROOT, "config/partners.json"), "utf8"));
  const cles = arg("--seulement") ? [arg("--seulement")] : Object.keys(config.partenaires);

  if (process.argv.includes("--generer")) {
    await mkdir(clesAbs, { recursive: true, mode: 0o700 });
    await chmod(clesAbs, 0o700);
    for (const cle of cles) {
      const f = path.join(clesAbs, `${cle}.pem`);
      if (!(await existe(f))) {
        const { privateKey } = generateKeyPairSync("ed25519");
        await writeFile(f, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
      }
      await chmod(f, 0o600);
      const brut = publiqueBrute(createPrivateKey(await readFile(f, "utf8")));
      console.log(`${cle}\t${brut.toString("base64url")}\t${createHash("sha256").update(brut).digest("hex").slice(0, 16)}`);
    }
    return;
  }

  const emisLe = new Date(arg("--emis-le") || Date.now()).toISOString().replace(/\.\d{3}Z$/, "Z");
  const expireLe = new Date(arg("--expire-le") || "2027-03-31T23:59:59Z").toISOString().replace(/\.\d{3}Z$/, "Z");
  if (Date.parse(expireLe) < EXPIRATION_MINIMALE) throw new Error("La date d'expiration doit être au moins le 31/01/2027.");

  // Construit dans un dossier temporaire pour lire l'empreinte de chaque réseau et ses outils.
  const tmp = await mkdtemp(path.join(os.tmpdir(), "pf-signer-"));
  process.env.PARCELLE_DIST = tmp;
  process.argv.push("--quiet");
  const build = await import(pathToFileURL(path.join(ROOT, "scripts/build-sites.mjs")).href);
  try {
    await build.main();
    const { canonique } = await import(pathToFileURL(path.join(tmp, "site/js/identite-signee.js")).href);
    for (const cle of cles) {
      const p = config.partenaires[cle];
      if (!p) throw new Error(`Partenaire inconnu : ${cle}`);
      const out = path.join(tmp, "partners", cle);
      const networkText = await readFile(path.join(out, `${p.reseau}.network.json`), "utf8");
      const manifest = JSON.parse(await readFile(path.join(out, "agent-manifest.json"), "utf8"));
      const faits = agentFacts(cle, p, {
        networkUrl: build.partnerNetworkUrl(p),
        networkSha256: createHash("sha256").update(networkText).digest("hex"),
        capacites: manifest.actions.agentTools,
        emisLe,
        expireLe,
      });
      const privee = createPrivateKey(await readFile(path.join(clesAbs, `${cle}.pem`), "utf8"));
      const brut = publiqueBrute(privee);
      const valeur = sign(null, Buffer.from(canonique(faits), "utf8"), privee);
      const fiche = {
        agent_facts: faits,
        signature: {
          alg: "Ed25519",
          key_id: `ed25519:${createHash("sha256").update(brut).digest("hex").slice(0, 16)}`,
          public_key: brut.toString("base64url"),
          canonicalization: "UTF-8 JSON of agent_facts, object keys sorted at every level, no whitespace",
          signed_field: "agent_facts",
          value: valeur.toString("base64url"),
        },
        trust_note: "Do not trust public_key on its own: a verifier must compare it with the key it already holds for this origin (Parcelle Fiable: config/partners.json).",
      };
      const dest = path.join(ROOT, p.dossier, ".well-known/agent-facts.json");
      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(dest, JSON.stringify(fiche, null, 2) + "\n");
      const enregistree = p.cle_publique_ed25519 === fiche.signature.public_key;
      console.log(`${cle}: ${path.relative(ROOT, dest)} signée (${fiche.signature.key_id})${enregistree ? "" : " — clé NON enregistrée dans config/partners.json"}`);
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exitCode = 1;
});
