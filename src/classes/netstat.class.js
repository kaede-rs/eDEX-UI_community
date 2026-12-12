class Netstat {
    constructor(parentId) {
        if (!parentId) throw new Error("Missing parameters");

        // Create DOM
        this.parent = /** @type {HTMLElement} */ (document.getElementById(parentId));
        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        this.parent.innerHTML += `<div id="mod_netstat">
            <div id="mod_netstat_inner">
                <h1>NETWORK STATUS<i id="mod_netstat_iname"></i></h1>
                <div id="mod_netstat_innercontainer">
                    <div>
                        <h1>STATE</h1>
                        <h2>UNKNOWN</h2>
                    </div>
                    <div>
                        <h1>IPv4</h1>
                        <h2>--.--.--.--</h2>
                    </div>
                    <div>
                        <h1>PING</h1>
                        <h2>--ms</h2>
                    </div>
                </div>
            </div>
        </div>`;

        this.offline = false;
        this.lastconn = { finished: false }; // Prevent geoip lookup attempt until maxminddb is loaded
        this.iface = null;
        this.failedAttempts = {};
        this.runsBeforeGeoIPUpdate = 0;
        this._pollCount = 0;

        // Init updaters
        this.updateInfo();
        this.infoUpdater = pollWhileVisible(() => {
            this.updateInfo();
        }, 2000);
    }
    // GeoIP lives in main (edex.geo). lookup() returns the location
    // object for an IP (or null); ready() reports whether the
    // MaxMind reader is loaded. lastconn.finished means the DB is
    // ready (as before).
    async geoLookup(ip) {
        try {
            return await window.edex.geo.lookup(ip);
        } catch {
            return null;
        }
    }
    async updateInfo() {
        if (document.hidden) return;
        // The GeoIP DB loads lazily in main; poll its readiness until
        // the first successful check, exactly like the old
        // geolite2.open() callback set lastconn.finished.
        if (!this.lastconn.finished) {
            this.lastconn.finished = await window.edex.geo.ready();
        }
        window.si.networkInterfaces().then(async (data) => {
            let offline = false;

            let net = data[0];
            let netID = 0;

            if (typeof window.settings.iface === "string") {
                while (net.iface !== window.settings.iface) {
                    netID++;
                    if (data[netID]) {
                        net = data[netID];
                    } else {
                        // No detected interface has the custom iface name, fallback to automatic detection on next loop
                        window.settings.iface = false;
                        return false;
                    }
                }
            } else {
                // Find the first external, IPv4 connected networkInterface that has a MAC address set

                while (net.operstate !== "up" || net.internal === true || net.ip4 === "" || net.mac === "") {
                    netID++;
                    if (data[netID]) {
                        net = data[netID];
                    } else {
                        // No external connection!
                        this.iface = null;
                        /** @type {HTMLElement} */ (document.getElementById("mod_netstat_iname")).innerText =
                            "Interface: (offline)";

                        this.offline = true;
                        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                        /** @type {HTMLElement} */ (
                            document.querySelector("#mod_netstat_innercontainer > div:first-child > h2")
                        ).innerHTML = "OFFLINE";
                        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                        /** @type {HTMLElement} */ (
                            document.querySelector("#mod_netstat_innercontainer > div:nth-child(2) > h2")
                        ).innerHTML = "--.--.--.--";
                        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                        /** @type {HTMLElement} */ (
                            document.querySelector("#mod_netstat_innercontainer > div:nth-child(3) > h2")
                        ).innerHTML = "--ms";
                        break;
                    }
                }
            }

            if (net.ip4 !== this.internalIPv4) this.runsBeforeGeoIPUpdate = 0;

            this.iface = net.iface;
            this.internalIPv4 = net.ip4;
            /** @type {HTMLElement} */ (document.getElementById("mod_netstat_iname")).innerText =
                "Interface: " + net.iface;

            if (net.ip4 !== "127.0.0.1") {
                if (
                    window.settings.externalIpLookup !== false &&
                    this.runsBeforeGeoIPUpdate === 0 &&
                    this.lastconn.finished
                ) {
                    try {
                        const ip = await window.edex.net.getExternalIp(net.ip4);
                        const geo = await this.geoLookup(ip);
                        // A null geo (private/IPv6-without-record IP)
                        // is not an error: show the IP anyway and back
                        // off like a success, instead of throwing and
                        // retrying (and logging) every poll.
                        this.ipinfo = { ip, geo };

                        /** @type {HTMLElement} */ (
                            document.querySelector("#mod_netstat_innercontainer > div:nth-child(2) > h2")
                        ).textContent = ip;

                        this.runsBeforeGeoIPUpdate = 10;
                    } catch (e) {
                        this.failedAttempts[e] = (this.failedAttempts[e] || 0) + 1;
                        if (this.failedAttempts[e] > 2) return false;
                        console.warn(e);
                        window.edex.log.log("note", "NetStat: Error parsing data from myexternalip.com");
                        window.edex.log.log("debug", `Error: ${e}`);
                    }
                } else if (this.runsBeforeGeoIPUpdate !== 0) {
                    this.runsBeforeGeoIPUpdate = this.runsBeforeGeoIPUpdate - 1;
                }

                // Ping at 4s, not every 2s poll: it is a TCP
                // connect + IPC round trip for a label that
                // changes slowly. Offline state still refreshes
                // on the ping cadence; interface/IP at 2s.
                this._pollCount++;
                let p;
                if (this._pollCount % 2 === 0 && this._lastPing !== undefined) {
                    offline = this._lastPingOffline === true;
                    p = this._lastPing;
                } else {
                    p = await window.edex.net.ping(window.settings.pingAddr || "1.1.1.1", 80, net.ip4).catch(() => {
                        offline = true;
                    });
                    this._lastPing = p;
                    this._lastPingOffline = offline;
                }

                this.offline = offline;
                if (offline) {
                    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                    /** @type {HTMLElement} */ (
                        document.querySelector("#mod_netstat_innercontainer > div:first-child > h2")
                    ).innerHTML = "OFFLINE";
                    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                    /** @type {HTMLElement} */ (
                        document.querySelector("#mod_netstat_innercontainer > div:nth-child(2) > h2")
                    ).innerHTML = "--.--.--.--";
                    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                    /** @type {HTMLElement} */ (
                        document.querySelector("#mod_netstat_innercontainer > div:nth-child(3) > h2")
                    ).innerHTML = "--ms";
                } else {
                    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                    /** @type {HTMLElement} */ (
                        document.querySelector("#mod_netstat_innercontainer > div:first-child > h2")
                    ).innerHTML = "ONLINE";
                    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                    /** @type {HTMLElement} */ (
                        document.querySelector("#mod_netstat_innercontainer > div:nth-child(3) > h2")
                    ).innerHTML = Math.round(p) + "ms";
                }
            }
        });
    }
}

// Guarded: after the bridge flip the renderer has no `module` global
// (sandboxed); the class is loaded via <script> and used as bare
// `Netstat`.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        Netstat,
    };
}
