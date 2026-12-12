class HardwareInspector {
    constructor(parentId) {
        if (!parentId) throw new Error("Missing parameters");

        // Create DOM
        this.parent = document.getElementById(parentId);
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
    updateInfo() {
        window.si.system().then((d) => {
            window.si.chassis().then((e) => {
                const setText = (id, text) => {
                    const el = document.getElementById(id);
                    if (el) el.innerText = text;
                };
                setText("mod_hardwareInspector_manufacturer", this._trimDataString(d.manufacturer));
                setText("mod_hardwareInspector_model", this._trimDataString(d.model, d.manufacturer, e.type));
                setText("mod_hardwareInspector_chassis", e.type);
            });
        });
    }
    _trimDataString(str, ...filters) {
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

// Guarded: after the bridge flip the renderer has no `module` global
// (sandboxed); the class is loaded via <script> and used as bare
// `HardwareInspector`.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        HardwareInspector,
    };
}
