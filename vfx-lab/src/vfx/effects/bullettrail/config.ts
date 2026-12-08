/**
 * Typed, validated view of `bullettrail-vfx.json`.
 *
 * Four groups, each a folder in the editors: the ribbon itself, the sparks it sheds, the wake of
 * disturbed air around the round, and the demo flight the effect flies on its own when nobody
 * drives it (the lab, an editor tile). Lengths are metres, times are world seconds.
 */

import { bool, colorHex, ConfigIssues, int, num, range, section } from "../../core/config";
import type { Range } from "../../core/random";

export interface BulletTrailRibbonConfig {
    /** Metres of trail behind the round. */
    length: number;
    /** Metres between the round's centre and where the trail begins. */
    gap: number;
    /** Full width at the round, metres. */
    width: number;
    /** Share of the width that is the hot core (0–1); the rest is glow. */
    coreWidth: number;
    /** Width multiplier at the tail: above 1 the trail spreads as it cools. */
    taper: number;
    coreColor: string;
    glowColor: string;
    intensity: number;
    /** Glow brightness relative to the core. */
    glow: number;
    /** Falloff power along the length: 1 is linear, higher dies out sooner. */
    fade: number;
    /** Metres over which the trail fades in behind the round, so it never starts on a hard edge. */
    headSoft: number;
    /** 0–1: how much the trail breaks into patches along its length. */
    breakup: number;
    /** Patches per metre. */
    breakupScale: number;
    /** Speed the patches crawl at on the screen clock, so a frozen frame still lives. */
    shimmer: number;
    /** Sideways drift at the tail, metres. */
    wobble: number;
    /** Metres from the camera inside which the trail fades out, so a pass by the lens never blows out. */
    nearFade: number;
    /** Floor on the width as a fraction of viewport height: far trails stay a line, not dust. */
    minScreenSize: number;
    /** Samples along the trail; more follows a bent path more closely. */
    segments: number;
}

export interface BulletTrailSparksConfig {
    enabled: boolean;
    /** Sparks shed per metre of flight. */
    density: number;
    /** Ceiling on live sparks (the pool size). */
    max: number;
    size: Range;
    /** World seconds. */
    life: Range;
    /** Outward drift, metres per world second. */
    speed: Range;
    /** Offset from the line at birth, metres. */
    spread: number;
    gravity: number;
    color: string;
    intensity: number;
    minScreenSize: number;
}

export interface BulletTrailWakeConfig {
    enabled: boolean;
    /** Metres of the cone behind the round. */
    length: number;
    /** Cone radius at the round and at its far end, metres. */
    radius: Range;
    /** Swirl lines around the cone. */
    streaks: number;
    /** Turns the swirl makes along the cone. */
    twist: number;
    /** Edge sharpness: higher keeps only the silhouette of the cone. */
    sharpness: number;
    intensity: number;
    color: string;
}

export interface BulletTrailDemoConfig {
    /** Metres of the straight fly-by (`burst()`), along the effect's local X. */
    distance: number;
    /** Metres per world second. */
    speed: number;
    /** World seconds per screen second: the slow motion of the demo. */
    timeScale: number;
    /** Screen seconds after a fly-by before the hover comes back. */
    pause: number;
    /** Shows the round on demo flights. */
    round: boolean;
}

export interface BulletTrailConfig {
    enabled: boolean;
    trail: BulletTrailRibbonConfig;
    sparks: BulletTrailSparksConfig;
    wake: BulletTrailWakeConfig;
    demo: BulletTrailDemoConfig;
}

/** Hard ceilings the effect re-applies, since editors write the config without the validator. */
export const MAX_SEGMENTS = 160;
export const MAX_SPARKS = 512;

