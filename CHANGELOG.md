# Changelog

All notable changes to this fork are documented here. Upstream history ends at
v2.2.8 (GitSquared/edex-ui, archived Oct 18th, 2021); this file starts there.

## [Unreleased]

## [3.0.1] — 2026-12-13

Security fixes from the first CodeQL scan of the fork (208 alerts,
almost all in vendored/generated code):

- `_purifyCSS` no longer lets a crafted input re-form a removed
  tag (`<st<styleyle`); removal now repeats until stable, then
  strips any remaining `<`.
- `readCappedFile` stats and reads through the same file handle,
  closing the swap race between check and read.
- Asset mirror hashing takes hash and fingerprint from the same
  fd.
- file-icons generator escapes backslashes as well as dots.
- CodeQL now excludes vendored, generated and test code; the
  remaining by-design alerts (writing user input to the pty is
  the terminal's purpose) are suppressed in source with reasons.

No behavior or look changes.

## [3.0.0] — 2026-12-12, first fork release

- CI runs on `main` (the workflows still named upstream's
  `master`, so they never ran), and the dependency-audit gate is
  green: `tar` is pinned to `^8.0.2` and `node-gyp` to `^13` via
  `overrides`, because `app-builder-lib` still depends on
  `tar ^7` and every `tar <8` carries high-severity advisories
  (Dec 2026).

First release of eDEX-UI Community, the unofficial fork of
GitSquared/edex-ui v2.2.8. Everything below (Phases 1-16) is part
of 3.0.0; upstream history ends at v2.2.8. The first GitHub
release tag must be `v3.0.0` to match the update checker.

### Phase 16 — License decisions + GeoIP opt-in

- SPDX: manifests now say `GPL-3.0-only`. Upstream stated only
  "GPL-3.0" with no only/or-later grant, so the fork adopts the
  conservative identifier and will follow an upstream or-later
  statement if one appears.
- Sound effects: no license grant found (composed for eDEX-UI
  v2.1, credit only); kept with attribution and an UNVERIFIED
  note in THIRD-PARTY-NOTICES.md, residual risk accepted by the
  owner. DevOpicons: kept under the original Devicons MIT
  modification permission with attribution.
- GeoIP is now opt-in and **off by default**. The database is no
  longer downloaded from the upstream author's redistribution
  mirror; enable `geoIpLookup` and add your own MaxMind account
  ID + license key in Settings to download GeoLite2-City from
  MaxMind directly (the fork does not redistribute it).
  **Migration:** existing settings with `geoIpLookup: true` keep
  the feature enabled but must add MaxMind credentials — until
  then nothing is downloaded and the globe shows no pins. A
  cached database older than 30 days (or of unknown age, e.g.
  from the old mirror path) is deleted; removing the license
  key deletes the database. Refresh is checked at most daily;
  downloads are size-capped while streaming and sha256-verified.
- Confirmation dialogs gained a global pending cap (8) and rate
  limit (20/minute); varying the detail text no longer queues
  unbounded prompts. Env denylist additions: `GIT_CONFIG_*`
  (incl. key/value pairs), `EDITOR`, `VISUAL`, `BROWSER`,
  `GIT_PAGER`, `SHELLOPTS`, `BASHOPTS`, `INPUTRC`, `HISTFILE`,
  `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE`.
  Details: docs/PHASE-16.md.

### Phase 15 — Publication prep (identity, version, contacts)

- Fork identity decided by the owner (2026-12-12): repository
  kaede-rs/eDEX-UI_community, version 3.0.0, productName
  "eDEX-UI Community", appId `io.github.kaede-rs.edex-ui-community`,
  desktopName `io.github.kaede-rs.edex-ui-community.desktop`.
  Manifest repository/bugs/homepage point at the fork; the update
  checker checks the fork's releases (never upstream).
- Settings carry over once: the productName change moves the
  userData/config directory, so on first start
  settings.json/shortcuts.json/themes/keyboards/fonts are copied
  from the old `eDEX-UI` config directory if the new one has no
  settings yet. Existing files are never overwritten, symlinks are
  never followed, the old directory is left untouched, and a
  migration failure never blocks startup.
- README rewritten in the fork's voice with explicit
  unofficial-fork attribution (upstream first-person text, Twitter/
  Tumblr/wiki/#272 links removed or fixed; screenshots captioned
  as upstream 2.2 captures). SECURITY.md and CODE_OF_CONDUCT.md
  use GitHub private vulnerability reporting (no public email);
  issue templates link to it.
- Still open before a public push (owner/research): history
  squash to one commit under the owner's identity (also removes
  United Sans and personal names from published history),
  signing, macOS arm64, first real GitHub CI run. (Sound/
  DevOpicons/SPDX/GeoIP were decided in Phase 16.)
  See docs/FORK-PUBLICATION-CHECKLIST.md.

