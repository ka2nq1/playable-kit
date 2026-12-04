/**
 * Typed, validated view of `candle-vfx.json`.
 *
 * The flame and blow-out numbers are the sniper playable's own (`CandleFlame.ts` /
 * `CandleSmoke.ts`): the code defaults here are that game's code defaults, the JSON carries the
 * values its success cinematic ships with. Lengths are metres, times are on the smoke clock
 * (world seconds plus `smokeScreenRate` × screen seconds since the bullet passed).
 */

import { bool, colorHex, ConfigIssues, int, num, range, section } from "../../core/config";
import type { Range } from "../../core/random";

/** The stand-in candle built when no real one is attached. */
export interface CandleBodyConfig {
    height: number;
    radius: number;
    wickHeight: number;
    wickRadius: number;
    color: string;
    wickColor: string;
}

export interface CandleFlameConfig {
    /** Quad size; the teardrop fills ~40% of the width so the flicker can lean it. */
    width: number;
    height: number;
    /** The flame base sits this far below the wick tip, so the wick stands inside it. */
    sink: number;
    haloSize: number;
    haloLift: number;
}

export interface CandleBlowoutConfig {
    /** Direction of the bullet's flight past the wick, degrees around the effect's local Y (90 = +X). */
    yaw: number;
    /** Lean of the candle's top away from the bullet, degrees. */
    candleBendAngle: number;
    /** 0 = the candle tilts straight from its base, 1 = it bends in an even arc. */
    candleBendArc: number;
    /** Time the candle takes to straighten back after the bend; 0 = it stays bent. */
    candleReturnTime: number;
    /** Lean of the flame's tip on top of the candle's, degrees. */
    bendAngle: number;
    /** 0 = the flame tilts straight from the wick, 1 = it bends in an even arc. */
    bendArc: number;
    bendTime: number;
    /** Extra length the wake pulls the flame out to at full bend. */
    bendStretch: number;
    fadeStart: number;
    fadeTime: number;
    /** Smoke seconds per screen second on top of the world clock: in bullet time the smoke still tears off. */
    smokeScreenRate: number;
}

/** The jet is the puff the wake drags off the wick; the wisp is the ribbon the wick keeps smoking. */
export interface CandleSmokeConfig {
    /** Multiplies the particle count; 0 = no smoke. */
    intensity: number;
    count: number;
    jetShare: number;
    jetEmit: number;
    jetSpeed: Range;
    /** The wake still pulls the first part of the wisp, fading this fast. */
    wakeFade: number;
    drag: number;
    wispDuration: number;
    rise: number;
    buoyancy: number;
    curl: number;
    curlGrowth: number;
    spread: number;
    size: Range;
    growth: number;
    life: Range;
    opacity: number;
}

/** What the effect does on its own (`start()`): burn, get shot out, relight. */
export interface CandleDemoConfig {
    /** Screen seconds the flame burns before the shot. */
    wait: number;
    /** World seconds per screen second after the shot: the cinematic's slow motion. */
    bulletTime: number;
    /** Screen seconds after the shot before it relights. */
    replay: number;
}

export interface CandleConfig {
    enabled: boolean;
    candle: CandleBodyConfig;
    flame: CandleFlameConfig;
    blowout: CandleBlowoutConfig;
    smoke: CandleSmokeConfig;
    demo: CandleDemoConfig;
}

export const MAX_SMOKE = 1024;

