# Third-party notices

This fork's own code is licensed under GPL-3.0 (see `LICENSE`). The
bundled assets below are **not** all covered by that license; each
keeps its own terms. This file is the attribution record for them.
It is not legal advice, and items marked **UNVERIFIED** or
**BLOCKER** need a fork-owner decision before public release (see
`docs/FORK-PUBLICATION-CHECKLIST.md`).

SPDX note: both `package.json` manifests say `"license": "GPL-3.0"`.
`LICENSE` is the unmodified GPLv3 text and no source file carries a
per-file grant saying "version 3 only" or "version 3 or any later
version", so only-vs-or-later is indeterminate from the tree. The
ambiguous `GPL-3.0` identifier is kept deliberately rather than
guessing `GPL-3.0-only` or `GPL-3.0-or-later`; resolving it is an
owner/upstream-intent decision.

## BLOCKER: United Sans (commercial font, not redistributable as-is)

Files: `src/assets/fonts/united_sans_light.woff2`,
`src/assets/fonts/united_sans_medium.woff2`
(United Sans Regular Light / Medium, designer Tal Leming).

The license embedded in both font files themselves (name-table
license record) is the House Industries Font Software License
Agreement: Copyright 2006 House Industries/Brand Design Co., Inc.,
all rights reserved; licensed for a maximum of six rasterizing
devices on one local network; the font software "may not be copied
or duplicated in any form except for backup purposes", may not be
"rented, leased, sublicensed or lent", derived software "may not be
sublicensed, given away, or sold without written permission from
House Industries", and the license "does not permit any form of
embedding" without purchasing an additional embedding license.
Bundling these woff2 files in a public repo / release is copying,
embedding, and giving away — none of which that license permits.
No separate grant from House Industries was found in this tree.

Sources: the embedded license text in the two files above (primary),
license URL recorded in the fonts:
<http://www.houseindustries.com/license> (the page is script-driven
and returned no readable terms when checked; the embedded text is
the operative evidence).

Where it is used: it is the main UI typeface. All 21 bundled themes
in `src/assets/themes/` set `font_main: "United Sans Medium"` and
`font_main_light: "United Sans Light"`; `src/_renderer.js` uses
those names as the defaults and generates the `@font-face` rules
loading the woff2 files; the CSS variables `--font_main` /
`--font_main_light` are consumed across the panels (boot screen,
filesystem, main shell, clock, conninfo, cpuinfo, fuzzy finder,
globe, hardware inspector, netstat, ram watcher, sysinfo, process
list), and the globe module passes the main font to ENCOM Globe.
The terminal itself uses Fira Mono/Code, not United Sans.

