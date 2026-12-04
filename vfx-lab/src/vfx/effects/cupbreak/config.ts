/**
 * Typed, validated view of `cupbreak-vfx.json`.
 *
 * The groups are the sniper playable's flat CupBreak event params, sorted into folders; the effect
 * flattens them back under the game's names (`cupBreakParams`) so the break maths read exactly
 * what the game reads. Distances and speeds are in the cup's own units (metres before the cup's
 * scale), so the break grows with the cup. Times are world seconds unless they say screen.
 * The defaults are the game's tuned success cinematic.
 */

import { bool, ConfigIssues, int, num, oneOf, section, vec3 } from "../../core/config";

export const LEAK_SHAPES = ["seam", "jet", "fan", "drip"] as const;
export type LeakShape = (typeof LEAK_SHAPES)[number];

/** A place on the cup coffee leaks from; position in the cup's own frame. */
export interface CupLeak {
    id: string;
    position: [number, number, number];
    /** seam: wells up along the cracks around it; jet: one stream; fan: a cone of threads; drip: a run down the wall. */
    shape: LeakShape;
    /** World seconds after the hit it starts. */
    delay: number;
    /** Thickness and strength scales. */
    size: number;
    force: number;
    /** Seam: how far along the cracks it spreads, cup units. */
    reach: number;
    /** Jet/Fan: degrees off the wall's outward direction, and the cone. */
    dirYaw: number;
    dirPitch: number;
    spread: number;
    /** Fan: threads. */
    count: number;
}

export interface CupBreakTimingConfig {
    /** Break age the cup is already at when the round passes, world seconds. */
    stage: number;
    /** Extra break age per screen second, so the break keeps moving through a freeze. */
    screenRate: number;
    /** World seconds per screen second on the effect's own clock (a host driving `pose` ignores it). */
    timeScale: number;
    /** Screen seconds after a break that `start()` breaks it again. */
    replayAfter: number;
    /** The round's radius, world metres: the coffee in a hole is always thicker. */
    bulletRadius: number;
}

/** One group of fragments: how hard, in what cone, which way off the round, spin, gravity, drag. */
export interface CupBreakShardGroupConfig {
    force: number;
    forceVariation: number;
    /** Cone half-angle, degrees. */
    spread: number;
    /** 0 = all along the cone, 1 = straight out of the wall. */
    radial: number;
    dirYaw: number;
    dirPitch: number;
    spin: number;
    gravity: number;
    drag: number;
}

export interface CupBreakShardsConfig extends CupBreakShardGroupConfig {
    /** World seconds the pieces hold together, cracked, before coming apart. */
    hold: number;
}

export interface CupBreakExitShardsConfig extends CupBreakShardGroupConfig {
    /** Pieces within this many cup units of the exit hole follow this group. */
    reach: number;
    /** Screen seconds after the hit they start. */
    hold: number;
    /** Their seconds per screen second: their own clock, so a freeze does not stop them. */
    timeScale: number;
}

export interface CupBreakCoffeeConfig {
    /** Fill height, share of the inside. */
    level: number;
    /** Radius of the coffee (surface and volume), share of the inside. */
    fillRadius: number;
    dropSize: number;
}

export interface CupBreakSplashConfig {
    /** World seconds the splash takes to develop. */
    time: number;
    /** When each hole starts to spill, world seconds after the hit. */
    entryDelay: number;
    exitDelay: number;
    force: number;
    crown: number;
    crownRadius: number;
    crownDrops: number;
    corona: number;
    jet: number;
    spray: number;
    drips: number;
    holeFlow: number;
}

export interface CupBreakCracksConfig {
    /** Share of the cracks that squirt (above 1: thicker). */
    count: number;
    force: number;
    delay: number;
    /** Coffee welling along the cracks around the holes: reach (cup units) and thickness. */
    seamReach: number;
    seamLeak: number;
}

export interface CupBreakEntryConfig {
    /** Along the wall's outward direction, cup units (negative: into the cup). */
    offset: number;
    plugAlong: number;
    plugSide: number;
    plugUp: number;
    plug: number;
    depth: number;
    corona: number;
    /** Fan opening, degrees. */
    angle: number;
    yaw: number;
    pitch: number;
}

