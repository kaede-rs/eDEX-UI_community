declare global {
    interface Window {
        Sysinfo: typeof Sysinfo;
    }
}
declare const module: { exports: Record<string, unknown> } | undefined;

export class Sysinfo {
    declare parent: HTMLElement;
    declare uptimeUpdater: number;
    declare batteryUpdater: number;

    constructor(parentId: string) {
        if (!parentId) throw new Error("Missing parameters");

        // See #255
        let os: string;
        switch (window.edexAppInfo.platform) {
            case "darwin":
                os = "macOS";
                break;
            case "win32":
                os = "win";
                break;
            default:
                os = window.edexAppInfo.platform;
        }

        // Create DOM
        this.parent = document.getElementById(parentId) as HTMLElement;
        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        this.parent.innerHTML += `<div id="mod_sysinfo">
            <div>
                <h1>1970</h1>
                <h2>JAN 1</h2>
            </div>
            <div>
                <h1>UPTIME</h1>
                <h2>0:0:0</h2>
            </div>
            <div>
                <h1>TYPE</h1>
                <h2>${os}</h2>
            </div>
            <div>
                <h1>POWER</h1>
                <h2>00%</h2>
            </div>
        </div>`;

        this.updateDate();
        this.updateUptime();
        this.uptimeUpdater = pollWhileVisible(() => {
            this.updateUptime();
        }, 60000);
        this.updateBattery();
        // Battery percent moves slowly; 15s matches the main-side
        // aggregated poll schedule (was 3s).
        this.batteryUpdater = pollWhileVisible(() => {
            this.updateBattery();
        }, 15000);
    }
    updateDate(): void {
        const time = new Date();

        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        (document.querySelector("#mod_sysinfo > div:first-child > h1") as HTMLElement).innerHTML = String(
            time.getFullYear()
        );

        let month: number | string = time.getMonth();
        switch (month) {
            case 0:
                month = "JAN";
                break;
            case 1:
                month = "FEB";
                break;
            case 2:
                month = "MAR";
                break;
            case 3:
                month = "APR";
                break;
            case 4:
                month = "MAY";
                break;
            case 5:
                month = "JUN";
                break;
            case 6:
                month = "JUL";
                break;
            case 7:
                month = "AUG";
                break;
            case 8:
                month = "SEP";
                break;
            case 9:
                month = "OCT";
                break;
            case 10:
                month = "NOV";
                break;
            case 11:
                month = "DEC";
                break;
        }
        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        (document.querySelector("#mod_sysinfo > div:first-child > h2") as HTMLElement).innerHTML =
            month + " " + time.getDate();

        const timeToNewDay = (23 - time.getHours()) * 3600000 + (59 - time.getMinutes()) * 60000;
        setTimeout(() => {
            this.updateDate();
        }, timeToNewDay);
    }
    async updateUptime(): Promise<void> {
        // hours/minutes become zero-padded strings below.
        const uptime = {
            raw: Math.floor(await window.edex.app.getUptime()),
            days: 0,
            hours: 0 as number | string,
            minutes: 0 as number | string,
        };

        uptime.days = Math.floor(uptime.raw / 86400);
        uptime.raw -= uptime.days * 86400;
        uptime.hours = Math.floor(uptime.raw / 3600);
        uptime.raw -= uptime.hours * 3600;
        uptime.minutes = Math.floor(uptime.raw / 60);

        if (uptime.hours.toString().length !== 2) uptime.hours = "0" + uptime.hours;
        if (uptime.minutes.toString().length !== 2) uptime.minutes = "0" + uptime.minutes;

        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        (document.querySelector("#mod_sysinfo > div:nth-child(2) > h2") as HTMLElement).innerHTML =
            uptime.days +
            '<span style="opacity:0.5;">d</span>' +
            uptime.hours +
            '<span style="opacity:0.5;">:</span>' +
            uptime.minutes;
    }
    updateBattery(): void {
        window.si
            .battery()
            .then((bat: { hasBattery: boolean; isCharging: boolean; acConnected: boolean; percent: number }) => {
                const indicator = document.querySelector("#mod_sysinfo > div:last-child > h2") as HTMLElement;
                if (bat.hasBattery) {
                    if (bat.isCharging) {
                        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                        indicator.innerHTML = "CHARGE";
                    } else if (bat.acConnected) {
                        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                        indicator.innerHTML = "WIRED";
                    } else {
                        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                        indicator.innerHTML = bat.percent + "%";
                    }
                } else {
                    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                    indicator.innerHTML = "ON";
                }
            });
    }
}

// Interim ESM bridge: classic-script consumers (_renderer.js and
// friends) still resolve the bare `Sysinfo` global until they import
// this module; publishing on window keeps that working unchanged.
if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.Sysinfo = Sysinfo;
}

// Guarded dual export: after the bridge flip the renderer has no
// `module` global (sandboxed); kept for Node-side consumers/tests.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        Sysinfo,
    };
}
