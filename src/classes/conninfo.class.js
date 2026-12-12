// networkStats reports bytes/sec; the chart/labels show Mb/s.
const BYTES_PER_MEGABIT = 125000;

class Conninfo {
    constructor(parentId) {
        if (!parentId) throw new Error("Missing parameters");

        // Create DOM
        this.parent = /** @type {HTMLElement} */ (document.getElementById(parentId));
        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        this.parent.innerHTML += `<div id="mod_conninfo">
            <div id="mod_conninfo_innercontainer">
                <h1>NETWORK TRAFFIC<i>UP / DOWN, MB/S</i></h1>
                <h2>TOTAL<i>0B OUT, 0B IN</i></h2>
                <canvas id="mod_conninfo_canvas_top"></canvas>
                <canvas id="mod_conninfo_canvas_bottom"></canvas>
                <h3>OFFLINE</h3>
            </div>
        </div>`;

        this.current = /** @type {HTMLElement} */ (document.querySelector("#mod_conninfo_innercontainer > h1 > i"));
        this.total = /** @type {HTMLElement} */ (document.querySelector("#mod_conninfo_innercontainer > h2 > i"));
        // formatBytes is loaded as a <script> in ui.html (a port of
        // pretty-bytes, default options only; parity pinned vs 7.2.0).
        this._pb = window.formatNetworkBytes;

        this.series = [];
        this.charts = [];
        loadScriptOnce("node_modules/smoothie/smoothie.js").then(() => this._initCharts());
    }
    _initCharts() {
        const TimeSeries = window.TimeSeries;
        const SmoothieChart = window.SmoothieChart;

        // Set chart options
        const chartOptions = [
            {
                limitFPS: 15,
                responsive: true,
                millisPerPixel: 70,
                interpolation: "linear",
                grid: {
                    millisPerLine: 5000,
                    fillStyle: "transparent",
                    strokeStyle: `rgba(${window.theme.r},${window.theme.g},${window.theme.b},0.4)`,
                    verticalSections: 3,
                    borderVisible: false,
                },
                labels: {
                    fontSize: 10,
                    fillStyle: `rgb(${window.theme.r},${window.theme.g},${window.theme.b})`,
                    precision: 2,
                },
            },
        ];
        chartOptions.push(Object.assign({}, chartOptions[0])); // Deep copy object, see http://jsben.ch/bWfk9
        chartOptions[0].minValue = 0;
        chartOptions[1].maxValue = 0;

        // Create chart
        this.series = [new TimeSeries(), new TimeSeries()];
        this.charts = [new SmoothieChart(chartOptions[0]), new SmoothieChart(chartOptions[1])];

        this.charts[0].addTimeSeries(this.series[0], {
            lineWidth: 1.7,
            strokeStyle: `rgb(${window.theme.r},${window.theme.g},${window.theme.b})`,
        });
        this.charts[1].addTimeSeries(this.series[1], {
            lineWidth: 1.7,
            strokeStyle: `rgb(${window.theme.r},${window.theme.g},${window.theme.b})`,
        });

        this.charts[0].streamTo(document.getElementById("mod_conninfo_canvas_top"), 1000);
        this.charts[1].streamTo(document.getElementById("mod_conninfo_canvas_bottom"), 1000);
        stopChartsWhenHidden(this.charts);

        // Init updater
        this.updateInfo();
        this.infoUpdater = pollWhileVisible(() => {
            this.updateInfo();
        }, 1000);
    }
    updateInfo() {
        if (!this.series.length) return;
        const time = new Date().getTime();

        if (window.mods.netstat.offline || window.mods.netstat.iface === null) {
            this.series[0].append(time, 0);
            this.series[1].append(time, 0);
            /** @type {HTMLElement} */ (document.querySelector("div#mod_conninfo")).setAttribute("class", "offline");
            return;
        } else {
            /** @type {HTMLElement} */ (document.querySelector("div#mod_conninfo")).setAttribute("class", "");
            window.si.networkStats(window.mods.netstat.iface).then((data) => {
                const max0 = this.series[0].maxValue;
                const max1 = -this.series[1].minValue;
                if (max0 > max1) {
                    this.series[1].minValue = -max0;
                } else if (max1 > max0) {
                    this.series[0].maxValue = max1;
                }

                this.series[0].append(time, data[0].tx_sec / BYTES_PER_MEGABIT);
                this.series[1].append(time, -data[0].rx_sec / BYTES_PER_MEGABIT);

                this.total.innerText =
                    `${this._pb(data[0].tx_bytes)} OUT, ${this._pb(data[0].rx_bytes)} IN`.toUpperCase();
                this.current.innerText =
                    "UP " +
                    parseFloat(String(data[0].tx_sec / BYTES_PER_MEGABIT)).toFixed(2) +
                    " DOWN " +
                    parseFloat(String(data[0].rx_sec / BYTES_PER_MEGABIT)).toFixed(2);
            });
        }
    }
}

// Guarded: after the bridge flip the renderer has no `module` global
// (sandboxed); the class is loaded via <script> and used as bare
// `Conninfo`.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        Conninfo,
    };
}