### Phase 14 — United Sans replaced with IBM Plex Sans Condensed

- Main UI font swapped from United Sans (House Industries
  commercial font; embedded license forbids copying/embedding/
  redistribution) to IBM Plex Sans Condensed Regular/Light v1.3
  (SIL OFL 1.1, bundled unrenamed with license text). Measured
  97.4% width / 101.4% cap height vs United Sans Medium at 100px;
  all 21 themes and renderer defaults updated; United Sans files
  deleted from the tree (still in git history until the owner's
  pre-publication history rewrite/squash). Provenance and sha256
  in THIRD-PARTY-NOTICES.md.

### Phase 13b — Performance + quality (fourth grading)

- One sysinfo worker steady-state (~120MB RSS, was two/~240MB):
  surplus workers retire after 10s idle and the second forks only
  under sustained load. Polling lengthened (networkInterfaces
  10s, networkConnections 5s, ping 4s) with structural diffing;
  steady state 29-31 executions/10s, invokes boot-only.
- Intro skippable by key/click to the identical final UI
  (visible+focused +11.2s intro, +1.9-2.6s skip, +5.5-5.9s
  nointro, Xvfb); terminal reveals earlier; panel CSS and xterm
  load lazily; asset mirror skips hashing unchanged files;
  filesystem rows diff by field tuple (500-file dir readFS
  219ms); charts 15fps, globe occlusion-stops.
- Packaged ASAR 21.4 -> 17.7MB, AppImage 105.5 -> 104.9MB
  (package src/.ts/duplicate builds pruned; node-pty src and
  node-addon-api excluded via files negations because the
  packaged rebuild needs them). Packaged launch, terminal, PDF
  and globe verified.
- `_renderer.js` split (bootLog/siProxy, initUI phases); checkJs
  4,502 -> 9,701 of 12,803 own-code lines; innerHTML lint gate;
  bridge ctx typedef; MediaPlayer/Modal prototype conversions;
  Tests stay 142.

### Phase 13a — Security + correctness + publication (fourth grading)

- openPath allowlist (executable/script-bearing types incl. .app
  bundles refused, unknown types prompt); userData seed narrowed,
  theme/keyboard/font writes always confirm, window-state sealed;
  confirmation dialogs serialize/coalesce/rate-limit; cwd grants
  capped; sensitive denylist extended; write inode pinning.
- Editor save, asset manifest/copies and GeoIP DB writes atomic
  with fdatasync; terminal bind-conflict port retry; tab/settings/
  uncaught latent guards; install-* scripts removed; launch-smoke
  rebuilds node-pty and passes locally (still non-gating); GeoIP
  absence degrades to null lookup with one attempt per run.
- THIRD-PARTY-NOTICES.md + README attribution (incl. GeoLite2).
  United Sans is not redistributable per its embedded license and
  was not swapped — publication blocker, owner decision; see
  docs/FORK-PUBLICATION-CHECKLIST.md. Tests 115 → 142.

### Phase 12b chunk 3 — Packaging (third grading)

- Packaged ASAR 56.2 → 21.4MB, AppImage 111.0 → 105.5MB.
  pdfjs-dist pruned to the files the PDF viewer actually loads
  (20.5 → 4.6MB; all CJK cmaps and standard fonts kept, CJK PDF
  rendering verified in the packaged build) and source maps no
  longer ship. `wasmUrl`/`iccUrl` are now passed to pdf.js so the
  shipped WASM/ICC assets are used instead of dead weight.
