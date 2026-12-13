declare global {
    interface Window {
        HardwareInspector: typeof HardwareInspector;
    }
}
declare const module: { exports: Record<string, unknown> } | undefined;

export class HardwareInspector {
    declare parent: HTMLElement;
    declare _element: HTMLDivElement;
    declare infoUpdater: number;

    constructor(parentId: string) {
        if (!parentId) throw new Error("Missing parameters");

        // Create DOM
        this.parent = document.getElementById(parentId) as HTMLElement;
        if (!this.parent) throw new Error("Missing parent element");
        this._element = document.createElement("div");
        this._element.setAttribute("id", "mod_hardwareInspector");
        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        this._element.innerHTML = `<div id="mod_hardwareInspector_inner">
            <div>
                <h1>MANUFACTURER</h1>
                <h2 id="mod_hardwareInspector_manufacturer" >NONE</h2>
            </div>
            <div>
                <h1>MODEL</h1>
                <h2 id="mod_hardwareInspector_model" >NONE</h2>
            </div>
            <div>
                <h1>CHASSIS</h1>
                <h2 id="mod_hardwareInspector_chassis" >NONE</h2>
            </div>
        </div>`;

        this.parent.append(this._element);

        this.updateInfo();
        this.infoUpdater = pollWhileVisible(() => {
            this.updateInfo();
        }, 20000);
    }
    updateInfo(): void {
        window.si.system().then((d: { manufacturer: string; model: string }) => {
            window.si.chassis().then((e: { type: string }) => {
                const setText = (id: string, text: string): void => {
                    const el = document.getElementById(id);
                    if (el) el.innerText = text;
                };
                setText("mod_hardwareInspector_manufacturer", this._trimDataString(d.manufacturer));
                setText("mod_hardwareInspector_model", this._trimDataString(d.model, d.manufacturer, e.type));
                setText("mod_hardwareInspector_chassis", e.type);
            });
        });
    }
    _trimDataString(str: string, ...filters: string[]): string {
        return str
            .trim()
            .split(" ")
            .filter((word) => {
                if (typeof filters !== "object") return true;

                return !filters.includes(word);
            })
            .slice(0, 2)
            .join(" ");
    }
}

// Interim ESM bridge: classic-script consumers (_renderer.js and
// friends) still resolve the bare `HardwareInspector` global until they import
// this module; publishing on window keeps that working unchanged.
if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.HardwareInspector = HardwareInspector;
}

// Guarded dual export: after the bridge flip the renderer has no
// `module` global (sandboxed); kept for Node-side consumers/tests.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        HardwareInspector,
    };
}
