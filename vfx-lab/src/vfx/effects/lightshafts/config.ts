/**
 * Typed, validated view of `lightshafts-vfx.json`.
 *
 * The effect is laid out around an opening — the mouth of an alley, a gap between buildings —
 * standing on the effect's origin in the local XY plane, with the light travelling towards local
 * +Z and downward. Everything in `light` and `opening` is geometry; the rest is look.
 */

import { bool, colorHex, ConfigIssues, int, num, range, section } from "../../core/config";

export interface LightShaftsConfig {
    enabled: boolean;
    light: {
        /** Sun height above the horizon, degrees. Low sun = long pool, shallow shafts. */
        elevation: number;
        /** Sun azimuth relative to the opening's normal (+Z), degrees. Slants the pool sideways. */
        skew: number;
        color: string;
    };
    opening: {
        /** Width of the gap the light passes through, metres, centred on the origin along X. */
        width: number;
        /** Lowest and highest point of the gap the shafts pass through, metres above the origin. */
        height: [number, number];
        /** How far upstream of the opening a shaft already shows, metres along the light. */
        backLength: number;
    };
    shafts: {
        enabled: boolean;
        count: number;
        /** World width of one shaft, metres; each shaft draws its own value from the range. */
        width: [number, number];
        intensity: number;
        /** Exponent of the cross profile: 1 is a soft tent, higher is a thinner hot core. */
        softness: number;
        /** Fractions of the shaft's length over which it fades in at the source and out at the ground. */
        sourceFade: number;
        endFade: number;
        /** Fraction of the path from the source to the ground a shaft covers. */
        reach: number;
        /** Moving dust density along the shaft: amount, scale (bands per metre) and speed. */
        dustAmount: number;
        dustScale: number;
        dustSpeed: number;
        /** Slow brightness breathing per shaft. */
        flicker: number;
        flickerSpeed: number;
        /** Camera distance range, metres, over which a shaft fades in — keeps fly-throughs clean. */
        nearFade: [number, number];
        /** How much a shaft fades when looked at along its axis, where a ribbon would collapse. */
        viewFade: number;
        /** Floor on a shaft's on-screen width, fraction of viewport height (thin ones stop shimmering). */
        minScreenWidth: number;
        seed: number;
    };
    pool: {
        enabled: boolean;
        /** Brightening of what is already on the ground: 1 doubles the lit asphalt, shadows stay dark. */
        intensity: number;
        color: string;
        /** Edge feather, fraction of the pool's size. */
        edgeSoftness: number;
        /** Light/dark streaks across the pool along the light. */
        stripes: number;
        stripeScale: number;
        /** Height above the origin, metres, against z-fighting with the ground. */
        lift: number;
    };
    renderOrder: number;
}

export const MAX_SHAFTS = 128;

export function normalizeLightShaftsConfig(raw: unknown): { config: LightShaftsConfig; issues: ConfigIssues } {
    const issues = new ConfigIssues();
    const root = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (!raw || typeof raw !== "object") issues.warn("config", "not an object, using defaults throughout");

    const light = section(root, "light");
    const opening = section(root, "opening");
    const shafts = section(root, "shafts");
    const pool = section(root, "pool");

    return {
        config: {
            enabled: bool(root, "enabled", true, "lightshafts", issues),
            light: {
                elevation: num(light, "elevation", 32, "light", issues, 3, 89),
                skew: num(light, "skew", 20, "light", issues, -85, 85),
                color: colorHex(light, "color", "#ffc47e", "light", issues),
            },
            opening: {
                width: num(opening, "width", 4, "opening", issues, 0.05, 200),
                height: range(opening, "height", [0.5, 7], "opening", issues, 0, 200),
                backLength: num(opening, "backLength", 5, "opening", issues, 0, 200),
            },
            shafts: {
                enabled: bool(shafts, "enabled", true, "shafts", issues),
                count: int(shafts, "count", 12, "shafts", issues, 0, MAX_SHAFTS),
                width: range(shafts, "width", [0.15, 0.8], "shafts", issues, 0.001, 50),
                intensity: num(shafts, "intensity", 0.35, "shafts", issues, 0, 10),
                softness: num(shafts, "softness", 1.6, "shafts", issues, 0.2, 12),
                sourceFade: num(shafts, "sourceFade", 0.25, "shafts", issues, 0, 1),
                endFade: num(shafts, "endFade", 0.35, "shafts", issues, 0, 1),
                reach: num(shafts, "reach", 1, "shafts", issues, 0.05, 1.5),
                dustAmount: num(shafts, "dustAmount", 0.45, "shafts", issues, 0, 1),
                dustScale: num(shafts, "dustScale", 0.6, "shafts", issues, 0, 20),
                dustSpeed: num(shafts, "dustSpeed", 0.35, "shafts", issues, 0, 20),
                flicker: num(shafts, "flicker", 0.25, "shafts", issues, 0, 1),
                flickerSpeed: num(shafts, "flickerSpeed", 0.5, "shafts", issues, 0, 20),
                nearFade: range(shafts, "nearFade", [1, 5], "shafts", issues, 0, 1000),
                viewFade: num(shafts, "viewFade", 0.7, "shafts", issues, 0, 1),
                minScreenWidth: num(shafts, "minScreenWidth", 0.002, "shafts", issues, 0, 0.1),
                seed: int(shafts, "seed", 1, "shafts", issues, 0, 1e6),
            },
            pool: {
                enabled: bool(pool, "enabled", true, "pool", issues),
                intensity: num(pool, "intensity", 0.45, "pool", issues, 0, 1),
                color: colorHex(pool, "color", "#ffd59a", "pool", issues),
                edgeSoftness: num(pool, "edgeSoftness", 0.2, "pool", issues, 0.001, 0.5),
                stripes: num(pool, "stripes", 0.35, "pool", issues, 0, 1),
                stripeScale: num(pool, "stripeScale", 1, "pool", issues, 0, 20),
                lift: num(pool, "lift", 0.02, "pool", issues, 0, 5),
            },
            renderOrder: int(root, "renderOrder", 40, "lightshafts", issues, -1000, 1000),
        },
        issues,
    };
}
