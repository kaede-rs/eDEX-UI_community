# Ledger — edex-ui refactor (summary)

Full decision log through Phase 11a: `docs/history/LEDGER-full.md`.
Phase reports: `docs/PHASE-*.md` (latest) and `docs/history/`
(older). This file is the summary layer; append new rulings here
and move detail to history when it grows.

## Current state

- Upstream GitSquared/edex-ui v2.2.8 refactored on Electron 45,
  sandboxed renderer + `window.edex` preload bridge, appearance
  unchanged. Root + `src/` manifest split is load-bearing for
  electron-builder; do not merge.
- Independent grades: 44/58/68/72 → (Phases 10a/10b) → re-graded
  72/68/75/82 → Phases 11a/11b → re-graded 76/76/78/86
  (average 79.0) → Phases 12a/12b → re-graded 82/80/82/89
  (average 83.25) + GitHub publication check ("not as-is;
  publishable after listed fixes", no secrets) → Phase 13a
  (security/correctness/publication-mechanical) done → Phase 13b
  (performance/quality) done → Phase 14 (United Sans replaced
  with IBM Plex Sans Condensed OFL-1.1, owner-approved) done →
  re-graded 84/83/84/90 (average 85.25) → Phase 15 (publication
  prep, mechanical) done → Phase 16 (SPDX GPL-3.0-only,
  sounds/DevOpicons kept with attribution, GeoIP opt-in with
  user's own MaxMind key, confirmQueue global bounds) done.
  Font files remain in git history until
  the owner's pre-publication history squash.
- Security invariants: terminal WS loopback + per-launch token in
  Sec-WebSocket-Protocol; FS access is capability-based with
  sensitive-dir denial; IPC sender/payload guard on every handler;
  sysinfo allowlist; shell/env/shortcut persistence prompts in
  main; packaged Fuses (RunAsNode off → sysinfo workers are
  utilityProcess, idle-stopped after 10s).
- Fork identity (owner decisions 2026-12-12, Phase 15):
  eDEX-UI Community 3.0.0, repo kaede-rs/eDEX-UI_community,
  appId io.github.kaede-rs.edex-ui-community, update checker on
  the fork's releases, SECURITY contact = GitHub private
  vulnerability reporting (owner must enable it in repo settings).
  userData moved with productName; one-time settings migration
  from the old eDEX-UI config dir. History will be squashed to
  one commit under the owner's identity at publish time (not
  done; do not push current history). GeoIP is opt-in/off by
  default; database downloads from MaxMind with the user's own
  credentials only (mirror path removed, EULA 30-day lifecycle).
  Linux x64 AppImage is the only verified packaging
  target; builds are unsigned with SHA256SUMS.
- Deferred by decision: ESM/TypeScript conversion (window globals
  migration, filesystem/keyboard constructor-closure classes),
  ligatures via dynamic import (works), asset
  mirror same-size-corrupt theme (indistinguishable from user edit),
  Linux /proc direct reads for currentLoad/mem (parity risk, see
  docs/history/PHASE-13b.md).

## Phase 11b rulings (performance + quality from re-grading)

- Terminal client is created at initUI start and connects during
  the intro animation (DOM inserted with insertAdjacentHTML so
  later panels cannot reparse/destroy it); reveal timing and
  appearance unchanged. Boot timing logs "terminal usable".
- howler/smoothie/xterm-webgl load lazily at first use
  (loadScriptOnce); audio play() queues onto the load promise.
- Polling goes through pollWhileVisible; cpu load chart polls at
  1s; processes() has trimmed main-side views (processesTop /
  processesCount); renderer proxy dedupes duplicate polls;
  backgroundThrottling is on (hidden guards already stop loops).
- One sysinfo worker steady-state (second forks only under load),
  idle-stop after 30s. worker_threads rejected: cannot load from
  packaged ASAR without unpacking worker + systeminformation.
- checkJs covers lib + preload + smallest classes
  (src/types/globals.d.ts declares renderer globals); lint is
  --max-warnings 0; coverage via node --experimental-test-coverage.

## Phase 12a rulings (security + correctness, third grading)

- Mount grants outside existing roots prompt in main; renderer
  cannot self-grant `/`. settings.json/shortcuts.json are
  protected files, unreachable via the FS bridge on any
  platform. Symlinks cannot escape granted roots; sensitive
  denylist is case-insensitive (.env* included — bridge denies
  .env.example too, terminal is the escape path).
- Confirmation dialogs show diffs (env key names only, never
  values); unreadable baseline prompts instead of skipping.
  Control characters in filenames are refused at quote time.
- Asset mirror hash manifest preserves user-edited same-name
  themes/keyboards/fonts; untouched files follow the bundle.
- Terminal port conflicts fall back to the next free port
  without rewriting settings.json. Config writes are atomic.
  si worker respawn backs off, then main-process fallback.
- Fork publication blockers live in
  docs/FORK-PUBLICATION-CHECKLIST.md; owner decisions only.

## Phase 12b rulings, chunk 1 (performance, third grading)

- Boot timing origin is process start (process.uptime); the log
  distinguishes terminal usable (socket connect, invisible,
  ~+0.9-1.1s) from terminal visible + focused (renderer-reported,
  +5.9s nointro / +12.2s intro Xvfb) and real first-contentful-
  paint. did-finish-load no longer claims to be first paint.
- Sysinfo polling is main-side aggregated (lib/siPollSchedule.js)
  with diff push (30s heartbeat for static data) while visible;
  the renderer proxy answers from pushed values and falls back to
  invoke when missing/stale/on-demand. Steady state measured:
  invokes ~6/s → boot-only, si exec 44-47 → 34-38/10s, one push
  message/s. processesAggTop moves the toplist thread-merge to
  main. Lengthened: battery 15s, cpu speed 2s, RAM 2s, cpu temp
  5s, globe location 2s; chart data and clock stay 1s. cpu cache
  TTL bounded at 1h both sides (documented, not Infinity).
- Worker idle-stop is 10s (respawn first response measured
  523-855ms). Bugfix: the idle interval used to clear the worker
  map before the exit event read intentionalStop, so idle-stop
  counted as a crash and the pool fork/kill-looped while hidden
  into the 60s fallback; entries now stay until exit and dispatch
  skips stopping workers.
- Asset mirror runs async after window creation; theme/keyboard
  bridge handlers await it (fresh install cannot race it, fonts
  included). Settings/shortcuts/window-state creation stays
  synchronous pre-window (loadSettings + protected-file capture
  need the files). Panel/keyboard/filesystem classes +
  settingsEditor (~186KB) load lazily in parallel from boot(),
  awaited in initUI; first-paint delta was within VM noise.
- Filesystem rows are keyed and diffed (lib/fsRowDiff.js);
  unchanged rows keep their element, reveal trickle caps at 40
  rows (500-file dir ~15s → ~1.2s to finish appearing).
- Globe stays 30fps: 15fps doubled the rotation step for no
  measured CPU saving (Xvfb/swiftshader total 141.5% vs 143.5%
  of one core, compositor-bound). Hidden CPU measured via CDP
  lifecycle freeze (0.3% of one core) and app-level hidden
  emulation (20.5%, swiftshader still composites); real-machine
  GPU idle remains unverified.

## Phase 12b rulings, chunk 2 (quality, third grading)

- Bridge handlers live in `src/bridge/<namespace>.js` (app, assets,
  clipboard, fs, geo, log, net, settings, shell, shortcuts,
  terminal, update, window); `_boot.js` 1638 → ~760 lines keeps the
  boot sequence, window creation, initApp and shared helpers, and
  registers each namespace against one ctx object (getters for
  win/matchIcon/actualTerminalPort). Handler bodies moved
  mechanically; sender/payload guard, capability checks and
  confirmation dialogs unchanged. Spawn + theme/kb overrides
  register from initApp as before. Parity test scans src/bridge/.
  Xvfb-verified: UI intact (screenshot 28), terminal echo,
  settings.json read denied, home listing, watchDir / denied.
- checkJs now covers lib + bridge + preload + 10 small/mid classes:
  4,502 / 11,010 own-code src lines (was ~2,494). Fixes are JSDoc
  casts plus behavior-identical String()/null-replacer corrections.
  Remaining unchecked: _boot/_renderer/_multithread/settingsEditor
  and the large classes (docReader, fuzzyFinder, locationGlobe,
  mediaPlayer, modal, terminal, filesystem, keyboard).
- Lint: no-unused-vars is an error; new `window.*` assignments warn
  (no-restricted-syntax) and fail --max-warnings 0. The 59 existing
  sites are grandfathered per-site with reasons. New shared
  renderer state goes on `window.edexState` (already the interim
  home via pollWhileVisible); existing globals are not migrated
  until the ESM conversion. initUI further split deferred: ~178
  lines with intro-delay/DOM-order coupling, risk over benefit now.
- Keyboard diacritics: parity fixture captured first (exhaustive
  BMP, 319 mappings, 13 methods), then switches converted to Map
  tables; keyboard.class.js 1350 → 1033 lines, parity test green.
- Netstat.geoLookup is the prototype-method proof conversion.
  Phase-numbered test files renamed to subject names; CodeQL
  actions verified SHA-pinned. Phase comments stripped from every
  file this chunk touched; untouched files keep theirs (gradual).

## Phase 12b rulings, chunk 3 (packaging, third grading)

- ASAR 56.2 → 21.4MB (-62%), AppImage 111.0 → 105.5MB. Two cuts:
  pdfjs-dist 20.5 → 4.6MB and the geolite2-redist dependency chain
  (~8.6MB) removed entirely; source maps pruned everywhere (96
  files, 7.1MiB — packaged DevTools is disabled).
- pdfjs kept set is exactly what docReader loads: legacy/build/
  pdf.min.mjs + pdf.worker.min.mjs (import switched from the
  unminified pdf.mjs), all 169 cmaps (every one is a CJK encoding;
  trimming any breaks that encoding — verified with a constructed
  non-embedded HeiseiKakuGo-W5 / UniJIS-UCS2-H PDF rendering
  Japanese text in the packaged build), standard_fonts/, wasm/
  minus quickjs-eval (PDF scripting is never enabled, so the
  sandbox bundle + its JS engine are dead), iccs/. Removed:
  build/web/types/image_decoders, legacy/web, legacy/
  image_decoders, unminified duplicates, pdf.sandbox._,
  pdf.renderer._. wasmUrl/iccUrl are now wired (previously shipped
  but unused); pdf.js falls back gracefully if a fetch fails.
  ICC/JBIG2/JPEG2000 decode in the packaged build is unverified
  (no such fixture); plain + CJK PDFs verified.
- GeoIP database download is now lib/geoDbDownload.js on Node
  builtins (fetch + zlib + minimal tar reader), same mirror, same
  cache path, sha384 verified in memory before the file is renamed
  into place (a corrupt download never replaces a working copy).
  geolite2-redist + got/tar/rimraf/glob/path-scurry/minimatch chain
  deleted from src/package.json. Update policy unchanged: checked
  at first reader load, no auto-updater, geoIpLookup opt-out skips
  the download entirely. Improvement: offline launch with a cached
  DB now keeps using it (previously the checksum fetch failure
  killed lookup for the run); load failures are logged. Verified:
  real mirror download + 8.8.8.8 lookup in dev and from the
  extracted ASAR in Node; packaged lookup with a cached DB.
  Packaged first-run download could not be verified in this VM:
  direct egress is blocked and packaged Electron does not honor
  NODE_USE_ENV_PROXY (the old got-based code had the same limit —
  got ignores env proxies). DB is not bundled: ~50MB would dwarf
  the saving and go stale; download-on-first-use stands.
- Dev install weight: `npm ci --prefix src --omit=optional` is
  safe and saves ~65MB (scratch install 177 → 112MB; skips
  @napi-rs/canvas + osx-temperature-sensor, neither required by
  src/). Root `--omit=optional` is NOT safe: TypeScript 7's
  platform binary and postject are optional deps there, so
  typecheck and fuse flipping break (verified in scratch).
  Documented in CONTRIBUTING.md + README.md.
- libvk_swiftshader.so (4.4MB) stays: it is the Vulkan software
  rasterizer fallback for GPU-less machines/VMs; removing it
  risks a black window / dead WebGL globe + terminal on exactly
  the environments that need it, for ~4MB uncompressed.
- prebuild-minify skips node_modules (a prebuild rerun over an
  existing prebuild-src used to walk into deps and die).
  Phase 10a–12a reports moved to docs/history/ (latest-only rule).

## Phase 13a rulings (security + correctness + publication, fourth grading)

- openPath is allowlist-based (lib/openPathPolicy.js); script-bearing
  and executable types incl. .app bundles refuse with no confirmation
  bypass, unknown types prompt. userData seed is themes/keyboards/
  fonts only; writes there always confirm (any platform);
  lastWindowState/versions_log are sealed from the FS bridge.
- Confirmation dialogs serialize/coalesce/rate-limit
  (lib/confirmQueue.js). cwd grants cap at current + recent 4.
  Editor save is atomic (temp+fdatasync+identity re-check+rename)
  except link-semantics cases, which keep pinned handle writes.
  Terminal bind conflicts retry ports; renderer learns actual port.
- getFileIcons whole-object clone replaced by getIcons(names)
  subset fetch. GeoIP absence settles ready, lookup null, one
  attempt per run; checksum is same-origin (corruption only).
- THIRD-PARTY-NOTICES.md records every bundled asset's license.
  United Sans is NOT redistributable (embedded House Industries
  license) and was not swapped: publication BLOCKER, owner decision
  (candidates Barlow Condensed / Oswald, OFL). Sounds and DevOpicons
  grants unverified. SPDX stays GPL-3.0 (only/or-later indeterminate).
- launch-smoke rebuilds node-pty, passes locally under Xvfb, stays
  non-gating until 5 green + 1 red GitHub runs.

## Phase 13b rulings (performance + quality, fourth grading)

- One si worker steady-state (~120MB RSS): surplus workers retire
  after 10s idle, second forks only under sustained load. Polling
  29-31 executions/10s steady, invokes boot-only; networkInterfaces
  10s, networkConnections 5s, ping 4s; diff is structural, not
  JSON.stringify. /proc direct reads deferred (parity risk).
- Intro is skippable by key/click to the identical final UI;
  terminal reveals before the greeting/panel tail. Visible+focused
  intro +11.2s, skip +1.9-2.6s, nointro +5.5-5.9s (Xvfb).
- ASAR 21.4 -> 17.7MB, AppImage 105.5 -> 104.9MB. node-pty/src +
  node-addon-api are excluded via build.files negations, not
  pruned: electron-builder npmRebuild needs them in prebuild-src.
- Panel CSS + xterm load lazily; stylesheet load events are
  unreliable for file://, so loadCssOnce never gates boot on them.
  No FCP delta claimed (Xvfb variance); window created +640-874ms.
- checkJs 9,701/12,803 own-code lines; only _renderer/filesystem/
  keyboard unchecked. innerHTML assignments lint-warn (57 legacy
  sites disabled with reasons). MediaPlayer/Modal are prototype
  classes; conninfo/netstat already were. Bridge ctx has a JSDoc
  typedef. Phase reports live in docs/history/ (latest in docs/).

## Phase 15 rulings (publication prep, mechanical)

- Owner decisions applied exactly: repo kaede-rs/eDEX-UI_community
  (owner-created; nothing pushed), version 3.0.0 (both manifests +
  lockfiles; first release tag must be v3.0.0), productName
  eDEX-UI Community, appId io.github.kaede-rs.edex-ui-community,
  desktopName io.github.kaede-rs.edex-ui-community.desktop,
  artifact names eDEX-UI-Community-*. In-app boot/title text keeps
  the upstream look; window title/log/dialogs say Community.
- userData migration: copy-once from appData/eDEX-UI when the new
  userData has no settings.json; allowlist settings/shortcuts/
  themes/keyboards/fonts; never overwrite (COPYFILE_EXCL), never
  follow symlinks (source or destination parents), size/file caps,
  log + continue on any failure. Pure planner unit-tested.
- README/SECURITY/CODE_OF_CONDUCT/CONTRIBUTING in fork voice;
  PVR contact everywhere, no public email invented; screenshots
  captioned as upstream captures. Phase 13b/14 reports moved to
  docs/history/ per the standing rule.
- Not decided here (separate research / owner): sounds +
  DevOpicons license, SPDX, GeoIP mirror, history squash
  execution, signing, mac arm64, first GitHub CI run, PVR
  enablement in repo settings.
