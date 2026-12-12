class Cpuinfo {
    constructor(parentId) {
        if (!parentId) throw new Error("Missing parameters");

        // Create initial DOM
        this.parent = /** @type {HTMLElement} */ (document.getElementById(parentId));
        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        this.parent.innerHTML += `<div id="mod_cpuinfo">
        </div>`;
        this.container = /** @type {HTMLElement} */ (document.getElementById("mod_cpuinfo"));

        this.series = [];
        this.charts = [];
        // Smoothie loads lazily at first chart use, not before
        // first paint; cpu() is async anyway, so this is free.
        Promise.all([window.si.cpu(), loadScriptOnce("node_modules/smoothie/smoothie.js")]).then(([data]) => {
            const TimeSeries = window.TimeSeries;
            const SmoothieChart = window.SmoothieChart;
            const divide = Math.floor(data.cores / 2);
            this.divide = divide;

            let cpuName = data.manufacturer + data.brand;
            cpuName = cpuName.slice(0, 30);
            const lastSpace = cpuName.lastIndexOf(" ");
            if (lastSpace > 0) cpuName = cpuName.slice(0, lastSpace);

            const innercontainer = document.createElement("div");
            innercontainer.setAttribute("id", "mod_cpuinfo_innercontainer");
            // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
            innercontainer.innerHTML = `<h1>CPU USAGE<i>${window._escapeHtml(cpuName)}</i></h1>
                <div>
                    <h1># <em>1</em> - <em>${divide}</em><br>
                    <i id="mod_cpuinfo_usagecounter0">Avg. --%</i></h1>
                    <canvas id="mod_cpuinfo_canvas_0" height="60"></canvas>
                </div>
                <div>
                    <h1># <em>${divide + 1}</em> - <em>${data.cores}</em><br>
                    <i id="mod_cpuinfo_usagecounter1">Avg. --%</i></h1>
                    <canvas id="mod_cpuinfo_canvas_1" height="60"></canvas>
                </div>
                <div>
                    <div>
                        <h1>${window.edexAppInfo.platform === "win32" ? "CORES" : "TEMP"}<br>
                        <i id="mod_cpuinfo_temp">${window.edexAppInfo.platform === "win32" ? data.cores : "--°C"}</i></h1>
                    </div>
                    <div>
                        <h1>SPD<br>
                        <i id="mod_cpuinfo_speed_min">--GHz</i></h1>
                    </div>
                    <div>
                        <h1>MAX<br>
                        <i id="mod_cpuinfo_speed_max">--GHz</i></h1>
                    </div>
                    <div>
                        <h1>TASKS<br>
                        <i id="mod_cpuinfo_tasks">---</i></h1>
                    </div>
                </div>`;
            this.container.append(innercontainer);

            for (let i = 0; i < 2; i++) {
                this.charts.push(
                    new SmoothieChart({
                        limitFPS: 15,
                        responsive: true,
                        millisPerPixel: 50,
                        grid: {
                            fillStyle: "transparent",
                            strokeStyle: "transparent",
                            verticalSections: 0,
                            borderVisible: false,
                        },
                        labels: {
                            disabled: true,
                        },
                        yRangeFunction: () => {
                            return { min: 0, max: 100 };
                        },
                    })
                );
            }

            for (let i = 0; i < data.cores; i++) {
                // Create TimeSeries
                this.series.push(new TimeSeries());

                const serie = this.series[i];
                const options = {
                    lineWidth: 1.7,
                    strokeStyle: `rgb(${window.theme.r},${window.theme.g},${window.theme.b})`,
                };

                if (i < divide) {
                    this.charts[0].addTimeSeries(serie, options);
                } else {
                    this.charts[1].addTimeSeries(serie, options);
                }
            }

            for (let i = 0; i < 2; i++) {
                this.charts[i].streamTo(document.getElementById(`mod_cpuinfo_canvas_${i}`), 500);
            }
            stopChartsWhenHidden(this.charts);

            // Init updater
            this.updatingCPUload = false;
            this.updateCPUload();
            if (window.edexAppInfo.platform !== "win32") {
                this.updateCPUtemp();
            }
            this.updatingCPUspeed = false;
            this.updateCPUspeed();
            this.updatingCPUtasks = false;
            this.updateCPUtasks();
            this.loadUpdater = pollWhileVisible(() => {
                this.updateCPUload();
            }, 1000);
            if (window.edexAppInfo.platform !== "win32") {
                this.tempUpdater = pollWhileVisible(() => {
                    this.updateCPUtemp();
                }, 5000);
            }
            // Speed label at 2s; the load chart above
            // stays 1s. Matches the main poll schedule.
            this.speedUpdater = pollWhileVisible(() => {
                this.updateCPUspeed();
            }, 2000);
            this.tasksUpdater = pollWhileVisible(() => {
                this.updateCPUtasks();
            }, 5000);
        });
    }
    updateCPUload() {
        if (this.updatingCPUload) return;
        this.updatingCPUload = true;
        window.si.currentLoad().then((data) => {
            /** @type {number[][]} */
            const average = [[], []];

            if (!data.cpus) return; // Prevent memleak in rare case where systeminformation takes extra time to retrieve CPU info (see github issue #216)

            data.cpus.forEach((e, i) => {
                this.series[i].append(new Date().getTime(), e.load);

                if (i < this.divide) {
                    average[0].push(e.load);
                } else {
                    average[1].push(e.load);
                }
            });
            average.forEach((stats, i) => {
                const avg = Math.round(stats.reduce((a, b) => a + b, 0) / stats.length);

                try {
                    /** @type {HTMLElement} */ (document.getElementById(`mod_cpuinfo_usagecounter${i}`)).innerText =
                        `Avg. ${avg}%`;
                } catch {
                    // Fail silently, DOM element is probably getting refreshed (new theme, etc)
                }
            });
            this.updatingCPUload = false;
        });
    }
    updateCPUtemp() {
        window.si.cpuTemperature().then((data) => {
            try {
                /** @type {HTMLElement} */ (document.getElementById("mod_cpuinfo_temp")).innerText = `${data.max}°C`;
            } catch {
                // See above notice
            }
        });
    }
    updateCPUspeed() {
        if (this.updatingCPUspeed) return;
        this.updatingCPUspeed = true;
        window.si.cpuCurrentSpeed().then((data) => {
            try {
                /** @type {HTMLElement} */ (document.getElementById("mod_cpuinfo_speed_min")).innerText =
                    `${data.avg}GHz`;
                /** @type {HTMLElement} */ (document.getElementById("mod_cpuinfo_speed_max")).innerText =
                    `${data.max}GHz`;
            } catch {
                // See above notice
            }
            this.updatingCPUspeed = false;
        });
    }
    updateCPUtasks() {
        if (this.updatingCPUtasks) return;
        this.updatingCPUtasks = true;
        window.si.processesCount().then((data) => {
            try {
                /** @type {HTMLElement} */ (document.getElementById("mod_cpuinfo_tasks")).innerText = `${data.all}`;
            } catch {
                // See above notice
            }
            this.updatingCPUtasks = false;
        });
    }
}

// Guarded: after the bridge flip the renderer has no `module` global
// (sandboxed); the class is loaded via <script> and used as bare
// `Cpuinfo`.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        Cpuinfo,
    };
}
