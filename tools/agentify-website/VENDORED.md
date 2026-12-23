# Vendored copy — agentify-website skill

Copied unchanged from https://github.com/cognizant-ai-labs/agentic-web (`skills/agentify-website/`),
commit `1dea725bfd77e2a6cdeca13eea3547ad7672fabe` (2026-12-22). Licence Apache 2.0
(`LICENSE-agentic-web.txt`; the runtime keeps its own `runtime/LICENSE.txt`).

Used by `scripts/build-sites.mjs`:
- `runtime/` is copied unchanged into `site/` and into each `partners/*-demo/` folder;
- `scripts/build_network.mjs` turns each `.hocon` into `<network>.network.json` and writes the
  discovery files and the action bridge;
- `scripts/serve_site.mjs` serves a folder locally with the CORS headers;
- `scripts/check_partner.mjs` checks a partner network the way a caller does;
- `templates/tests/` stubs are copied into each site's `tests/`.

Do not edit these files; re-copy them from upstream to update.
