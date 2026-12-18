import { loadScriptOnce } from "../lib/pollWhileVisible.js";

type SoundLike = { play: () => boolean; _isStub?: boolean };

export class AudioManager {
    // Sound stubs / Howl instances are attached by name at runtime.
    [key: string]: SoundLike | Promise<void>;
    declare _ready: Promise<void>;

    constructor() {
        // howler (~106KB) loads lazily instead of blocking first
        // paint. Sounds are stubs until it arrives: play() calls made
        // during the boot log queue onto the load promise, so no
        // early sound is dropped. Only play() is used by callers.
        // preload split is deliberate: boot/keypress-path sounds
        // (stdout, granted, keyboard, theme, expand, panels) keep
        // Howler's preload:true so first play has no fetch+decode
        // latency (panel stagger/expand/key clicks would audibly
        // lag); rare/event sounds defer loading to first play.
        const sounds = {
            stdout: { src: ["assets/audio/stdout.wav"], volume: 0.4 },
            stdin: { src: ["assets/audio/stdin.wav"], preload: false, volume: 0.4 },
            folder: { src: ["assets/audio/folder.wav"], preload: false },
            granted: { src: ["assets/audio/granted.wav"] },
            keyboard: { src: ["assets/audio/keyboard.wav"] },
            theme: { src: ["assets/audio/theme.wav"] },
            expand: { src: ["assets/audio/expand.wav"] },
            panels: { src: ["assets/audio/panels.wav"] },
            scan: { src: ["assets/audio/scan.wav"], preload: false },
            denied: { src: ["assets/audio/denied.wav"], preload: false },
            info: { src: ["assets/audio/info.wav"], preload: false },
            alarm: { src: ["assets/audio/alarm.wav"], preload: false },
            error: { src: ["assets/audio/error.wav"], preload: false },
        };
        const feedbackOnly = new Set(["stdout", "stdin", "folder", "granted"]);
        const enabled = window.settings.audio === true;
        const feedback = window.settings.disableFeedbackAudio === false;
        this._ready = loadScriptOnce("node_modules/howler/dist/howler.js")
            .then(() => {
                const { Howl, Howler } = window;
                if (enabled) {
                    for (const [name, opts] of Object.entries(sounds)) {
                        if (feedbackOnly.has(name) && !feedback) continue;
                        this[name] = new Howl(opts);
                    }
                    Howler.volume(window.settings.audioVolume);
                    // Belt to the autoplay-policy flag's braces: if
                    // the context still starts suspended, ask for
                    // resume now; Howler's own unlock listeners
                    // cover the first real gesture.
                    void Howler.ctx?.resume?.().catch(() => {});
                } else {
                    Howler.volume(0.0);
                }
            })
            .catch(() => {
                // No audio library: stubs below stay silent no-ops.
            });
        for (const name of Object.keys(sounds)) {
            this[name] = {
                play: () => {
                    this._ready.then(() => {
                        const real = this[name] as SoundLike;
                        if (real && typeof real.play === "function" && !real._isStub) real.play();
                    });
                    return true;
                },
                _isStub: true,
            };
        }
        // Return a proxy to avoid errors if sounds aren't loaded
        return new Proxy(this, {
            get: (target, sound) => {
                if (sound in target) {
                    return target[sound as string];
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
