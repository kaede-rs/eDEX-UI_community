# Phase 1 ledger — edex-ui refactor, Approach C on Electron

Source: pristine upstream GitSquared/edex-ui v2.2.8 (commit 04a00c4), copied
from `~/workspace/edex-ui-ref/` (no git clone, `.git` excluded). Work copy:
`~/workspace/edex-ui-c/`, fresh git repo, branch `master`, first commit
`679ac6c` = pristine import. `~/workspace/edex-ui-ref/` and
`~/workspace/edex-ui-rs/` are never edited.

## Rulings

- Ruling: Node pin is `.nvmrc` = `24` only, no `mise.toml` / `.node-version` — the maintainer's mise reads `.nvmrc` for the node version (mise supports `.nvmrc` / `.node-version` as version files); adding a second pin file would let the two drift — cost if wrong: a contributor on mise gets Node latest instead of 24, caught by `engines` + `engine-strict`.
- Ruling: `eslint-config-prettier` is SKIPPED entirely, not pinned — secondary sources conflict (Vulert alleges 10.1.9 and 10.2.0 malicious; Codeward says 10.1.9 is clean and the compromised versions were 8.10.1 / 9.1.1 / 10.1.6 / 10.1.7 under CVE-2025-54313), no primary source (official repo / npm advisory) was verified for the 10.1.9 claim; the ESLint recommended set has almost no formatting rules, so the bridge buys nothing — cost if wrong: none in Phase 1; if a formatting rule is ever enabled in ESLint, add the bridge then and re-verify.
- Ruling: TypeScript pinned at 5.9.3, not latest (7.x) — `npm view typescript version` returns 7.0.2, the native Go-port line, whose CLI/behaviour is unproven for this repo; 5.9.x is the last stable classic line — cost if wrong: Phase 1 typecheck groundwork would be validated against the wrong compiler.
- Ruling: Baseline screenshots are PARTIAL, not faked — pristine Electron 12 launches under Xvfb but the window renders black: `node-pty` 0.10.1 cannot be built for Electron 12 on a Node 24 host (node-gyp 7.1.2 fails on Node 24 with "Completion callback never invoked!"; node-gyp 8.4.1 / 10.3.1 fail against Electron 12 headers; no prebuilt binary exists, prebuild-install 404 for `node-pty-v0.10.1-electron-v87-linux-x64.tar.gz`). One failure-state screenshot (`docs/baseline-screenshots/01-boot.png`, black screen) is captured; full UI baseline (terminal, panels, settings, file browser, keyboard, globe) is UNVERIFIED and must be captured on a machine with a working Node 14-era toolchain (the maintainer's Omarchy box) or after the Electron upgrade unblocks the native build.
- Ruling: `file-icons/*` submodules are committed as plain files in this fork, not as git submodules — the work copy was made by filesystem copy (`.git` excluded), submodule pinned revisions were never verified; re-introducing submodules is a later-phase decision — cost if wrong: `file-icons-generator.js` / `update-file-icons` flow assumes submodules; noted, not fixed in Phase 1.
- Ruling: CI is Linux-only in Phase 1 (lint + Linux x64 build), no 3-OS matrix — the stale `build-binaries.yaml` had ia32/armv7l/arm64-QEMU/Windows/macOS jobs that are dead (Electron 44 drops 32-bit) or untestable here; macOS/Windows return after Linux is green (DESIGN.md needs-confirmation #5).
- Ruling: Root + `src/` manifest split stays in Phase 1 — load-bearing for electron-builder (`directories.app: prebuild-src`); merging manifests is Approach C work for a later phase, not Phase 1.
- Ruling: 4 latent bugs found by `no-undef` were fixed in Phase 1, not deferred — each is a one-line correction to what the surrounding code obviously intends, verified by reading the call sites: (1) `terminal.class.js:296` paste called bare `remote.clipboard` with no `remote` binding in the file (ReferenceError on every paste) -> `require("electron").clipboard.readText()`; (2) `keyboard.class.js:389` shell shortcuts used bare identifiers `writelr`/`write` where the code indexes `window.term[...][fn]` (method names) -> string literals `"writelr"`/`"write"`; (3) `fuzzyFinder.class.js:126` used `path.resolve` with no `path` import -> added `const path = require("path")`; (4) `docReader.class.js:32` called bare `renderPage(...)` inside `this.renderPage` -> `this.renderPage(...)` — cost if wrong: any of the four was actually dead code reached never; the fixes restore the evident intent and lint now proves the names resolve.
- Ruling: `netstat.class.js:105` dead assignment was removed by unwrapping the branch, not by deleting the line alone — `offline = true` for loopback (`127.0.0.1`) was never read: `this.offline = offline` only happens inside the `else` branch, so the loopback path never marked anything offline. The `if/else` became `if (net.ip4 !== "127.0.0.1") { ... }` with identical observable behaviour — cost if wrong: loopback interfaces would have shown OFFLINE; they never did, because the value was dropped.
- Ruling: `.prettierignore` excludes lockfiles, generated/vendored files, and `src/assets/**/*.json` data (keyboard layouts, themes, icons) — prettier's first `--write` reflowed both lockfiles (~18k + ~9.5k lines) and layout JSONs (~800 lines each); those diffs were reverted, the ignore added, and the reformat re-run — cost if wrong: data JSON drifts from prettier style; acceptable, they are data, not code.
- Ruling: `eslint-config-prettier` skipped (see above); action versions in CI were verified live against the GitHub API on 2026-12-12 (checkout v7.0.1, setup-node v7.2.0, cache v6.1.0, upload-artifact v7.0.2, codeql-action v4.39.6) — the fork-pr-tooling research's v4 cache/upload-artifact pins were stale; CI uses the verified majors.

## Tasks

- [x] Work copy created from edex-ui-ref (rsync --exclude=.git), pristine commit 679ac6c on master.
- [x] Baseline launch attempted BEFORE any code change (see Rulings: partial, black screen, node-pty build failure).
- [x] Node 24 pin (.nvmrc, engines, .npmrc).
- [x] ESLint 10.17.0 flat config + Prettier 3.10.2 + .editorconfig; devDeps installed; `npm run lint` + `format:check` green.
- [x] Prettier reformat as its own commit (no logic mixed in).
- [x] CI: new ci.yml (lint + Linux build), stale build-binaries.yaml removed, CodeQL v1 -> v3/v4.
- [x] CONTRIBUTING.md, PR template, YAML issue forms, Dependabot (/ and /src), CHANGELOG.md, README fork banner + Linux-first build.
- [x] TypeScript groundwork: tsconfig (strict, TSLibrary shape) + typescript@5.9.3 devDep, no JS->TS conversion.
- [x] Verification: lint/format/typecheck green, CI YAML validated, PHASE-1.md report.
