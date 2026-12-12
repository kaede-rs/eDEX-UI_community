# Fork publication checklist

Everything the fork owner must decide/set before publishing this
fork publicly (GitHub repo + releases). Owner decisions of
2026-12-12 are applied in Phase 15; the items still open below are
the ones that need owner action on GitHub, separate research, or a
deliberate risk acceptance. Until the open items are done the
build is a local/unsigned fork build, which is the current honest
state (README says so).

## Identity / URLs (done in Phase 15)

- [x] Fork repository: `kaede-rs/eDEX-UI_community` (created by the
      owner). `repository`, `bugs`, and `homepage` in **both**
      `package.json` and `src/package.json` point at it; no
      `example.invalid` placeholders remain.
- [x] `UPDATE_REPOSITORY` in `src/bridge/update.js` is
      `"kaede-rs/eDEX-UI_community"`; the update checker checks the
      fork's releases, never upstream GitSquared/edex-ui.
- [x] `TODO(fork owner)` notes removed from `CONTRIBUTING.md`,
      `README.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, and the
      issue-template config.
- [x] README upstream links decided one by one: dependency graph
      and LICENSE point at the fork, wiki userData link and issue
      #272 removed, upstream first-person voice (Twitter/Tumblr)
      removed, credits keep upstream attribution with an explicit
      unofficial-fork statement. Screenshots are captioned as
      upstream 2.2 captures. Re-add badges only for this fork's
      own CI/releases.
- [x] `author` keeps upstream attribution in both manifests;
      `contributors` adds the fork maintainer (kaede-rs, no email
      invented); build `copyright` adds the fork-modifications line.
- [x] App identity changed: productName `eDEX-UI Community`,
      appId `io.github.kaede-rs.edex-ui-community`, desktopName
      `io.github.kaede-rs.edex-ui-community.desktop`, artifact names
      `eDEX-UI-Community-*`. The userData directory moves with the
      productName, so a one-time settings migration copies
      settings/shortcuts/themes/keyboards/fonts from the old
      `eDEX-UI` config dir on first start (never overwrites, never
      follows symlinks, failure never blocks startup;
      `src/lib/migrateUserData.js`, unit-tested). Real-machine
      migration is unverified.

## Version (done in Phase 15)

- [x] First fork version **3.0.0** in both manifests and both
      lockfiles. The first GitHub release tag must be `v3.0.0` to
      match the update checker.
- [x] `CHANGELOG.md` fork section starts at 3.0.0 (Phases 1-15
      are part of it; upstream history ends at v2.2.8).

## Security contact / funding

- [x] `SECURITY.md` publishes GitHub private vulnerability
      reporting on the fork repo as the contact (no public email);
      `CODE_OF_CONDUCT.md` enforcement contact is the same private
      route / repo maintainers via GitHub; issue-template
      `contact_links` links to it.
- [ ] Owner action on GitHub: actually enable private
      vulnerability reporting in the repo settings (Settings ->
      Security) — the links above 404 until it is on. Cannot be
      done from this tree.
- [ ] FUNDING: `.github/FUNDING.yml` was deleted (it pointed at
      upstream). Re-add only with the fork owner's own accounts,
      or leave absent.

## Third-party licenses / assets

- [x] License attributions inventoried in `THIRD-PARTY-NOTICES.md`
      (linked from the README "Third-party" section): Fira fonts
      OFL-1.1, ENCOM Globe + `grid.json` MIT, file-icons sets
      MIT/ISC/CC BY 4.0, GeoLite2 attribution in README + notices.
- [x] **United Sans replaced (Phase 14):** the commercial House
      Industries font files were removed from the tree and all 21
      themes now use IBM Plex Sans Condensed Regular/Light
      (SIL OFL 1.1, unrenamed; provenance + sha256 in
      `THIRD-PARTY-NOTICES.md`).
- [ ] **History squash before public push (owner decision made,
      not yet executed):** publish as one squashed commit under
      the owner's identity; the original history stays local. This
      one step removes United Sans from published history, the
      `development` commit authorship, and personal-name
      mentions in phase reports. Do not push the current history.
- [x] Sound effects (`src/assets/audio/*.wav`, credited to
      IceWolf): no license grant found (checked Phase 16: composed
      for eDEX-UI v2.1, credit only). Owner decision: keep with
      attribution + UNVERIFIED note in THIRD-PARTY-NOTICES.md,
      accepting the residual risk.
- [x] DevOpicons icons: original Devicons is MIT, but the
      DevOpicons repo has no license file for the optimisation
      work (geometry cleanup). Owner decision (Phase 16): keep
      under the original MIT modification permission with
      attribution recorded in THIRD-PARTY-NOTICES.md.
- [x] SPDX: both manifests now say `GPL-3.0-only` (Phase 16).
      Upstream intent is indeterminate from the tree, so the fork
      adopts the conservative only identifier and will follow an
      upstream or-later statement if one appears (see
      `THIRD-PARTY-NOTICES.md`).
- [x] GeoIP: mirror dependency removed (Phase 16). GeoIP is
      opt-in, off by default; the GeoLite2-City database is
      downloaded from MaxMind directly with the user's own
      account ID + license key (the fork does not redistribute
      it, so no Commercial Redistribution License is needed).
      EULA lifecycle implemented: attribution in README/notices/
      settings, refresh at most daily, copies older than 30 days
      that cannot refresh are deleted, removing the key deletes
      the database. Live download with a real key is unverified
      (unit tests mock MaxMind).

## Community files

- [x] `.gitignore` covers `.env*`, `*.pem`, `*.key`, and anchored
      `/settings.json` + `/shortcuts.json` local copies.
- [x] `CODE_OF_CONDUCT.md` (Contributor Covenant 2.1) with the
      private-reporting enforcement contact above.
- [x] Issue templates exist (bug/feature) with
      `blank_issues_enabled: false` and a security
      `contact_links` entry pointing at private vulnerability
      reporting.

## Releases / signing

- [ ] Linux x64 AppImage is the only CI-verified target; builds are
      unsigned and ship `SHA256SUMS` (`npm run checksum`). Decide
      whether that is the published story or add signing /
      provenance attestation.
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
- [ ] First real GitHub CI run: verify the workflow end to end on
      the real repo (audit gate, SHA-pinned actions, AppImage +
      SHA256SUMS upload, launch-smoke promotion criteria). CI has
      never run on GitHub; run it first in the private repo. The
      launch-smoke job stays non-gating until 5 consecutive green + 1 deliberately red run on real GitHub CI.

## Before flipping public

- [ ] `npm run lint`, `format:check`, `typecheck`, `test:unit`
      green on the exact published (squashed) commit. Green
      locally in Phase 15; re-verify after the squash.
- [ ] Fresh-profile launch smoke (intro + `--nointro`, terminal
      echo, extra tab) on the packaged artifact, not just `src/`.
      Phase 15 verified a packaged Xvfb launch; real-machine
      (Hyprland/GPU) fit, font size, portal bind, and the
      userData migration remain unverified.
- [ ] Confirm no secrets/local paths in the history being
      published (the squash above is the mechanism; scan the
      squashed tree once before pushing).
