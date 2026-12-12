class MediaPlayer {
    constructor(opts) {
        const modalElementId = "modal_" + opts.modalId;
        const type = opts.type;
        // Icons come from the caller (loaded via edex.assets); the
        // file-icons.json require is gone with the bridge.
        this._icons = opts.icons;
        this._iconcolor = `rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b})`;
        const root = /** @type {any} */ (document.getElementById(modalElementId));
        this._mediaContainer = root.querySelector(".media_container");
        this._media = root.querySelector(type);
        this._mediaControls = root.querySelector(".media_controls");
        this._playpause = root.querySelector(".playpause");
        this._volumeIcon = root.querySelector(".volume_icon");
        this._volume = root.querySelector(".volume");
        this._volumeBar = root.querySelector(".volume_bar");
        this._progress = root.querySelector(".progress");
        this._progressBar = root.querySelector(".progress_bar");
        this._fullscreen = root.querySelector(".fs");
        this._mediaTime = root.querySelector(".media_time");

        this._volumeDrag = false;
        this._fsControlsVisible = true;
        this._fullscreenTimeout = /** @type {any} */ (null);
        this._handleFullscreenControlsBound = /** @type {any} */ (null);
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
                const icon = "mute";
                // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                this._volumeIcon.innerHTML = `<svg viewBox="0 0 ${this._icons[icon].width} ${this._icons[icon].height}" fill="${this._iconcolor}">
                                        ${this._icons[icon].svg}
                                    </svg>`;
            } else {
                this.updateVolumeIcon(media.volume);
            }
        });

        const progressEl = this._progress;
        progressEl.addEventListener("click", (e) => {
            const pos =
                (e.pageX - (progressEl.offsetLeft + progressEl.offsetParent.offsetLeft)) / progressEl.offsetWidth;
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

    changeButtonState() {
        const icons = this._icons;
        if (this._media.paused || this._media.ended) {
            this._playpause.setAttribute("data-state", "play");
            // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
            this._playpause.innerHTML = `
                    <svg viewBox="0 0 ${icons["play"].width} ${icons["play"].height}" fill="${this._iconcolor}">
                        ${icons["play"].svg}
                    </svg>`;
        } else {
            this._playpause.setAttribute("data-state", "pause");
            // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
            this._playpause.innerHTML = `
                    <svg viewBox="0 0 ${icons["pause"].width} ${icons["pause"].height}" fill="${this._iconcolor}">
                        ${icons["pause"].svg}
                    </svg>`;
        }
    }

    setFullscreenData(state) {
        if (this._fullscreen === null) {
            return;
        }
        this._mediaContainer.setAttribute("data-fullscreen", String(!!state));
        this._fullscreen.setAttribute("data-state", state ? "cancel-fullscreen" : "go-fullscreen");
        const buttonIcon = state ? "fullscreen-exit" : "fullscreen";
        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        this._fullscreen.innerHTML = `
                <svg viewBox="0 0 ${this._icons[buttonIcon].width} ${this._icons[buttonIcon].height}" fill="${this._iconcolor}">
                    ${this._icons[buttonIcon].svg}
                </svg>`;
    }

    handleFullscreen() {
        if (document.fullscreenElement) {
            document.exitFullscreen();
            this.setFullscreenData(false);

            this._mediaContainer.removeEventListener("mousemove", this._handleFullscreenControlsBound);
            this._fsControlsVisible = true;
            clearTimeout(this._fullscreenTimeout);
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
            this._mediaContainer.addEventListener("mousemove", this._handleFullscreenControlsBound);
        }
    }

    handleFullscreenControls() {
        if (!this._fsControlsVisible) {
            this._fsControlsVisible = true;
            this.fullscreenVisible();

            clearTimeout(this._fullscreenTimeout);

            this._fullscreenTimeout = setTimeout(() => {
                this._fsControlsVisible = false;
                this.fullscreenHidden();
            }, 2000);
        }
    }

    fullscreenHidden() {
        this._mediaContainer.style.cursor = "none";
        this._mediaControls.classList.add("fullscreen_hidden");
    }

    fullscreenVisible() {
        this._mediaContainer.style.cursor = "default";
        this._mediaControls.classList.remove("fullscreen_hidden");
    }

    mediaTimeToHMS(time) {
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

    updateVolume(x) {
        let vol =
            (x - (this._volumeBar.offsetLeft + this._volumeBar.offsetParent.offsetLeft)) / this._volumeBar.clientWidth;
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

    updateVolumeIcon(vol) {
        const icon = vol > 0 ? "volume" : "mute";
        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        this._volumeIcon.innerHTML = `<svg viewBox="0 0 ${this._icons[icon].width} ${this._icons[icon].height}" fill="${this._iconcolor}">
                                        ${this._icons[icon].svg}
                                    </svg>`;
    }
}

// Guarded: after the bridge flip the renderer has no `module` global
// (sandboxed); the class is loaded via <script> and used as bare
// `MediaPlayer`.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        MediaPlayer,
    };
}