export function normalizeCandleConfig(raw: unknown): { config: CandleConfig; issues: ConfigIssues } {
    const issues = new ConfigIssues();
    const root = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (!raw || typeof raw !== "object") issues.warn("config", "not an object, using defaults throughout");

    const c = section(root, "candle");
    const f = section(root, "flame");
    const b = section(root, "blowout");
    const s = section(root, "smoke");
    const d = section(root, "demo");

    return {
        config: {
            enabled: bool(root, "enabled", true, "candle", issues),
            candle: {
                height: num(c, "height", 0.055, "candle", issues, 0.001, 2),
                radius: num(c, "radius", 0.004, "candle", issues, 0.0005, 0.5),
                wickHeight: num(c, "wickHeight", 0.006, "candle", issues, 0.0005, 0.2),
                wickRadius: num(c, "wickRadius", 0.0006, "candle", issues, 0.0001, 0.05),
                color: colorHex(c, "color", "#f2e6d0", "candle", issues),
                wickColor: colorHex(c, "wickColor", "#1a1410", "candle", issues),
            },
            flame: {
                width: num(f, "width", 0.024, "flame", issues, 0.001, 1),
                height: num(f, "height", 0.03, "flame", issues, 0.001, 1),
                sink: num(f, "sink", 0.007, "flame", issues, 0, 0.5),
                haloSize: num(f, "haloSize", 0.09, "flame", issues, 0, 2),
                haloLift: num(f, "haloLift", 0.012, "flame", issues, -0.5, 0.5),
            },
            blowout: {
                yaw: num(b, "yaw", 90, "blowout", issues, -360, 360),
                candleBendAngle: num(b, "candleBendAngle", 35, "blowout", issues, 0, 180),
                candleBendArc: num(b, "candleBendArc", 1, "blowout", issues, 0, 1),
                candleReturnTime: num(b, "candleReturnTime", 0, "blowout", issues, 0, 30),
                bendAngle: num(b, "bendAngle", 45, "blowout", issues, 0, 180),
                bendArc: num(b, "bendArc", 0.8, "blowout", issues, 0, 1),
                bendTime: num(b, "bendTime", 0.04, "blowout", issues, 0, 10),
                bendStretch: num(b, "bendStretch", 0.35, "blowout", issues, 0, 10),
                fadeStart: num(b, "fadeStart", 0.04, "blowout", issues, 0, 10),
                fadeTime: num(b, "fadeTime", 0.06, "blowout", issues, 0, 10),
                smokeScreenRate: num(b, "smokeScreenRate", 0.45, "blowout", issues, 0, 10),
            },
            smoke: {
                intensity: num(s, "intensity", 1, "smoke", issues, 0, 6),
                count: int(s, "count", 160, "smoke", issues, 8, MAX_SMOKE),
                jetShare: num(s, "jetShare", 0.4, "smoke", issues, 0, 1),
                jetEmit: num(s, "jetEmit", 0.025, "smoke", issues, 0, 10),
                jetSpeed: range(s, "jetSpeed", [1.5, 11], "smoke", issues, 0, 200),
                wakeFade: num(s, "wakeFade", 0.09, "smoke", issues, 0.001, 10),
                drag: num(s, "drag", 6, "smoke", issues, 0.01, 100),
                wispDuration: num(s, "wispDuration", 2, "smoke", issues, 0, 30),
                rise: num(s, "rise", 0.07, "smoke", issues, -5, 5),
                buoyancy: num(s, "buoyancy", 0.5, "smoke", issues, -10, 10),
                curl: num(s, "curl", 0.012, "smoke", issues, 0, 1),
                curlGrowth: num(s, "curlGrowth", 0.05, "smoke", issues, 0, 1),
                spread: num(s, "spread", 0.012, "smoke", issues, 0, 1),
                size: range(s, "size", [0.003, 0.007], "smoke", issues, 0.0001, 1),
                growth: num(s, "growth", 0.022, "smoke", issues, 0, 1),
                life: range(s, "life", [1.2, 2.2], "smoke", issues, 0.01, 30),
                opacity: num(s, "opacity", 0.6, "smoke", issues, 0, 1),
            },
            demo: {
                wait: num(d, "wait", 1.5, "demo", issues, 0, 30),
                bulletTime: num(d, "bulletTime", 0.0012, "demo", issues, 0, 1),
                replay: num(d, "replay", 8, "demo", issues, 0.1, 60),
            },
        },
        issues,
    };
}
