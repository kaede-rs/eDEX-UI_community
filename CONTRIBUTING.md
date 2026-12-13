# Contributing to eDEX-UI Community

> **Fork status: eDEX-UI Community ([kaede-rs/eDEX-UI_community](https://github.com/kaede-rs/eDEX-UI_community)) is an unofficial fork; the upstream project ([GitSquared/edex-ui](https://github.com/GitSquared/edex-ui)) was archived on Oct 18th, 2021 and is no longer maintained.** This fork continues it: dependency upgrades, deprecated-API fixes, and fork/PR tooling, with the look kept unchanged. **Pull requests target this fork's `main` branch, not upstream.**

## Quick setup (Linux-first)

```sh
git clone https://github.com/kaede-rs/eDEX-UI_community.git
cd eDEX-UI_community
nvm use        # Node 24 (see .nvmrc); or `mise install` if you use mise
bun install --frozen-lockfile
bun install --cwd src --frozen-lockfile
cd src && ../node_modules/.bin/electron-rebuild -f -w node-pty && cd ..
bun run start  # emits src/*.ts into prebuild-src/ (unminified) and launches Electron there
```

No secrets, tokens, or signing certificates are needed to build, run, or test anything here. Fork builds are unsigned.

Notes:

- No submodule checkout is needed: the file-icon assets are committed as plain files (`src/assets/icons/file-icons.json`). `tools/file-icons-generator.js` regenerates those assets (needs the upstream file-icons repos cloned alongside; see its header).
- The repo has **two** `package.json` files (`/` and `/src`); install both. Do not merge them — the split is load-bearing for electron-builder.
- Bun is pinned (`.bun-version`) for installs, tests and build tooling; Node 24 is pinned (`.nvmrc`, `engines`) for the native-module rebuild. The app runs on Electron's bundled Node — no Bun-only APIs in app code. The app runs on Electron 45; the `electron-rebuild` step above recompiles the native `node-pty` module against Electron's ABI. Skipping it (or installing only the root manifest) is the most common "won't start" cause.
- Arch/Omarchy equivalents of the Ubuntu CI packages are untested; the README says so honestly instead of guessing `pacman` commands.
- Disk weight: the two `node_modules` trees are large (root ~440MB with the Electron binary, `src/` ~200MB). For the **`src/` tree only**, `bun install --cwd src --frozen-lockfile --omit=optional` is safe and saves ~65MB (measured 177 → 112MB in a scratch install): it skips pdfjs-dist's `@napi-rs/canvas` (Node-side PDF rendering; the app renders PDFs on Chromium canvas) and `osx-temperature-sensor` (macOS-only; without it macOS CPU temperature readings are empty). Nothing in `src/` requires either. Do **not** use `--omit=optional` for the root tree: `postject` (used by `@electron/fuses` at packaging time) is an optional dependency there, so omitting it breaks the packaged build's fuse flipping.

## Checks your PR must pass

CI runs on every push and PR to `main` (`.github/workflows/ci.yml`):

1. `bun run lint` — ESLint 10, flat config (`eslint.config.mjs`), plus `bun check` (both tsconfigs) and `bun fmt --check`. Zero errors **and zero warnings**. `no-unused-vars` is an error. New `window.*` globals and new `innerHTML` assignments warn (`no-restricted-syntax`): put new shared renderer state on `window.edexState`, and build DOM with `textContent`/DOM APIs (or escape every interpolation and justify the site with a per-site disable); pre-existing sites carry per-site disables with reasons and must not be copied.
2. `bun run format:check` — `bun fmt --check`. Run `bun run format` to fix.
3. `bun run typecheck` — `bun check` over the whole tree (`tsconfig.json`, strict) plus `bun check -p tsconfig.lib.json` (NodeNext resolution, so relative `./x.js` specifiers resolve to the `.ts` sources exactly as the layout-preserving emit produces them). Emit is Bun.build (`prebuild-minify.js`); the tsconfigs never emit.
4. `bun run test:unit` — `bun test` over `tests/unit/`. `bun run test:coverage` adds Bun's coverage report; coverage is lib-heavy by design, so read it as a map of what is _not_ covered.
5. `bun audit --audit-level=high` in both manifests (root and `src/`, via `--cwd src`). The root `overrides` entries pin `tar` to `^8.0.2` and `node-gyp` to `^13`: `app-builder-lib` still asks for `tar ^7` and every `tar <8` carries high-severity advisories (Dec 2026), while `node-gyp` 12 (via `@electron/rebuild`) calls the tar 7 stream-extract API that tar 8 removed, so it must move with tar. Drop both overrides once the parents accept them.
6. Linux AppImage build (`electron-builder --linux --x64 --publish never`, unsigned).

Run all of these locally before pushing. **Any PR that changes the UI must include before/after screenshots** (compare against the current release UI).

## PR rules

- **Comments state the reason, not the phase.** New code must not reference refactor phase numbers ("Phase 11b: ..."); write why the code is the way it is. History lives in `LEDGER.md`.
- **One change per PR.** A dependency bump, a bug fix, and a refactor are three PRs.
- **No drive-by reformatting.** Formatting-only changes go in their own commit, never mixed with logic.
- **No behaviour change unless the PR says so.** If behaviour changes, say what changed and how you verified it.
- **Keep the look.** Themes, CSS, and layout changes need a screenshot diff against the current release UI.
- **No new dependencies for a few lines of code.** Use the standard library or an installed dependency first.
- **Renderer code gets no Node access.** The renderer is sandboxed (`nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`); everything privileged goes through the `window.edex` bridge in `src/preload.ts` (emitted to the sandboxed CJS `src/preload.cjs`) and a validating handler in `src/bridge/<namespace>.ts` (registered from `src/_boot.ts` against a shared context; the preload↔main channel parity test in `tests/unit/bridgeParity.test.mjs` must stay green). New bridge methods need sender/payload validation (see `src/lib/ipcGuard.ts`) and, for filesystem access, a capability grant (see `src/lib/fsCapabilities.ts`). Untrusted strings (file names, process names, file contents) must reach the DOM via `textContent`/escaped interpolation only.
- **Adding a renderer lib/split file is a four-point change.** A new classic-script helper under `src/lib/` or `src/renderer/` must be wired in all of: (1) a `<script>` tag in `src/ui.html` in dependency order (or a `loadScriptOnce` entry if it is lazy), pointing at the emitted `.js` path, (2) the `window.<name>` publish at the end of the lib file, (3) an ESLint global in `eslint.config.mjs` for the bare name other scripts use, and (4) a declaration in `src/types/globals.d.ts` (real type where cheap). It must stay free of value imports — renderer classic files emit as IIFE scripts and `prebuild-minify.js` fails the build if one gains an import. Missing any one of these fails lint/typecheck or breaks at runtime in the sandboxed renderer, where there is no module system to catch it.

## Project history

Phase reports and baseline screenshots from the refactor are kept
in the maintainer's development archive; the running decision log
is `LEDGER.md`. New contributors do not need to read the history
to make a change.

## Issues

Use the YAML issue forms (bug report / feature request). `good first issue` and `help wanted` labels mark beginner-friendly work. Security issues: see `SECURITY.md`.
