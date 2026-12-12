class AudioManager {
    constructor() {
        // howler is loaded as a <script> in ui.html; audio files are
        // referenced relative to ui.html (src/assets/audio).
        const { Howl, Howler } = window;

        if (window.settings.audio === true) {
            if (window.settings.disableFeedbackAudio === false) {
                this.stdout = new Howl({
                    src: ["assets/audio/stdout.wav"],
                    volume: 0.4,
                });
                this.stdin = new Howl({
                    src: ["assets/audio/stdin.wav"],
                    preload: false,
                    volume: 0.4,
                });
                this.folder = new Howl({
                    src: ["assets/audio/folder.wav"],
                    preload: false,
                });
                this.granted = new Howl({
                    src: ["assets/audio/granted.wav"],
                });
            }
            this.keyboard = new Howl({
                src: ["assets/audio/keyboard.wav"],
            });
            this.theme = new Howl({
                src: ["assets/audio/theme.wav"],
            });
            this.expand = new Howl({
                src: ["assets/audio/expand.wav"],
            });
            this.panels = new Howl({
                src: ["assets/audio/panels.wav"],
            });
            this.scan = new Howl({
                src: ["assets/audio/scan.wav"],
                preload: false,
            });
            this.denied = new Howl({
                src: ["assets/audio/denied.wav"],
                preload: false,
            });
            this.info = new Howl({
                src: ["assets/audio/info.wav"],
                preload: false,
            });
            this.alarm = new Howl({
                src: ["assets/audio/alarm.wav"],
                preload: false,
            });
            this.error = new Howl({
                src: ["assets/audio/error.wav"],
                preload: false,
            });

            Howler.volume(window.settings.audioVolume);
        } else {
            Howler.volume(0.0);
        }

        // Return a proxy to avoid errors if sounds aren't loaded
        return new Proxy(this, {
            get: (target, sound) => {
                if (sound in target) {
                    return target[sound];
                } else {
                    return {
                        play: () => {
                            return true;
                        },
                    };
                }
            },
        });
    }
}

// Guarded: after the bridge flip the renderer has no `module` global
// (sandboxed); the class is loaded via <script> and used as bare
// `AudioManager`.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        AudioManager,
    };
}
