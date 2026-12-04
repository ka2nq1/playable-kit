/**
 * Typed, validated view of `glassshatter-vfx.json`.
 *
 * Defaults are the game's: a 1.4 × 1.1 m pane (the carried pane), the success cinematic's break
 * (force 1, hole 0.25 m, drag 70) and the street-glass look. Lengths are metres, speeds and drag
 * are per world second; `time.timeScale` is only how fast the effect's own clock runs.
 */

import { colorHex, ConfigIssues, num, section, vec3, bool } from "../../core/config";
import type { GlassLook } from "./GlassPane";

export interface GlassShatterPaneConfig {
    width: number;
    height: number;
}

/** The game's `GlassBreakParams`, every field present. */
export interface GlassShatterBreakConfig {
    force: number;
    hole: number;
    drag: number;
    chip: number;
    crumble: number;
    spray: number;
}

export interface GlassShatterTimeConfig {
    /** World seconds per screen second: 1 is real time, the default is slow motion. */
    timeScale: number;
}

export interface GlassShatterConfig {
    enabled: boolean;
    pane: GlassShatterPaneConfig;
    break: GlassShatterBreakConfig;
    look: GlassLook;
    time: GlassShatterTimeConfig;
}

export function normalizeGlassShatterConfig(raw: unknown): { config: GlassShatterConfig; issues: ConfigIssues } {
    const issues = new ConfigIssues();
    const root = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (!raw || typeof raw !== "object") issues.warn("config", "not an object, using defaults throughout");

    const p = section(root, "pane");
    const b = section(root, "break");
    const l = section(root, "look");
    const t = section(root, "time");

    return {
        config: {
            enabled: bool(root, "enabled", true, "glassshatter", issues),
            pane: {
                width: num(p, "width", 1.4, "pane", issues, 0.05, 50),
                height: num(p, "height", 1.1, "pane", issues, 0.05, 50),
            },
            break: {
                force: num(b, "force", 1, "break", issues, 0, 10),
                hole: num(b, "hole", 0.25, "break", issues, 0.01, 5),
                drag: num(b, "drag", 70, "break", issues, 0.5, 500),
                chip: num(b, "chip", 1, "break", issues, 0.1, 20),
                crumble: num(b, "crumble", 0, "break", issues, 0, 1),
                spray: num(b, "spray", 0, "break", issues, 0, 1),
            },
            look: {
                tint: colorHex(l, "tint", "#a9cdd6", "look", issues),
                roughness: num(l, "roughness", 2, "look", issues, 0, 5),
                sun: vec3(l, "sun", [8, 10, 4], "look", issues),
                opacity: num(l, "opacity", 0.09, "look", issues, 0, 1),
                shardOpacity: num(l, "shardOpacity", 0.1, "look", issues, 0, 1),
            },
            time: {
                timeScale: num(t, "timeScale", 0.02, "time", issues, 0, 1),
            },
        },
        issues,
    };
}