- GeoIP database download no longer needs the geolite2-redist
  dependency chain (~8.6MB of got/tar/rimraf/glob): a small
  builtin-only downloader fetches the same checksum-verified
  database to the same cache. Offline launches with a cached
  database now keep geo lookup working; load failures are logged.
- `npm ci --prefix src --omit=optional` documented as the safe
  ~65MB dev-disk saving; root `--omit=optional` breaks typecheck
  and packaging (TypeScript platform binary + postject are
  optional there). Details: LEDGER.md Phase 12b chunk 3 rulings.

### Phase 12b chunk 2 — Quality (third grading)

- Bridge IPC handlers split out of `_boot.js` (1638 → ~760 lines)
  into `src/bridge/<namespace>.js`, behavior identical; Xvfb
  verified (UI, terminal echo, capability denials).
- checkJs coverage 2,494 → 4,502 of 11,010 own-code lines (bridge
    - mid-size classes). Lint: unused vars are errors, new
      `window.*` globals warn (new state goes on `window.edexState`).
- Keyboard diacritic switches converted to Map tables under an
  exhaustive parity test; test files renamed to subject names.
  Details: LEDGER.md Phase 12b chunk 2 rulings (phase report
  pending).

### Phase 12b chunk 1 — Performance (third grading)

- Honest boot timing: origin is process start; the log now
  separates "terminal usable" (socket connect while invisible)
  from "terminal visible + focused" (+5.9s `--nointro`, +12.2s
  intro, measured Xvfb) and reports real first-contentful-paint.
- Systeminformation polling moved main-side: aggregated schedule
  with diff push while visible, renderer answers panel polls from
  pushed values (invoke fallback when stale/on-demand). Steady
  state ~6 invokes/s → boot-only, executions 44–47 → 34–38/10s,
  one push message/s. Battery/cpu-speed/RAM/cpu-temp/globe-
  location intervals lengthened; chart data and clock stay 1s.
- Sysinfo worker idle-stop 30s → 10s, and idle-stop no longer
  counts as a crash (the pool previously fork/kill-looped while
  hidden into the main-process fallback).
- Asset mirror (themes/keyboards/fonts) runs async after window
  creation instead of blocking first paint; panel/keyboard/
  filesystem classes (~186KB) load lazily in parallel with the
  intro. Filesystem rows are diffed/reused instead of full
  innerHTML rebuilds, and large directories no longer trickle
  in at 30ms per entry without bound. Globe stays 30fps
  (15fps measured no CPU saving). Details: LEDGER.md Phase 12b
  rulings.

### Phase 12a — Security + correctness hardening (third grading)

- Mount grants outside existing roots require main confirmation
  (renderer can no longer self-grant `/`); settings/shortcuts
  are unreachable via the FS bridge on every platform; symlink
  traversal cannot escape granted roots; sensitive-file denylist
  expanded and case-insensitive; control characters in filenames
  cannot inject terminal commands; confirmation dialogs show
  the actual diff; bracketed-paste escape sequences stripped;
  CodeQL actions SHA-pinned and build gated on audit; theme
  colors sanitized in place; ancestor listings leak no metadata;
  GeoIP opt-out setting; asset mirror preserves user-edited
  themes.
- Extra-terminal spawn failures no longer leak tab slots; sysinfo
  worker respawn backs off with main-process fallback; intro
  boot failures are caught; terminal port conflicts fall back to
  a free port; config writes are atomic. Fork publication
  checklist added.

### Phase 11b — Performance + quality hardening (re-grading)

- Terminal connects during the boot intro instead of after it
  (usable +8.6s → +0.9s intro, +5.9s → ~+1s `--nointro`, measured
  Xvfb); howler/smoothie/xterm-webgl load lazily at first use
  (first paint +1328ms → +727–954ms).
- Polling unified behind `pollWhileVisible`; processes() trimmed
  views for toplist/cpuinfo; renderer-side poll dedupe; si
  executions 59 → 39–47/10s. One sysinfo worker steady-state
  (~120MB RSS saved), idle-stop after 30s. Background throttling
  enabled; grid.json via structured clone; toplist/filesystem DOM
  diff updates; locales trimmed to en-US+ja, maximum compression.
- Lint `--max-warnings 0`, checkJs expanded to preload + smallest
  classes, coverage script, preload/main channel parity tests,
  vendor sha256 recorded, LEDGER slimmed to a summary layer.

