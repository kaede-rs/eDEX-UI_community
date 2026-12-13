declare global {
    interface Window {
        FilesystemDisplay: typeof FilesystemDisplay;
        planRowDiff: typeof import("../lib/fsRowDiff.js").planRowDiff;
        themeChanger: (name: string) => void;
        remakeKeyboard: (name: string) => void;
        openShortcutsHelp: () => void;
        _encodePathURI: (path: string) => string;
    }
}
declare const module: { exports: Record<string, unknown> } | undefined;
// Lazily loaded panel classes, published on window by their modules;
// bare names resolve through window until _renderer imports them.
declare const DocReader: typeof import("./docReader.class.js").DocReader;
declare const MediaPlayer: typeof import("./mediaPlayer.class.js").MediaPlayer;

type Icon = { width: number; height: number; svg: string };
type FsEntry = {
    name: string;
    path?: string;
    type: string;
    category?: string;
    hidden?: boolean;
    size?: number | string | undefined;
    lastAccessed?: number | string | undefined;
};
type FsBlock = { mount: string; use: number; size: number; used: number };
type FsRow = {
    key: string;
    html: string;
    className: string;
    action: string;
    innerHTML: string;
    blockIndex: number;
};

// file-icons.json is 3.1MB in main: the renderer never receives
// the whole object. It fetches the fixed UI icons once (shared
// promise across instances) and, per listing, only the icon
// objects matchIcons named that it does not already hold.
let sharedFixedIconsPromise: Promise<Record<string, Icon>> | null = null;
const FIXED_ICON_NAMES = [
    "showDisks",
    "up",
    "symlink",
    "disk",
    "rom",
    "usb",
    "file",
    "dir",
    "other",
    "zoom-in",
    "zoom-out",
    "backwards",
    "forwards",
    "play",
    "pause",
    "volume",
    "mute",
    "fullscreen",
    "fullscreen-exit",
];

export class FilesystemDisplay {
    declare cwd: FsEntry[];
    declare cwd_path: string | null;
    declare iconcolor: string;
    declare _formatBytes: (bytes: number, decimals?: number) => string;
    declare icons: Record<string, Icon> | null;
    declare _ensureIcons: () => Promise<void>;
    declare edexIcons: Record<string, Icon>;
    declare filesContainer: HTMLElement;
    declare space_bar: { text: HTMLElement; bar: HTMLProgressElement };
    declare fsBlock: FsBlock | null;
    declare dirpath: string;
    declare failed: boolean;
    declare _noTracking: boolean;
    declare _runNextTick: boolean;
    declare _reading: boolean;
    declare _isDiskView: boolean;
    declare _renderedList: FsEntry[];
    declare _rowEls: Map<string, HTMLElement>;
    declare _rowSigs: Map<string, string>;
    declare _renderToken: number;
    declare _iconNamesCache: { key: string | null; names: string[] | null };
    declare _timer: number;
    declare setFailedState: () => void;
    declare followTab: () => boolean | undefined;
    declare watchFS: (dir: string) => void;
    declare _handleFsClick: (blockIndex: number, action: string | undefined) => Promise<void>;
    declare _dispatchFsClick: (entry: FsEntry, action: string | undefined, blockIndex: number) => Promise<void>;
    declare toggleHidedotfiles: () => void;
    declare toggleListview: () => void;
    declare readFS: (dir: string) => Promise<boolean | undefined>;
    declare readDevices: () => Promise<boolean | undefined>;
    declare render: (originBlockList: FsEntry[], isDiskView?: boolean) => Promise<boolean | undefined>;
    declare reCalculateDiskUsage: (path: string) => Promise<void>;
    declare renderDiskUsage: (fsBlock: FsBlock | null) => Promise<void>;
    declare openFile: (name: number | string) => Promise<void>;
    declare openMedia: (name: number | string, path?: string, type?: string) => Promise<void>;

