/**
 * Team VFX presets (ToolHub → VFX lab) in the in-game lab: list an effect's presets, put one on a
 * placed effect, save the current look as one. Goes through the dev server
 * (`PRESETS_ENDPOINT` in `templateLibs/kitEditorPlugin.mjs`), which asks the `toolhub` CLI with its
 * login — so it works under `npm start` on a machine with `toolhub login` done, and nowhere else.
 */

/** Must match `PRESETS_ENDPOINT` in `templateLibs/kitEditorPlugin.mjs`. */
const ENDPOINT = "/__kit/presets";

export interface TeamPreset {
    id: number;
    name: string;
    config: Record<string, unknown>;
    public: boolean;
    version: string | null;
    updated_at: string;
    author: { name: string | null } | null;
}

async function ok(response: Response): Promise<string> {
    const text = await response.text();
    if (!response.ok) throw new Error(text || `${response.status} ${response.statusText}`);
    return text;
}

export async function listTeamPresets(effect: string): Promise<TeamPreset[]> {
    return JSON.parse(await ok(await fetch(`${ENDPOINT}?effect=${encodeURIComponent(effect)}`))) as TeamPreset[];
}

export async function saveTeamPreset(effect: string, name: string, config: Record<string, unknown>, shared = true): Promise<{ id: number; name: string }> {
    const response = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ effect, name, config, public: shared }),
    });
    return JSON.parse(await ok(response)) as { id: number; name: string };
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Writes the preset's values into a live config, in place: effects keep references to their
 * config's sections, so assigning key by key is what a slider does. Keys the config lacks (another
 * version of the effect) are skipped; `$`-keys and `anchor` (placement, not look) are never touched.
 */
export function assignPreset(target: Json, preset: Json): number {
    let changed = 0;
    for (const [key, value] of Object.entries(preset)) {
        if (key.startsWith("$") || key === "anchor" || !(key in target)) continue;
        const current = target[key];
        if (isObject(current) && isObject(value)) changed += assignPreset(current, value);
        else if (JSON.stringify(current) !== JSON.stringify(value)) {
            target[key] = structuredClone(value);
            changed++;
        }
    }
    return changed;
}
