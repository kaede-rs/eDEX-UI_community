> **Unofficial fork:** eDEX-UI Community is an unofficial, community-maintained fork of [GitSquared/edex-ui](https://github.com/GitSquared/edex-ui), which was archived on Oct 18th, 2021 and is no longer maintained upstream. This fork (maintained by [kaede-rs](https://github.com/kaede-rs)) continues it — dependency upgrades, deprecated-API fixes, security hardening, and fork/PR tooling — with the look kept as close to upstream as possible. It is not affiliated with or endorsed by the upstream author. Pull requests target this fork's `main` branch. See [CONTRIBUTING.md](CONTRIBUTING.md) and [CHANGELOG.md](CHANGELOG.md).

<p align="center">
  <br>
  <img alt="Logo" src="media/logo.png">
  <br><br>
  eDEX-UI Community 3.0.0 — unofficial fork. Build from source
  (below) or use a release artifact when published; release
  artifacts ship with SHA256SUMS and are unsigned.
  <br><br>
</p>

eDEX-UI Community is a fullscreen, cross-platform terminal emulator and system monitor that looks and feels like a sci-fi computer interface.

---

<a href="https://youtu.be/BGeY1rK19zA">
  <img align="right" width="400" alt="Demo on YouTube" src="media/youtube-demo-teaser.gif">
</a>

Heavily inspired from the [TRON Legacy movie effects](https://web.archive.org/web/20170511000410/http://jtnimoy.com/blogs/projects/14881671) (especially the [Board Room sequence](https://gmunk.com/TRON-Board-Room)), the eDEX-UI project was originally meant to be _"[DEX-UI](https://github.com/seenaburns/dex-ui) with less « art » and more « distributable software »"_.

While keeping a futuristic look and feel, it strives to maintain a certain level of functionality and to be usable in real-life scenarios, with the larger goal of bringing science-fiction UXs to the mainstream.

<br>

It might or might not be a joke taken too seriously.

---

<p align="center">
  <em>Jump to: <br><a href="#features">Features</a> — <a href="#screenshots">Screenshots</a> — <a href="#qa">Questions & Answers</a> — <strong><a href="#how-do-i-get-it">Download</a></strong> — <a href="#featured-in">Featured In</a> — <a href="#useful-commands-for-the-nerds">Contributor Instructions</a> — <a href="#credits">Credits</a></em>
</p>

## Features

- Fully featured terminal emulator with tabs, colors, mouse events, and support for `curses` and `curses`-like applications.
- Real-time system (CPU, RAM, swap, processes) and network (GeoIP, active connections, transfer rates) monitoring. The external-IP lookup can be disabled in settings (`externalIpLookup`). GeoIP is opt-in and off by default: enable `geoIpLookup` and add your own MaxMind account ID + license key in settings to download the GeoLite2-City database from MaxMind (this fork does not redistribute it); until then the globe simply shows no location pins.
- Full support for touch-enabled displays, including an on-screen keyboard.
- Directory viewer that follows the CWD (current working directory) of the terminal.
- Advanced customization using themes, on-screen keyboard layouts, CSS injections. Theme files are user-installed trusted customization: color/font values are validated and overwritten with their safe form at load, CSS is purified of breakout/@import/url(), but only install themes you trust. Editing a bundled-name theme/keyboard/font in the config dir is preserved across updates (hash-manifest mirror); delete the file to receive the bundled version again.
- Optional sound effects made by a talented sound designer for maximum hollywood hacking vibe.

## Screenshots

The screenshots below are upstream eDEX-UI 2.2 captures, kept for
reference; this fork's UI is intentionally near-identical, except
the main font is now IBM Plex Sans Condensed (see Third-party).

![Default screenshot](media/screenshot_default.png)

_[neofetch](https://github.com/dylanaraps/neofetch) on upstream eDEX-UI 2.2 with the default "tron" theme & QWERTY keyboard_

![Blade screenshot](media/screenshot_blade.png)

_Checking out available themes in the config dir with [`ranger`](https://github.com/ranger/ranger) on upstream eDEX-UI 2.2 with the "blade" theme_

![Disrupted screenshot](media/screenshot_disrupted.png)

_[cmatrix](https://github.com/abishekvashok/cmatrix) on upstream eDEX-UI 2.2 with the experimental "tron-disrupted" theme, and the user-contributed DVORAK keyboard_

![Horizon screenshot](media/screenshot_horizon.png)

_Editing eDEX-UI source code with `nvim` on upstream eDEX-UI 2.2 with the custom [`horizon-full`](https://github.com/GitSquared/horizon-edex-theme) theme_

## Q&A

#### How do I get it?

Build from source (see "Contributor Instructions" below), or
download a release artifact from [this fork's releases](https://github.com/kaede-rs/eDEX-UI_community/releases)
when one is published. The upstream v2.2.8 binaries are from 2021
and do not include this fork's changes. Fork builds are unsigned;
verify downloads against the published `SHA256SUMS`. On Linux,
`chmod +x` the AppImage to run it. Only the Linux x64 build is
CI-verified; macOS/Windows/arm64 packaging scripts exist but are
unverified.

Upgrading from upstream eDEX-UI (or an earlier fork build): the
app identity changed to eDEX-UI Community, so the config directory
moved (e.g. `~/.config/eDEX-UI Community` on Linux). On first start,
your existing `settings.json`, `shortcuts.json`, themes, keyboards
and fonts are copied over once from the old `eDEX-UI` config
directory; existing files are never overwritten and the old
directory is left untouched.

#### I have a problem!

Search [this fork's issues](https://github.com/kaede-rs/eDEX-UI_community/issues) first. Upstream issues
are archived and not monitored for this fork. Security issues:
see [SECURITY.md](SECURITY.md) (private vulnerability reporting,
not a public issue).

#### Can you disable the keyboard/the filesystem display?

You can't disable them (yet) but you can hide them. See the `tron-notype` theme.

#### Why is the file browser saying that "Tracking Failed"? (Windows only)

On Linux and macOS, eDEX tracks where you're going in your terminal tab to display the content of the current folder on-screen.
Sadly, this is technically impossible to do on Windows right now, so the file browser reverts back to a "detached" mode. You can still use it to browse files & directories and click on files to input their path in the terminal.

#### Can this run on a Raspberry Pi / ARM device?

Not currently: only Linux x64 is built and verified. The arm64
prebuilds were upstream's; this fork's packaging prunes native
modules to the build host architecture.

#### Is this repo actively maintained?

The upstream project was archived in 2021. This fork is maintained
— dependency upgrades, security hardening, and fork/PR tooling —
with the look kept unchanged.

#### How was this made?

The original eDEX-UI was created by [Squared](https://github.com/GitSquared);
this fork modernizes it (Electron 45, sandboxed renderer, current
dependencies) while keeping the look. See [CHANGELOG.md](CHANGELOG.md)
for what changed since upstream v2.2.8.

## Featured in... (upstream coverage)

- [Linux Uprising Blog](https://www.linuxuprising.com/2018/11/edex-ui-fully-functioning-sci-fi.html)
- [Upstream author's post on r/unixporn](https://www.reddit.com/r/unixporn/comments/9ysbx7/oc_a_little_project_that_ive_been_working_on/)
- [Korben article (in french)](https://korben.info/une-interface-futuriste-pour-vos-ecrans-tactiles.html)
- [Hacker News](https://news.ycombinator.com/item?id=18509828)
- [A tweet about upstream eDEX-UI](https://twitter.com/mikemaccana/status/1065615451940667396)
- [BoingBoing article](https://boingboing.net/2018/11/23/simulacrum-sf.html)
- [OReilly 4 short links](https://www.oreilly.com/ideas/four-short-links-23-november-2018)
- [Hackaday](https://hackaday.com/2018/11/23/look-like-a-movie-hacker/)
- [Developpez.com (another french link)](https://www.developpez.com/actu/234808/Une-application-de-bureau-ressemble-a-une-interface-d-ordinateur-de-science-fiction-inspiree-des-effets-du-film-TRON-Legacy/)
- [GitHub Blog's Release Radar November 2018](https://blog.github.com/2018-12-21-release-radar-november-2018/)
- [opensource.com Productive Tools for 2019](https://opensource.com/article/19/1/productivity-tool-edex-ui)
- [O'Reilly 4 short links (again)](https://www.oreilly.com/radar/four-short-links-7-july-2020/)
- [LinuxLinks](https://www.linuxlinks.com/linux-candy-edex-ui-sci-fi-computer-terminal-emulator-system-monitor/)
- [Linux For Everyone (Youtube)](https://www.youtube.com/watch?v=gbzqCAjm--g)
- [BestOfJS Rising Stars 2020](https://risingstars.js.org/2020/en#edex-ui)
- [The Geek Freaks (Youtube/German)](https://youtu.be/TSjMIeLG0Sk)
- [JSNation Open Source Awards 2021](https://osawards.com/javascript/#nominees) (Nominee - Fun Side Project of the Year)

## Useful commands for the nerds

**IMPORTANT NOTE:** the following instructions are meant for running eDEX from the latest unoptimized, unreleased, development version. If you'd like to get stable software instead, refer to [these](#how-do-i-get-it) instructions.

#### Starting from source (this fork):

Prerequisites: Bun (see `.bun-version`) for installs, tests and
build tooling, Node 24 (see `.nvmrc`; `nvm use` works) for the
native-module rebuild, `git`, and on Linux the usual Electron build
tools. The app itself runs on Electron's bundled Node; Bun is not
needed at runtime. No secrets or signing certificates are needed;
fork builds are unsigned.

```sh
git clone https://github.com/kaede-rs/eDEX-UI_community.git
cd eDEX-UI_community
nvm use
bun install --frozen-lockfile
bun install --cwd src --frozen-lockfile
cd src && ../node_modules/.bin/electron-rebuild -f -w node-pty && cd ..
bun run start
```

Both installs are required — the app's runtime dependencies (signale,
node-pty, …) live in `src/package.json`, so installing only the root
fails at startup with `Cannot find module 'signale'`. The
electron-rebuild step recompiles node-pty against Electron's ABI.
`bun run start` emits the TypeScript sources into `prebuild-src/`
(unminified, the same layout the packaged build uses) and launches
Electron there; it shows the intro boot log — pass
`bun run start -- --nointro` to skip it (or set `"nointro": true` in
settings).

The repo has two `package.json` files (`/` and `/src`), each with its
own `bun.lock`; install both. The file-icon assets are committed as
plain files (`src/assets/icons/file-icons.json`), so no submodule
checkout is needed; `tools/file-icons-generator.js` regenerates those
assets (needs the upstream file-icons repos cloned alongside; see its
header). Arch/Omarchy equivalents of the Ubuntu CI packages are
untested — see [CONTRIBUTING.md](CONTRIBUTING.md).

To save ~65MB of disk, the `src/` install may use
`bun install --cwd src --frozen-lockfile --omit=optional` (skips
pdfjs-dist's Node-only `@napi-rs/canvas` and the macOS-only
temperature sensor); never omit optional deps in the root install —
`postject` (used by `@electron/fuses` at packaging time) is optional
there and packaging breaks without it. See
[CONTRIBUTING.md](CONTRIBUTING.md).

#### Building

Note: Due to native modules, you can only build targets for the host OS you are using.

- `bun install --frozen-lockfile` in the repo root and
  `bun install --cwd src --frozen-lockfile`, then
  `cd src && ../node_modules/.bin/electron-rebuild -f -w node-pty && cd ..`
  (the old upstream `install-linux` / `install-windows` scripts were
  removed: they ran an unfrozen install, which can rewrite the
  lockfiles)
- `bun run prebuild-linux`, then
  `./node_modules/.bin/electron-builder --linux --x64 --publish never`
  (unsigned fork build)

The script will minify the source code, recompile native dependencies and create distributable assets in the `dist` folder.

`bun run audit:snyk` is optional and not part of CI (CI gates on the
dependency audit): snyk is not a project dependency, the script
fetches it via `bun x snyk` at run time. `osx-temperature-sensor` in
`src/package.json` is an optional dependency for the same reason:
it is systeminformation's macOS-only native module for
`cpuTemperature()`; Linux/Windows installs skip building it, and
without it macOS temperature readings are simply empty.

#### Getting the bleeding edge

Upstream nightly binaries are gone with the archived upstream repo. For this fork, the latest CI run on `main` publishes an unsigned Linux AppImage as a workflow artifact (see `.github/workflows/ci.yml`).

## Credits

eDEX-UI was originally created by [Squared](https://github.com/GitSquared)
([website](https://gaby.dev)). This unofficial fork is maintained
by [kaede-rs](https://github.com/kaede-rs); please report fork
issues to [this repository](https://github.com/kaede-rs/eDEX-UI_community/issues),
not to the upstream author.

[PixelyIon](https://github.com/PixelyIon) helped upstream get started with Windows compatibility.

[IceWolf](https://soundcloud.com/iamicewolf) composed the sound effects on v2.1.x and above.

## Thanks

eDEX-UI was inspired by the work of [Seena](https://github.com/seenaburns) on [r/unixporn](https://reddit.com/r/unixporn).

This project uses a bunch of open-source libraries, frameworks and tools, see [the full dependency graph](https://github.com/kaede-rs/eDEX-UI_community/network/dependencies).

Thanks namely to the developers behind [xterm.js](https://github.com/xtermjs/xterm.js), [systeminformation](https://github.com/sebhildebrandt/systeminformation) and [SmoothieCharts](https://github.com/joewalnes/smoothie).

Huge thanks to [Rob "Arscan" Scanlon](https://github.com/arscan) for making the fantastic [ENCOM Globe](https://github.com/arscan/encom-globe), also inspired by the TRON: Legacy movie, and distributing it freely. His work really puts the icing on the cake.

## Licensing

Licensed under the [GPL-3.0-only](LICENSE). Upstream stated only
"GPL-3.0" without an only/or-later grant; this fork adopts the
conservative `GPL-3.0-only` identifier so it never claims rights
upstream may not have granted (see THIRD-PARTY-NOTICES.md).

## Third-party

Bundled third-party assets (fonts, ENCOM Globe, file icons, sound
effects) keep their own licenses; see
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for the full
attribution record. The main UI font is IBM Plex Sans Condensed
(SIL OFL 1.1), replacing upstream's commercial United Sans in
Phase 14; the sound-effect terms remain unverified (kept with attribution;
see THIRD-PARTY-NOTICES.md).

This product includes GeoLite Data created by MaxMind, available
from <https://www.maxmind.com>. (GeoIP is opt-in: the
GeoLite2-City database is downloaded from MaxMind at runtime with
the user's own account, never bundled or redistributed by this
fork; see THIRD-PARTY-NOTICES.md.)
