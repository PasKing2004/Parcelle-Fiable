import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import RULESET from "../rules/rules.data.mjs";

const json = JSON.parse(readFileSync(new URL("../rules/droit-foncier-mali.rules.json", import.meta.url), "utf8"));

test("rules.data.mjs est à jour avec le JSON (lancer npm run build:rules)", () => {
  assert.deepEqual(RULESET, json);
});

test("Chaque règle a id, condition, verdict, explication FR/EN, article et source officielle", () => {
  for (const r of json.rules) {
    assert.match(r.id, /^PS-\d{2}$/);
    assert.ok(["ROUGE", "ORANGE", "VERT"].includes(r.severity), r.id);
    assert.ok(r.condition && typeof r.condition === "object", r.id);
    assert.ok(r.explanation.fr.length > 20 && r.explanation.en.length > 20, r.id);
    assert.ok(r.article.length > 5, r.id);
    assert.ok(json.sources[r.source], `${r.id}: source ${r.source}`);
    assert.match(json.sources[r.source].url, /^https:\/\//, r.id);
    for (const s of r.extra_sources) assert.ok(json.sources[s], `${r.id}: ${s}`);
    for (const c of r.checklist) assert.ok(json.checklist_items[c], `${r.id}: ${c}`);
  }
});

test("Identifiants de règles uniques", () => {
  const ids = json.rules.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("Les 10 règles de détection automatique du catalogue sont couvertes", () => {
  const covered = new Set(json.rules.map((r) => r.catalogue_auto_rule).filter((x) => x !== null));
  for (let i = 1; i <= 10; i++) assert.ok(covered.has(i), `règle auto ${i}`);
});

test("Les 14 schémas d'arnaque du catalogue sont reliés à au moins une règle", () => {
  const covered = new Set(json.rules.flatMap((r) => r.catalogue_patterns));
  for (let i = 1; i <= 14; i++) assert.ok(covered.has(i), `schéma ${i}`);
});

test("Les bases du droit sont présentes : art. 56, 255, 190 et la notification", () => {
  const arts = json.rules.map((r) => r.article).join(" | ");
  assert.match(arts, /art\. 56/);
  assert.match(arts, /255/);
  assert.match(arts, /190/);
  assert.ok(json.rules.some((r) => r.condition.field === "type_document" && r.condition.eq === "notification"));
});

test("Toutes les URL de sources sont en https", () => {
  for (const [k, s] of Object.entries(json.sources)) assert.match(s.url, /^https:\/\//, k);
});

test("Licence ouverte déclarée (CC BY 4.0)", () => {
  assert.equal(json.license, "CC-BY-4.0");
});
