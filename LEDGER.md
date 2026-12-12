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
  (average 79.0) → Phase 12a (security/correctness) done,
  12b (performance/quality) next.
- Security invariants: terminal WS loopback + per-launch token in
  Sec-WebSocket-Protocol; FS access is capability-based with
  sensitive-dir denial; IPC sender/payload guard on every handler;
  sysinfo allowlist; shell/env/shortcut persistence prompts in
  main; packaged Fuses (RunAsNode off → sysinfo workers are
  utilityProcess, idle-stopped after 30s).
- Update checker disabled until fork owner sets UPDATE_REPOSITORY;
  repository/bugs/homepage are example.invalid placeholders.
  Version stays 2.2.8 until the owner chooses. Linux x64 AppImage
  is the only verified packaging target; builds are unsigned with
  SHA256SUMS.
- Deferred by decision: ESM/TypeScript conversion (window globals,
  constructor-closure classes, _boot.js/initUI splits, keyboard
  diacritic table), ligatures via dynamic import (works), asset
  mirror same-size-corrupt theme (indistinguishable from user edit).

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
