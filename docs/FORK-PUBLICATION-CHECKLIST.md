# Fork publication checklist

Everything the fork owner must decide/set before publishing this
fork publicly (GitHub repo + releases). Nothing here is invented:
every item names the current placeholder/state in the tree. Until
these are done the build is a local/unsigned fork build, which is
the current honest state (README says so).

## Identity / URLs (owner decision, then mechanical)

- [ ] Create the fork repository and choose its URL. Then replace
      the `example.invalid/TODO-edex-ui-fork` placeholders in
      `repository`, `bugs`, and `homepage` in **both** `package.json`
      and `src/package.json`.
- [ ] Set `UPDATE_REPOSITORY` in `src/bridge/update.js` (currently `null`,
      update checker disabled) to `"owner/repo"` of the fork.
      Never point it at upstream GitSquared/edex-ui: that would
      offer upstream binaries as "updates" to fork users.
- [ ] Remove the `TODO(fork owner)` note in `CONTRIBUTING.md` once
      the URLs above are real.
- [ ] README links that still point upstream and should be decided
      one by one: dependency graph (`.../network/dependencies`),
      LICENSE link, wiki userData link, issue #272, credits/contact
      lines for the upstream author (keep attribution; decide
      whether contact links stay). Upstream badges/download/sponsor
      links were already removed (Phase 11a); re-add badges only
      for this fork's own CI/releases.
- [ ] Decide `author`/`copyright` fields in both manifests
      (currently upstream author only) and whether the fork adds
      its maintainer. Keep upstream attribution (GPL-3.0).
- [ ] Decide app identity: `appId` `com.edex.ui`, `desktopName`
      `com.edex.ui.desktop`, product name `eDEX-UI`. Changing
      appId changes the userData directory (settings migration
      story needed); keeping it collides with upstream installs.

## Version

- [ ] Choose the fork's first version. Both manifests still say
      `2.2.8` (last upstream). Bump `package.json` **and**
      `src/package.json` together; the update checker compares
      against GitHub releases of `UPDATE_REPOSITORY`, so the first
      release tag must match the chosen scheme.
- [ ] Start the fork section of `CHANGELOG.md` at that version.

## Security contact / funding

- [ ] Publish a security contact in `SECURITY.md` (currently a
      `TODO(fork owner)` placeholder; do not send reporters to the
      upstream author). Consider GitHub private vulnerability
      reporting on the fork repo.
- [ ] FUNDING: `.github/FUNDING.yml` was deleted (it pointed at
      upstream). Re-add only with the fork owner's own accounts,
      or leave absent.

## Third-party licenses / assets (Phase 13a)

- [x] License attributions inventoried in `THIRD-PARTY-NOTICES.md`
      (linked from the README "Third-party" section): Fira fonts
      OFL-1.1, ENCOM Globe + `grid.json` MIT, file-icons sets
      MIT/ISC/CC BY 4.0, GeoLite2 attribution in README + notices.
- [x] **United Sans replaced (Phase 14):** the commercial House
      Industries font files were removed from the tree and all 21
      themes now use IBM Plex Sans Condensed Regular/Light
      (SIL OFL 1.1, unrenamed; provenance + sha256 in
      `THIRD-PARTY-NOTICES.md`).
- [ ] **Git history still contains United Sans:** the font files
      exist in commits before Phase 14. Before a public push, the
      owner must rewrite/squash history (or start a fresh repo)
      so the commercial font is not redistributed via history.
      This is the same history decision as the commit-author and
      personal-name items; do it once, together.
- [ ] Sound effects (`src/assets/audio/*.wav`, credited to
      IceWolf): no license grant found. Confirm permission or
      replace before publishing.
- [ ] DevOpicons icons: original Devicons is MIT, but the
      DevOpicons repo has no license file for the optimisation
      work. Accept that residual risk or regenerate those icons
      from a licensed source.
- [ ] SPDX: both manifests keep ambiguous `GPL-3.0` because
      only-vs-or-later is indeterminate from the tree (see
      `THIRD-PARTY-NOTICES.md`). Decide `GPL-3.0-only` vs
      `GPL-3.0-or-later` with upstream intent; do not guess.
- [ ] GeoIP mirror SPOF: the GeoLite2-City DB is downloaded at
      runtime from the upstream author's
      `GitSquared/node-geolite2-redist` mirror (same-origin
      checksum; see `src/lib/geoDbDownload.js`). Decide: keep that
      dependency, mirror it under the fork (with MaxMind EULA
      duties: attribution, update/destroy-old obligations), or
      bundle the DB in releases (same EULA duties, bigger
      artifacts). Attribution text is already in README/notices.

## Community files (Phase 13a)

- [x] `.gitignore` covers `.env*`, `*.pem`, `*.key`, and anchored
      `/settings.json` + `/shortcuts.json` local copies.
- [x] `CODE_OF_CONDUCT.md` (Contributor Covenant 2.1) added;
      enforcement contact is a `TODO(fork owner)` placeholder.
- [ ] Fill in the Code of Conduct enforcement contact (and
      `SECURITY.md` above) with a real fork-owned address.
- [x] Issue templates exist (bug/feature) with
      `blank_issues_enabled: false`; no `contact_links` until the
      fork URL/security contact exist (see the comment in
      `.github/ISSUE_TEMPLATE/config.yml`).

## Releases / signing

- [ ] Linux x64 AppImage is the only CI-verified target; builds are
      unsigned and ship `SHA256SUMS` (`npm run checksum`). Decide
      whether that is the published story or add signing.
- [ ] macOS: `build.mac` target is dmg **x64 only** — no arm64
      (Apple Silicon) build. Decide: add arm64/universal (needs
      native deps — node-pty, osx-temperature-sensor — built per
      arch, ideally on macOS CI) or document Intel-only.
- [ ] macOS code signing + notarization: `forceCodeSigning` is
      `false`, no identity/entitlements configured. Unsigned dmgs
      hit Gatekeeper warnings; publishing for macOS users means
      an Apple Developer ID, notarization in CI, and hardened
      runtime entitlements review.
- [ ] Windows: nsis x64, unsigned (SmartScreen warning). Decide
      code-signing certificate or document the warning. Windows
      build is unverified in this fork.
- [ ] Verify the release workflow end to end on the real repo:
      audit gate, SHA-pinned actions, AppImage + SHA256SUMS
      upload, launch-smoke promotion criteria in the workflow.
      Phase 13a: the launch-smoke steps pass locally (Xvfb, fresh
      HOME, node-pty rebuilt for Electron ABI, frontend connects;
      see the comment in `.github/workflows/ci.yml`), but the job
      stays non-gating until 5 consecutive green + 1 deliberately
      red run on real GitHub CI.

## Before flipping public

- [ ] `npm run lint`, `format:check`, `typecheck`, `test:unit`
      green on the published commit. (Green locally in Phase 13a;
      re-verify on the exact commit being published.)
- [ ] Fresh-profile launch smoke (intro + `--nointro`, terminal
      echo, extra tab) on the packaged artifact, not just `src/`.
      (Local `src/` launch under Xvfb with a fresh HOME passes as
      of Phase 13a; the packaged-artifact run is still open.)
- [ ] Confirm no secrets/local paths in history being published
      (this tree was developed locally; check `git log` authorship
      and any machine-specific files before the first push).
