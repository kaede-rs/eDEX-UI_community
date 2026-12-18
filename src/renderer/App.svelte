<script lang="ts">
    // App shell root: renders only the boot screen section ui.html
    // used to ship. Everything else (main_shell, columns, panels,
    // filesystem, keyboard) is mounted by boot.ts at the exact
    // points/times the Vanilla classes were constructed, so DOM
    // order and animation timing are unchanged. No <style>:
    // global CSS files stay byte-identical.
    import BootLog from "./components/BootLog.svelte";
</script>

<BootLog />
