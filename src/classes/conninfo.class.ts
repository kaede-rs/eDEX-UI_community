declare global {
    interface Window {
        Conninfo: typeof Conninfo;
    }
}
declare const module: { exports: Record<string, unknown> } | undefined;

// Minimal shapes of the lazily loaded smoothie.js objects.
type TimeSeriesLike = {
    append: (time: number, value: number) => void;
    maxValue: number;
    minValue: number;
};
type SmoothieChartLike = {
    addTimeSeries: (series: TimeSeriesLike, options: { lineWidth: number; strokeStyle: string }) => void;
    streamTo: (canvas: HTMLElement | null, delay: number) => void;
};
type ChartOptions = {
    limitFPS: number;
    responsive: boolean;
    millisPerPixel: number;
    interpolation: string;
    grid: {
        millisPerLine: number;
        fillStyle: string;
        strokeStyle: string;
        verticalSections: number;
        borderVisible: boolean;
    };
    labels: { fontSize: number; fillStyle: string; precision: number };
    minValue?: number;
    maxValue?: number;
};
type NetworkStat = { tx_sec: number; rx_sec: number; tx_bytes: number; rx_bytes: number };

// networkStats reports bytes/sec; the chart/labels show Mb/s.
const BYTES_PER_MEGABIT = 125000;

export class Conninfo {
    declare parent: HTMLElement;
    declare current: HTMLElement;
    declare total: HTMLElement;
    declare _pb: (bytes: number) => string;
    declare series: TimeSeriesLike[];
    declare charts: SmoothieChartLike[];
    declare infoUpdater: number;

    constructor(parentId: string) {
        if (!parentId) throw new Error("Missing parameters");

        // Create DOM
        this.parent = document.getElementById(parentId) as HTMLElement;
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

        this.current = document.querySelector("#mod_conninfo_innercontainer > h1 > i") as HTMLElement;
        this.total = document.querySelector("#mod_conninfo_innercontainer > h2 > i") as HTMLElement;
        // formatBytes is loaded as a <script> in ui.html (a port of
        // pretty-bytes, default options only; parity pinned vs 7.2.0).
        this._pb = window.formatNetworkBytes;

        this.series = [];
        this.charts = [];
        loadScriptOnce("node_modules/smoothie/smoothie.js").then(() => this._initCharts());
    }
    _initCharts(): void {
        const TimeSeries = window.TimeSeries;
        const SmoothieChart = window.SmoothieChart;

        // Set chart options
        const chartOptions: ChartOptions[] = [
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
        (chartOptions[0] as ChartOptions).minValue = 0;
        (chartOptions[1] as ChartOptions).maxValue = 0;

        // Create chart
        this.series = [new TimeSeries(), new TimeSeries()];
        this.charts = [new SmoothieChart(chartOptions[0]), new SmoothieChart(chartOptions[1])];

        (this.charts[0] as SmoothieChartLike).addTimeSeries(this.series[0] as TimeSeriesLike, {
            lineWidth: 1.7,
            strokeStyle: `rgb(${window.theme.r},${window.theme.g},${window.theme.b})`,
        });
        (this.charts[1] as SmoothieChartLike).addTimeSeries(this.series[1] as TimeSeriesLike, {
            lineWidth: 1.7,
            strokeStyle: `rgb(${window.theme.r},${window.theme.g},${window.theme.b})`,
        });

        (this.charts[0] as SmoothieChartLike).streamTo(document.getElementById("mod_conninfo_canvas_top"), 1000);
        (this.charts[1] as SmoothieChartLike).streamTo(document.getElementById("mod_conninfo_canvas_bottom"), 1000);
        stopChartsWhenHidden(this.charts);

        // Init updater
        this.updateInfo();
        this.infoUpdater = pollWhileVisible(() => {
            this.updateInfo();
        }, 1000);
    }
    updateInfo(): void {
        if (!this.series.length) return;
        const time = new Date().getTime();

        if (window.mods.netstat.offline || window.mods.netstat.iface === null) {
            (this.series[0] as TimeSeriesLike).append(time, 0);
            (this.series[1] as TimeSeriesLike).append(time, 0);
            (document.querySelector("div#mod_conninfo") as HTMLElement).setAttribute("class", "offline");
            return;
        } else {
            (document.querySelector("div#mod_conninfo") as HTMLElement).setAttribute("class", "");
            window.si.networkStats(window.mods.netstat.iface).then((data: NetworkStat[]) => {
                const series0 = this.series[0] as TimeSeriesLike;
                const series1 = this.series[1] as TimeSeriesLike;
                const stat = data[0] as NetworkStat;
                const max0 = series0.maxValue;
                const max1 = -series1.minValue;
                if (max0 > max1) {
                    series1.minValue = -max0;
                } else if (max1 > max0) {
                    series0.maxValue = max1;
                }

                series0.append(time, stat.tx_sec / BYTES_PER_MEGABIT);
                series1.append(time, -stat.rx_sec / BYTES_PER_MEGABIT);

                this.total.innerText = `${this._pb(stat.tx_bytes)} OUT, ${this._pb(stat.rx_bytes)} IN`.toUpperCase();
                this.current.innerText =
                    "UP " +
                    parseFloat(String(stat.tx_sec / BYTES_PER_MEGABIT)).toFixed(2) +
                    " DOWN " +
                    parseFloat(String(stat.rx_sec / BYTES_PER_MEGABIT)).toFixed(2);
            });
        }
    }
}

// Interim ESM bridge: classic-script consumers (_renderer.js and
// friends) still resolve the bare `Conninfo` global until they import
// this module; publishing on window keeps that working unchanged.
if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.Conninfo = Conninfo;
}

// Guarded dual export: after the bridge flip the renderer has no
// `module` global (sandboxed); kept for Node-side consumers/tests.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        Conninfo,
    };
}
