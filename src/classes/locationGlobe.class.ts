declare global {
    interface Window {
        LocationGlobe: typeof LocationGlobe;
    }
}
declare const module: { exports: Record<string, unknown> } | undefined;

// Minimal shape of the vendored encom-globe.js objects.
type GlobePin = { remove: () => void };
type GlobeMarker = { remove: () => void };
type GlobeLike = {
    domElement: HTMLElement;
    camera: { aspect: number; updateProjectionMatrix: () => void };
    renderer: { setSize: (width: number, height: number) => void };
    markers: GlobeMarker[];
    pins: GlobePin[];
    init: (color: unknown, callback: () => void) => void;
    tick: () => void;
    addPin: (lat: number, lon: number, label: string, scale?: number) => GlobePin;
    addMarker: (lat: number, lon: number, label: string, flag?: boolean, scale?: number) => GlobeMarker;
    addConstellation: (constellation: { lat: number; lon: number; altitude: number }[]) => void;
};
type EncomLike = { Globe: new (width: number, height: number, options: Record<string, unknown>) => GlobeLike };

export class LocationGlobe {
    declare ENCOM: EncomLike;
    declare _encomReady: Promise<void>;
    declare parent: HTMLElement;
    declare lastgeo: { latitude?: number; longitude?: number };
    declare conns: { ip: string; pin: GlobePin }[];
    declare globe: GlobeLike;
    declare _globeVisible: boolean;
    declare _animate: () => void;
    declare resizeHandler: () => void;
    declare addConn: (ip: string) => Promise<void>;
    declare removeConn: (ip: string) => void;
    declare locUpdater: number;
    declare connsUpdater: number;
    declare _offlineShown: boolean;
    declare _locPin: GlobePin;
    declare _locMarker: GlobeMarker;

