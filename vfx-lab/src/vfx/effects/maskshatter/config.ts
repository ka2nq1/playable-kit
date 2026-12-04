/**
 * Typed, validated view of `maskshatter-vfx.json`.
 *
 * Lengths are metres, speeds metres per second, times seconds since the hit. Everything is in the
 * effect's local space, which is taken to be upright (yaw only), as map anchors are.
 */

import { colorHex, ConfigIssues, bool, int, num, range, section, vec3 } from "../../core/config";
import type { Range } from "../../core/random";

export interface MaskShatterConfig {
    enabled: boolean;
    /** Chunks the mask is cut into (fewer if it has fewer triangles). */
    pieces: number;
    seed: number;
    burst: {
        /** Outward speed from the burst centre. */
        speed: number;
        /** 0–1: share of the outward spread that may point along the shot. */
        alongShare: number;
        /** Speed along the shot every piece gets on top. */
        push: number;
        /** Upward speed. */
        lift: number;
        /** ± fraction of `speed` each piece varies by. */
        jitter: number;
        /** Tumble, radians per second. */
        spin: Range;
    };
    gravity: number;
    /** Ground height relative to the origin; `shatter` can pass the real one per shot. */
    floor: number;
    restLift: number;
    avoidAwaySpeed: number;
    standIn: {
        /** Half-extents of the ellipsoid the face shell is cut from. */
        size: [number, number, number];
        segmentsAround: number;
        segmentsDown: number;
        color: string;
        /** Emissive share of the colour, so the shell reads in a dim scene. */
        selfLight: number;
    };
    demo: {
        direction: [number, number, number];
        duration: number;
        pause: number;
    };
}

export const MAX_PIECES = 64;

export function normalizeMaskShatterConfig(raw: unknown): { config: MaskShatterConfig; issues: ConfigIssues } {
    const issues = new ConfigIssues();
    const root = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (!raw || typeof raw !== "object") issues.warn("config", "not an object, using defaults throughout");

    const b = section(root, "burst");
    const s = section(root, "standIn");
    const d = section(root, "demo");

    return {
        config: {
            enabled: bool(root, "enabled", true, "maskshatter", issues),
            pieces: int(root, "pieces", 8, "maskshatter", issues, 1, MAX_PIECES),
            seed: int(root, "seed", 0x2f6e2b1, "maskshatter", issues, 0, 0xffffffff),
            burst: {
                speed: num(b, "speed", 2.2, "burst", issues, 0, 50),
                alongShare: num(b, "alongShare", 0.25, "burst", issues, 0, 1),
                push: num(b, "push", 3.6, "burst", issues, -50, 50),
                lift: num(b, "lift", 1.2, "burst", issues, -50, 50),
                jitter: num(b, "jitter", 0.45, "burst", issues, 0, 1),
                spin: range(b, "spin", [6, 16], "burst", issues, 0, 100),
            },
            gravity: num(root, "gravity", 9.8, "maskshatter", issues, 0.01, 100),
            floor: num(root, "floor", -1.6, "maskshatter", issues, -100, 100),
            restLift: num(root, "restLift", 0.03, "maskshatter", issues, 0, 1),
            avoidAwaySpeed: num(root, "avoidAwaySpeed", 0.8, "maskshatter", issues, 0, 20),
            standIn: {
                size: vec3(s, "size", [0.1, 0.13, 0.11], "standIn", issues),
                segmentsAround: int(s, "segmentsAround", 20, "standIn", issues, 3, 96),
                segmentsDown: int(s, "segmentsDown", 14, "standIn", issues, 2, 64),
                color: colorHex(s, "color", "#d8d2c4", "standIn", issues),
                selfLight: num(s, "selfLight", 0.35, "standIn", issues, 0, 1),
            },
            demo: {
                direction: vec3(d, "direction", [0, 0, -1], "demo", issues),
                duration: num(d, "duration", 1.4, "demo", issues, 0.05, 30),
                pause: num(d, "pause", 0.6, "demo", issues, 0, 30),
            },
        },
        issues,
    };
}