/** The line `burst()` sends a round along when nobody gives one (the lab, an editor tile, a marker). */
export interface CupBreakAimConfig {
    /** Cup units above the cup's bottom. */
    height: number;
    /** Cup units sideways off the axis. */
    side: number;
    /** Degrees around up from the effect's local +X, and up from level. */
    yaw: number;
    pitch: number;
}

export interface CupBreakPreviewConfig {
    /** Scale of the stand-in cup (the game's cup stands at 1.828). */
    scale: number;
}

export interface CupBreakConfig {
    enabled: boolean;
    timing: CupBreakTimingConfig;
    shards: CupBreakShardsConfig;
    exitShards: CupBreakExitShardsConfig;
    coffee: CupBreakCoffeeConfig;
    splash: CupBreakSplashConfig;
    cracks: CupBreakCracksConfig;
    entry: CupBreakEntryConfig;
    leaks: CupLeak[];
    aim: CupBreakAimConfig;
    preview: CupBreakPreviewConfig;
}

type Raw = Record<string, unknown> | undefined;

function shardGroup(
    raw: Raw, path: string, issues: ConfigIssues,
    def: CupBreakShardGroupConfig,
): CupBreakShardGroupConfig {
    return {
        force: num(raw, "force", def.force, path, issues, 0, 100),
        forceVariation: num(raw, "forceVariation", def.forceVariation, path, issues, 0, 1),
        spread: num(raw, "spread", def.spread, path, issues, 0, 180),
        radial: num(raw, "radial", def.radial, path, issues, 0, 1),
        dirYaw: num(raw, "dirYaw", def.dirYaw, path, issues, -180, 180),
        dirPitch: num(raw, "dirPitch", def.dirPitch, path, issues, -90, 90),
        spin: num(raw, "spin", def.spin, path, issues, 0, 200),
        gravity: num(raw, "gravity", def.gravity, path, issues, -50, 100),
        drag: num(raw, "drag", def.drag, path, issues, 0, 50),
    };
}

function leak(raw: unknown, index: number, issues: ConfigIssues): CupLeak {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const path = `leaks[${index}]`;
    return {
        id: typeof r.id === "string" ? r.id : `leak${index + 1}`,
        position: vec3(r, "position", [0.04, 0.04, 0], path, issues),
        shape: oneOf(r, "shape", LEAK_SHAPES, "seam", path, issues),
        delay: num(r, "delay", 0.03, path, issues, 0, 10),
        size: num(r, "size", 1, path, issues, 0, 20),
        force: num(r, "force", 1, path, issues, 0, 50),
        reach: num(r, "reach", 0.025, path, issues, 0, 1),
        dirYaw: num(r, "dirYaw", 0, path, issues, -180, 180),
        dirPitch: num(r, "dirPitch", 0, path, issues, -90, 90),
        spread: num(r, "spread", 30, path, issues, 0, 90),
        count: int(r, "count", 6, path, issues, 1, 12),
    };
}

/** The leak the lab adds: the game editor's defaults. */
export function defaultLeak(id: string, position: [number, number, number]): CupLeak {
    return { id, position, shape: "seam", delay: 0.03, size: 1, force: 1, reach: 0.025, dirYaw: 0, dirPitch: 0, spread: 30, count: 6 };
}

/** Hand-placed leaks the splash draws at most (CoffeeSplash MAX_LEAKS). */
export const MAX_LEAKS = 16;

