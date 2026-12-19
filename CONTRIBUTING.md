# Contributing to eDEX-UI Community

> **Fork status: eDEX-UI Community ([kaede-rs/eDEX-UI_community](https://github.com/kaede-rs/eDEX-UI_community)) is an unofficial fork; the upstream project ([GitSquared/edex-ui](https://github.com/GitSquared/edex-ui)) was archived on Oct 18th, 2021 and is no longer maintained.** This fork continues it: dependency upgrades, deprecated-API fixes, and fork/PR tooling, with the look kept unchanged. **Pull requests target this fork's `main` branch, not upstream.**

## Quick setup (Linux-first)

```sh
git clone https://github.com/kaede-rs/eDEX-UI_community.git
cd eDEX-UI_community
bun install --frozen-lockfile
hutch electrobun sync        # pinned Electrobun 2.0.8 devkit (hutch.config.ts)
bun run build:dev            # Svelte view (Bun.build) + worker + Electrobun dev build
build-output/dev-linux-x64/eDEX-UICommunity-dev/bin/launcher --nointro
```

Hutch is Electrobun's build CLI
(`curl -fsSL https://hutch.blackboard.sh/hutch/install.sh | sh` on
Linux/macOS). On Linux, install the GTK 3, WebKitGTK 4.1, Ayatana
AppIndicator and librsvg development libraries first (Ubuntu:
`libgtk-3-dev libwebkit2gtk-4.1-dev libayatana-appindicator3-dev
librsvg2-dev`).

No secrets, tokens, or signing certificates are needed to build, run, or test anything here. Fork builds are unsigned.

Notes:

- No submodule checkout is needed: the file-icon assets are committed as plain files (`src/assets/icons/file-icons.json`). `tools/file-icons-generator.js` regenerates those assets (needs the upstream file-icons repos cloned alongside; see its header).
- Stack: Electrobun 2.0.8 shell with a Bun main process (`src/bun/index.ts`, `src/main/`), Svelte 5 renderer (`src/renderer/`) bundled by Bun.build (`tools/build-view.ts` + `tools/svelte-plugin.ts` — no Vite anywhere), terminal on Bun's built-in `Bun.Terminal` (no node-pty, no native-module rebuild), CEF bundled on all platforms so rendering stays Chromium. Global CSS files under `src/assets/css/` are copied byte-identical and components use no scoped `<style>` blocks; both are load-bearing for the unchanged look.
- Bun is pinned (`.bun-version`) for installs, tests and build tooling, and the app itself runs on Electrobun's bundled Bun — Bun APIs are fair game in main-process code. The renderer runs in CEF and gets no Bun/Node access (see PR rules).
- Arch/Omarchy equivalents of the Ubuntu CI packages are untested; the README says so honestly instead of guessing `pacman` commands. Note CEF runs through XWayland on Wayland compositors.
- Disk weight: the Linux installer is ~227MiB, mostly bundled CEF. `build-output/` and `artifacts/` are build products, not committed.

## Checks your PR must pass

CI runs on every push and PR to `main` (`.github/workflows/ci.yml`):

1. `bun run lint` — `bun lint` (Bun >= 1.5, rules in `bunfig.toml`), plus `bun check`, `svelte-check` and `bun fmt --check`. Zero errors **and zero warnings**. `no-unused-vars` is an error. New `window.*` globals and new `innerHTML` assignments warn (`no-restricted-syntax`): put new shared renderer state on `window.edexState`, and build DOM with `textContent`/DOM APIs (or escape every interpolation and justify the site with a per-site disable); pre-existing sites carry per-site disables with reasons and must not be copied.
2. `bun run test:unit` — `bun test` over `tests/unit/`. `bun run test:coverage` adds Bun's coverage report; coverage is lib-heavy by design, so read it as a map of what is _not_ covered.
3. `bun audit --audit-level=high`.
4. Linux build (`bun run build:linux`: view + worker bundles, then `hutch electrobun build --env=stable`, unsigned), plus a non-gating Xvfb launch smoke that waits for the frontend to connect.

Run all of these locally before pushing. **Any PR that changes the UI must include before/after screenshots** (compare against the current release UI).

## PR rules

- **Comments state the reason.** Write why the code is the way it is, not how it got that way; history lives in git and the changelog.
- **One change per PR.** A dependency bump, a bug fix, and a refactor are three PRs.
- **No drive-by reformatting.** Formatting-only changes go in their own commit, never mixed with logic.
- **No behaviour change unless the PR says so.** If behaviour changes, say what changed and how you verified it.
- **Keep the look.** Themes, CSS, and layout changes need a screenshot diff against the current release UI.
- **No new dependencies for a few lines of code.** Use the standard library or an installed dependency first.
- **Renderer code gets no Node/Bun access.** Everything privileged goes through the typed Electrobun RPC schema in `src/shared/rpcSchema.ts`, exposed to components as `window.edex` by `src/renderer/edexAdapter.ts` and handled in the main process (`src/main/rpcRegistry.ts`). New RPC methods need payload validation (valibot schemas at the boundary) and, for filesystem access, a capability grant (see `src/lib/fsCapabilities.ts`). Untrusted strings (file names, process names, file contents) must reach the DOM via `textContent`/escaped interpolation only — Svelte escapes interpolations by default; `{@html}` needs the same justification an `innerHTML` site did.
- **Keep the DOM/CSS contract.** Components render the same element ids, classes and child order the global CSS selectors expect, use no scoped `<style>` blocks, and imperative libraries (xterm, smoothie, ENCOM Globe, pdf.js, howler) stay behind mount-point components that hand over the placeholder element and never re-render it. Vendored bundles under `src/assets/vendor/` are copied unprocessed — minifying them broke the globe once (`__require is not defined`).
- **Imperative panels, idiomatic new code.** The migrated panels deliberately expose instance APIs (`updateInfo()`, handles, `window.mods`/`window.term` publications) and keep some DOM writes imperative: the boot/intro timing tables, panel construction order, row-diff reuse and chart/canvas ownership are observable behaviour, and reactive re-renders would change timing or node identity. That is a parity constraint on the ported code, not a style to copy. New UI should be idiomatic Svelte 5 (`$state`/`$derived`/`$effect`, props, snippets) inside the same DOM/CSS contract; only reach for instance APIs, `innerHTML`/`{@html}`, or new `window.*` globals when a timing, identity, or imperative-library constraint forces it, and say which in a comment.

## Project history

This fork continues upstream eDEX-UI v2.2.8 (archived 2021); see
CHANGELOG.md for what changed since. New contributors do not need
to read the history to make a change.

## Issues

Use the YAML issue forms (bug report / feature request). `good first issue` and `help wanted` labels mark beginner-friendly work. Security issues: see `SECURITY.md`.