### Phase 11a — Security + correctness hardening (re-grading)

- Filesystem bridge narrowed further: seed roots are userData +
  terminal cwd, mounts grant only when picked in disk view,
  ancestor listings cannot chain into other directories, and
  credential directories (.ssh, .gnupg, .aws, ...) are denied.
  Dotfile/config writes, shell/env settings changes, and new shell
  shortcuts require a main-side confirmation; ordinary saves do not
  prompt. Loader/interpreter env keys are denylisted.
- Packaged builds flip Electron Fuses (RunAsNode/NODE_OPTIONS/
  inspect off, cookie encryption + ASAR integrity on) and ship
  SHA256SUMS; sysinfo workers moved to utilityProcess. Terminal
  token travels in the websocket subprotocol header and rotates on
  disconnect; bracketed paste for multiline clipboard.
- Extra-terminal close leak fixed (respawn on same port), renderer
  boot failures fall back instead of hanging, sysinfo rejections no
  longer freeze panels, ligatures load via dynamic import,
  deprecated APIs swept, CI actions SHA-pinned with an audit gate.

### Phase 10b — Quality + performance hardening

- Sysinfo workers capped at 2 and forked lazily, with request
  timeout/respawn and main-side polling cache/dedupe (62–63 si
  executions/10s steady state). Panels, globe, and charts stop
  polling/rendering while the window is hidden.
- Packaged size cut: @napi-rs/canvas, pdfjs non-legacy builds, and
  foreign node-pty prebuilds pruned — AppImage 167MB → 136MB.
  Startup overlaps shell-env with window creation; boot IPC batched;
  globe/icons/audio lazy-loaded; asset mirror diff-only.
- checkJs type checking for src/lib, unused deps removed, build
  tools to devDependencies, latest clean-css/terser/which/typescript.
  CI least-privilege
  permissions, settings editor extracted from the renderer.

### Phase 10a — Security + correctness hardening

- Terminal websocket now binds loopback only and requires a
  per-launch token delivered via the bridge; unauthenticated
  handshakes are rejected.
- Text-file editor XSS fixed: file data is assigned via the textarea
  value, and modal title/message render as text. Renderer-wide XSS
  sweep (username, disk/process/CPU/keyboard names, settings and
  shortcuts values), shell quoting for inserted paths, and a tighter
  CSP (no inline scripts, loopback-only connect-src).
- Filesystem bridge is capability-based: main grants listed
  directories, displayed entries, and editor-read files; arbitrary
  renderer-chosen paths, symlink escapes, and oversized reads/writes
  are denied. IPC sender/payload validation, sysinfo method
  allowlist, ping target restriction, settings semantic validation,
  and startup fallback for broken settings JSON.
- Update checker disabled until the fork owner configures the fork
  repository (it previously pointed at upstream); packaging
  placeholders instead of upstream URLs, Windows ia32 target removed.
- Lint is now 0 errors / 0 warnings; 15 new security unit tests
  (60 total).

### Phase 9 — Terminal font size matched to upstream

- Effective terminal font size is now the configured `termFontSize`
  divided by `devicePixelRatio`. Upstream (Electron 12, XWayland)
  rendered the configured 15 px at 15 physical px; native Wayland
  fractional scaling enlarged it (device cell 11x27 at scale 1.25).
  After the fix the physical cell is 8x22 at scale 1.25 and
  unchanged at scale 1. Stored settings are not rewritten.

### Phase 8 — Compositor-sized fullscreen, home start directory

- Fullscreen window no longer derives its size from reported display
  geometry (`bounds + 1` upstream, workArea in Phase 7 — both
  overflowed on Hyprland). No explicit geometry is passed; the
  compositor sizes the fullscreen window. A no-window-manager
  fallback (Xvfb/CI) sizes from the work area when the window is
  stuck at Electron's 800x600 default.
- Terminal and filesystem panel now start in the home directory
  instead of the config directory. Existing settings carrying the
  old config-dir default are migrated once; deliberately set `cwd`
  values are untouched.

### Phase 7 — Real-machine fixes (Omarchy/Hyprland report)

