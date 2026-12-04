/**
 * Typed, validated view of `screensmash-vfx.json`.
 *
 * Sizes on the screen are canvas pixels of the damage canvas (512 × 256 by default), so a value
 * means the same on any screen mesh. `damageScale` multiplies every one of them — the one knob for
 * "bigger damage". Sizes off the screen (sparks, debris, flashes) are world metres.
 *
 * Shape knobs (`hole`, `cracks`, `pixels`, `lines`, `wires`) are applied to holes already made, as
 * well as new ones: a hole keeps only its seed and spot, and its geometry is rebuilt from the config
 * on `applyConfig`.
 */

import { bool, colorHex, ConfigIssues, int, num, range, section } from "../../core/config";
import type { Range } from "../../core/random";

export interface ScreenSmashConfig {
    enabled: boolean;
    /** Multiplies every on-screen size: hole, ink, cracks, pixels, lines, wires, widths, tearing. */
    damageScale: number;

    /** Where a hit may land, in the screen's texture coords, and how hard aim avoids old holes. */
    aim: { u: Range; v: Range; candidates: number };

    /** Radius in px; jag is how far the rim points wander in and out of that radius. */
    hole: { radius: Range; jag: number; heatSeconds: number; heatColor: string; ember: number };

    /** Dead LCD ink round the hole: blob count, size in hole radii, darkness. */
    ink: { blobs: number; size: Range; opacity: number };

    /** Count, length in hole radii, line width px, glint width px and opacity, chance of the ring crack. */
    cracks: { count: Range; length: Range; width: number; glintWidth: number; glintOpacity: number; ringChance: number };

    /** Stuck pixels round each hole: count, size px, opacity, how far out (hole radii). */
    pixels: { count: number; size: Range; opacity: number; spread: number };

    /** Dead/stuck lines through the panel: count, width px, share full-length, share black, blink 0..1. */
    lines: { count: Range; width: Range; fullChance: number; blackChance: number; flicker: number };

    /** Torn wires hanging into the hole. */
    wires: { count: number; width: number };

    /** The picture tearing sideways near a hole: seconds between, seconds long, shift px. */
    tearing: { every: Range; seconds: Range; shift: number };

    /** The whole screen losing signal at the moment of the hit. */
    shock: { seconds: number; noise: number; shift: number };

    /** Spark showers from the torn wiring, for as long as the hole exists. */
    sparks: {
        every: Range;
        count: Range;
        bigChance: number;
        bigCount: number;
        size: Range;
        speed: Range;
        side: number;
        life: Range;
        gravity: number;
        flashSize: number;
        hotColor: string;
        coolColor: string;
        arcColor: string;
    };

    /** The moment the ball goes through. */
    impact: {
        sparks: number;
        sparkSpeed: Range;
        sparkSize: Range;
        sparkLife: Range;
        flashSize: number;
        flashColor: string;
        debris: number;
        debrisSpeed: Range;
        debrisSize: Range;
        debrisLife: Range;
        debrisColor: string;
    };

    /** The stand-in screen shown when the effect is not attached to a real one (lab, editor tile). */
    preview: { width: number; height: number };
}

