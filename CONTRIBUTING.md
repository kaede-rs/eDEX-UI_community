# Contributing to eDEX-UI Community

> **Fork status: eDEX-UI Community ([kaede-rs/eDEX-UI_community](https://github.com/kaede-rs/eDEX-UI_community)) is an unofficial fork; the upstream project ([GitSquared/edex-ui](https://github.com/GitSquared/edex-ui)) was archived on Oct 18th, 2021 and is no longer maintained.** This fork continues it: dependency upgrades, deprecated-API fixes, and fork/PR tooling, with the look kept unchanged. **Pull requests target this fork's `main` branch, not upstream.**

## Quick setup (Linux-first)

```sh
git clone https://github.com/kaede-rs/eDEX-UI_community.git
cd eDEX-UI_community
nvm use        # Node 24 (see .nvmrc); or `mise install` if you use mise
npm ci
npm ci --prefix src
cd src && ../node_modules/.bin/electron-rebuild -f -w node-pty && cd ..
npm start
```

No secrets, tokens, or signing certificates are needed to build, run, or test anything here. Fork builds are unsigned.

Notes:

- No submodule checkout is needed: the file-icon assets are committed as plain files (`src/assets/icons/file-icons.json`). `tools/file-icons-generator.js` regenerates those assets (needs the upstream file-icons repos cloned alongside; see its header).
- The repo has **two** `package.json` files (`/` and `/src`); install both. Do not merge them — the split is load-bearing for electron-builder.
- Node 24 is pinned (`.nvmrc`, `engines`). The app runs on Electron 45; the `electron-rebuild` step above recompiles the native `node-pty` module against Electron's ABI. Skipping it (or installing only the root manifest) is the most common "won't start" cause.
- Arch/Omarchy equivalents of the Ubuntu CI packages are untested; the README says so honestly instead of guessing `pacman` commands.
- Disk weight: the two `node_modules` trees are large (root ~440MB with the Electron binary, `src/` ~200MB). For the **`src/` tree only**, `npm ci --prefix src --omit=optional` is safe and saves ~65MB (measured 177 → 112MB in a scratch install): it skips pdfjs-dist's `@napi-rs/canvas` (Node-side PDF rendering; the app renders PDFs on Chromium canvas) and `osx-temperature-sensor` (macOS-only; without it macOS CPU temperature readings are empty). Nothing in `src/` requires either. Do **not** use `--omit=optional` for the root tree: TypeScript 7's platform binary (`@typescript/typescript-<platform>`) and `postject` (used by `@electron/fuses` at packaging time) are optional dependencies there, so omitting them breaks `npm run typecheck` and the packaged build's fuse flipping (both verified in a scratch install).

## Checks your PR must pass

CI runs on every push and PR to `main` (`.github/workflows/ci.yml`):

1. `npm run lint` — ESLint 10, flat config (`eslint.config.mjs`). Zero errors **and zero warnings**. `no-unused-vars` is an error. New `window.*` globals and new `innerHTML` assignments warn (`no-restricted-syntax`): put new shared renderer state on `window.edexState`, and build DOM with `textContent`/DOM APIs (or escape every interpolation and justify the site with a per-site disable); pre-existing sites carry per-site disables with reasons and must not be copied.
2. `npm run format:check` — Prettier 3. Run `npm run format` to fix.
3. `npm run typecheck` — `tsc --noEmit` (groundwork config) plus `tsc -p tsconfig.lib.json`, which really checks `src/lib/*.js`, `src/bridge/*.js`, `src/preload.js`, `src/_boot.js`, `src/_multithread.js`, `src/_siWorker.js`, `src/settingsEditor.js`, `src/renderer/*.js`, and every class except `filesystem`/`keyboard` (`terminal` is pulled in via `_boot.js` and checked too) with checkJs (strict, `noImplicitAny` off — annotate new checked code with JSDoc types; renderer globals live in `src/types/globals.d.ts`). Checked coverage is 9,883 of 12,985 own-code `src/` lines. Counting method: `wc -l` over the `tsconfig.lib.json` include list (9,098 lines, including `src/types/globals.d.ts`) plus `src/classes/terminal.class.js` (785 lines, checked as a `_boot.js` dependency), against all own-code `src/**/*.js` excluding `node_modules`, `src/assets/vendor/`, and the generated `src/assets/misc/file-icons-match.js`. The only unchecked own-code files are `src/_renderer.js`, `src/classes/filesystem.class.js`, and `src/classes/keyboard.class.js`; recount and update this paragraph in the same PR when that changes.
4. `npm run test:unit` — Node's built-in test runner over `tests/unit/`. `npm run test:coverage` adds Node's built-in coverage report (no extra tooling); coverage is lib-heavy by design, so read it as a map of what is _not_ covered.
5. `npm audit --audit-level=high` in both manifests (root and `src/`). The root `overrides` entries pin `tar` to `^8.0.2` and `node-gyp` to `^13`: `app-builder-lib` still asks for `tar ^7` and every `tar <8` carries high-severity advisories (Dec 2026), while `node-gyp` 12 (via `@electron/rebuild`) calls the tar 7 stream-extract API that tar 8 removed, so it must move with tar. Drop both overrides once the parents accept them.
6. Linux AppImage build (`electron-builder --linux --x64 --publish never`, unsigned).

Run all of these locally before pushing. **Any PR that changes the UI must include before/after screenshots** (compare against the current release UI).

## PR rules

- **Comments state the reason, not the phase.** New code must not reference refactor phase numbers ("Phase 11b: ..."); write why the code is the way it is. History lives in `LEDGER.md`.
- **One change per PR.** A dependency bump, a bug fix, and a refactor are three PRs.
- **No drive-by reformatting.** Formatting-only changes go in their own commit, never mixed with logic.
- **No behaviour change unless the PR says so.** If behaviour changes, say what changed and how you verified it.
- **Keep the look.** Themes, CSS, and layout changes need a screenshot diff against the current release UI.
- **No new dependencies for a few lines of code.** Use the standard library or an installed dependency first.
- **Renderer code gets no Node access.** The renderer is sandboxed (`nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`); everything privileged goes through the `window.edex` bridge in `src/preload.js` and a validating handler in `src/bridge/<namespace>.js` (registered from `src/_boot.js` against a shared context; the preload↔main channel parity test in `tests/unit/bridgeParity.test.mjs` must stay green). New bridge methods need sender/payload validation (see `src/lib/ipcGuard.js`) and, for filesystem access, a capability grant (see `src/lib/fsCapabilities.js`). Untrusted strings (file names, process names, file contents) must reach the DOM via `textContent`/escaped interpolation only.
- **Adding a renderer lib/split file is a four-point change.** A new classic-script helper under `src/lib/` or `src/renderer/` must be wired in all of: (1) a `<script>` tag in `src/ui.html` in dependency order (or a `loadScriptOnce` entry if it is lazy), (2) the `window.<name>` publish at the end of the lib file (guarded so Node tests can `require` it), (3) an ESLint global in `eslint.config.mjs` for the bare name other scripts use, and (4) a declaration in `src/types/globals.d.ts` (real type where cheap) plus the file in `tsconfig.lib.json` if it should be checkJs-covered. Missing any one of these fails lint/typecheck or breaks at runtime in the sandboxed renderer, where there is no module system to catch it.

## Project history

Phase reports and baseline screenshots from the refactor are kept
in the maintainer's development archive; the running decision log
is `LEDGER.md`. New contributors do not need to read the history
to make a change.

## Issues

Use the YAML issue forms (bug report / feature request). `good first issue` and `help wanted` labels mark beginner-friendly work. Security issues: see `SECURITY.md`.