    constructor(opts: { parentId: string }) {
        if (!opts.parentId) throw new Error("Missing options");

        this.cwd = [];
        this.cwd_path = null;
        this.iconcolor = `rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b})`;
        this._formatBytes = window.formatDiskSize;
        // File icons (file-icons.json) and the icon matcher live in main
        // now (edex.assets); loaded lazily and cached — render() is
        // async, so the first render awaits them deterministically.
        this.icons = null;
        this._ensureIcons = async () => {
            if (!this.icons) {
                if (!sharedFixedIconsPromise) {
                    sharedFixedIconsPromise = window.edex.assets.getIcons(FIXED_ICON_NAMES).catch((err: unknown) => {
                        sharedFixedIconsPromise = null;
                        throw err;
                    });
                }
                // Copy: per-listing icons merge into this.icons,
                // and instances must not share that mutation.
                this.icons = { ...(await sharedFixedIconsPromise) };
            }
        };
        this.edexIcons = {
            theme: {
                width: 24,
                height: 24,
                svg: '<path d="M 17.9994,3.99805L 17.9994,2.99805C 17.9994,2.44604 17.5514,1.99805 16.9994,1.99805L 4.9994,1.99805C 4.4474,1.99805 3.9994,2.44604 3.9994,2.99805L 3.9994,6.99805C 3.9994,7.55005 4.4474,7.99805 4.9994,7.99805L 16.9994,7.99805C 17.5514,7.99805 17.9994,7.55005 17.9994,6.99805L 17.9994,5.99805L 18.9994,5.99805L 18.9994,9.99805L 8.9994,9.99805L 8.9994,20.998C 8.9994,21.55 9.4474,21.998 9.9994,21.998L 11.9994,21.998C 12.5514,21.998 12.9994,21.55 12.9994,20.998L 12.9994,11.998L 20.9994,11.998L 20.9994,3.99805L 17.9994,3.99805 Z"/>',
            },
            themesDir: {
                width: 24,
                height: 24,
                svg: `<path d="m9.9994 3.9981h-6c-1.105 0-1.99 0.896-1.99 2l-0.01 12c0 1.104 0.895 2 2 2h16c1.104 0 2-0.896 2-2v-9.9999c0-1.104-0.896-2-2-2h-8l-1.9996-2z" stroke-width=".2"/><path stroke-linejoin="round" d="m18.8 9.3628v-0.43111c0-0.23797-0.19314-0.43111-0.43111-0.43111h-5.173c-0.23797 0-0.43111 0.19313-0.43111 0.43111v1.7244c0 0.23797 0.19314 0.43111 0.43111 0.43111h5.1733c0.23797 0 0.43111-0.19314 0.43111-0.43111v-0.43111h0.43111v1.7244h-4.3111v4.7422c0 0.23797 0.19314 0.43111 0.43111 0.43111h0.86221c0.23797 0 0.43111-0.19314 0.43111-0.43111v-3.879h3.449v-3.4492z" stroke-width=".086221" fill="${window.theme.colors.light_black}"/>`,
            },
            kblayout: {
                width: 24,
                height: 24,
                svg: '<path d="M 18.9994,9.99807L 16.9994,9.99807L 16.9994,7.99807L 18.9994,7.99807M 18.9994,12.9981L 16.9994,12.9981L 16.9994,10.9981L 18.9994,10.9981M 15.9994,9.99807L 13.9994,9.99807L 13.9994,7.99807L 15.9994,7.99807M 15.9994,12.9981L 13.9994,12.9981L 13.9994,10.9981L 15.9994,10.9981M 15.9994,16.9981L 7.99941,16.9981L 7.99941,14.9981L 15.9994,14.9981M 6.99941,9.99807L 4.99941,9.99807L 4.99941,7.99807L 6.99941,7.99807M 6.99941,12.9981L 4.99941,12.9981L 4.99941,10.9981L 6.99941,10.9981M 7.99941,10.9981L 9.99941,10.9981L 9.99941,12.9981L 7.99941,12.9981M 7.99941,7.99807L 9.99941,7.99807L 9.99941,9.99807L 7.99941,9.99807M 10.9994,10.9981L 12.9994,10.9981L 12.9994,12.9981L 10.9994,12.9981M 10.9994,7.99807L 12.9994,7.99807L 12.9994,9.99807L 10.9994,9.99807M 19.9994,4.99807L 3.99941,4.99807C 2.89441,4.99807 2.0094,5.89406 2.0094,6.99807L 1.99941,16.9981C 1.99941,18.1021 2.89441,18.9981 3.99941,18.9981L 19.9994,18.9981C 21.1034,18.9981 21.9994,18.1021 21.9994,16.9981L 21.9994,6.99807C 21.9994,5.89406 21.1034,4.99807 19.9994,4.99807 Z"/>',
            },
            kblayoutsDir: {
                width: 24,
                height: 24,
                svg: `<path d="m9.9994 3.9981h-6c-1.105 0-1.99 0.896-1.99 2l-0.01 12c0 1.104 0.895 2 2 2h16c1.104 0 2-0.896 2-2v-9.9999c0-1.104-0.896-2-2-2h-8l-1.9996-2z" stroke-width=".2"/><path stroke-linejoin="round" d="m17.48 11.949h-1.14v-1.14h1.14m0 2.8499h-1.14v-1.14h1.14m-1.7099-0.56999h-1.14v-1.14h1.14m0 2.8499h-1.14v-1.14h1.14m0 3.4199h-4.56v-1.14h4.56m-5.13-2.85h-1.1399v-1.14h1.14m0 2.8499h-1.1399v-1.14h1.14m0.56998 0h1.14v1.14h-1.14m0-2.8499h1.14v1.14h-1.14m1.7099 0.56999h1.14v1.14h-1.14m0-2.8499h1.14v1.14h-1.14m5.13-2.8494h-9.1199c-0.62982 0-1.1343 0.51069-1.1343 1.14l-0.0057 5.6998c0 0.62925 0.51013 1.14 1.14 1.14h9.1196c0.62925 0 1.14-0.5107 1.14-1.14v-5.6998c0-0.62926-0.5107-1.14-1.14-1.14z" stroke-width="0.114" fill="${window.theme.colors.light_black}"/>`,
            },
            settings: {
                width: 24,
                height: 24,
                svg: '<path d="M 11.9994,15.498C 10.0664,15.498 8.49939,13.931 8.49939,11.998C 8.49939,10.0651 10.0664,8.49805 11.9994,8.49805C 13.9324,8.49805 15.4994,10.0651 15.4994,11.998C 15.4994,13.931 13.9324,15.498 11.9994,15.498 Z M 19.4284,12.9741C 19.4704,12.6531 19.4984,12.329 19.4984,11.998C 19.4984,11.6671 19.4704,11.343 19.4284,11.022L 21.5414,9.36804C 21.7294,9.21606 21.7844,8.94604 21.6594,8.73004L 19.6594,5.26605C 19.5354,5.05005 19.2734,4.96204 19.0474,5.04907L 16.5584,6.05206C 16.0424,5.65607 15.4774,5.32104 14.8684,5.06903L 14.4934,2.41907C 14.4554,2.18103 14.2484,1.99805 13.9994,1.99805L 9.99939,1.99805C 9.74939,1.99805 9.5434,2.18103 9.5054,2.41907L 9.1304,5.06805C 8.52039,5.32104 7.95538,5.65607 7.43939,6.05206L 4.95139,5.04907C 4.7254,4.96204 4.46338,5.05005 4.33939,5.26605L 2.33939,8.73004C 2.21439,8.94604 2.26938,9.21606 2.4574,9.36804L 4.5694,11.022C 4.5274,11.342 4.49939,11.6671 4.49939,11.998C 4.49939,12.329 4.5274,12.6541 4.5694,12.9741L 2.4574,14.6271C 2.26938,14.78 2.21439,15.05 2.33939,15.2661L 4.33939,18.73C 4.46338,18.946 4.7254,19.0341 4.95139,18.947L 7.4404,17.944C 7.95639,18.34 8.52139,18.675 9.1304,18.9271L 9.5054,21.577C 9.5434,21.8151 9.74939,21.998 9.99939,21.998L 13.9994,21.998C 14.2484,21.998 14.4554,21.8151 14.4934,21.577L 14.8684,18.9271C 15.4764,18.6741 16.0414,18.34 16.5574,17.9431L 19.0474,18.947C 19.2734,19.0341 19.5354,18.946 19.6594,18.73L 21.6594,15.2661C 21.7844,15.05 21.7294,14.78 21.5414,14.6271L 19.4284,12.9741 Z"/>',
            },
        };

        const container = document.getElementById(opts.parentId) as HTMLElement;
        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        container.innerHTML = `
            <h3 class="title"><p>FILESYSTEM</p><p id="fs_disp_title_dir"></p></h3>
            <div id="fs_disp_container">
            </div>
            <div id="fs_space_bar">
                <h1>EXIT DISPLAY</h1>
                <h3>Calculating available space...</h3><progress value="100" max="100"></progress>
            </div>`;
        this.filesContainer = document.getElementById("fs_disp_container") as HTMLElement;
        this.space_bar = {
            text: document.querySelector("#fs_space_bar > h3") as HTMLElement,
            bar: document.querySelector("#fs_space_bar > progress") as HTMLProgressElement,
        };
        this.fsBlock = {} as FsBlock;
        this.dirpath = "";
        this.failed = false;
        this._noTracking = false;
        this._runNextTick = false;
        this._reading = false;
        this._isDiskView = false;
        // The list render() last displayed (a clone of this.cwd, or the
        // devices array in disk view) — the delegated click listener
        // below reads path/name from it by index.
        this._renderedList = [];
        // Row element reuse: key -> element / signature
        // of the last render, diffed via window.planRowDiff.
        this._rowEls = new Map();
        this._rowSigs = new Map();
        this._renderToken = 0;
        this._iconNamesCache = { key: null, names: null };

        // One delegated click listener for the file blocks (no onclick
        // code strings — the renderer has no eval after the bridge flip):
        // each block carries data-fs-index + data-fs-action, set in
        // render(). The space bar re-renders the file list in disk view.
        this.filesContainer.addEventListener("click", (e) => {
            const block = (e.target as HTMLElement).closest("[data-fs-index]") as HTMLElement | null;
            if (!block) return;
            this._handleFsClick(Number(block.dataset.fsIndex), block.dataset.fsAction);
        });
        (document.getElementById("fs_space_bar") as HTMLElement).addEventListener("click", () => {
            if (this._isDiskView) this.render(this.cwd);
        });
        // Directory watcher lives in main (edex.fs.watchDir); changes
        // arrive here and set the 1-second refresh flag, as before.
        window.edex.fs.onFsChanged((eventType: string) => {
            if (eventType !== "change") {
                // #758 - Don't refresh file view if only file contents have changed.
                this._runNextTick = true;
            }
        });

        this._timer = pollWhileVisible(() => {
            if (document.hidden) return;
            if (this._runNextTick === true) {
                this._runNextTick = false;
                this.readFS(this.dirpath);
            }
        }, 1000);

        this.setFailedState = () => {
            this.failed = true;
            // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
            container.innerHTML = `
            <h3 class="title"><p>FILESYSTEM</p><p id="fs_disp_title_dir">EXECUTION FAILED</p></h3>
            <h2 id="fs_disp_error">CANNOT ACCESS CURRENT WORKING DIRECTORY</h2>`;
        };

        this.followTab = () => {
            // Don't follow tabs when running in detached mode, see #432
            if (this._noTracking) return false;

            const num = window.currentTerm;

            window.term[num]!.oncwdchange = (cwd: string | null) => {
                // See #501
                if (this._noTracking) return false;

                if (cwd && cwd !== this.cwd_path && window.currentTerm === num) {
                    this.cwd_path = cwd;
                    if (cwd.startsWith("FALLBACK |-- ")) {
                        this.readFS(cwd.slice(13));
                        this._noTracking = true;
                        window.edex.fs.unwatch();
                    } else {
                        this.readFS(cwd);
                        this.watchFS(cwd);
                    }
                }
            };
        };
        this.followTab();

        // Main replaces any previous watcher when watching a new dir.
        this.watchFS = (dir: string) => {
            window.edex.fs.watchDir(dir);
        };

        // Click dispatch for the file blocks (render() sets data-fs-action
        // per entry; the Ctrl/Shift prefix behaviour from the old
        // generated onclick strings lives here). showDisks and up have no
        // Ctrl/Shift prefix, exactly as before.
        this._handleFsClick = async (blockIndex: number, action: string | undefined) => {
            const entry = this._renderedList[blockIndex];
            if (!entry) return;
            try {
                await this._dispatchFsClick(entry, action, blockIndex);
            } catch (err) {
                // e.g. shellQuote refusing a control-char filename:
                // no-op instead of typing keystrokes.
                console.warn(err);
            }
        };

        this._dispatchFsClick = async (entry: FsEntry, action: string | undefined, blockIndex: number) => {
            if (action === "show-disks") {
                this.readDevices();
                return;
            }
            if (action === "up") {
                if (this._noTracking) {
                    this.readFS(await window.edex.fs.getParentDir(this.dirpath));
                } else {
                    window.term[window.currentTerm]!.writelr("cd ..");
                }
                return;
            }
            if (window.keyboard.container.dataset.isCtrlOn === "true") {
                await window.edex.shell.openPath(entry.path as string);
                await window.edex.window.minimize();
                return;
            }
            if (window.keyboard.container.dataset.isShiftOn === "true") {
                window.term[window.currentTerm]!.write(
                    window.shellQuote(entry.path as string, window.edexAppInfo.platform, window.settings.shell)
                );
                return;
            }
            switch (action) {
                case "cd-dir":
                    if (this._noTracking) {
                        this.readFS(entry.path as string);
                    } else {
                        window.term[window.currentTerm]!.writelr(
                            `cd ${window.shellQuote(entry.name, window.edexAppInfo.platform, window.settings.shell)}`
                        );
                    }
                    break;
                case "cd-disk":
                    if (this._noTracking) {
                        // Detached mode has no terminal cwd grant:
                        // picking the mount in disk view asks main
                        // to confirm the grant; on
                        // cancel stay in disk view.
                        try {
                            await window.edex.fs.grantMount(entry.path as string);
                        } catch {
                            return;
                        }
                        this.readFS(entry.path as string);
                    } else if (window.edexAppInfo.platform === "win32") {
                        // Drive letter alone switches drives in cmd;
                        // PowerShell needs Set-Location with a quoted path.
                        window.term[window.currentTerm]!.writelr(
                            /^[A-Za-z]:\\?$/.test(entry.path as string)
                                ? (entry.path as string)
                                : `cd ${window.shellQuote(entry.path as string, window.edexAppInfo.platform, window.settings.shell)}`
                        );
                    } else {
                        window.term[window.currentTerm]!.writelr(
                            `cd ${window.shellQuote(entry.path as string, window.edexAppInfo.platform, window.settings.shell)}`
                        );
                    }
                    break;
                case "write-path":
                    window.term[window.currentTerm]!.write(
                        window.shellQuote(entry.path as string, window.edexAppInfo.platform, window.settings.shell)
                    );
                    break;
                case "open-file":
                    this.openFile(blockIndex);
                    break;
                case "open-media":
                    this.openMedia(blockIndex);
                    break;
                case "theme":
                    window.themeChanger(entry.name.slice(0, -5));
                    break;
                case "kblayout":
                    window.remakeKeyboard(entry.name.slice(0, -5));
                    break;
                case "settings":
                    window.openSettings();
                    break;
                case "shortcuts":
                    window.openShortcutsHelp();
                    break;
                default:
                    // "none" (system entries): no action.
                    break;
            }
        };

        this.toggleHidedotfiles = () => {
            if (window.settings.hideDotfiles) {
                container.classList.remove("hideDotfiles");
                window.settings.hideDotfiles = false;
            } else {
                container.classList.add("hideDotfiles");
                window.settings.hideDotfiles = true;
            }
        };

        this.toggleListview = () => {
            if (window.settings.fsListView) {
                container.classList.remove("list-view");
                window.settings.fsListView = false;
            } else {
                container.classList.add("list-view");
                window.settings.fsListView = true;
            }
        };

        this.readFS = async (dir: string) => {
            if (this.failed === true || this._reading) return false;
            this._reading = true;

            (document.getElementById("fs_disp_title_dir") as HTMLElement).innerText = this.dirpath;
            this.filesContainer.setAttribute("class", "");
            if (this._noTracking) {
                (document.querySelector("section#filesystem > h3.title > p:first-of-type") as HTMLElement).innerText =
                    "FILESYSTEM - TRACKING FAILED, RUNNING DETACHED FROM TTY";
            }

            if (window.edexAppInfo.platform === "win32" && dir.endsWith(":")) dir = dir + "\\";
            const tcwd = dir;
            // One round-trip: main lists the dir with lstat facts per
            // entry (replaces readdir + per-file lstat).
            let content;
            try {
                content = await window.edex.fs.listDir(tcwd);
            } catch (err) {
                console.warn(err);
                if (this._noTracking === true && this.dirpath) {
                    // #262
                    this.setFailedState();
                    setTimeout(() => {
                        this.readFS(this.dirpath);
                    }, 1000);
                } else {
                    this.setFailedState();
                }
            }

            this.reCalculateDiskUsage(tcwd);

            this.cwd = [];

            if (content) {
                for (const entry of content) {
                    const file = entry.name;
                    const e: FsEntry = {
                        name: file,
                        path: entry.path,
                        type: "other",
                        category: "other",
                        hidden: false,
                    };

                    if (entry.lstatFailed) {
                        // lstat failed (EPERM/EBUSY, ...): hidden system
                        // entry, exactly as the old fstat-undefined path.
                        e.type = "system";
                        e.hidden = true;
                    } else {
                        e.lastAccessed = entry.mtimeMs;

                        if (entry.isDirectory) {
                            e.category = "dir";
                            e.type = "dir";
                        }
                        if (e.category === "dir" && tcwd === window.edexPaths.userData && file === "themes")
                            e.type = "edex-themesDir";
                        if (e.category === "dir" && tcwd === window.edexPaths.userData && file === "keyboards")
                            e.type = "edex-kblayoutsDir";

                        if (entry.isSymbolicLink) {
                            e.category = "symlink";
                            e.type = "symlink";
                        }

                        if (entry.isFile) {
                            e.category = "file";
                            e.type = "file";
                            e.size = entry.size;
                        }
                    }

                    if (e.category === "file" && tcwd === window.edexPaths.themesDir && file.endsWith(".json"))
                        e.type = "edex-theme";
                    if (e.category === "file" && tcwd === window.edexPaths.keyboardsDir && file.endsWith(".json"))
                        e.type = "edex-kblayout";
                    if (e.category === "file" && tcwd === window.edexPaths.userData && file === "settings.json")
                        e.type = "edex-settings";
                    if (e.category === "file" && tcwd === window.edexPaths.userData && file === "shortcuts.json")
                        e.type = "edex-shortcuts";

                    if (file.startsWith(".")) e.hidden = true;

                    this.cwd.push(e);
                }
            }

            if (this.failed) return false;

            const ordering: Record<string, number> = {
                dir: 0,
                symlink: 1,
                file: 2,
                other: 3,
            };

            this.cwd.sort((a, b) => {
                return (
                    ordering[a.category as string]! - ordering[b.category as string]! || a.name.localeCompare(b.name)
                );
            });

            this.cwd.splice(0, 0, {
                name: "Show disks",
                type: "showDisks",
            });

            if (tcwd !== "/" && /^[A-Z]:\\$/i.test(tcwd) === false) {
                this.cwd.splice(1, 0, {
                    name: "Go up",
                    type: "up",
                });
            }

            this.dirpath = tcwd;
            this.render(this.cwd);
            this._reading = false;
        };

        this.readDevices = async () => {
            if (this.failed === true) return false;

            const blocks = await window.si.blockDevices();
            const devices: FsEntry[] = [];
            for (const block of blocks) {
                if (await window.edex.fs.exists(block.mount)) {
                    let type = block.type === "rom" ? "rom" : "disk";
                    if (block.removable && block.type !== "rom") {
                        type = "usb";
                    }

                    devices.push({
                        name: block.label !== "" ? `${block.label} (${block.name})` : `${block.mount} (${block.name})`,
                        type,
                        path: block.mount,
                    });
                }
            }

            this.render(devices, true);
        };

        this.render = async (originBlockList: FsEntry[], isDiskView?: boolean) => {
            // Work on a clone of the blocklist to avoid altering fsDisp.cwd
            const blockList = originBlockList.map((e) => ({ ...e }));

            if (this.failed === true) return false;

            // Overlapping renders (watcher + cd) must not interleave
            // their DOM reconciliation/animation.
            const token = ++this._renderToken;
            await this._ensureIcons();
            // One round-trip for all icon matches (main owns the
            // matcher), skipped when the name list is unchanged.
            const namesKey = blockList.map((e) => e.name).join("\0");
            let iconNames: string[];
            if (this._iconNamesCache.key === namesKey) {
                iconNames = this._iconNamesCache.names as string[];
            } else {
                iconNames = await window.edex.assets.matchIcons(blockList.map((e) => e.name));
                this._iconNamesCache = { key: namesKey, names: iconNames };
            }
            // Fetch only the matched icon objects not already held.
            const missingIcons = [...new Set(iconNames.filter((n) => n && !(this.icons as Record<string, Icon>)[n]))];
            if (missingIcons.length) {
                Object.assign(this.icons as Record<string, Icon>, await window.edex.assets.getIcons(missingIcons));
            }
            if (token !== this._renderToken) return false;
            this._isDiskView = !!isDiskView;
            this._renderedList = blockList;

            if (isDiskView) {
                (document.getElementById("fs_disp_title_dir") as HTMLElement).innerText =
                    "Showing available block devices";
                this.filesContainer.setAttribute("class", "disks");
            } else {
                (document.getElementById("fs_disp_title_dir") as HTMLElement).innerText = this.dirpath;
                this.filesContainer.setAttribute("class", "");
            }
            if (this._noTracking) {
                (document.querySelector("section#filesystem > h3.title > p:first-of-type") as HTMLElement).innerText =
                    "FILESYSTEM - TRACKING FAILED, RUNNING DETACHED FROM TTY";
            }

            const rows: FsRow[] = [];
            blockList.forEach((e, blockIndex) => {
                const hidden = e.hidden ? " hidden" : "";

                // Click action for this entry, dispatched by the delegated
                // listener in the constructor (_handleFsClick). This
                // replaces the generated onclick code strings: the
                // Ctrl/Shift prefix behaviour lives in _handleFsClick,
                // and showDisks/up have no prefix, exactly as before.
                let action: string;
                if (e.type === "showDisks") {
                    action = "show-disks";
                } else if (e.type === "up") {
                    action = "up";
                } else if (e.type === "dir" || e.type.endsWith("Dir")) {
                    action = "cd-dir";
                } else if (e.type === "disk" || e.type === "rom" || e.type === "usb") {
                    action = "cd-disk";
                } else if (e.type === "file") {
                    action = "open-file";
                } else if (e.type === "system") {
                    action = "none";
                } else if (e.type === "edex-theme") {
                    action = "theme";
                } else if (e.type === "edex-kblayout") {
                    action = "kblayout";
                } else if (e.type === "edex-settings") {
                    action = "settings";
                } else if (e.type === "edex-shortcuts") {
                    action = "shortcuts";
                } else {
                    action = "write-path";
                }

                let icon: Icon;
                let type = "";
                switch (e.type) {
                    case "showDisks":
                        icon = (this.icons as Record<string, Icon>).showDisks as Icon;
                        type = "--";
                        e.category = "showDisks";
                        break;
                    case "up":
                        icon = (this.icons as Record<string, Icon>).up as Icon;
                        type = "--";
                        e.category = "up";
                        break;
                    case "symlink":
                        icon = (this.icons as Record<string, Icon>).symlink as Icon;
                        break;
                    case "disk":
                        icon = (this.icons as Record<string, Icon>).disk as Icon;
                        break;
                    case "rom":
                        icon = (this.icons as Record<string, Icon>).rom as Icon;
                        break;
                    case "usb":
                        icon = (this.icons as Record<string, Icon>).usb as Icon;
                        break;
                    case "edex-theme":
                        icon = this.edexIcons.theme as Icon;
                        type = "eDEX-UI theme";
                        break;
                    case "edex-kblayout":
                        icon = this.edexIcons.kblayout as Icon;
                        type = "eDEX-UI keyboard layout";
                        break;
                    case "edex-settings":
                    case "edex-shortcuts":
                        icon = this.edexIcons.settings as Icon;
                        type = "eDEX-UI config file";
                        break;
                    case "system":
                        icon = this.edexIcons.settings as Icon;
                        break;
                    case "edex-themesDir":
                        icon = this.edexIcons.themesDir as Icon;
                        type = "eDEX-UI themes folder";
                        break;
                    case "edex-kblayoutsDir":
                        icon = this.edexIcons.kblayoutsDir as Icon;
                        type = "eDEX-UI keyboards folder";
                        break;
                    default: {
                        const iconName = iconNames[blockIndex];
                        icon = (this.icons as Record<string, Icon>)[iconName as string] as Icon;
                        if (typeof icon === "undefined") {
                            if (e.type === "file") icon = (this.icons as Record<string, Icon>).file as Icon;
                            if (e.type === "dir") {
                                icon = (this.icons as Record<string, Icon>).dir as Icon;
                                type = "folder";
                            }
                            if (typeof icon === "undefined") icon = (this.icons as Record<string, Icon>).other as Icon;
                        } else if (e.category !== "dir") {
                            type = (iconName as string).replace("icon-", "");
                        } else {
                            type = "special folder";
                        }
                        break;
                    }
                }

                if (type === "") type = e.type;
                e.type = type;

                // Handle displayable media
                if (e.type === "video" || e.type === "audio" || e.type === "image") {
                    this.cwd[blockIndex]!.type = e.type;
                    action = "open-media";
                }

                if (typeof e.size === "number") {
                    e.size = this._formatBytes(e.size);
                } else {
                    e.size = "--";
                }
                if (typeof e.lastAccessed === "number") {
                    e.lastAccessed = new Date(e.lastAccessed).toLocaleString();
                } else {
                    e.lastAccessed = "--";
                }

                const safeTypeClass = String(e.type).replace(/[^A-Za-z0-9_-]/g, "-");
                const className = `fs_disp_${safeTypeClass}${hidden}`;
                const innerHTML = `<svg viewBox="0 0 ${icon.width} ${icon.height}" fill="${this.iconcolor}">
                                    ${icon.svg}
                                </svg>
                                <h3>${window._escapeHtml(e.name)}</h3>
                                <h4>${window._escapeHtml(type)}</h4>
                                <h4>${window._escapeHtml(e.size)}</h4>
                                <h4>${window._escapeHtml(e.lastAccessed)}</h4>`;
                rows.push({
                    // Identity across renders: action + path (name
                    // for the path-less showDisks/up entries).
                    // Signature is the field tuple, not the built
                    // HTML (which embeds the whole icon SVG).
                    key: `${action}:${e.path || e.name}`,
                    html: [
                        className,
                        action,
                        e.name,
                        type,
                        e.size,
                        e.lastAccessed,
                        iconNames[blockIndex] || "",
                        this.iconcolor,
                    ].join("\0"),
                    className,
                    action,
                    innerHTML,
                    blockIndex,
                });
            });

            // Row reuse/diff (lib/fsRowDiff.js): identical
            // listing touches no DOM; a one-file change updates one
            // row instead of rebuilding + re-animating the whole
            // list. Unchanged rows keep their element (scroll and
            // hover survive watcher refreshes).
            const plan = window.planRowDiff(this._rowSigs, rows);
            const animateKeys = new Set([...plan.create, ...plan.changed]);
            // Identical listing: no DOM work — unless a superseded
            // render left rows mid-reveal (animationWait), which
            // this render must finish revealing.
            const pendingReveal = this.filesContainer.querySelector(".animationWait");
            if (!animateKeys.size && !plan.remove.length && !pendingReveal && this.filesContainer.childNodes.length) {
                return;
            }
            for (const key of plan.remove) {
                const el = this._rowEls.get(key);
                if (el) el.remove();
                this._rowEls.delete(key);
            }
            const nextSigs = new Map();
            const toReveal: HTMLElement[] = [];
            rows.forEach((row, rowIndex) => {
                nextSigs.set(row.key, row.html);
                let el = this._rowEls.get(row.key);
                if (!el) {
                    el = document.createElement("div");
                    this._rowEls.set(row.key, el);
                }
                if (animateKeys.has(row.key) || el.classList.contains("animationWait")) {
                    el.className = `${row.className} animationWait`;
                    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                    el.innerHTML = row.innerHTML;
                    toReveal.push(el);
                }
                if (el.dataset.fsIndex !== String(row.blockIndex))
                    el.dataset.fsIndex = row.blockIndex as unknown as string;
                if (el.dataset.fsAction !== row.action) el.dataset.fsAction = row.action;
                // Only move rows that are not already in place:
                // appendChild on every row forces layout work on
                // large listings even when nothing moved.
                if (this.filesContainer.children[rowIndex] !== el) {
                    this.filesContainer.insertBefore(el, this.filesContainer.children[rowIndex] || null);
                }
            });
            this._rowSigs = nextSigs;

            // Reveal animation for new/changed rows only, capped:
            // the first 40 trickle at 30ms with folder sounds as
            // before; beyond that rows appear at once instead of a
            // large directory taking 30ms x N (500 files = ~15s)
            // to finish rendering.
            let revealed = 0;
            for (const el of toReveal) {
                if (token !== this._renderToken) return;
                el.classList.remove("animationWait");
                if (revealed < 40 && (window.settings.hideDotfiles !== true || el.className.indexOf("hidden") === -1)) {
                    window.audioManager.folder.play();
                    revealed++;
                    await _delay(30);
                }
            }
        };

        this.reCalculateDiskUsage = async (path: string) => {
            this.fsBlock = null;
            // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
            this.space_bar.text.innerHTML = "Calculating available space...";
            this.space_bar.bar.removeAttribute("value");

            window.si
                .fsSize()
                .catch(() => {
                    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                    this.space_bar.text.innerHTML = "Could not calculate mountpoint usage.";
                    this.space_bar.bar.value = 100;
                })
                .then((d: FsBlock[]) => {
                    d.forEach((fsBlock) => {
                        if (path.startsWith(fsBlock.mount)) {
                            this.fsBlock = fsBlock;
                        }
                    });
                    this.renderDiskUsage(this.fsBlock);
                });
        };

        this.renderDiskUsage = async (fsBlock: FsBlock | null) => {
            if (this._isDiskView || fsBlock === null) return;

            const splitter = window.edexAppInfo.platform === "win32" ? "\\" : "/";
            const displayMount =
                fsBlock.mount.length < 18
                    ? fsBlock.mount
                    : (("..." + splitter + fsBlock.mount.split(splitter).pop()) as string);

            // See #226
            if (!isNaN(fsBlock.use)) {
                // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                this.space_bar.text.innerHTML = `Mount <strong>${window._escapeHtml(displayMount)}</strong> used <strong>${Math.round(fsBlock.use)}%</strong>`;
                this.space_bar.bar.value = Math.round(fsBlock.use);
            } else if (!isNaN((fsBlock.size / fsBlock.used) * 100)) {
                const usage = Math.round((fsBlock.size / fsBlock.used) * 100);

                // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                this.space_bar.text.innerHTML = `Mount <strong>${window._escapeHtml(displayMount)}</strong> used <strong>${usage}%</strong>`;
                this.space_bar.bar.value = usage;
            } else {
                // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                this.space_bar.text.innerHTML = "Could not calculate mountpoint usage.";
                this.space_bar.bar.value = 100;
            }
        };

        // Automatically start indexing supposed beginning CWD
        // See #365
        // ...except if we're hot-reloading, in which case this can mess up the rendering
        // See #392
        if (((window.performance.getEntriesByType("navigation")[0] || {}) as { type?: string }).type !== "reload") {
            this.readFS((window.term[window.currentTerm]!.cwd || window.settings.cwd) as string);
        }

        this.openFile = async (name: number | string) => {
            //Might add text formatting at some point, not now though - Surge
            let block!: FsEntry;

            if (typeof name === "number") {
                block = this.cwd[name] as FsEntry;
                name = block.name;
            }

            await this._ensureIcons();

            block!.path = (block!.path as string).replace(/\\/g, "/");

            const filetype = await window.edex.fs.lookupMime(
                (name as string).split(".")[(name as string).split(".").length - 1] as string
            );
            switch (filetype) {
                case "application/pdf": {
                    const html = `<div>
                        <div class="pdf_options">
                            <button class="zoom_in">
                                <svg viewBox="0 0 ${(this.icons as Record<string, Icon>)["zoom-in"]!.width} ${(this.icons as Record<string, Icon>)["zoom-in"]!.height}" fill="${this.iconcolor}">
                                    ${(this.icons as Record<string, Icon>)["zoom-in"]!.svg}
                                </svg>
                            </button>
                            <button class="zoom_out">
                                <svg viewBox="0 0 ${(this.icons as Record<string, Icon>)["zoom-out"]!.width} ${(this.icons as Record<string, Icon>)["zoom-out"]!.height}" fill="${this.iconcolor}">
                                    ${(this.icons as Record<string, Icon>)["zoom-out"]!.svg}
                                </svg>
                            </button>
                            <button class="previous_page">
                                <svg viewBox="0 0 ${(this.icons as Record<string, Icon>)["backwards"]!.width} ${(this.icons as Record<string, Icon>)["backwards"]!.height}" fill="${this.iconcolor}">
                                    ${(this.icons as Record<string, Icon>)["backwards"]!.svg}
                                </svg>
                            </button>
                            <span>Page: <span class="page_num"/></span><span>/</span> <span class="page_count"></span></span>
                            <button class="next_page">
                                <svg viewBox="0 0 ${(this.icons as Record<string, Icon>)["forwards"]!.width} ${(this.icons as Record<string, Icon>)["forwards"]!.height}" fill="${this.iconcolor}">
                                    ${(this.icons as Record<string, Icon>)["forwards"]!.svg}
                                </svg>
                            </button>
                        </div>
                        <div class="pdf_container fsDisp_mediaDisp">
                            <canvas class="pdf_canvas" />
                        </div>
                    </div>`;
                    const newModal = new Modal({
                        type: "custom",
                        title: name,
                        html: html,
                    });
                    const reader = new DocReader({
                        modalId: newModal.id,
                        path: block.path as string,
                    });
                    // Destroy the pdf.js loading task (and its
                    // worker) when the modal closes; Modal.close() calls
                    // onclose synchronously at close start.
                    newModal.onclose = () => reader.destroy();
                    break;
                }
                default:
                    if (filetype && (await window.edex.fs.getMimeCharset(filetype)) === "UTF-8") {
                        let data: string | undefined;
                        try {
                            data = await window.edex.fs.readFile(block.path as string, "utf-8");
                        } catch (err) {
                            new Modal({
                                type: "info",
                                title: "Failed to load file: " + (block.path as string),
                                message: String(err && (err as Error).message ? (err as Error).message : err),
                            });
                            console.log(err);
                        }
                        window.keyboard.detach();
                        new Modal(
                            {
                                type: "custom",
                                title: name,
                                // File data is assigned via the textarea
                                // value property below, never interpolated
                                // into HTML: a file containing
                                // </textarea><img onerror> must stay text
                                // (critical XSS).
                                html: `<textarea id="fileEdit" rows="40" cols="150" spellcheck="false"></textarea><p id="fedit-status"></p>`,
                                buttons: [
                                    { label: "Save to Disk", action: () => window.writeFile(block.path as string) },
                                ],
                            },
                            () => {
                                window.keyboard.attach();
                                window.term[window.currentTerm]!.term.focus();
                            }
                        );
                        (document.getElementById("fileEdit") as HTMLTextAreaElement).value = data as string;
                        break;
                    }
            }
        };

        this.openMedia = async (name: number | string, path?: string, type?: string) => {
            let block!: FsEntry, html: string;

            if (typeof name === "number") {
                block = this.cwd[name] as FsEntry;
                name = block.name;
            }

            await this._ensureIcons();

            block!.path = (block!.path as string).replace(/\\/g, "/");

            switch (type || block.type) {
                case "image":
                    html = `<img class="fsDisp_mediaDisp" src="${window._encodePathURI(path || (block.path as string))}" draggable="false">`;
                    break;
                case "audio":
                    html = `<div>
                                <div class="media_container" data-fullscreen="false">
                                    <audio class="media fsDisp_mediaDisp" preload="auto">
                                        <source src="${window._encodePathURI(path || (block.path as string))}">
                                        Unsupported audio format!
                                    </audio>
                                    <div class="media_controls" data-state="hidden">
                                        <div class="playpause media_button" data-state="play">
                                            <svg viewBox="0 0 ${(this.icons as Record<string, Icon>)["play"]!.width} ${(this.icons as Record<string, Icon>)["play"]!.height}" fill="${this.iconcolor}">
                                                ${(this.icons as Record<string, Icon>)["play"]!.svg}
                                            </svg>
                                        </div>
                                        <div class="progress_container">
                                            <div class="progress">
                                                <span class="progress_bar"></span>
                                            </div>
                                        </div>
                                        <div class="media_time">00:00:00</div>
                                        <div class="volume_icon">
                                            <svg viewBox="0 0 ${(this.icons as Record<string, Icon>)["volume"]!.width} ${(this.icons as Record<string, Icon>)["volume"]!.height}" fill="${this.iconcolor}">
                                                ${(this.icons as Record<string, Icon>)["volume"]!.svg}
                                            </svg>
                                        </div>
                                        <div class="volume">
                                            <div class="volume_bkg"></div>
                                            <div class="volume_bar"></div>
                                        </div>
                                    </div>
                                </div>
                            </div>`;
                    break;
                case "video":
                    html = `<div>
                                <div class="media_container" data-fullscreen="false">
                                    <video class="media fsDisp_mediaDisp" preload="auto">
                                        <source src="${window._encodePathURI(path || (block.path as string))}">
                                        Unsupported video format!
                                    </video>
                                    <div class="media_controls" data-state="hidden">
                                        <div class="playpause media_button" data-state="play">
                                            <svg viewBox="0 0 ${(this.icons as Record<string, Icon>)["play"]!.width} ${(this.icons as Record<string, Icon>)["play"]!.height}" fill="${this.iconcolor}">
                                                ${(this.icons as Record<string, Icon>)["play"]!.svg}
                                            </svg>
                                        </div>
                                        <div class="progress_container">
                                            <div class="progress">
                                                <span class="progress_bar"></span>
                                            </div>
                                        </div>
                                        <div class="media_time">00:00:00</div>
                                        <div class="volume_icon">
                                            <svg viewBox="0 0 ${(this.icons as Record<string, Icon>)["volume"]!.width} ${(this.icons as Record<string, Icon>)["volume"]!.height}" fill="${this.iconcolor}">
                                                ${(this.icons as Record<string, Icon>)["volume"]!.svg}
                                            </svg>
                                        </div>
                                        <div class="volume">
                                            <div class="volume_bkg"></div>
                                            <div class="volume_bar"></div>
                                        </div>
                                        <div class="fs media_button" data-state="go-fullscreen">
                                            <svg viewBox="0 0 ${(this.icons as Record<string, Icon>)["fullscreen"]!.width} ${(this.icons as Record<string, Icon>)["fullscreen"]!.height}" fill="${this.iconcolor}">
                                                ${(this.icons as Record<string, Icon>)["fullscreen"]!.svg}
                                            </svg>
                                        </div>
                                    </div>
                                </div>
                            </div>`;
                    break;
                default:
                    throw new Error("fsDisp media displayer: unknown type " + (type || block.type));
            }

            const newModal = new Modal({
                type: "custom",
                title: name,
                html,
            });
            if (block.type === "audio" || block.type === "video") {
                new MediaPlayer({
                    modalId: newModal.id,
                    path: block.path as string,
                    type: block.type,
                    icons: this.icons as Record<string, Icon>,
                } as { modalId: string; type: string; icons: Record<string, Icon> });
            }
        };
    }
}

// Interim ESM bridge: classic-script consumers (_renderer.js and
// friends) still resolve the bare `FilesystemDisplay` global until
// they import this module; publishing on window keeps that working
// unchanged.
if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.FilesystemDisplay = FilesystemDisplay;
}

// Guarded dual export: after the bridge flip the renderer has no
// `module` global (sandboxed); kept for Node-side consumers/tests.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        FilesystemDisplay,
    };
}
