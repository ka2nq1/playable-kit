/**
 * Typed, validated view of `dustmotes-vfx.json`.
 *
 * Two layers of the same specks: `wide` for a camera that travels, `scope` for a zoomed camera
 * that only rotates, crossfaded by the camera's current magnification. Lengths are metres.
 */

import { bool, colorHex, ConfigIssues, int, num, range, section } from "../../core/config";
import type { Range } from "../../core/random";

export interface DustMotesConfig {
    enabled: boolean;
    color: string;
    alpha: number;
    /** 0–1: fast flicker on top of the slow breathing. */
    twinkle: number;
    /** Ceiling on a speck's on-screen size, drawing-buffer pixels. */
    maxPixels: number;
    renderOrder: number;
    seed: number;
    wide: {
        count: number;
        /** Edge of the box wrapped around the camera, metres. */
        box: number;
        /** Camera distances over which a speck fades in, and fades out again. */
        nearFade: Range;
        farFade: Range;
        /** World size, metres; the scope layer uses it too. */
        size: Range;
    };
    scope: {
        count: number;
        /** Angular windows per full turn; whole, so the wrap is seamless across the yaw seam. */
        windowsPerTurn: number;
        /** Distances of the wide layer, scaled by the magnification of `fov`. */
        distance: Range;
        fov: number;
    };
    referenceFov: number;
    /** Magnification range over which the scope layer takes over. */
    crossfade: Range;
}

/** Hard ceiling the effect re-applies, since editors write the config without the validator. */
export const MAX_MOTES = 8000;

export function normalizeDustMotesConfig(raw: unknown): { config: DustMotesConfig; issues: ConfigIssues } {
    const issues = new ConfigIssues();
    const root = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (!raw || typeof raw !== "object") issues.warn("config", "not an object, using defaults throughout");

    const w = section(root, "wide");
    const s = section(root, "scope");

    return {
        config: {
            enabled: bool(root, "enabled", true, "dustmotes", issues),
            color: colorHex(root, "color", "#e9e1d3", "dustmotes", issues),
            alpha: num(root, "alpha", 0.55, "dustmotes", issues, 0, 1),
            twinkle: num(root, "twinkle", 0, "dustmotes", issues, 0, 1),
            maxPixels: num(root, "maxPixels", 6, "dustmotes", issues, 0.5, 64),
            renderOrder: int(root, "renderOrder", 50, "dustmotes", issues, -1000, 1000),
            seed: int(root, "seed", 1, "dustmotes", issues, 0, 0xffffffff),
            wide: {
                count: int(w, "count", 1200, "wide", issues, 0, MAX_MOTES),
                box: num(w, "box", 20, "wide", issues, 0.5, 500),
                nearFade: range(w, "nearFade", [1, 2], "wide", issues, 0, 500),
                farFade: range(w, "farFade", [7, 10], "wide", issues, 0, 500),
                size: range(w, "size", [0.015, 0.035], "wide", issues, 0.0001, 1),
            },
            scope: {
                count: int(s, "count", 600, "scope", issues, 0, MAX_MOTES),
                windowsPerTurn: int(s, "windowsPerTurn", 20, "scope", issues, 1, 360),
                distance: range(s, "distance", [1.5, 8], "scope", issues, 0.01, 500),
                fov: num(s, "fov", 5, "scope", issues, 0.1, 120),
            },
            referenceFov: num(root, "referenceFov", 60, "dustmotes", issues, 1, 170),
            crossfade: range(root, "crossfade", [3, 10], "dustmotes", issues, 1, 1000),
        },
        issues,
    };
}
