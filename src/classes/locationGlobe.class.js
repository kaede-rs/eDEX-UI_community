class LocationGlobe {
    constructor(parentId) {
        if (!parentId) throw new Error("Missing parameters");

        // encom-globe.js (1.6MB vendored) loads lazily here instead
        // of blocking first paint in ui.html; the globe is only
        // built 2s later, so this does not change timing visibly.
        this.ENCOM = window.ENCOM;
        this._encomReady = this.ENCOM
            ? Promise.resolve()
            : new Promise((/** @type {(value?: void) => void} */ resolve, reject) => {
                  const script = document.createElement("script");
                  script.src = "assets/vendor/encom-globe.js";
                  script.onload = () => {
                      this.ENCOM = window.ENCOM;
                      resolve();
                  };
                  script.onerror = reject;
                  document.head.appendChild(script);
              });

        // Create DOM and include lib
        this.parent = /** @type {any} */ (document.getElementById(parentId));
        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        this.parent.innerHTML += `<div id="mod_globe">
            <div id="mod_globe_innercontainer">
                <h1>WORLD VIEW<i>GLOBAL NETWORK MAP</i></h1>
                <h2>ENDPOINT LAT/LON<i class="mod_globe_headerInfo">0.0000, 0.0000</i></h2>
                <div id="mod_globe_canvas_placeholder"></div>
                <h3>OFFLINE</h3>
            </div>
        </div>`;

        this.lastgeo = /** @type {any} */ ({});
        this.conns = /** @type {any[]} */ ([]);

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
            const container = /** @type {any} */ (document.getElementById("mod_globe_innercontainer"));
            const placeholder = /** @type {any} */ (document.getElementById("mod_globe_canvas_placeholder"));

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
                    // Phase 10b: don't tick the globe while hidden;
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
                    // 30fps kept after evaluation (Phase 12b): 15fps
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
                const canvas = /** @type {any} */ (document.querySelector("div#mod_globe canvas"));
                window.mods.globe.globe.camera.aspect = canvas.offsetWidth / canvas.offsetHeight;
                window.mods.globe.globe.camera.updateProjectionMatrix();
                window.mods.globe.globe.renderer.setSize(canvas.offsetWidth, canvas.offsetHeight);
            };
            window.addEventListener("resize", this.resizeHandler);

            // Connections
            this.conns = /** @type {any[]} */ ([]);
            this.addConn = async (ip) => {
                /** @type {any} */
                let geo = null;
                try {
                    // geoLookup now returns the location object (or
                    // null), not the MaxMind record.
                    geo = await window.mods.netstat.geoLookup(ip);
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
            this.removeConn = (ip) => {
                const index = this.conns.findIndex((x) => x.ip === ip);
                this.conns[index].pin.remove();
                this.conns.splice(index, 1);
            };

            // Add random satellites
            const constellation = [];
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
            // does; 2s is plenty (Phase 12b, was 1s).
            this.locUpdater = pollWhileVisible(() => {
                this.updateLoc();
            }, 2000);

            this.updateConns();
            this.connsUpdater = pollWhileVisible(() => {
                this.updateConns();
            }, 3000);
        }, 4000);
    }

    addRandomConnectedMarkers() {
        const randomLat = this.getRandomInRange(40, 90, 3);
        const randomLong = this.getRandomInRange(-180, 0, 3);
        this.globe.addMarker(randomLat, randomLong, "");
        this.globe.addMarker(randomLat - 20, randomLong + 150, "", true);
    }
    async addTemporaryConnectedMarker(ip) {
        const geo = (await window.mods.netstat.geoLookup(ip)) || {};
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
    removeMarkers() {
        this.globe.markers.forEach((marker) => {
            marker.remove();
        });
        this.globe.markers = [];
    }
    removePins() {
        this.globe.pins.forEach((pin) => {
            pin.remove();
        });
        this.globe.pins = [];
    }
    getRandomInRange(from, to, fixed) {
        return (Math.random() * (to - from) + from).toFixed(fixed) * 1;
    }
    updateLoc() {
        if (window.mods.netstat.offline) {
            // Guard the DOM writes + pin/marker teardown so the
            // steady offline state does not redo them every poll
            // (Phase 12b); appearance identical.
            if (!this._offlineShown) {
                this._offlineShown = true;
                /** @type {any} */ (document.querySelector("div#mod_globe")).setAttribute("class", "offline");
                /** @type {any} */ (document.querySelector("i.mod_globe_headerInfo")).innerText = "(OFFLINE)";
                this.removePins();
                this.removeMarkers();
                this.conns = /** @type {any[]} */ ([]);
                this.lastgeo = {
                    latitude: 0,
                    longitude: 0,
                };
            }
        } else {
            this._offlineShown = false;
            this.updateConOnlineConnection()
                .then(() => {
                    const el = /** @type {any} */ (document.querySelector("div#mod_globe"));
                    if (el.getAttribute("class") !== "") el.setAttribute("class", "");
                })
                .catch(() => {
                    /** @type {any} */ (document.querySelector("i.mod_globe_headerInfo")).innerText = "UNKNOWN";
                });
        }
    }
    async updateConOnlineConnection() {
        const newgeo = window.mods.netstat.ipinfo.geo;
        if (!newgeo) throw new Error("No geo record for external IP");
        newgeo.latitude = Math.round(newgeo.latitude * 10000) / 10000;
        newgeo.longitude = Math.round(newgeo.longitude * 10000) / 10000;

        if (newgeo.latitude !== this.lastgeo.latitude || newgeo.longitude !== this.lastgeo.longitude) {
            /** @type {any} */ (document.querySelector("i.mod_globe_headerInfo")).innerText =
                `${newgeo.latitude}, ${newgeo.longitude}`;
            this.removePins();
            this.removeMarkers();
            //this.addRandomConnectedPoints();
            this.conns = /** @type {any[]} */ ([]);

            this._locPin = this.globe.addPin(newgeo.latitude, newgeo.longitude, "", 1.2);
            this._locMarker = this.globe.addMarker(newgeo.latitude, newgeo.longitude, "", false, 1.2);
        }

        this.lastgeo = newgeo;
        const el = /** @type {any} */ (document.querySelector("div#mod_globe"));
        if (el.getAttribute("class") !== "") el.setAttribute("class", "");
    }
    updateConns() {
        if (!window.mods.globe.globe || window.mods.netstat.offline) return false;
        window.si.networkConnections().then((conns) => {
            const newconns = [];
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

// Guarded: after the bridge flip the renderer has no `module` global
// (sandboxed); the class is loaded via <script> and used as bare
// `LocationGlobe`.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        LocationGlobe,
    };
}
