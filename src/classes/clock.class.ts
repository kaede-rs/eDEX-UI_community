declare global {
    interface Window {
        Clock: typeof Clock;
    }
}
declare const module: { exports: Record<string, unknown> } | undefined;

export class Clock {
    declare twelveHours: boolean;
    declare parent: HTMLElement;
    declare lastTime: Date;
    declare updater: number;
    declare ampm: string;

    constructor(parentId: string) {
        if (!parentId) throw new Error("Missing parameters");

        // Load settings
        this.twelveHours = window.settings.clockHours === 12;

        // Create DOM
        this.parent = document.getElementById(parentId) as HTMLElement;
        if (!this.parent) throw new Error("Missing parent element");
        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        this.parent.innerHTML += `<div id="mod_clock" class="${this.twelveHours ? "mod_clock_twelve" : ""}">
            <h1 id="mod_clock_text"><span>?</span><span>?</span><span>:</span><span>?</span><span>?</span><span>:</span><span>?</span><span>?</span></h1>
        </div>`;

        this.lastTime = new Date();

        this.updateClock();
        this.updater = pollWhileVisible(() => {
            this.updateClock();
        }, 1000);
    }
    updateClock(): void {
        const time = new Date();
        const array: [number, number, number] = [time.getHours(), time.getMinutes(), time.getSeconds()];

        // 12-hour mode translation
        if (this.twelveHours) {
            this.ampm = array[0] >= 12 ? "PM" : "AM";
            if (array[0] > 12) array[0] = array[0] - 12;
            if (array[0] === 0) array[0] = 12;
        }

        const parts = array.map((e) => String(e).padStart(2, "0"));
        let clockString = `${parts[0]}:${parts[1]}:${parts[2]}`;
        const chars = clockString.split("");
        clockString = "";
        chars.forEach((e) => {
            if (e === ":") clockString += "<em>" + e + "</em>";
            else clockString += "<span>" + e + "</span>";
        });

        if (this.twelveHours) clockString += `<span>${this.ampm}</span>`;

        const el = document.getElementById("mod_clock_text");
        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        if (el) el.innerHTML = clockString;
        this.lastTime = time;
    }
}

// Interim ESM bridge: classic-script consumers (_renderer.js and
// friends) still resolve the bare `Clock` global until they import
// this module; publishing on window keeps that working unchanged.
if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.Clock = Clock;
}

// Guarded dual export: after the bridge flip the renderer has no
// `module` global (sandboxed); kept for Node-side consumers/tests.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        Clock,
    };
}
