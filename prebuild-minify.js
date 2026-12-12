const fs = require("fs");
const path = require("path");
const stdout = process.stdout;
const UglifyJS = require("terser");
const CleanCSS = require("clean-css");
JSON.minify = require("node-json-minify");

function writeMinified(path, data) {
    return new Promise((res, rej) => {
        fs.writeFile(path, data, (err) => {
            if (err) {
                stdout.write(" -  ❌\n\n\n", () => {
                    rej(err);
                });
            }
            stdout.write(" -  ✓\n", () => {
                res();
            });
        });
    });
}

async function recursiveMinify(dirPath) {
    try {
        var files = fs.readdirSync(dirPath);
    } catch {
        return;
    }
    if (files.length > 0) {
        for (let i = 0; i < files.length; i++) {
            const filePath = dirPath + "/" + files[i];
            // Dependencies are not ours to minify. Normally absent at
            // this step (npm ci runs after), but a prebuild rerun over
            // an existing prebuild-src would otherwise walk into it
            // and die on e.g. which/bin/which.js top-level return.
            if (files[i] === "node_modules") continue;
            if (fs.statSync(filePath).isFile()) {
                // Do not process grid.json because it's heavy and pre-minified, and themes and keyboard files to leave them in a human-readable state
                if (filePath.endsWith(".json") && !filePath.endsWith("icons.json")) continue;
                // See #446
                if (filePath.endsWith("file-icons-match.js")) continue;
                await stdout.write(filePath.slice(filePath.indexOf("prebuild-src/") + 13) + "...");

                switch (filePath.split(".").pop()) {
                    case "js": {
                        const code = fs.readFileSync(filePath, { encoding: "utf-8" });
                        // ecma 2024 is the Node 24 / Electron 35 target.
                        // It used to be output-only ecma 6, which left
                        // parse at its default and could not express
                        // modern syntax. terser reports parse failures
                        // by THROWING, not via minified.error, so catch
                        // that and retry as a module: top-level await /
                        // import / export only parse in module mode.
                        // Classic files must NOT be minified as modules:
                        // module mode renames top-level names that other
                        // <script> files may call by bare name.
                        const options = {
                            ecma: 2024,
                            compress: {
                                dead_code: false,
                                unused: false,
                                warnings: true,
                            },
                            output: {
                                beautify: false,
                            },
                        };
                        let minified = null;
                        try {
                            minified = await UglifyJS.minify(code, options);
                        } catch {
                            // Parse failed — retry as a module below.
                        }
                        if (!minified || minified.error) {
                            try {
                                minified = await UglifyJS.minify(code, { ...options, module: true });
                            } catch (e) {
                                minified = { error: e };
                            }
                        }
                        if (!minified.error) {
                            await writeMinified(filePath, minified.code).catch((e) => {
                                throw e;
                            });
                        } else {
                            stdout.write(" -  ❌\n\n\n");
                            throw minified.error;
                        }
                        break;
                    }
                    case "css": {
                        const output = new CleanCSS({ level: 2 }).minify(
                            fs.readFileSync(filePath, { encoding: "utf-8" })
                        );
                        if (output.errors.length >= 1) {
                            stdout.write(" -  ❌\n\n\n");
                            throw output.errors;
                        } else {
                            await writeMinified(filePath, output.styles).catch((e) => {
                                throw e;
                            });
                        }
                        break;
                    }
                    case "json": {
                        let out;
                        try {
                            out = JSON.minify(fs.readFileSync(filePath, { encoding: "utf-8" }));
                        } catch (err) {
                            stdout.write(" -  ❌\n\n\n");
                            throw err;
                        }
                        await writeMinified(filePath, out).catch((e) => {
                            throw e;
                        });
                        break;
                    }
                    default:
                        stdout.write("\n");
                }
            } else {
                await recursiveMinify(filePath);
            }
        }
    }
}

recursiveMinify(path.join(__dirname, "prebuild-src")).catch((err) => {
    console.error(err);
    process.exit(1);
});