- Terminal color wash fixed: augmented-ui border layer uses a
  half-alpha background instead of group opacity (the Phase 6
  "VM-only artifact" conclusion was wrong; reproduced on a real GPU).
- Window sized from the display work area (DIP) instead of
  `bounds + 1`, which overflowed the logical screen under Wayland
  fractional scaling (cropped right/bottom, oversized text).
- `npm start` shows the intro boot log again (`--nointro` removed
  from the start script; still available as a flag/setting).
- `desktopName` is now the reverse-DNS `com.edex.ui.desktop` so the
  Wayland GlobalShortcuts portal identity resolves.
- Geo lookup accepts public IPv6 and returns null quietly for
  private/invalid addresses instead of rejecting (and logging) on
  every netstat poll.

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
  the Phase 5c baseline screenshot).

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

### Phase 3 — Electron 12.2.2 -> 20.3.12

- Electron 20.3.12 (Node 16.15.0 / Chrome 104). `@electron/remote`
  1.2.2 -> 2.1.4 with per-window `enable(webContents)` before `loadURL`;
  `new-window` -> `setWindowOpenHandler` (deny + `shell.openExternal`,
  identical behaviour); `app.on("ready")` -> `app.whenReady()`;
  `sandbox: false` made explicit with a comment naming the Phase 5 bridge
  as the removal condition (Electron 20 sandboxes by default).
