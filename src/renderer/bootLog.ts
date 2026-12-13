declare global {
    interface Window {
        displayLine: typeof displayLine;
        displayTitleScreen: typeof displayTitleScreen;
        getDisplayName: typeof getDisplayName;
    }
}

// Boot log + title screen animation. Split out of _renderer.js;
// loaded before it, functions published on window below. Bare references
// (edexAppInfo, initUI, reportBootFailure, ...) resolve against
// the shared global lexical scope at call time, after
// _renderer.js has loaded. Any key/click during the intro sets
// edexState.skipAnimation (see boot() in _renderer.js): the log
// jumps straight to the title screen and _delay() resolves
// immediately, landing on the identical final UI.
let i = 0;

// Startup boot log
let bootLogLines: string[] | null = null;
export async function displayLine(): Promise<boolean | undefined> {
    const bootScreen = document.getElementById("boot_screen") as HTMLElement;
    if (window.edexState && window.edexState.skipAnimation) {
        // Skipped: no log replay, straight to the title screen
        // (whose delays also resolve immediately when skipping).
        if (bootLogLines === null) bootLogLines = await window.edex.assets.getBootLog();
        i = (bootLogLines as string[]).length;
        return displayTitleScreen();
    }
    // Fetched once (the old code re-read the file on every line).
    if (bootLogLines === null) bootLogLines = await window.edex.assets.getBootLog();
    const log = bootLogLines as string[];

    function isArchUser(): boolean {
        return edexAppInfo.isArch;
    }

    if (typeof log[i] === "undefined") {
        setTimeout(() => displayTitleScreen().catch(reportBootFailure), 300);
        return;
    }

    if (log[i] === "Boot Complete") {
        window.audioManager.granted.play();
    } else {
        window.audioManager.stdout.play();
    }
    bootScreen.append(document.createTextNode(log[i] as string), document.createElement("br"));
    i++;

    switch (true) {
        case i === 2:
            bootScreen.append(
                document.createTextNode(
                    `eDEX-UI Kernel version ${edexAppInfo.version} boot at ${Date().toString()}; root:xnu-1699.22.73~1/RELEASE_X86_64`
                )
            );
        // falls through
        case i === 4:
            setTimeout(() => displayLine().catch(reportBootFailure), 500);
            break;
        case i > 4 && i < 25:
            setTimeout(() => displayLine().catch(reportBootFailure), 30);
            break;
        case i === 25:
            setTimeout(() => displayLine().catch(reportBootFailure), 400);
            break;
        case i === 42:
            setTimeout(() => displayLine().catch(reportBootFailure), 300);
            break;
        case i > 42 && i < 82:
            setTimeout(() => displayLine().catch(reportBootFailure), 25);
            break;
        case i === 83:
            if (isArchUser())
                bootScreen.append(document.createTextNode("btw i use arch"), document.createElement("br"));
            setTimeout(() => displayLine().catch(reportBootFailure), 25);
            break;
        case i >= log.length - 2 && i < log.length:
            setTimeout(() => displayLine().catch(reportBootFailure), 300);
            break;
        default:
            setTimeout(() => displayLine().catch(reportBootFailure), Math.pow(1 - i / 1000, 3) * 25);
    }
}

// Show "logo" and background grid
export async function displayTitleScreen(): Promise<boolean | undefined> {
    let bootScreen = document.getElementById("boot_screen") as HTMLElement | null;
    if (bootScreen === null) {
        bootScreen = document.createElement("section");
        bootScreen.setAttribute("id", "boot_screen");
        bootScreen.setAttribute("style", "z-index: 9999999");
        document.body.appendChild(bootScreen);
    }
    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
    bootScreen.innerHTML = "";
    window.audioManager.theme.play();

    await _delay(400);

    document.body.setAttribute("class", "");
    bootScreen.setAttribute("class", "center");
    // eslint-disable-next-line no-restricted-syntax -- existing innerHTML site (static/escaped content)
    bootScreen.innerHTML = "<h1>eDEX-UI</h1>";
    const title = document.querySelector("section > h1") as HTMLElement;

    await _delay(200);

    document.body.setAttribute("class", "solidBackground");

    await _delay(100);

    title.setAttribute(
        "style",
        `background-color: rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b});border-bottom: 5px solid rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b});`
    );

    await _delay(300);

    title.setAttribute("style", `border: 5px solid rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b});`);

    await _delay(100);

    title.setAttribute("style", "");
    title.setAttribute("class", "glitch");

    await _delay(500);

    document.body.setAttribute("class", "");
    title.setAttribute("class", "");
    title.setAttribute("style", `border: 5px solid rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b});`);

    await _delay(1000);
    if (window.mods) {
        bootScreen.remove();
        return true;
    }
    initGraphicalErrorHandling();
    initSystemInformationProxy();
    waitForFonts()
        .then(() => {
            bootScreen.remove();
            return initUI();
        })
        .catch(reportBootFailure);
}

// Returns the user's desired display name
export async function getDisplayName(): Promise<string | null> {
    let user = window.settings.username || null;
    if (user) return user;

    try {
        user = await window.edex.assets.getDisplayName();
    } catch {
        /* Best-effort: keep going without a username. */
    }

    return user;
}

// Interim ESM bridge: classic-script consumers (_renderer.js)
// still resolve these bare globals until they import this module.
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.displayLine = displayLine;
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.displayTitleScreen = displayTitleScreen;
// eslint-disable-next-line no-restricted-syntax -- pre-existing global; new state goes on window.edexState
window.getDisplayName = getDisplayName;
