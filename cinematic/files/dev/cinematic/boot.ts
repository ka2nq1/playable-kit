/**
 * Entry point of the cinematic editor, injected by `templateLibs/cinematicEditorPlugin.mjs` in
 * dev only. Nothing under `src/` imports it, so a build cannot ship it.
 */

import { HOTKEY } from "../hotkeys/cinematic";

/** The key (KeyboardEvent.code) is the playable's own, in dev/hotkeys/cinematic.ts. */
const TOGGLE_CODE = HOTKEY;
const KEY_LABEL = TOGGLE_CODE.replace(/^(Key|Digit)/, "");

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

console.info(`[cinematic-editor] available — press ${KEY_LABEL}`);