    constructor(parentId: string) {
        if (!parentId) throw new Error("Missing parameters");

        // encom-globe.js (1.6MB vendored) loads lazily here instead
        // of blocking first paint in ui.html; the globe is only
        // built 2s later, so this does not change timing visibly.
        this.ENCOM = window.ENCOM;
        this._encomReady = this.ENCOM
            ? Promise.resolve()
            : new Promise<void>((resolve, reject) => {
                  const script = document.createElement("script");
                  script.src = "assets/vendor/encom-globe.js";
                  script.onload = () => {
                      this.ENCOM = window.ENCOM;
                      resolve();
                  };
                  script.onerror = (e) => reject(e);
                  document.head.appendChild(script);
              });

        // Create DOM and include lib
        this.parent = document.getElementById(parentId) as HTMLElement;
        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        this.parent.innerHTML += `<div id="mod_globe">
            <div id="mod_globe_innercontainer">
                <h1>WORLD VIEW<i>GLOBAL NETWORK MAP</i></h1>
                <h2>ENDPOINT LAT/LON<i class="mod_globe_headerInfo">0.0000, 0.0000</i></h2>
                <div id="mod_globe_canvas_placeholder"></div>
                <h3>OFFLINE</h3>
            </div>
        </div>`;

        this.lastgeo = {};
        this.conns = [];

        setTimeout(async () => {
            // grid.json comes from main via the bridge (no fs in the
            // renderer); without it there is no globe to build.
            let geodata;
            try {
                await this._encomReady;
                geodata = await window.edex.assets.getGridData();
            } catch (e) {
                console.warn("LocationGlobe: failed to load grid.json", e);
                return;
            }
            const container = document.getElementById("mod_globe_innercontainer") as HTMLElement;
            const placeholder = document.getElementById("mod_globe_canvas_placeholder") as HTMLElement;

            // Create Globe
            this.globe = new this.ENCOM.Globe(placeholder.offsetWidth, placeholder.offsetHeight, {
                font: window.theme.cssvars.font_main,
                data: [],
                tiles: geodata.tiles,
                baseColor: window.theme.globe.base || `rgb(${window.theme.r},${window.theme.g},${window.theme.b})`,
                markerColor: window.theme.globe.marker || `rgb(${window.theme.r},${window.theme.g},${window.theme.b})`,
                pinColor: window.theme.globe.pin || `rgb(${window.theme.r},${window.theme.g},${window.theme.b})`,
                satelliteColor:
                    window.theme.globe.satellite || `rgb(${window.theme.r},${window.theme.g},${window.theme.b})`,
                scale: 1.1,
                viewAngle: 0.63,
                dayLength: 1000 * 45,
                introLinesDuration: 2000,
                introLinesColor:
                    window.theme.globe.marker || `rgb(${window.theme.r},${window.theme.g},${window.theme.b})`,
                maxPins: 300,
                maxMarkers: 100,
            });

            // Place Globe
            placeholder.remove();
            container.append(this.globe.domElement);

            // Init animations
            // Occlusion: stop ticking when the globe canvas is
            // not intersecting the viewport (panel scrolled/
            // covered), not only when the document is hidden.
            this._globeVisible = true;
            if (typeof IntersectionObserver !== "undefined") {
                new IntersectionObserver((entries) => {
                    this._globeVisible = entries.some((e) => e.isIntersecting);
                }).observe(container);
            }
            this._animate = () => {
                if (document.hidden || !this._globeVisible) {
                    // Don't tick the globe while hidden;
                    // re-check shortly so it resumes on visible.
                    setTimeout(() => requestAnimationFrame(window.mods.globe._animate), 500);
                    return;
                }
                if (window.mods.globe.globe) {
                    window.mods.globe.globe.tick();
                }
                if (window.mods.globe._animate) {
                    setTimeout(() => {
                        try {
                            requestAnimationFrame(window.mods.globe._animate);
                        } catch (e) {
                            // We probably got caught in a theme change. Print it out but everything should keep running fine.
                            console.warn(e);
                        }
                    }, 1000 / 30);
                    // 30fps kept after evaluation: 15fps
                    // doubled the rotation step (dayLength 45s =
                    // 8deg/s, 0.27 -> 0.53deg/frame) for no measured
                    // CPU saving — Xvfb/swiftshader total was
                    // 141.5% vs 143.5% of one core (compositor-bound;
                    // globe canvas is only ~321x294 on a real GPU).
                }
            };
            this.globe.init(window.theme.colors.light_black, () => {
                this._animate();
                window.audioManager.scan.play();
            });

            // resize handler
            this.resizeHandler = () => {
                const canvas = document.querySelector("div#mod_globe canvas") as HTMLElement;
                window.mods.globe.globe.camera.aspect = canvas.offsetWidth / canvas.offsetHeight;
                window.mods.globe.globe.camera.updateProjectionMatrix();
                window.mods.globe.globe.renderer.setSize(canvas.offsetWidth, canvas.offsetHeight);
            };
            window.addEventListener("resize", this.resizeHandler);

            // Connections
            this.conns = [];
            this.addConn = async (ip: string) => {
                let geo: { latitude?: number | string; longitude?: number | string } | null = null;
                try {
                    // geoLookup now returns the location object (or
                    // null), not the MaxMind record.
                    geo = (await window.mods.netstat.geoLookup(ip)) as {
                        latitude?: number | string;
                        longitude?: number | string;
                    } | null;
                } catch {
                    // do nothing
                }
                if (geo && geo.latitude && geo.longitude) {
                    const lat = Number(geo.latitude);
                    const lon = Number(geo.longitude);
                    window.mods.globe.conns.push({
                        ip,
                        pin: window.mods.globe.globe.addPin(lat, lon, "", 1.2),
                    });
                }
            };
            this.removeConn = (ip: string) => {
                const index = this.conns.findIndex((x) => x.ip === ip);
                (this.conns[index] as { ip: string; pin: GlobePin }).pin.remove();
                this.conns.splice(index, 1);
            };

            // Add random satellites
            const constellation: { lat: number; lon: number; altitude: number }[] = [];
            for (let i = 0; i < 2; i++) {
                for (let j = 0; j < 3; j++) {
                    constellation.push({
                        lat: 50 * i - 30 + 15 * Math.random(),
                        lon: 120 * j - 120 + 30 * i,
                        altitude: Math.random() * (1.7 - 1.3) + 1.3,
                    });
                }
            }

            this.globe.addConstellation(constellation);
        }, 2000);

        // Init updaters when intro animation is done
        setTimeout(() => {
            this.updateLoc();
            // Location header only changes when the external IP
            // does; 2s is plenty (was 1s).
            this.locUpdater = pollWhileVisible(() => {
                this.updateLoc();
            }, 2000);

            this.updateConns();
            this.connsUpdater = pollWhileVisible(() => {
                this.updateConns();
            }, 3000);
        }, 4000);
    }