This chunk does **not** swap the font (that changes the look, which
this fork keeps unchanged). Owner options before publishing:
obtain a House Industries embedding/redistribution license, or
replace the two files and the theme font names with an open font.
No exact metric-compatible open clone of United Sans is known;
closest open candidates (both SIL OFL 1.1, Light/Medium weights
available, condensed grotesque proportions) are Barlow Condensed
(<https://github.com/jpt/barlow>) and Oswald
(<https://github.com/googlefonts/OswaldFont>). Either needs visual
QA against the baseline screenshots — widths differ, so panel text
will reflow.

Attribution required by clause 7 of that license while the files
remain: United Sans is a trademark of House Industries/Brand
Design Co., Inc.; font names United Sans Light / United Sans
Medium, House Industries, designer Tal Leming.

## Fonts: Fira Code and Fira Mono (SIL OFL 1.1)

Files: `src/assets/fonts/fira_code.woff2`,
`src/assets/fonts/fira_mono.woff2`. Used as terminal fonts
(theme `terminal.fontFamily`, default Fira Mono).

- Fira Code: Copyright 2012-2015 The Fira Code Project Authors
  (<https://github.com/tonsky/FiraCode>), licensed under the SIL
  Open Font License, Version 1.1 — stated both in the font's
  embedded license record and in the upstream `LICENSE`.
- Fira Mono: digitized data copyright 2012-2014 The Mozilla
  Foundation and Telefonica S.A.; embedded record says "Licensed
  under the Open Font License, version 1.1 or later"
  (<http://scripts.sil.org/OFL>); upstream Fira `LICENSE`
  (<https://github.com/mozilla/Fira>) is SIL OFL 1.1. Note the
  bundled file's family name is "FuraMono NF" (a patched variant)
  while its full name is "Fira Mono"; "Fira Mono" is a trademark
  of the Mozilla Corporation per the embedded record.

OFL 1.1 permits bundling/redistribution with the copyright notice
and license; this section plus the embedded records carry them.

## ENCOM Globe + grid data + bundled libraries (MIT)

Files: `src/assets/vendor/encom-globe.js` (browserify bundle, see
`src/assets/vendor/README.md` for provenance/sha256),
`src/assets/misc/grid.json`.

- ENCOM Globe by Rob "arscan" Scanlon,
  <https://github.com/arscan/encom-globe>: MIT License,
  Copyright (c) 2014-2017 Robert Scanlon (license text in the
  upstream README; `package.json` there also declares MIT).
- `grid.json` is the globe tile data from the same project
  (upstream `grid.js`; the tile coordinates match), so it is
  covered by the same MIT grant.
- The bundle also contains its dependencies, principally three.js
  r66 (MIT, three.js authors), hexasphere.js, quadtree2, vec2,
  tween.js, and pusher.color (MIT, Copyright (c) 2013 Pusher Inc.,
  notice retained inside the bundle). Upstream `package.json`
  lists these dependency versions; no non-MIT terms were found for
  them, but their individual license files are not reproduced here
  beyond this attribution.

## File icons (mixed: MIT / ISC / CC BY 4.0)

Files: `src/assets/icons/file-icons.json` (1,664 icons, generated),
`src/assets/misc/file-icons-match.js` (generated matcher). Per
`src/assets/vendor/README.md` and `tools/file-icons-generator.js`,
the SVG paths and filename rules were generated from the file-icons
project's sets. Verified against each upstream repo's license file:

- file-icons/atom (<https://github.com/file-icons/atom>), source of
  the `config.cson` matching rules behind `file-icons-match.js`:
  MIT, Copyright (c) 2014-2016 Daniel Brooker and (c) 2016-2026
  John Gardner.
- file-icons/icons (<https://github.com/file-icons/icons>), the
  custom icon set (the generator's `source/` directory): ISC
  license text, Copyright (c) 2016-2021 John Gardner.
- file-icons/MFixx (<https://github.com/file-icons/MFixx>),
  optimised MFizz icons: MIT, Copyright (c) 2013-2015 Fizzed, Inc.
  and (c) 2016-2025 John Gardner.
- Font Awesome Free brand icons (382 entries in `file-icons.json`
  still carry their embedded "Font Awesome Free 5.15.3/5.15.4"
  comment): icons CC BY 4.0, fonts SIL OFL 1.1, code MIT —
  Fonticons, Inc., <https://fontawesome.com/license/free>. Only
  SVG icon paths are bundled here, so CC BY 4.0 attribution applies
  and is given by this notice plus the retained embedded comments.
  Brand logos remain trademarks of their owners.
- Bytesize Icons (<https://github.com/danklammer/bytesize-icons>):
  MIT, Copyright (c) 2016 Dan Klammer.
- DevOpicons (<https://github.com/file-icons/DevOpicons>):
  **partially UNVERIFIED.** It is a heavily optimised version of
  Devicons by Theodore Vorillas
  (<https://github.com/vorillaz/devicons>, MIT). The DevOpicons
  repo itself has no LICENSE file and its README states no license
  for the optimisation work, so the original MIT grant is the only
  verified term; the optimiser's own grant is not recorded.
- A handful of eDEX-specific icons (`showDisks`, `up`, `dir`,
  `symlink`, `file`, `other`, `disk`, `rom`, `usb`) are defined in
  `tools/file-icons-generator.js` itself and fall under this
  project's GPL-3.0.

Many icons depict third-party product logos; those marks belong to
their owners and are used for file-type identification only.

## Sound effects (UNVERIFIED)

Files: `src/assets/audio/*.wav` (13 files: alarm, denied, error,
expand, folder, granted, info, keyboard, panels, scan, stdin,
stdout, theme). The README credits IceWolf
(<https://soundcloud.com/iamicewolf>) with composing the sound
effects for v2.1.x and above. No license terms, grant, or
permission record for these files was found in this tree or in
upstream material checked, and the wav files carry no embedded
copyright metadata. Provenance is therefore: contributed to
upstream eDEX-UI by IceWolf, terms unverified. Confirming a grant
(or replacing the sounds) is an owner decision before publishing.

## GeoLite2 database (runtime download, not bundled)

No GeoIP database is in this repo or the packaged app. At runtime
(if `geoIpLookup` is enabled) `src/lib/geoDbDownload.js` downloads
GeoLite2-City from a redistribution mirror
(`GitSquared/node-geolite2-redist`) into the user cache. The data
is MaxMind's, under the GeoLite End User License Agreement
(<https://www.maxmind.com/en/geolite/eula>), which incorporates
the Creative Commons Attribution-ShareAlike 4.0 license for
copyrightable elements and requires attribution. Required
attribution, in MaxMind's example wording:

> This product includes GeoLite Data created by MaxMind, available
> from <https://www.maxmind.com>.

The same line is in the README. The EULA also obliges users to
keep the data updated and destroy old versions within 30 days of a
new release, restricts disclosure to third parties, and forbids
using the data to identify specific households, individuals, or
street addresses. Whether depending on the upstream author's
mirror (a single point of failure outside this fork's control) is
acceptable, versus mirroring or bundling, is an open owner decision
in the publication checklist.

## Everything else bundled

Themes (`src/assets/themes/*.json`, 21 files), keyboard layouts
(`src/assets/kb_layouts/*.json`, 19 files), CSS
(`src/assets/css/`), `src/assets/misc/boot_log.txt`, the app icon
(`src/assets/icons/icon.icns`, `media/icon.*`,
`media/linuxIcons/`), logo and screenshots (`media/`) carry no
separate third-party license notice in the tree and are treated as
part of upstream eDEX-UI under GPL-3.0. Two caveats: some keyboard
layouts and themes were community-contributed upstream (e.g. the
DVORAK layout credited in the README) with no per-file grant
recorded, and `media/sponsor-uidev-bytes.jpg` is a third-party
sponsor image whose terms are not recorded — both are noted here
as unverified rather than asserted clean.

Runtime npm dependencies (Electron, xterm.js, systeminformation,
pdfjs-dist, etc.) are not vendored in this repo; they are installed
from `package.json`/`src/package.json` and keep their own licenses
in their packages.
