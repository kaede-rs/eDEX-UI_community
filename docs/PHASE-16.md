# Phase 16 — License decisions + GeoIP opt-in (2026-12-12)

Owner approved all research recommendations: SPDX `GPL-3.0-only`,
sounds keep + UNVERIFIED note, DevOpicons keep + attribution,
GeoIP = default off + explicit opt-in + user's own MaxMind
license key direct download. No push, no history rewrite.

## SPDX / assets

- Both manifests: `"license": "GPL-3.0-only"`. Upstream tree has
  no only/or-later intent statement; only is the conservative
  choice (never claim later-version rights upstream may not have
  granted). THIRD-PARTY-NOTICES SPDX note rewritten; README
  licensing line updated; `LICENSE` unchanged.
- Sounds (13 wav, IceWolf): no grant document found; composed
  for eDEX-UI v2.1 (upstream commit `16a1fe0`, credit in the same
  commit), shipped since. Kept with attribution; UNVERIFIED note
  stays accurate in THIRD-PARTY-NOTICES.
- DevOpicons: original Devicons MIT (Theodore Vorillas),
  optimisation repo has no license file, work is geometry
  cleanup. Notices now record use under the original MIT
  modification permission + attribution; UNVERIFIED framing
  dropped.
- Checklist: sounds / DevOpicons / SPDX / GeoIP items checked
  with decisions recorded.

## GeoIP redesign

- `geoIpLookup` default **false**; new settings
  `maxmindAccountId` / `maxmindLicenseKey` (shape-validated,
  never logged, confirmation dialog on change showing key names
  only — same for the opt-in toggle). Settings editor rows with
  EULA link, attribution, secret warning; key field is a
  password input. No `.mmdb` path alternative (scope: key-based
  only; a user-supplied path would bypass the lifecycle below).
- Download from MaxMind directly
  (`download.maxmind.com/geoip/databases/GeoLite2-City/download`,
  basic auth accountId:licenseKey, `suffix=tar.gz` +
  `suffix=tar.gz.sha256`). The node-geolite2-redist mirror path
  is removed entirely. Tarball sha256 verified before atomic
  rename; size cap enforced while streaming (abort, not
  buffer-then-check); tar extraction unchanged (basename only).
- Lifecycle (GeoLite EULA): download date + last-check recorded
  in `GeoLite2-City.meta.json`; refresh checked at most daily;
  a copy older than 30 days whose refresh fails is deleted and
  lookup disables; unknown-age copies (old mirror path) count
  as expired and are pruned when GeoIP cannot refresh; removing
  the credentials in settings deletes the database.
- Migration: absent setting → off. Existing `geoIpLookup: true`
  keeps the feature enabled but downloads nothing until MaxMind
  credentials are added (one-time log hint; globe shows no pins).
  Documented in README + CHANGELOG.
- Attribution in README, THIRD-PARTY-NOTICES, settings editor.

## Grader smalls fixed while here

- confirmQueue: global pending cap (8 distinct) + rate limit
  (20 dialogs/minute); varying detail text auto-cancels excess.
- Env denylist: `GIT_CONFIG_GLOBAL/SYSTEM/COUNT`,
  `GIT_CONFIG_KEY_*/VALUE_*`, `EDITOR`, `VISUAL`, `BROWSER`,
  `GIT_PAGER`, `SHELLOPTS`, `BASHOPTS`, `INPUTRC`, `HISTFILE`,
  `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE`.

## Verification (measured)

- `npm run lint` exit 0 (0/0), `format:check` exit 0,
  `typecheck` exit 0, `test:unit` **153 pass / 0 fail**
  (was 146; GeoIP lifecycle/streaming-cap, confirmQueue bounds,
  env denylist, credential validation, confirmation policy).
  MaxMind is mocked in tests; no live service was called.
- Source launch, Xvfb 1920×1080, fresh HOME, `--nointro`:
  settings.json written with `geoIpLookup: false` and empty
  credential fields, no `geoIPcache` directory created, no
  GeoIP lines in the launch log, globe renders without pins.
  Screenshots:
  the Phase 16 verification screenshot,
  `37-settings-geoip-phase16.png` (settings editor GeoIP rows,
  key field is password type, toggle shows false).
- Packaged rebuild: `prebuild-linux` + electron-builder linux
  x64 exit 0, Fuses flipped,
  `dist/eDEX-UI-Community-Linux-x86_64.AppImage` 104,975,385
  bytes. Packaged launch (linux-unpacked), fresh HOME, Xvfb:
  terminal connected +2,322ms, visible+focused +5,254ms,
  `geoIpLookup` false, no `geoIPcache`, no GeoIP log lines.
  Screenshot:
  the Phase 16 packaged verification screenshot.
  `prebuild-src/` removed by postbuild; `dist/` is gitignored.

## Unverified / open

- Live MaxMind download with a real account ID + license key
  (endpoint shape is MaxMind's documented permalink; not tested
  against the live service, no fake-key probe made).
- Real-machine opt-in flow (confirmation dialog Allow click,
  first download, pins on globe), Hyprland/GPU items as before.
- History squash, signing, macOS arm64, first real GitHub CI
  run, PVR enablement — unchanged from Phase 15.
