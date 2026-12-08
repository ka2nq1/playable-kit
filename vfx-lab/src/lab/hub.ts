/**
 * The lab inside ToolHub's online VFX lab (an iframe on the hub's page). Talks by postMessage:
 *
 *   lab → hub   { source: "vfx-lab", type: "ready", effects, effect }   once, at start
 *               { source: "vfx-lab", type: "effect", effect }           whenever the effect changes
 *               { source: "vfx-lab", type: "config", effect, config, thumb, request }   answer to "get"
 *   hub → lab   { source: "toolhub", type: "get", request, thumb? }     the current effect's config
 *                                                                       (thumb: a 256px WebP of the view)
 *               { source: "toolhub", type: "load", effect, config }     show an effect with a preset
 *                                                                       (config null = its defaults)
 *
 * A preset is applied the way a playable gets it: its values over the effect's JSON
 * (`src/vfx/effects/<id>/<id>-vfx.json`), then the effect is rebuilt from that JSON. Standalone,
 * `?effect=<id>` picks the first effect. Nothing here runs unless the page is framed or has the param.
 */

import type { LabEffectEntry, LabEffectHandle } from "./registry";

type Json = Record<string, unknown>;
const configs = import.meta.glob<{ default: Json }>("../vfx/effects/*/*-vfx.json", { eager: true });
const pristine = new Map<string, Json>();

function rawConfig(effect: string): Json | undefined {
    return configs[`../vfx/effects/${effect}/${effect}-vfx.json`]?.default;
}

function merge(into: unknown, from: unknown): unknown {
    const isObj = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
    if (!isObj(into) || !isObj(from)) return from;
    const out: Json = { ...into };
    for (const [k, v] of Object.entries(from)) if (!k.startsWith("$")) out[k] = merge(into[k], v);
    return out;
}

/** Puts `config` over the effect's JSON in place (the lab handles read the imported object). */
function setPreset(effect: string, config: Json | null): void {
    const raw = rawConfig(effect);
    if (!raw) return;
    if (!pristine.has(effect)) pristine.set(effect, structuredClone(raw));
    const next = (config ? merge(structuredClone(pristine.get(effect)!), config) : structuredClone(pristine.get(effect)!)) as Json;
    for (const k of Object.keys(raw)) delete raw[k];
    Object.assign(raw, next);
}

export interface LabHost {
    effects: readonly LabEffectEntry[];
    current(): { id: string; handle: LabEffectHandle | null };
    load(id: string): void;
    /** The current view as a square image (data URL). */
    snapshot?(): string | null;
}

export function connectHub(host: LabHost): (effect: string) => void {
    const framed = window.parent !== window;
    const post = (msg: Json) => framed && window.parent.postMessage({ source: "vfx-lab", ...msg }, "*");

    window.addEventListener("message", (e: MessageEvent) => {
        const msg = e.data as Json | null;
        if (!msg || msg.source !== "toolhub" || e.source !== window.parent) return;
        if (msg.type === "get") {
            const { id, handle } = host.current();
            const config = (handle?.debug as { config?: unknown } | undefined)?.config;
            const thumb = msg.thumb ? (host.snapshot?.() ?? null) : null;
            post({ type: "config", effect: id, config: config ? JSON.parse(JSON.stringify(config)) : null, thumb, request: msg.request });
        } else if (msg.type === "load" && typeof msg.effect === "string") {
            setPreset(msg.effect, (msg.config as Json | null) ?? null);
            host.load(msg.effect);
        }
    });

    post({
        type: "ready",
        effects: host.effects.map((e) => ({ id: e.id, label: e.label, hint: e.hint, group: e.group })),
        effect: host.current().id,
    });
    return (effect) => post({ type: "effect", effect });
}

/** `?effect=<id>` → that id if the lab has it. */
export function effectFromUrl(effects: readonly LabEffectEntry[]): string | undefined {
    const id = new URLSearchParams(location.search).get("effect");
    return effects.some((e) => e.id === id) ? id! : undefined;
}
