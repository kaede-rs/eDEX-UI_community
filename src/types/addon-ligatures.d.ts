// TerminalClient loads the ligatures addon by its runtime path
// relative to ui.html ("./node_modules/..."), which the checker
// cannot resolve from the component's location. Map that specifier
// to the addon's own bundled types instead of suppressing the
// import; the wildcard covers the relative prefix.
declare module "*/@xterm/addon-ligatures/lib/addon-ligatures.mjs" {
    export { LigaturesAddon } from "@xterm/addon-ligatures";
}
