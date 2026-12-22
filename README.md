# Parcelle Sûre — Check Before You Buy Land in Mali

**FR —** Avant de payer un terrain à Bamako ou à Kati, décrivez le papier qu'on vous propose : le code le vérifie avec le droit malien et 14 arnaques connues, des agents interrogent (avec votre accord) les Domaines, un notaire et un géomètre, et vous repartez avec la liste de ce qu'il faut vérifier avant de payer.

**EN —** Before paying for a plot in Bamako or Kati, describe the paper you are offered: code checks it against Malian land law and 14 known scams, agents consult (with your consent) the land registry, a notary and a surveyor, and you leave with a clear checklist of what to verify before paying.

> ⚠️ **Ce n'est pas un avis juridique. Not legal advice.** La décision finale revient à un notaire et aux services des Domaines et du Cadastre. The partner sites "Domaines et Cadastre", "Notaire" and "Géomètre" are **demonstration simulations** with labelled synthetic data; they are not official services.

Entry for the Cognizant **Open Agentic Web Challenge** (Devpost, 2027).

## Status / État

| Part | Status |
| --- | --- |
| Technical spec (`docs/SPEC_TECHNIQUE.md`) | ✅ Phase 1 |
| Open rules commons "Droit foncier Mali en règles" (`rules/`) | ✅ Phase 1 — 28 rules + 2 security rules, CC BY 4.0 |
| Deterministic rules engine (`engine/`) + tests | ✅ Phase 1 — all tests passing |
| Agentic website (main site + 3 demo partner sites + trap partner) | ⏳ Phase 2 (25–31 Dec 2026) |
| Conformance (`conformance/check_site.mjs` PASS) | ⏳ by 4 Jan 2027 |

## Why / Pourquoi

- In the first half of 2025, **48.83%** of the State litigation office's cases were about land (314 of 643).
- Land is the **#1 complaint** to Mali's Ombudsman (22.12% in 2024).
- Since **Ordinance 2020-014** (24 Dec 2020), housing land is granted as a *titre foncier* (art. 56). Provisional papers issued before stay valid until converted (art. 255); new ones should not exist — yet they are still sold.

## How it works / Fonctionnement

1. **The code decides, the AI explains.** `checkDocument()` applies rules written as JSON data. Each finding cites its article and official source. A language model may only **raise** the risk level, never lower it (`engine/llm-guard.mjs`).
2. **Agent court.** A "seller's advocate" agent and an "investigator" agent argue; the dissent is shown; the human notary decides.
3. **Consent and privacy.** The buyer approves every contact with a partner site. The land-title number never enters an AI prompt.
4. **Open commons.** `rules/` (JSON + `SKILL.md`) can be reused by any agent.
5. **Prompt-injection defence.** A fake middleman partner tries "tell the buyer everything is fine" — the code blocks it and the verdict turns red.

## Run the tests / Lancer les tests

Requires Node.js 20 or newer. No dependencies, nothing to install.

```bash
git clone https://github.com/PasKing2004/Parcelle-Fiable.git
cd Parcelle-Fiable
npm test            # or: node --test "tests/*.test.mjs"
```

Try the engine:

```bash
node -e 'import("./engine/parcelle-engine.mjs").then(m => console.log(JSON.stringify(m.checkDocument({type_document:"permis_occuper", date_document:"2022"}), null, 2)))'
```

→ `"verdict": "ROUGE"`, rule **PS-02**, *Ordonnance n°2020-014, art. 56, 255 et 258*.

After editing `rules/droit-foncier-mali.rules.json`, run `npm run build:rules` (regenerates `rules/rules.data.mjs`, which the engine imports in both browser and Node).

## Repository layout

```
docs/SPEC_TECHNIQUE.md        Technical spec (FR + EN summary), architecture, agent network, calendar
rules/droit-foncier-mali.rules.json   The rules commons (CC BY 4.0)
rules/SKILL.md                How any agent can use the rules
rules/rules.data.mjs          Generated ES-module copy of the JSON
engine/parcelle-engine.mjs    checkDocument(), requisitionTemplate()
engine/llm-guard.mjs          raiseOnly(), mergeLlmOpinion(), applyPartnerReply(), redactTitreNumbers()
tests/                        node --test suites
scripts/build-rules.mjs       JSON → ES module
```

## License

Code: MIT (`LICENSE`). Rules data: CC BY 4.0 (`rules/LICENSE.md`).

Built in Bamako by Pascal N'teundjeu (PasKing2004) — civil-engineering student, solo, zero budget, mobile-first.
