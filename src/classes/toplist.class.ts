declare global {
    interface Window {
        Toplist: typeof Toplist;
    }
}
declare const module: { exports: Record<string, unknown> } | undefined;

type Proc = {
    pid: number;
    name: string;
    user: string;
    cpu: number;
    mem: number;
    state: string;
    started: string;
    runtime: Date;
};

export class Toplist {
    declare parent: HTMLElement;
    declare _element: HTMLDivElement;
    declare currentlyUpdating: boolean;
    declare listUpdater: number;

    constructor(parentId: string) {
        if (!parentId) throw new Error("Missing parameters");

        // Create DOM
        this.parent = document.getElementById(parentId) as HTMLElement;
        this._element = document.createElement("div");
        this._element.setAttribute("id", "mod_toplist");
        // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
        this._element.innerHTML = `<h1>TOP PROCESSES<i>PID | NAME | CPU | MEM</i></h1><br>
        <table id="mod_toplist_table"></table>`;
        this._element.onclick = this.processList;

        this.parent.append(this._element);

        this.currentlyUpdating = false;

        this.updateList();
        this.listUpdater = pollWhileVisible(() => {
            this.updateList();
        }, 2000);
    }
    updateList(): void {
        if (this.currentlyUpdating) return;

        this.currentlyUpdating = true;
        // excludeThreads merging happens in main now
        // (processesAggTop): the full process list no
        // longer crosses IPC every 2s just to be merged here. The
        // process-list modal below still uses full processes().
        const method = window.settings.excludeThreadsFromToplist === true ? "processesAggTop" : "processesTop";
        window.si[method]()
            .then((data: { list: Proc[] }) => {
                const list = data.list
                    .sort((a, b) => {
                        return (b.cpu - a.cpu) * 100 + b.mem - a.mem;
                    })
                    .splice(0, 5);

                // Row reuse: keep 5 <tr> alive, update cell text
                // only (was full innerHTML rebuild every 2s).
                const table = document.getElementById("mod_toplist_table") as HTMLTableElement;
                while (table.rows.length < list.length) {
                    const el = document.createElement("tr");
                    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                    el.innerHTML = "<td></td><td><strong></strong></td><td></td><td></td>";
                    table.append(el);
                }
                while (table.rows.length > list.length) (table.lastElementChild as HTMLElement).remove();
                list.forEach((proc, i) => {
                    const cells = (table.rows[i] as HTMLTableRowElement).cells;
                    (cells[0] as HTMLTableCellElement).textContent = String(proc.pid);
                    ((cells[1] as HTMLTableCellElement).firstElementChild as HTMLElement).textContent = proc.name;
                    (cells[2] as HTMLTableCellElement).textContent = `${Math.round(proc.cpu * 10) / 10}%`;
                    (cells[3] as HTMLTableCellElement).textContent = `${Math.round(proc.mem * 10) / 10}%`;
                });
                this.currentlyUpdating = false;
            })
            .catch(() => {
                this.currentlyUpdating = false;
            });
    }