    addRandomConnectedMarkers(): void {
        const randomLat = this.getRandomInRange(40, 90, 3);
        const randomLong = this.getRandomInRange(-180, 0, 3);
        this.globe.addMarker(randomLat, randomLong, "");
        this.globe.addMarker(randomLat - 20, randomLong + 150, "", true);
    }
    async addTemporaryConnectedMarker(ip: string): Promise<void> {
        const geo = ((await window.mods.netstat.geoLookup(ip)) || {}) as {
            latitude?: number | string;
            longitude?: number | string;
        };
        if (geo.latitude && geo.longitude) {
            const lat = Number(geo.latitude);
            const lon = Number(geo.longitude);

            window.mods.globe.conns.push({
                ip,
                pin: window.mods.globe.globe.addPin(lat, lon, "", 1.2),
            });
            const mark = window.mods.globe.globe.addMarker(lat, lon, "", true);
            setTimeout(() => {
                mark.remove();
            }, 3000);
        }
    }
    removeMarkers(): void {
        this.globe.markers.forEach((marker) => {
            marker.remove();
        });
        this.globe.markers = [];
    }
    removePins(): void {
        this.globe.pins.forEach((pin) => {
            pin.remove();
        });
        this.globe.pins = [];
    }
    getRandomInRange(from: number, to: number, fixed: number): number {
        return Number((Math.random() * (to - from) + from).toFixed(fixed));
    }
    updateLoc(): void {
        if (window.mods.netstat.offline) {
            // Guard the DOM writes + pin/marker teardown so the
            // steady offline state does not redo them every poll
            // appearance identical.
            if (!this._offlineShown) {
                this._offlineShown = true;
                (document.querySelector("div#mod_globe") as HTMLElement).setAttribute("class", "offline");
                (document.querySelector("i.mod_globe_headerInfo") as HTMLElement).innerText = "(OFFLINE)";
                this.removePins();
                this.removeMarkers();
                this.conns = [];
                this.lastgeo = {
                    latitude: 0,
                    longitude: 0,
                };
            }
        } else {
            this._offlineShown = false;
            this.updateConOnlineConnection()
                .then(() => {
                    const el = document.querySelector("div#mod_globe") as HTMLElement;
                    if (el.getAttribute("class") !== "") el.setAttribute("class", "");
                })
                .catch(() => {
                    (document.querySelector("i.mod_globe_headerInfo") as HTMLElement).innerText = "UNKNOWN";
                });
        }
    }
    async updateConOnlineConnection(): Promise<void> {
        const newgeo = window.mods.netstat.ipinfo.geo as { latitude: number; longitude: number } | null;
        if (!newgeo) throw new Error("No geo record for external IP");
        newgeo.latitude = Math.round(newgeo.latitude * 10000) / 10000;
        newgeo.longitude = Math.round(newgeo.longitude * 10000) / 10000;

        if (newgeo.latitude !== this.lastgeo.latitude || newgeo.longitude !== this.lastgeo.longitude) {
            (document.querySelector("i.mod_globe_headerInfo") as HTMLElement).innerText =
                `${newgeo.latitude}, ${newgeo.longitude}`;
            this.removePins();
            this.removeMarkers();
            //this.addRandomConnectedPoints();
            this.conns = [];

            this._locPin = this.globe.addPin(newgeo.latitude, newgeo.longitude, "", 1.2);
            this._locMarker = this.globe.addMarker(newgeo.latitude, newgeo.longitude, "", false, 1.2);
        }

        this.lastgeo = newgeo;
        const el = document.querySelector("div#mod_globe") as HTMLElement;
        if (el.getAttribute("class") !== "") el.setAttribute("class", "");
    }
    updateConns(): boolean | undefined {
        if (!window.mods.globe.globe || window.mods.netstat.offline) return false;
        window.si.networkConnections().then((conns: { peeraddress: string; state: string }[]) => {
            const newconns: string[] = [];
            conns.forEach((conn) => {
                const ip = conn.peeraddress;
                const state = conn.state;
                if (state === "ESTABLISHED" && ip !== "0.0.0.0" && ip !== "127.0.0.1" && ip !== "::") {
                    newconns.push(ip);
                }
            });

            this.conns.forEach((conn) => {
                if (newconns.indexOf(conn.ip) !== -1) {
                    newconns.splice(newconns.indexOf(conn.ip), 1);
                } else {
                    this.removeConn(conn.ip);
                }
            });

            newconns.forEach((ip) => {
                this.addConn(ip);
            });
        });
    }
}

// Interim ESM bridge: classic-script consumers (_renderer.js and
// friends) still resolve the bare `LocationGlobe` global until they import
// this module; publishing on window keeps that working unchanged.
if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.LocationGlobe = LocationGlobe;
}

// Guarded dual export: after the bridge flip the renderer has no
// `module` global (sandboxed); kept for Node-side consumers/tests.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        LocationGlobe,
    };
}
