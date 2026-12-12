# Contributing to this fork of eDEX-UI

> **Fork status: the upstream project ([GitSquared/edex-ui](https://github.com/GitSquared/edex-ui)) was archived on Oct 18th, 2021 and is no longer maintained.** This fork continues it: dependency upgrades, deprecated-API fixes, and fork/PR tooling, with the look kept unchanged. **Pull requests target this fork's `master` branch, not upstream.**
>
> TODO(fork owner): set the real fork URL here and in `package.json` / `src/package.json` (`repository`, `bugs`, `homepage` are `example.invalid` placeholders), and set `UPDATE_REPOSITORY` in `src/_boot.js` to re-enable the update checker against the fork.

## Quick setup (Linux-first)

```sh
git clone <this fork's URL>
cd edex-ui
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

## Checks your PR must pass

CI runs on every push and PR to `master` (`.github/workflows/ci.yml`):

1. `npm run lint` — ESLint 10, flat config (`eslint.config.mjs`). Zero errors **and zero warnings**.
2. `npm run format:check` — Prettier 3. Run `npm run format` to fix.
3. `npm run typecheck` — `tsc --noEmit` (groundwork config) plus `tsc -p tsconfig.lib.json`, which really checks `src/lib/*.js`, `src/preload.js`, and the smallest classes (clock, updateChecker, hardwareInspector, ramwatcher) with checkJs (strict, `noImplicitAny` off — annotate new checked code with JSDoc types; renderer globals live in `src/types/globals.d.ts`). The rest of `src/` is unchecked JS until the ESM/TS conversion; expand the include list as classes get cleaned up.
4. `npm run test:unit` — Node's built-in test runner over `tests/unit/`. `npm run test:coverage` adds Node's built-in coverage report (no extra tooling); coverage is lib-heavy by design, so read it as a map of what is _not_ covered.
5. Linux AppImage build (`electron-builder --linux --x64 --publish never`, unsigned).

Run all of these locally before pushing. **Any PR that changes the UI must include before/after screenshots** (compare against `docs/history/baseline-screenshots/`).

## PR rules

- **Comments state the reason, not the phase.** New code must not reference refactor phase numbers ("Phase 11b: ..."); write why the code is the way it is. History lives in `LEDGER.md` / `docs/history/`.
- **One change per PR.** A dependency bump, a bug fix, and a refactor are three PRs.
- **No drive-by reformatting.** Formatting-only changes go in their own commit, never mixed with logic.
- **No behaviour change unless the PR says so.** If behaviour changes, say what changed and how you verified it.
- **Keep the look.** Themes, CSS, and layout changes need a screenshot diff against the baseline in `docs/history/baseline-screenshots/`.
- **No new dependencies for a few lines of code.** Use the standard library or an installed dependency first.
- **Renderer code gets no Node access.** The renderer is sandboxed (`nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`); everything privileged goes through the `window.edex` bridge in `src/preload.js` and a validating handler in `src/_boot.js`. New bridge methods need sender/payload validation (see `src/lib/ipcGuard.js`) and, for filesystem access, a capability grant (see `src/lib/fsCapabilities.js`). Untrusted strings (file names, process names, file contents) must reach the DOM via `textContent`/escaped interpolation only.

## Project history

Phase reports and baseline screenshots from the refactor live in
`docs/history/`; the latest reports stay in `docs/` and the running
decision log is `LEDGER.md`. New contributors do not need to read
the history to make a change.

## Issues

Use the YAML issue forms (bug report / feature request). `good first issue` and `help wanted` labels mark beginner-friendly work. Security issues: see `SECURITY.md`.