export function normalizeCupBreakConfig(raw: unknown): { config: CupBreakConfig; issues: ConfigIssues } {
    const issues = new ConfigIssues();
    const root = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (!raw || typeof raw !== "object") issues.warn("config", "not an object, using defaults throughout");

    const t = section(root, "timing");
    const s = section(root, "shards");
    const x = section(root, "exitShards");
    const c = section(root, "coffee");
    const sp = section(root, "splash");
    const k = section(root, "cracks");
    const e = section(root, "entry");
    const a = section(root, "aim");
    const p = section(root, "preview");

    let leaks: CupLeak[] = [];
    if (root.leaks !== undefined) {
        if (Array.isArray(root.leaks)) leaks = root.leaks.slice(0, MAX_LEAKS).map((l, i) => leak(l, i, issues));
        else issues.warn("leaks", "expected an array, ignored");
    }

    return {
        config: {
            enabled: bool(root, "enabled", true, "cupbreak", issues),
            timing: {
                stage: num(t, "stage", 0, "timing", issues, 0, 2),
                screenRate: num(t, "screenRate", 0.01, "timing", issues, 0, 5),
                timeScale: num(t, "timeScale", 0.01, "timing", issues, 0, 1),
                replayAfter: num(t, "replayAfter", 4, "timing", issues, 0.1, 60),
                bulletRadius: num(t, "bulletRadius", 0.0143, "timing", issues, 0, 0.5),
            },
            shards: {
                hold: num(s, "hold", 0, "shards", issues, 0, 2),
                ...shardGroup(s, "shards", issues, {
                    force: 2.75, forceVariation: 1, spread: 111, radial: 0.7, dirYaw: -65, dirPitch: 59, spin: 8.9, gravity: 5.9, drag: 0,
                }),
            },
            exitShards: {
                reach: num(x, "reach", 0.027, "exitShards", issues, 0, 1),
                hold: num(x, "hold", 1.31, "exitShards", issues, 0, 30),
                timeScale: num(x, "timeScale", 0.01, "exitShards", issues, 0, 2),
                ...shardGroup(x, "exitShards", issues, {
                    force: 10, forceVariation: 1, spread: 0, radial: 1, dirYaw: 180, dirPitch: 90, spin: 60, gravity: 12, drag: 0,
                }),
            },
            coffee: {
                level: num(c, "level", 0.89, "coffee", issues, 0, 1),
                fillRadius: num(c, "fillRadius", 1.131, "coffee", issues, 0.05, 2),
                dropSize: num(c, "dropSize", 0.34, "coffee", issues, 0, 10),
            },
            splash: {
                time: num(sp, "time", 0.02, "splash", issues, 0.001, 2),
                entryDelay: num(sp, "entryDelay", 0, "splash", issues, 0, 2),
                exitDelay: num(sp, "exitDelay", 0.015, "splash", issues, 0, 2),
                force: num(sp, "force", 0.65, "splash", issues, 0, 20),
                crown: num(sp, "crown", 1.9, "splash", issues, 0, 20),
                crownRadius: num(sp, "crownRadius", 0.96, "splash", issues, 0.05, 2),
                crownDrops: num(sp, "crownDrops", 0.86, "splash", issues, 0, 3),
                corona: num(sp, "corona", 1.47, "splash", issues, 0, 20),
                jet: num(sp, "jet", 3, "splash", issues, 0, 20),
                spray: num(sp, "spray", 3, "splash", issues, 0, 20),
                drips: num(sp, "drips", 0, "splash", issues, 0, 20),
                holeFlow: num(sp, "holeFlow", 0, "splash", issues, 0, 20),
            },
            cracks: {
                count: num(k, "count", 3, "cracks", issues, 0, 10),
                force: num(k, "force", 3, "cracks", issues, 0, 20),
                delay: num(k, "delay", 0, "cracks", issues, 0, 2),
                seamReach: num(k, "seamReach", 0.1, "cracks", issues, 0, 1),
                seamLeak: num(k, "seamLeak", 0, "cracks", issues, 0, 20),
            },
            entry: {
                offset: num(e, "offset", 0.0004, "entry", issues, -0.05, 0.05),
                plugAlong: num(e, "plugAlong", -0.0173, "entry", issues, -0.1, 0.1),
                plugSide: num(e, "plugSide", 0, "entry", issues, -0.1, 0.1),
                plugUp: num(e, "plugUp", 0, "entry", issues, -0.1, 0.1),
                plug: num(e, "plug", 0.1, "entry", issues, 0, 20),
                depth: num(e, "depth", 0, "entry", issues, 0, 0.2),
                corona: num(e, "corona", 0.84, "entry", issues, 0, 20),
                angle: num(e, "angle", 56, "entry", issues, 0, 85),
                yaw: num(e, "yaw", -1, "entry", issues, -180, 180),
                pitch: num(e, "pitch", 11, "entry", issues, -90, 90),
            },
            leaks,
            aim: {
                height: num(a, "height", 0.045, "aim", issues, 0, 1),
                side: num(a, "side", 0, "aim", issues, -1, 1),
                yaw: num(a, "yaw", 0, "aim", issues, -180, 180),
                pitch: num(a, "pitch", 0, "aim", issues, -89, 89),
            },
            preview: {
                scale: num(p, "scale", 1.828, "preview", issues, 0.01, 100),
            },
        },
        issues,
    };
}
