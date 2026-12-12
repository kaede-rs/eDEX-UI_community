class RAMwatcher {
    constructor(parentId) {
        if (!parentId) throw new Error("Missing parameters");

        // Create DOM
        this.parent = document.getElementById(parentId);
        if (!this.parent) throw new Error("Missing parent element");
        const modExtContainer = document.createElement("div");
        let ramwatcherDOM = `<div id="mod_ramwatcher_inner">
                <h1>MEMORY<i id="mod_ramwatcher_info"></i></h1>
                <div id="mod_ramwatcher_pointmap">`;

        for (let i = 0; i < 440; i++) {
            ramwatcherDOM += `<div class="mod_ramwatcher_point free"></div>`;
        }

        ramwatcherDOM += `</div>
                <div id="mod_ramwatcher_swapcontainer">
                    <h1>SWAP</h1>
                    <progress id="mod_ramwatcher_swapbar" max="100" value="0"></progress>
                    <h3 id="mod_ramwatcher_swaptext">0.0 GiB</h3>
                </div>
        </div>`;

        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        modExtContainer.innerHTML = ramwatcherDOM;
        modExtContainer.setAttribute("id", "mod_ramwatcher");
        this.parent.append(modExtContainer);

        this.points = Array.from(document.querySelectorAll("div.mod_ramwatcher_point"));
        this.shuffleArray(this.points);

        // Init updaters
        this.currentlyUpdating = false;
        this.updateInfo();
        this.infoUpdater = pollWhileVisible(() => {
            this.updateInfo();
        }, 2000);
    }
    updateInfo() {
        if (this.currentlyUpdating) return;
        this.currentlyUpdating = true;
        window.si
            .mem()
            .then((data) => {
                if (data.free + data.used !== data.total) throw new Error("RAM Watcher Error: Bad memory values");

                // Convert the data for the 440-points grid
                const active = Math.round((440 * data.active) / data.total);
                const available = Math.round((440 * (data.available - data.free)) / data.total);

                // Update grid
                this.points.slice(0, active).forEach((domPoint) => {
                    if (domPoint.className !== "mod_ramwatcher_point active") {
                        domPoint.setAttribute("class", "mod_ramwatcher_point active");
                    }
                });
                this.points.slice(active, active + available).forEach((domPoint) => {
                    if (domPoint.className !== "mod_ramwatcher_point available") {
                        domPoint.setAttribute("class", "mod_ramwatcher_point available");
                    }
                });
                this.points.slice(active + available, this.points.length).forEach((domPoint) => {
                    if (domPoint.className !== "mod_ramwatcher_point free") {
                        domPoint.setAttribute("class", "mod_ramwatcher_point free");
                    }
                });

                // Update info text
                const totalGiB = Math.round((data.total / 1073742000) * 10) / 10; // 1073742000 bytes = 1 Gibibyte (GiB), the *10 is to round to .1 decimal
                const usedGiB = Math.round((data.active / 1073742000) * 10) / 10;
                const infoEl = document.getElementById("mod_ramwatcher_info");
                if (infoEl) infoEl.innerText = `USING ${usedGiB} OUT OF ${totalGiB} GiB`;

                // Update swap indicator
                const usedSwap = Math.round((100 * data.swapused) / data.swaptotal);
                const swapBar = /** @type {HTMLProgressElement | null} */ (
                    document.getElementById("mod_ramwatcher_swapbar")
                );
                if (swapBar) swapBar.value = usedSwap || 0;

                const usedSwapGiB = Math.round((data.swapused / 1073742000) * 10) / 10;
                const swapText = document.getElementById("mod_ramwatcher_swaptext");
                if (swapText) swapText.innerText = `${usedSwapGiB} GiB`;

                this.currentlyUpdating = false;
            })
            .catch(() => {
                this.currentlyUpdating = false;
            });
    }
    shuffleArray(array) {
        for (let i = array.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [array[i], array[j]] = [array[j], array[i]];
        }
    }
}

// Guarded: after the bridge flip the renderer has no `module` global
// (sandboxed); the class is loaded via <script> and used as bare
// `RAMwatcher`.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        RAMwatcher,
    };
}
