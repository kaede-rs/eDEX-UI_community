<script lang="ts">
    // Svelte port of classes/locationGlobe.class.ts. Markup, ids,
    // classes, poll cadences and the placeholder->canvas swap are
    // byte-equivalent to the class version; global CSS
    // (assets/css/mod_globe.css) is untouched and no <style> is used.
    // The vendored encom-globe.js is loaded lazily as a classic
    // script from the same unprocessed vendor path (never bundled:
    // bundling/minifying it produced the __require ReferenceError).
    import { onDestroy, onMount } from "svelte";
    import { pollWhileVisible, type PollHandle } from "../../lib/pollWhileVisible.js";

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

    const w = window;

    let container: HTMLElement;
    let placeholder: HTMLElement;
    let headerInfo: HTMLElement;
    let rootEl: HTMLElement;

    let ENCOM: EncomLike = w.ENCOM as unknown as EncomLike;
    let globe: GlobeLike | undefined;
    let lastgeo: { latitude?: number; longitude?: number } = {};
    let conns: { ip: string; pin: GlobePin }[] = [];
    let globeVisible = true;
    let offlineShown = false;
    let locPin: GlobePin | undefined;
    let locMarker: GlobeMarker | undefined;
    let destroyed = false;
    let observer: IntersectionObserver | undefined;
    let resizeHandler: (() => void) | undefined;
    let locUpdater: PollHandle | undefined;
    let connsUpdater: PollHandle | undefined;
    let buildTimer: ReturnType<typeof setTimeout> | undefined;
    let updaterTimer: ReturnType<typeof setTimeout> | undefined;
    let animateTimer: ReturnType<typeof setTimeout> | undefined;
    let rafId = 0;

    const encomReady: Promise<void> = ENCOM
        ? Promise.resolve()
        : new Promise<void>((resolve, reject) => {
              const script = document.createElement("script");
              script.src = "assets/vendor/encom-globe.js";
              script.onload = () => {
                  ENCOM = w.ENCOM as unknown as EncomLike;
                  resolve();
              };
              script.onerror = (e) => reject(e);
              document.head.appendChild(script);
          });

    function animate(): void {
        if (destroyed) return;
        if (document.hidden || !globeVisible) {
            animateTimer = setTimeout(() => {
                rafId = requestAnimationFrame(animate);
            }, 500);
            return;
        }
        if (globe) globe.tick();
        animateTimer = setTimeout(() => {
            try {
                rafId = requestAnimationFrame(animate);
            } catch (e) {
                console.warn(e);
            }
        }, 1000 / 30);
    }

    async function addConn(ip: string): Promise<void> {
        let geo: { latitude?: number | string; longitude?: number | string } | null = null;
        try {
            geo = (await w.mods.netstat.geoLookup(ip)) as { latitude?: number | string; longitude?: number | string } | null;
        } catch {
            // do nothing
        }
        if (geo && geo.latitude && geo.longitude && globe) {
            conns.push({ ip, pin: globe.addPin(Number(geo.latitude), Number(geo.longitude), "", 1.2) });
        }
    }

    function removeConn(ip: string): void {
        const index = conns.findIndex((x) => x.ip === ip);
        if (index === -1) return;
        (conns[index] as { ip: string; pin: GlobePin }).pin.remove();
        conns.splice(index, 1);
    }

    export function addRandomConnectedMarkers(): void {
        if (!globe) return;
        const randomLat = getRandomInRange(40, 90, 3);
        const randomLong = getRandomInRange(-180, 0, 3);
        globe.addMarker(randomLat, randomLong, "");
        globe.addMarker(randomLat - 20, randomLong + 150, "", true);
    }

    export async function addTemporaryConnectedMarker(ip: string): Promise<void> {
        const geo = ((await w.mods.netstat.geoLookup(ip)) || {}) as { latitude?: number | string; longitude?: number | string };
        if (geo.latitude && geo.longitude && globe) {
            const lat = Number(geo.latitude);
            const lon = Number(geo.longitude);
            conns.push({ ip, pin: globe.addPin(lat, lon, "", 1.2) });
            const mark = globe.addMarker(lat, lon, "", true);
            setTimeout(() => mark.remove(), 3000);
        }
    }

    export function removeMarkers(): void {
        if (!globe) return;
        globe.markers.forEach((marker) => marker.remove());
        globe.markers = [];
    }

    export function removePins(): void {
        if (!globe) return;
        globe.pins.forEach((pin) => pin.remove());
        globe.pins = [];
    }

    function getRandomInRange(from: number, to: number, fixed: number): number {
        return Number((Math.random() * (to - from) + from).toFixed(fixed));
    }

    export function updateLoc(): void {
        if (w.mods.netstat.offline) {
            if (!offlineShown) {
                offlineShown = true;
                rootEl.setAttribute("class", "offline");
                headerInfo.innerText = "(OFFLINE)";
                removePins();
                removeMarkers();
                conns = [];
                lastgeo = { latitude: 0, longitude: 0 };
            }
        } else {
            offlineShown = false;
            updateConOnlineConnection()
                .then(() => {
                    if (rootEl.getAttribute("class") !== "") rootEl.setAttribute("class", "");
                })
                .catch(() => {
                    headerInfo.innerText = "UNKNOWN";
                });
        }
    }

    async function updateConOnlineConnection(): Promise<void> {
        const newgeo = (w.mods.netstat.ipinfo as { geo?: unknown } | null)?.geo as { latitude: number; longitude: number } | null;
        if (!newgeo) throw new Error("No geo record for external IP");
        newgeo.latitude = Math.round(newgeo.latitude * 10000) / 10000;
        newgeo.longitude = Math.round(newgeo.longitude * 10000) / 10000;
        if (newgeo.latitude !== lastgeo.latitude || newgeo.longitude !== lastgeo.longitude) {
            headerInfo.innerText = `${newgeo.latitude}, ${newgeo.longitude}`;
            removePins();
            removeMarkers();
            conns = [];
            if (globe) {
                locPin = globe.addPin(newgeo.latitude, newgeo.longitude, "", 1.2);
                locMarker = globe.addMarker(newgeo.latitude, newgeo.longitude, "", false, 1.2);
            }
        }
        lastgeo = newgeo;
        if (rootEl.getAttribute("class") !== "") rootEl.setAttribute("class", "");
    }

    export function updateConns(): boolean | undefined {
        if (!globe || w.mods.netstat.offline) return false;
        w.si.networkConnections().then((list: { peeraddress: string; state: string }[]) => {
            const newconns: string[] = [];
            list.forEach((conn) => {
                const ip = conn.peeraddress;
                if (conn.state === "ESTABLISHED" && ip !== "0.0.0.0" && ip !== "127.0.0.1" && ip !== "::") {
                    newconns.push(ip);
                }
            });
            conns.slice().forEach((conn) => {
                if (newconns.indexOf(conn.ip) !== -1) {
                    newconns.splice(newconns.indexOf(conn.ip), 1);
                } else {
                    removeConn(conn.ip);
                }
            });
            newconns.forEach((ip) => addConn(ip));
        });
    }

    // Imperative surface other code reaches via window.mods.globe
    // (terminalClient addTemporaryConnectedMarker, _animate checks).
    export const api = {
        get globe() {
            return globe;
        },
        get conns() {
            return conns;
        },
        _animate: animate,
        addConn,
        removeConn,
        addRandomConnectedMarkers,
        addTemporaryConnectedMarker,
        removeMarkers,
        removePins,
        updateLoc,
        updateConns,
    };

    onMount(() => {
        if (w.mods) w.mods.globe = api;

        // Globe construction can throw when WebGL is unavailable
        // (ENCOM dereferences a null context). That used to die
        // silently inside the timer, leaving a blank panel with
        // no trace; log it through the bridge and retry once in
        // case the GPU process was still starting.
        const buildGlobe = async (attempt: number): Promise<void> => {
            let geodata;
            try {
                await encomReady;
                // grid.json ships in the view staging; fetching it
                // directly avoids parsing 1.8MB in main and cloning
                // the object over RPC on every boot.
                geodata = await (await fetch("assets/misc/grid.json")).json();
            } catch (e) {
                console.warn("LocationGlobe: failed to load grid.json", e);
                w.edex.log.log("error", `LocationGlobe: failed to load grid.json: ${String(e)}`);
                return;
            }
            if (destroyed) return;
            const themeColor = `rgb(${w.theme.r},${w.theme.g},${w.theme.b})`;
            try {
                globe = new ENCOM.Globe(placeholder.offsetWidth, placeholder.offsetHeight, {
                    font: w.theme.cssvars.font_main,
                    data: [],
                    tiles: geodata.tiles,
                    baseColor: w.theme.globe.base || themeColor,
                    markerColor: w.theme.globe.marker || themeColor,
                    pinColor: w.theme.globe.pin || themeColor,
                    satelliteColor: w.theme.globe.satellite || themeColor,
                    scale: 1.1,
                    viewAngle: 0.63,
                    dayLength: 1000 * 45,
                    introLinesDuration: 2000,
                    introLinesColor: w.theme.globe.marker || themeColor,
                    maxPins: 300,
                    maxMarkers: 100,
                });

            placeholder.remove();
            container.append(globe.domElement);

            globeVisible = true;
            if (typeof IntersectionObserver !== "undefined") {
                observer = new IntersectionObserver((entries) => {
                    globeVisible = entries.some((e) => e.isIntersecting);
                });
                observer.observe(container);
            }
            globe.init(w.theme.colors.light_black, () => {
                animate();
                w.audioManager.scan.play();
            });

            resizeHandler = () => {
                const canvas = rootEl.querySelector("canvas") as HTMLElement;
                if (!canvas || !globe) return;
                globe.camera.aspect = canvas.offsetWidth / canvas.offsetHeight;
                globe.camera.updateProjectionMatrix();
                globe.renderer.setSize(canvas.offsetWidth, canvas.offsetHeight);
            };
            window.addEventListener("resize", resizeHandler);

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
            globe.addConstellation(constellation);
            } catch (e) {
                globe = undefined;
                console.warn("LocationGlobe: globe construction failed", e);
                w.edex.log.log("error", `LocationGlobe: globe construction failed (attempt ${attempt}): ${String(e)}`);
                if (attempt < 2 && !destroyed && placeholder.isConnected) {
                    buildTimer = setTimeout(() => void buildGlobe(attempt + 1), 3000);
                }
            }
        };
        buildTimer = setTimeout(() => void buildGlobe(1), 2000);

        updaterTimer = setTimeout(() => {
            updateLoc();
            locUpdater = pollWhileVisible(() => updateLoc(), 2000);
            updateConns();
            connsUpdater = pollWhileVisible(() => updateConns(), 3000);
        }, 4000);
    });

    onDestroy(() => {
        destroyed = true;
        clearTimeout(buildTimer);
        clearTimeout(updaterTimer);
        clearTimeout(animateTimer);
        cancelAnimationFrame(rafId);
        locUpdater?.clear();
        connsUpdater?.clear();
        if (observer) observer.disconnect();
        if (resizeHandler) window.removeEventListener("resize", resizeHandler);
    });
</script>

<div id="mod_globe" bind:this={rootEl}><div id="mod_globe_innercontainer" bind:this={container}><h1>WORLD VIEW<i>GLOBAL NETWORK MAP</i></h1><h2>ENDPOINT LAT/LON<i class="mod_globe_headerInfo" bind:this={headerInfo}>0.0000, 0.0000</i></h2><div id="mod_globe_canvas_placeholder" bind:this={placeholder}></div><h3>OFFLINE</h3></div></div>
