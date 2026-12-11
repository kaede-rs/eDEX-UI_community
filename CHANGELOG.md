# Changelog

All notable changes to this fork are documented here. Upstream history ends at
v2.2.8 (GitSquared/edex-ui, archived Oct 18th, 2021); this file starts there.

## [Unreleased]

### Phase 1 — Tooling baseline (Approach C, Electron)

- Node 24 pinned (`.nvmrc`, `engines >=24 <25`, `.npmrc` `engine-strict`).
- ESLint 10.17.0 flat config + Prettier 3.10.2 + EditorConfig; `npm run lint`,
  `npm run format` / `format:check` added. `eslint-config-prettier` is
  deliberately not used (conflicting secondary reports about 10.1.9; the
  ESLint recommended set has almost no formatting rules to clash with).
- TypeScript 5.9.3 groundwork: strict `tsconfig.json` (`tsc --noEmit`);
  no JavaScript has been converted yet.
- CI: new `.github/workflows/ci.yml` (lint + Linux x64 AppImage build on
  pinned ubuntu-24.04); stale `build-binaries.yaml` (Node 14, actions v1/v2,
  ia32/armv7l) removed; CodeQL v1 -> v4.
- Fork/PR tooling: CONTRIBUTING.md, PR template, YAML issue forms,
  Dependabot (npm for `/` and `/src`, GitHub Actions).
- Lint baseline: `eslint --fix` applied; 4 latent bugs fixed
  (`terminal.class.js` paste used undefined `remote`,
  `keyboard.class.js` shell shortcuts used bare `writelr`/`write` instead of
  strings, `fuzzyFinder.class.js` used `path` without requiring it,
  `docReader.class.js` called bare `renderPage` instead of `this.renderPage`).
- Baseline screenshots: partial — the pristine app launches under Xvfb but
  renders a black screen in this VM because `node-pty` 0.10.1 cannot be
  built for Electron 12 on a Node 24 host (see `LEDGER.md` and
  `docs/baseline-screenshots/01-boot.png`).

## [2.2.8] — Upstream, archived

- Last upstream release. See the upstream repository for earlier history.
