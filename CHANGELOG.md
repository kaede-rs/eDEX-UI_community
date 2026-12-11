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

### Phase 2 — CJS-safe bumps + nanoid pilot + first unit tests

- Bumps, one per commit, each verified: systeminformation 5.9.7 -> 5.33.34,
  mime-types 2.1.33 -> 3.0.2 (root + src; works under Electron 12 / Node
  14.16 despite its `engines: node >=18` declaration — verified by running
  it there), smoothie 1.35.0 -> 1.36.1, tail 2.2.4 -> 2.2.6, howler
  2.2.3 -> 2.2.4, ws 7.5.5 -> 8.23.2.
- ws 8 delivers every frame as a Buffer, even text frames (verified by
  loopback test); the terminal handler now decodes Buffer -> string before
  `tty.write()`, restoring exact ws 7 semantics.
- nanoid dropped entirely (option i, modified): IDs are runtime-only
  (verified by grep — nothing persisted), and `crypto.randomUUID()` does
  not exist on Electron 12's Node 14.16, so the shared
  `src/lib/generateId()` uses `crypto.randomBytes(16).toString("hex")`.
- First unit tests: `node:test` harness, `npm run test:unit`
  (8 pass: matchIcon golden cases + generateId contract), CI `test-unit`
  job added as a gate. The old snyk `npm test` flow is preserved as
  `audit:snyk` (opt-in, never a gate).
- Not bumped: color, Electron (stays 12), xterm / pdfjs-dist /
  augmented-ui (later phases). Launch state unchanged from Phase 1
  (black screen, node-pty missing-module errors only).

## [2.2.8] — Upstream, archived

- Last upstream release. See the upstream repository for earlier history.