- `normalizeWsMessage` extracted to `src/lib/` with unit tests (12 pass).
- The app still cannot fully launch in the build VM (`node-pty` 0.10.1's
  NAN 2.14 does not compile against Electron 20's V8 headers); the touched
  Electron APIs were verified with scratch smoke tests instead.

### Phase 4 — Electron 20.3.12 -> 28.3.3

- Electron 28.3.3 (Node 18.18.2 / Chrome 120). Grep audit: the Electron 28
  removals (`ipcRenderer.sendTo`, `File.path`, `BrowserView`,
  `protocol.register*`, dialog `defaultPath`, ...) do not touch this
  codebase; the `backgroundThrottling` change is a no-op for this
  single-window app. `@electron/remote` 2.1.4 re-verified on 28.
- Launch still stops at the missing `pty.node` (the 2021 rebuild toolchain
  cannot even detect Electron 28's ABI); no new errors.

### Phase 5a — Electron 35.7.5 + renderer bridge (sandbox flip)

- Electron 35.7.5 (Node 22.16.0 / Chrome 134).
- The renderer is no longer main-process code in disguise: a plain-JS
  `src/preload.js` exposes 14 namespaces / 66 methods / 5 subscriptions on
  `window.edex` (contextBridge + ipcRenderer + webFrame only, already
  compliant with the Electron 45 sandboxed-preload rules). All renderer
  call sites migrated; then the flip: `nodeIntegration: false`,
  `contextIsolation: true`, `sandbox: true`, `@electron/remote` deleted
  entirely. ESLint narrowed to browser-only for `src/**`, which caught a
  real latent `ReferenceError` in the new `getPaths` handler.
- `src/lib/formatBytes.js`: faithful pretty-bytes 5.6.0 port for the
  renderer (the package has no browser build), parity pinned by tests.
- Ligatures addon skipped (4.x UMD cannot run sandboxed).

### Phase 5b — ESM batch (main side)

- color 3.2.1 -> 5.0.3 ONLY (5.0.1 was compromised, GHSA-qrmh-qg46-72pp;
  cache purged, tarball sha512 verified). Loaded via
  `require("color").default` (require(esm) namespace trap).
- pretty-bytes 5.6.0 -> 7.2.0; the renderer port updated for 7.x's
  round-up promotion (999500 B -> "1 MB", not "1000 kB"); 26-value parity
  sweep green.
- shell-env 3.0.1 -> 4.0.3 and username 5.1.0 -> 7.0.0 — both are
  NAMED-export only (no default); call sites use dynamic `import()`.
- geolite2-redist 4 + maxmind 5: install blocked by an execution-risk
  check; manifests reverted, deferred (retried in Phase 6 with fresh
  approval).

### Phase 5c — Terminal batch (first full UI render)

- `@electron/rebuild` 2.3.5 -> 4.2.1; `node-pty` 0.10.1 -> 1.1.0 (N-API),
  rebuilt for Electron 35; two 1.x API fixes (`tty.pid`, `onExit` single
  `{exitCode, signal}` object).
- xterm 4.14.1 -> `@xterm/xterm` 6.0.0 + addon-attach 0.12.0 / fit 0.11.0
  / webgl 0.19.0 (UMD loads still work). WebGL load is try/catch +
  `onContextLoss` dispose. Ligatures 0.10.0 stays skipped (ESM-only, no
  module loader in the renderer yet). xterm 6's new overlay scrollbar is
  hidden to restore the old look; wheel scrolling verified live.
- ws 8 live verification found and fixed a pre-existing bug:
  `verifyClient` used `wss.clients.length` on a `Set` (`.size`), so the
  1-client limit never worked.
- Two Phase 5a latent bugs blocked renderer boot and were fixed
  (`window.eval = global.eval` ReferenceError; `window.edexPaths` /
  `window.edexAppInfo` never assigned).
- electron-builder 22.14.5 -> 26.18.0 (`--ia32 --armv7l` dropped);
  terser `ecma: 6` -> `ecma: 2024` + `module: true` retry only on
  classic-parse failure (top-level await).
- First full UI render of the refactor; packaged AppImage built, extracted
  and launched (130,955,743 bytes). Screenshots
  the Phase 5c baseline screenshots.

### Phase 6 — Electron 45.7.0, pdfjs 6, augmented-ui 2, geolite2/maxmind

- Electron 35.7.5 -> 45.7.0 (latest 45.x; bundled Node 24.23.0 /
  Chromium 156.0.8078.129). No code change needed for the 45 specifics:
  the preload already honours the sandboxed-preload rules and the renderer
  clipboard already goes through the main bridge. Full UI renders
  (`07-main-ui-45.png`); packaged ASAR build verified (below).
- pdfjs-dist 2.11.338 -> 6.5.438, `docReader` rewritten:
  `getDocument({data})` with bytes read in main via the new
  `edex.fs.readFileBytes` bridge method (not a `file://` URL), legacy build
  via dynamic `import()`, loading-task `destroy()` on modal close. Fixes
  the pre-existing bare-`renderPage` latent bug and the double
  `getDocument` task leak. Verified live with a seeded 2-page fixture
  (`08-pdf.png`), including inside the packaged ASAR.
- augmented-ui 1.1.2 -> 2.0.0 (CSS rewrite, full screenshot diff): v2
  matches only `[data-augmented-ui]`; the v1 `exe` token is replaced by
  `border` (main shell) / `both` (modals); `--aug-inset` -> `--aug-inlay-all`;
  border size moved `--aug-border` -> `--aug-border-all`. Main UI, settings
  and all four modal types render identically to Phase 5c
  (`09-settings-aug2.png`, `10-modal-error-aug2.png`).
- geolite2-redist 2.0.4 -> 4.0.0 + maxmind 4.3.2 -> 5.1.1, retried with
  maintainer approval after the Phase 5b block.
  `downloadDbs` now takes an options object (`{path, dbList}` pinned to
  `["GeoLite2-City"]`); live smoke downloaded the 50 MB database and
  resolved 8.8.8.8 -> US.
- Pre-existing upstream bug fixed: `waitForFonts()` could hang forever
  (its `onloadingdone` handler was only attached inside a
  `readystatechange` listener that might never fire again), leaving a
  black screen with zero console output. Now `return document.fonts.ready`.
- `desktopName` set in both manifests + `linux.syncDesktopName`, fixing the
  electron-builder window-association warning.
- Packaged build verified on Electron 45: prebuild (rsync + terser) +
  electron-builder AppImage (174,123,559 bytes), extracted and launched —
  full UI, terminal echo round-trip, PDF renders inside the ASAR
  (`11-packaged-appimage-45.png`, `12-packaged-pdf.png`). README
  clean-clone steps re-verified end to end.
- ESM/TypeScript conversion is NOT done: the app is still plain JS
  (preload included, per the Phase 5a ruling); `tsconfig.json` groundwork
  only. The conversion plan remains follow-on work — see
  the Phase 6 report.

## [2.2.8] — Upstream, archived

- Last upstream release. See the upstream repository for earlier history.
