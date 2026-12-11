# Contributing to this fork of eDEX-UI

> **Fork status: the upstream project ([GitSquared/edex-ui](https://github.com/GitSquared/edex-ui)) was archived on Oct 18th, 2021 and is no longer maintained.** This fork continues it: dependency upgrades, deprecated-API fixes, and fork/PR tooling, with the look kept unchanged. **Pull requests target this fork's `master` branch, not upstream.**

## Quick setup (Linux-first)

```sh
git clone --recurse-submodules <this fork's URL>
cd edex-ui
nvm use        # Node 24 (see .nvmrc); or `mise install` if you use mise
npm ci
npm ci --prefix src
npm start
```

No secrets, tokens, or signing certificates are needed to build, run, or test anything here. Fork builds are unsigned.

Notes:

- The `file-icons` submodule must be checked out (`--recurse-submodules` above); without it the file browser has no icons.
- The repo has **two** `package.json` files (`/` and `/src`); install both. Do not merge them — the split is load-bearing for electron-builder.
- Node 24 is pinned (`.nvmrc`, `engines`). Electron 12 still runs in this phase, but the host toolchain is Node 24; the native `node-pty` module does not build on a Node 24 host (see `LEDGER.md`), so a full local launch needs a Node 14-era toolchain until the Electron upgrade lands.
- Arch/Omarchy equivalents of the Ubuntu CI packages are untested; the README says so honestly instead of guessing `pacman` commands.

## Checks your PR must pass

CI runs on every push and PR to `master` (`.github/workflows/ci.yml`):

1. `npm run lint` — ESLint 10, flat config (`eslint.config.mjs`).
2. `npm run format:check` — Prettier 3. Run `npm run format` to fix.
3. `npm run typecheck` — `tsc --noEmit` (strict; JS is included but not yet checked — see Approach C).
4. Linux AppImage build (`electron-builder --linux --x64 --publish never`, unsigned).

Run all three locally before pushing. A launch smoke test with screenshot comparison is the goal for later phases; until it exists, **any PR that changes the UI must include before/after screenshots**.

## PR rules

- **One change per PR.** A dependency bump, a bug fix, and a refactor are three PRs.
- **No drive-by reformatting.** Formatting-only changes go in their own commit, never mixed with logic.
- **No behaviour change unless the PR says so.** If behaviour changes, say what changed and how you verified it.
- **Keep the look.** Themes, CSS, and layout changes need a screenshot diff against the Phase 1 baseline in `docs/baseline-screenshots/`.
- **No new dependencies for a few lines of code.** Use the standard library or an installed dependency first (see `AGENTS.md` in the repo root for the project's coding rules).

## Issues

Use the YAML issue forms (bug report / feature request). `good first issue` and `help wanted` labels mark beginner-friendly work. Security issues: see `SECURITY.md` (upstream policy, unchanged).
