declare global {
    interface Window {
        MediaPlayer: typeof MediaPlayer;
    }
}
declare const module: { exports: Record<string, unknown> } | undefined;

type Icon = { width: number; height: number; svg: string };

export class MediaPlayer {
    declare _icons: Record<string, Icon>;
    declare _iconcolor: string;
    declare _mediaContainer: HTMLElement;
    declare _media: HTMLMediaElement;
    declare _mediaControls: HTMLElement;
    declare _playpause: HTMLElement;
    declare _volumeIcon: HTMLElement;
    declare _volume: HTMLElement;
    declare _volumeBar: HTMLElement;
    declare _progress: HTMLElement;
    declare _progressBar: HTMLElement;
    declare _fullscreen: HTMLElement | null;
    declare _mediaTime: HTMLElement;
    declare _volumeDrag: boolean;
    declare _fsControlsVisible: boolean;
    declare _fullscreenTimeout: ReturnType<typeof setTimeout> | null;
    declare _handleFullscreenControlsBound: (() => void) | null;

    constructor(opts: { modalId: string; type: string; icons: Record<string, Icon> }) {
        const modalElementId = "modal_" + opts.modalId;
        const type = opts.type;
        // Icons come from the caller (loaded via edex.assets); the
        // file-icons.json require is gone with the bridge.
        this._icons = opts.icons;
        this._iconcolor = `rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b})`;
        const root = document.getElementById(modalElementId) as HTMLElement;
        this._mediaContainer = root.querySelector(".media_container") as HTMLElement;
        this._media = root.querySelector(type) as HTMLMediaElement;
        this._mediaControls = root.querySelector(".media_controls") as HTMLElement;
        this._playpause = root.querySelector(".playpause") as HTMLElement;
        this._volumeIcon = root.querySelector(".volume_icon") as HTMLElement;
        this._volume = root.querySelector(".volume") as HTMLElement;
        this._volumeBar = root.querySelector(".volume_bar") as HTMLElement;
        this._progress = root.querySelector(".progress") as HTMLElement;
        this._progressBar = root.querySelector(".progress_bar") as HTMLElement;
        this._fullscreen = root.querySelector(".fs") as HTMLElement | null;
        this._mediaTime = root.querySelector(".media_time") as HTMLElement;

        this._volumeDrag = false;
        this._fsControlsVisible = true;
        this._fullscreenTimeout = null;
        this._handleFullscreenControlsBound = null;
        const media = this._media;
        media.controls = false;
        this._mediaControls.setAttribute("data-state", "visible");

        media.addEventListener("loadedmetadata", () => {
            this._mediaTime.textContent = "00:00:00";
        });
        media.addEventListener("play", () => this.changeButtonState(), false);
        media.addEventListener("pause", () => this.changeButtonState(), false);
        media.addEventListener("timeupdate", () => {
            this._progressBar.style.width = Math.floor((media.currentTime / media.duration) * 100) + "%";
            this._mediaTime.textContent = this.mediaTimeToHMS(media.currentTime);
        });

        this._volume.addEventListener("mousedown", (e) => {
            this._volumeDrag = true;
            media.muted = false;
            this.updateVolume(e.pageX);
        });

        this._volumeIcon.addEventListener("click", () => {
            media.muted = !media.muted;
            if (media.muted) {
                const icon = this._icons["mute"] as Icon;
                // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                this._volumeIcon.innerHTML = `<svg viewBox="0 0 ${icon.width} ${icon.height}" fill="${this._iconcolor}">
                                        ${icon.svg}
                                    </svg>`;
            } else {
                this.updateVolumeIcon(media.volume);
            }
        });

        const progressEl = this._progress;
        progressEl.addEventListener("click", (e) => {
            const pos =
                (e.pageX - (progressEl.offsetLeft + (progressEl.offsetParent as HTMLElement).offsetLeft)) /
                progressEl.offsetWidth;
            media.currentTime = pos * media.duration;
        });
        this._playpause.addEventListener("click", () => {
            media.paused || media.ended ? media.play() : media.pause();
        });
        if (this._fullscreen)
            this._fullscreen.addEventListener("click", () => {
                this.handleFullscreen();
            });

        document.addEventListener("fullscreenchange", () => {
            this.setFullscreenData(!!document.fullscreenElement);
        });
        document.addEventListener("mouseup", (e) => {
            if (this._volumeDrag) {
                this._volumeDrag = false;
                this.updateVolume(e.pageX);
            }
        });
        document.addEventListener("mousemove", (e) => {
            if (this._volumeDrag) {
                this.updateVolume(e.pageX);
            }
        });
    }

    changeButtonState(): void {
        const icons = this._icons;
        if (this._media.paused || this._media.ended) {
            this._playpause.setAttribute("data-state", "play");
            const icon = icons["play"] as Icon;
            // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
            this._playpause.innerHTML = `
                    <svg viewBox="0 0 ${icon.width} ${icon.height}" fill="${this._iconcolor}">
                        ${icon.svg}
                    </svg>`;
        } else {
            this._playpause.setAttribute("data-state", "pause");
            const icon = icons["pause"] as Icon;
            // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
            this._playpause.innerHTML = `
                    <svg viewBox="0 0 ${icon.width} ${icon.height}" fill="${this._iconcolor}">
                        ${icon.svg}
                    </svg>`;
        }
    }

    setFullscreenData(state: boolean): void {
        if (this._fullscreen === null) {
            return;
        }
        this._mediaContainer.setAttribute("data-fullscreen", String(!!state));
        this._fullscreen.setAttribute("data-state", state ? "cancel-fullscreen" : "go-fullscreen");
        const buttonIcon = this._icons[state ? "fullscreen-exit" : "fullscreen"] as Icon;
        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        this._fullscreen.innerHTML = `
                <svg viewBox="0 0 ${buttonIcon.width} ${buttonIcon.height}" fill="${this._iconcolor}">
                    ${buttonIcon.svg}
                </svg>`;
    }

    handleFullscreen(): void {
        if (document.fullscreenElement) {
            document.exitFullscreen();
            this.setFullscreenData(false);

            this._mediaContainer.removeEventListener("mousemove", this._handleFullscreenControlsBound as () => void);
            this._fsControlsVisible = true;
            clearTimeout(this._fullscreenTimeout as ReturnType<typeof setTimeout>);
            this.fullscreenVisible();
        } else {
            this._mediaContainer.requestFullscreen();
            this.setFullscreenData(true);

            this._fsControlsVisible = false;
            this.fullscreenHidden();
            // Bound once so removeEventListener above can match it
            // (the closure version removed a different reference
            // than it added, so the listener never came off).
            if (!this._handleFullscreenControlsBound) {
                this._handleFullscreenControlsBound = () => this.handleFullscreenControls();
            }
            this._mediaContainer.addEventListener("mousemove", this._handleFullscreenControlsBound as () => void);
        }
    }

    handleFullscreenControls(): void {
        if (!this._fsControlsVisible) {
            this._fsControlsVisible = true;
            this.fullscreenVisible();

            clearTimeout(this._fullscreenTimeout as ReturnType<typeof setTimeout>);

            this._fullscreenTimeout = setTimeout(() => {
                this._fsControlsVisible = false;
                this.fullscreenHidden();
            }, 2000);
        }
    }

    fullscreenHidden(): void {
        this._mediaContainer.style.cursor = "none";
        this._mediaControls.classList.add("fullscreen_hidden");
    }

    fullscreenVisible(): void {
        this._mediaContainer.style.cursor = "default";
        this._mediaControls.classList.remove("fullscreen_hidden");
    }

    mediaTimeToHMS(time: number): string {
        let seconds = parseInt(String(time), 10);
        const hours = Math.trunc(seconds / 3600);
        seconds = seconds % 3600;
        const minutes = Math.trunc(seconds / 60);
        seconds = seconds % 60;
        return (
            (hours < 10 ? "0" : "") +
            hours +
            ":" +
            (minutes < 10 ? "0" : "") +
            minutes +
            ":" +
            (seconds < 10 ? "0" : "") +
            seconds
        );
    }

    updateVolume(x: number): void {
        let vol =
            (x - (this._volumeBar.offsetLeft + (this._volumeBar.offsetParent as HTMLElement).offsetLeft)) /
            this._volumeBar.clientWidth;
        if (vol > 1) {
            vol = 1;
        }
        if (vol < 0) {
            vol = 0;
        }
        this._volumeBar.style.clip = "rect(0px, " + (vol * 100) / 20 + "vw,2vh,0px)";
        this._media.volume = vol;
        this.updateVolumeIcon(vol);
    }

    updateVolumeIcon(vol: number): void {
        const icon = this._icons[vol > 0 ? "volume" : "mute"] as Icon;
        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        this._volumeIcon.innerHTML = `<svg viewBox="0 0 ${icon.width} ${icon.height}" fill="${this._iconcolor}">
                                        ${icon.svg}
                                    </svg>`;
    }
}

// Interim ESM bridge: classic-script consumers (_renderer.js and
// friends) still resolve the bare `MediaPlayer` global until they import
// this module; publishing on window keeps that working unchanged.
if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.MediaPlayer = MediaPlayer;
}

// Guarded dual export: after the bridge flip the renderer has no
// `module` global (sandboxed); kept for Node-side consumers/tests.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        MediaPlayer,
    };
}
