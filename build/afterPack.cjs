// Electron Fuses: flip off the Node-as-runtime escape
// hatches in the packaged binary. runAsNode / NODE_OPTIONS /
// --inspect would let anyone who can set env/args turn the app
// binary into a generic Node interpreter. Cookie encryption is
// enabled; the app only loads from ASAR in packaged builds.
// Embedded ASAR integrity is macOS/Windows only (Electron does
// not support it on Linux and no header hash is embedded there),
// so the fuse is flipped only where it can be validated.
const fs = require("fs");
const path = require("path");
const { flipFuses, FuseVersion, FuseV1Options } = require("@electron/fuses");

exports.default = async function afterPack(context) {
    const { appOutDir, electronPlatformName, packager } = context;
    const executableName = packager.appInfo.productFilename;
    let exePath =
        electronPlatformName === "darwin"
            ? path.join(appOutDir, `${executableName}.app`, "Contents", "MacOS", executableName)
            : path.join(appOutDir, electronPlatformName === "win32" ? `${executableName}.exe` : executableName);
    if (!fs.existsSync(exePath)) {
        // Linux executable is the package name (edex-ui), not the
        // product name.
        const candidates = [packager.executableName, packager.appInfo.name, "edex-ui"].filter(Boolean);
        const found = candidates
            .map((name) => path.join(appOutDir, name))
            .find((candidate) => fs.existsSync(candidate));
        if (!found) throw new Error(`afterPack: executable not found in ${appOutDir}`);
        exePath = found;
    }
    await flipFuses(exePath, {
        version: FuseVersion.V1,
        [FuseV1Options.RunAsNode]: false,
        [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
        [FuseV1Options.EnableNodeCliInspectArguments]: false,
        [FuseV1Options.EnableCookieEncryption]: true,
        ...(electronPlatformName === "linux" ? {} : { [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true }),
        [FuseV1Options.OnlyLoadAppFromAsar]: true,
    });
    console.log(`Electron Fuses flipped for ${exePath}`);
};