    processList(): void {
        let sortKey: string | null | undefined;
        let ascending = false;
        let removed = false;
        let currentlyUpdating = false;

        function setSortKey(fieldName: string | null): void {
            if (sortKey === fieldName) {
                if (ascending) {
                    sortKey = undefined;
                    ascending = false;
                } else {
                    ascending = true;
                }
            } else {
                sortKey = fieldName;
                ascending = false;
            }
        }

        function formatRuntime(ms: number): string {
            const msInDay = 24 * 60 * 60 * 1000;
            const days = Math.floor(ms / msInDay);
            let remainingMS = ms % msInDay;

            const msInHour = 60 * 60 * 1000;
            const hours = Math.floor(remainingMS / msInHour);
            remainingMS = ms % msInHour;

            const msInMin = 60 * 1000;
            const minutes = Math.floor(remainingMS / msInMin);
            remainingMS = ms % msInMin;

            const seconds = Math.floor(remainingMS / 1000);

            return `${days < 10 ? "0" : ""}${days}:${hours < 10 ? "0" : ""}${hours}:${minutes < 10 ? "0" : ""}${minutes}:${seconds < 10 ? "0" : ""}${seconds}`;
        }

        function updateProcessList(): void {
            if (document.hidden || currentlyUpdating) return;
            currentlyUpdating = true;
            window.si
                .processes()
                .then((data: { list: Proc[] }) => {
                    if (window.settings.excludeThreadsFromToplist === true) {
                        data.list = data.list
                            .sort((a, b) => {
                                return a.pid - b.pid;
                            })
                            .filter((e, index, a) => {
                                const i = a.findIndex((x) => x.name === e.name);
                                if (i !== -1 && i !== index) {
                                    (a[i] as Proc).cpu = (a[i] as Proc).cpu + e.cpu;
                                    (a[i] as Proc).mem = (a[i] as Proc).mem + e.mem;
                                    return false;
                                }
                                return true;
                            });
                    }

                    data.list.forEach((proc) => {
                        proc.runtime = new Date(Date.now() - Date.parse(proc.started));
                    });

                    currentlyUpdating = false;
                    const list = data.list.sort((a, b) => {
                        switch (sortKey) {
                            case "PID":
                                if (ascending) return a.pid - b.pid;
                                else return b.pid - a.pid;
                            case "Name":
                                if (ascending) {
                                    if (a.name > b.name) return -1;
                                    if (a.name < b.name) return 1;
                                    return 0;
                                } else {
                                    if (a.name < b.name) return -1;
                                    if (a.name > b.name) return 1;
                                    return 0;
                                }
                            case "User":
                                if (ascending) {
                                    if (a.user > b.user) return -1;
                                    if (a.user < b.user) return 1;
                                    return 0;
                                } else {
                                    if (a.user < b.user) return -1;
                                    if (a.user > b.user) return 1;
                                    return 0;
                                }
                            case "CPU":
                                if (ascending) return a.cpu - b.cpu;
                                else return b.cpu - a.cpu;
                            case "Memory":
                                if (ascending) return a.mem - b.mem;
                                else return b.mem - a.mem;
                            case "State":
                                if (a.state < b.state) return -1;
                                if (a.state > b.state) return 1;
                                return 0;
                            case "Started":
                                if (ascending) return Date.parse(a.started) - Date.parse(b.started);
                                else return Date.parse(b.started) - Date.parse(a.started);
                            case "Runtime":
                                if (ascending) return a.runtime.getTime() - b.runtime.getTime();
                                else return b.runtime.getTime() - a.runtime.getTime();
                            default:
                                // default to the same sorting as the toplist
                                return (b.cpu - a.cpu) * 100 + b.mem - a.mem;
                        }
                    });

                    if (removed) clearInterval(updateInterval);
                    else {
                        document.querySelectorAll("#processList > tr").forEach((el) => {
                            el.remove();
                        });

                        list.forEach((proc) => {
                            const el = document.createElement("tr");
                            // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
                            el.innerHTML = `<td class="pid">${proc.pid}</td>
                            <td class="name">${window._escapeHtml(proc.name)}</td>
                            <td class="user">${window._escapeHtml(proc.user)}</td>
                            <td class="cpu">${Math.round(proc.cpu * 10) / 10}%</td>
                            <td class="mem">${Math.round(proc.mem * 10) / 10}%</td>
                            <td class="state">${window._escapeHtml(proc.state)}</td>
                            <td class="started">${window._escapeHtml(proc.started)}</td>
                            <td class="runtime">${formatRuntime(proc.runtime.getTime())}</td>`;
                            (document.getElementById("processList") as HTMLElement).append(el);
                        });
                    }
                })
                .catch(() => {
                    currentlyUpdating = false;
                });
        }

        window.keyboard.detach();
        new Modal(
            {
                type: "custom",
                title: "Active Processes",
                html: `
<table id="processContainer">
    <thead>
        <tr>
            <td class="pid header">PID</td>
            <td class="name header">Name</td>
            <td class="user header">User</td>
            <td class="cpu header">CPU</td>
            <td class="mem header">Memory</td>
            <td class="state header">State</td>
            <td class="started header">Started</td>
            <td class="runtime header">Runtime</td>
        </tr>
    </thead>
    <tbody id="processList">
    </tbody>
  </table>`,
            },
            () => {
                removed = true;
                //clearInterval(updateInterval);
            }
        );

        const headers = document.getElementsByClassName("header");
        for (const header of headers) {
            const title = header.textContent;
            header.addEventListener("click", () => {
                for (const header of headers) {
                    header.textContent = (header.textContent as string).replace("\u25B2", "").replace("\u25BC", "");
                }
                setSortKey(title);
                if (sortKey) {
                    header.textContent = `${title}${ascending ? "\u25B2" : "\u25BC"}`;
                }
            });
        }

        updateProcessList();
        window.keyboard.attach();
        window.term[window.currentTerm]!.term.focus();
        const updateInterval = pollWhileVisible(updateProcessList, 1000);
    }
}

// Interim ESM bridge: classic-script consumers (_renderer.js and
// friends) still resolve the bare `Toplist` global until they import
// this module; publishing on window keeps that working unchanged.
if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
    window.Toplist = Toplist;
}

// Guarded dual export: after the bridge flip the renderer has no
// `module` global (sandboxed); kept for Node-side consumers/tests.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        Toplist,
    };
}