export function normalizeBulletTrailConfig(raw: unknown): { config: BulletTrailConfig; issues: ConfigIssues } {
    const issues = new ConfigIssues();
    const root = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (!raw || typeof raw !== "object") issues.warn("config", "not an object, using defaults throughout");

    const t = section(root, "trail");
    const s = section(root, "sparks");
    const w = section(root, "wake");
    const d = section(root, "demo");

    return {
        config: {
            enabled: bool(root, "enabled", true, "bullettrail", issues),
            trail: {
                length: num(t, "length", 40, "trail", issues, 0.1, 1000),
                gap: num(t, "gap", 0.03, "trail", issues, 0, 10),
                width: num(t, "width", 0.012, "trail", issues, 0.0005, 2),
                coreWidth: num(t, "coreWidth", 0.3, "trail", issues, 0.01, 1),
                taper: num(t, "taper", 1.4, "trail", issues, 0, 20),
                coreColor: colorHex(t, "coreColor", "#fff1d8", "trail", issues),
                glowColor: colorHex(t, "glowColor", "#ff8a3d", "trail", issues),
                intensity: num(t, "intensity", 1.1, "trail", issues, 0, 20),
                glow: num(t, "glow", 0.7, "trail", issues, 0, 10),
                fade: num(t, "fade", 1.6, "trail", issues, 0.1, 10),
                headSoft: num(t, "headSoft", 0.06, "trail", issues, 0, 10),
                breakup: num(t, "breakup", 0.35, "trail", issues, 0, 1),
                breakupScale: num(t, "breakupScale", 0.8, "trail", issues, 0, 50),
                shimmer: num(t, "shimmer", 1.5, "trail", issues, 0, 50),
                wobble: num(t, "wobble", 0.03, "trail", issues, 0, 5),
                nearFade: num(t, "nearFade", 0.8, "trail", issues, 0.001, 50),
                minScreenSize: num(t, "minScreenSize", 0.0016, "trail", issues, 0, 0.05),
                segments: int(t, "segments", 72, "trail", issues, 4, MAX_SEGMENTS),
            },
            sparks: {
                enabled: bool(s, "enabled", true, "sparks", issues),
                density: num(s, "density", 3, "sparks", issues, 0, 100),
                max: int(s, "max", 160, "sparks", issues, 0, MAX_SPARKS),
                size: range(s, "size", [0.003, 0.009], "sparks", issues, 0.0001, 1),
                life: range(s, "life", [0.02, 0.07], "sparks", issues, 0.001, 10),
                speed: range(s, "speed", [0.5, 3], "sparks", issues, 0, 100),
                spread: num(s, "spread", 0.008, "sparks", issues, 0, 5),
                gravity: num(s, "gravity", 3, "sparks", issues, -50, 50),
                color: colorHex(s, "color", "#ffa45a", "sparks", issues),
                intensity: num(s, "intensity", 1.6, "sparks", issues, 0, 20),
                minScreenSize: num(s, "minScreenSize", 0.0018, "sparks", issues, 0, 0.05),
            },
            wake: {
                enabled: bool(w, "enabled", true, "wake", issues),
                length: num(w, "length", 0.45, "wake", issues, 0.01, 20),
                radius: range(w, "radius", [0.006, 0.05], "wake", issues, 0, 5),
                streaks: int(w, "streaks", 7, "wake", issues, 1, 64),
                twist: num(w, "twist", 0.6, "wake", issues, -10, 10),
                sharpness: num(w, "sharpness", 5, "wake", issues, 0.2, 16),
                intensity: num(w, "intensity", 0.22, "wake", issues, 0, 10),
                color: colorHex(w, "color", "#ffffff", "wake", issues),
            },
            demo: {
                distance: num(d, "distance", 12, "demo", issues, 0.5, 1000),
                speed: num(d, "speed", 600, "demo", issues, 0.1, 5000),
                timeScale: num(d, "timeScale", 0.02, "demo", issues, 0.0001, 1),
                pause: num(d, "pause", 0.4, "demo", issues, 0, 30),
                round: bool(d, "round", true, "demo", issues),
            },
        },
        issues,
    };
}