export function normalizeScreenSmashConfig(raw: unknown): { config: ScreenSmashConfig; issues: ConfigIssues } {
    const issues = new ConfigIssues();
    const root = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const p = "screensmash";

    const aim = section(root, "aim");
    const hole = section(root, "hole");
    const ink = section(root, "ink");
    const cracks = section(root, "cracks");
    const pixels = section(root, "pixels");
    const lines = section(root, "lines");
    const wires = section(root, "wires");
    const tearing = section(root, "tearing");
    const shock = section(root, "shock");
    const sparks = section(root, "sparks");
    const impact = section(root, "impact");
    const preview = section(root, "preview");

    const config: ScreenSmashConfig = {
        enabled: bool(root, "enabled", true, p, issues),
        damageScale: num(root, "damageScale", 1, p, issues, 0.1, 5),
        aim: {
            u: range(aim, "u", [0.17, 0.83], `${p}.aim`, issues, 0, 1),
            v: range(aim, "v", [0.22, 0.66], `${p}.aim`, issues, 0, 1),
            candidates: int(aim, "candidates", 24, `${p}.aim`, issues, 1, 200),
        },
        hole: {
            radius: range(hole, "radius", [22, 28], `${p}.hole`, issues, 1, 200),
            jag: num(hole, "jag", 0.3, `${p}.hole`, issues, 0, 1),
            heatSeconds: num(hole, "heatSeconds", 2.2, `${p}.hole`, issues, 0, 30),
            heatColor: colorHex(hole, "heatColor", "#ff7828", `${p}.hole`, issues),
            ember: num(hole, "ember", 0.18, `${p}.hole`, issues, 0, 1),
        },
        ink: {
            blobs: int(ink, "blobs", 7, `${p}.ink`, issues, 0, 30),
            size: range(ink, "size", [1.1, 2.3], `${p}.ink`, issues, 0, 10),
            opacity: num(ink, "opacity", 0.92, `${p}.ink`, issues, 0, 1),
        },
        cracks: {
            count: range(cracks, "count", [8, 12], `${p}.cracks`, issues, 0, 40),
            length: range(cracks, "length", [2.2, 6], `${p}.cracks`, issues, 0, 30),
            width: num(cracks, "width", 2.8, `${p}.cracks`, issues, 0, 20),
            glintWidth: num(cracks, "glintWidth", 1.1, `${p}.cracks`, issues, 0, 20),
            glintOpacity: num(cracks, "glintOpacity", 0.6, `${p}.cracks`, issues, 0, 1),
            ringChance: num(cracks, "ringChance", 0.65, `${p}.cracks`, issues, 0, 1),
        },
        pixels: {
            count: int(pixels, "count", 22, `${p}.pixels`, issues, 0, 400),
            size: range(pixels, "size", [2, 3], `${p}.pixels`, issues, 1, 30),
            opacity: num(pixels, "opacity", 0.85, `${p}.pixels`, issues, 0, 1),
            spread: num(pixels, "spread", 3.2, `${p}.pixels`, issues, 0, 20),
        },
        lines: {
            count: range(lines, "count", [3, 6], `${p}.lines`, issues, 0, 30),
            width: range(lines, "width", [2, 3], `${p}.lines`, issues, 1, 20),
            fullChance: num(lines, "fullChance", 0.45, `${p}.lines`, issues, 0, 1),
            blackChance: num(lines, "blackChance", 0.25, `${p}.lines`, issues, 0, 1),
            flicker: num(lines, "flicker", 1, `${p}.lines`, issues, 0, 1),
        },
        wires: {
            count: int(wires, "count", 3, `${p}.wires`, issues, 1, 12),
            width: num(wires, "width", 2.2, `${p}.wires`, issues, 0, 20),
        },
        tearing: {
            every: range(tearing, "every", [1.2, 4.5], `${p}.tearing`, issues, 0.05, 60),
            seconds: range(tearing, "seconds", [0.08, 0.22], `${p}.tearing`, issues, 0, 5),
            shift: num(tearing, "shift", 18, `${p}.tearing`, issues, 0, 200),
        },
        shock: {
            seconds: num(shock, "seconds", 0.55, `${p}.shock`, issues, 0, 5),
            noise: num(shock, "noise", 0.65, `${p}.shock`, issues, 0, 1),
            shift: num(shock, "shift", 40, `${p}.shock`, issues, 0, 300),
        },
        sparks: {
            every: range(sparks, "every", [0.35, 2.1], `${p}.sparks`, issues, 0.02, 60),
            count: range(sparks, "count", [8, 16], `${p}.sparks`, issues, 0, 200),
            bigChance: num(sparks, "bigChance", 0.25, `${p}.sparks`, issues, 0, 1),
            bigCount: int(sparks, "bigCount", 26, `${p}.sparks`, issues, 0, 300),
            size: range(sparks, "size", [0.45, 0.7], `${p}.sparks`, issues, 0.001, 20),
            speed: range(sparks, "speed", [1.5, 6], `${p}.sparks`, issues, 0, 100),
            side: num(sparks, "side", 4, `${p}.sparks`, issues, 0, 100),
            life: range(sparks, "life", [0.7, 1.5], `${p}.sparks`, issues, 0.02, 10),
            gravity: num(sparks, "gravity", 9.8, `${p}.sparks`, issues, -50, 50),
            flashSize: num(sparks, "flashSize", 4.5, `${p}.sparks`, issues, 0, 100),
            hotColor: colorHex(sparks, "hotColor", "#fff3c4", `${p}.sparks`, issues),
            coolColor: colorHex(sparks, "coolColor", "#ffa53a", `${p}.sparks`, issues),
            arcColor: colorHex(sparks, "arcColor", "#a8dcff", `${p}.sparks`, issues),
        },
        impact: {
            sparks: int(impact, "sparks", 130, `${p}.impact`, issues, 0, 1000),
            sparkSpeed: range(impact, "sparkSpeed", [4, 20], `${p}.impact`, issues, 0, 200),
            sparkSize: range(impact, "sparkSize", [0.55, 0.95], `${p}.impact`, issues, 0.001, 20),
            sparkLife: range(impact, "sparkLife", [0.8, 1.8], `${p}.impact`, issues, 0.02, 10),
            flashSize: num(impact, "flashSize", 10, `${p}.impact`, issues, 0, 200),
            flashColor: colorHex(impact, "flashColor", "#cfe8ff", `${p}.impact`, issues),
            debris: int(impact, "debris", 45, `${p}.impact`, issues, 0, 500),
            debrisSpeed: range(impact, "debrisSpeed", [2, 9], `${p}.impact`, issues, 0, 100),
            debrisSize: range(impact, "debrisSize", [0.4, 0.8], `${p}.impact`, issues, 0.001, 20),
            debrisLife: range(impact, "debrisLife", [1.4, 2.4], `${p}.impact`, issues, 0.05, 10),
            debrisColor: colorHex(impact, "debrisColor", "#1a1d24", `${p}.impact`, issues),
        },
        preview: {
            width: num(preview, "width", 20.66, `${p}.preview`, issues, 0.1, 200),
            height: num(preview, "height", 11.53, `${p}.preview`, issues, 0.1, 200),
        },
    };
    return { config, issues };
}
