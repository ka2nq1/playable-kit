/**
 * How a tool's in-game editor comes up: one key per tool (path editor V, VFX lab B by default; the
 * key is the playable's, in `dev/hotkeys/<tool>.ts`, chosen on the tool's ToolHub page before install).
 *
 * The dev server injects every `dev/boot/*.ts` (templateLibs/kitEditorPlugin.mjs); each one calls
 * {@link bootTool}. Both tools share one editor (`dev/editor.config.ts`): its key opens the editor on
 * that tool's sections, the other tool's key switches over, the same key closes it.
 */

import type { EditorSectionMode } from "./EditorMode";

let loading = false;

/** "KeyV" → "V", "Digit1" → "1", "Backquote" → "`"… for hints and the shortcut list. */
export function keyLabel(code: string): string {
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit\d$/.test(code)) return code.slice(5);
    return ({ Backquote: "`", Backslash: "\\", Slash: "/", Period: ".", Comma: ",", Semicolon: ";", Quote: "'", BracketLeft: "[", BracketRight: "]", Minus: "-", Equal: "=" } as Record<string, string>)[code] ?? code;
}

export function bootTool(code: string, mode: EditorSectionMode, name: string): void {
    document.addEventListener("keydown", (event) => {
        if (event.repeat || event.code !== code || loading || event.metaKey || event.ctrlKey || event.altKey) return;
        const tag = (event.target as Element | null)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

        loading = true;
        import("../editor.config")
            .then((m) => m.default.toggle(mode, keyLabel(code)))
            .catch((err) => console.warn(`[${name}] failed to load`, err))
            .finally(() => {
                loading = false;
            });
    });
    console.info(`[${name}] available — press ${keyLabel(code)}`);
}
