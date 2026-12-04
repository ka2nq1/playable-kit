/**
 * Entry point of the cinematic editor (C), injected by `templateLibs/cinematicEditorPlugin.mjs` in
 * dev only. Nothing under `src/` imports it, so a build cannot ship it.
 */

/** Toggles the editor. Change it here if the game already uses the key. */
const TOGGLE_CODE = "KeyC";

let loading = false;

document.addEventListener("keydown", (event) => {
    if (event.repeat || event.code !== TOGGLE_CODE || loading || event.metaKey || event.ctrlKey) return;
    const tag = (event.target as Element | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    loading = true;
    Promise.all([import("../cinematic.config"), import("./CinematicEditor")])
        .then(([config, editor]) => editor.cinematicEditor(config.default).toggle())
        .catch((err) => console.warn("[cinematic-editor] failed to load", err))
        .finally(() => {
            loading = false;
        });
});

console.info("[cinematic-editor] available — press C");
