/**
 * Ready looks for the bullet trail. A preset is a partial config read through the normalizer, so
 * whatever it leaves out falls back to the defaults (the copper look) rather than to whatever the
 * previous preset left behind. The demo flight is not part of a look and is never touched.
 */

import { normalizeBulletTrailConfig, type BulletTrailConfig } from "./config";

interface BulletTrailPreset {
    label: string;
    config: Record<string, unknown>;
}

const PRESETS = {
    copper: {
        label: "Copper streak (reference)",
        config: {},
    },
    tracer: {
        label: "Red tracer",
        config: {
            trail: {
                length: 60, width: 0.02, coreWidth: 0.35, taper: 1.2, coreColor: "#ffe2b0", glowColor: "#ff3a12",
                intensity: 2.2, glow: 0.9, fade: 1.2, breakup: 0.1, wobble: 0.01,
            },
            sparks: { density: 5, color: "#ff6a2a", intensity: 2 },
            wake: { intensity: 0.12 },
        },
    },
    vapor: {
        label: "Air vapor",
        config: {
            trail: {
                length: 25, width: 0.035, coreWidth: 0.1, taper: 3.5, coreColor: "#ffffff", glowColor: "#a9c4e6",
                intensity: 0.5, glow: 0.9, fade: 2.2, breakup: 0.6, breakupScale: 1.6, shimmer: 0.8, wobble: 0.08,
            },
            sparks: { enabled: false },
            wake: { length: 0.8, radius: [0.008, 0.09], streaks: 9, twist: 1.2, sharpness: 3.5, intensity: 0.45, color: "#e8f2ff" },
        },
    },
    gold: {
        label: "Golden sparks",
        config: {
            trail: { width: 0.015, coreColor: "#fffbe6", glowColor: "#ffc23a", intensity: 1.8, glow: 0.7, breakup: 0.25 },
            sparks: {
                density: 10, max: 320, size: [0.004, 0.012], life: [0.04, 0.15], speed: [1, 6],
                color: "#ffd36b", intensity: 2.2,
            },
            wake: { intensity: 0.15, color: "#fff2cc" },
        },
    },
    energy: {
        label: "Blue energy",
        config: {
            trail: {
                width: 0.02, coreWidth: 0.22, coreColor: "#eafcff", glowColor: "#2f8cff", intensity: 2, glow: 1.1,
                breakup: 0.5, breakupScale: 2.5, shimmer: 6, wobble: 0.015,
            },
            sparks: { density: 6, color: "#7fd4ff", intensity: 2 },
            wake: { intensity: 0.35, color: "#9fe0ff", twist: 2, streaks: 5 },
        },
    },
    subtle: {
        label: "Barely there",
        config: {
            trail: { length: 18, width: 0.007, coreColor: "#fff6ea", glowColor: "#c9a27a", intensity: 0.6, glow: 0.35, fade: 2.5 },
            sparks: { density: 0.8, intensity: 1 },
            wake: { intensity: 0.1 },
        },
    },
} satisfies Record<string, BulletTrailPreset>;

export type BulletTrailPresetId = keyof typeof PRESETS;

export const BULLET_TRAIL_PRESET_IDS = Object.keys(PRESETS) as BulletTrailPresetId[];

export function bulletTrailPresetLabel(id: BulletTrailPresetId): string {
    return PRESETS[id].label;
}

/** Overwrites the look in place, so panels bound to `config` stay bound. */
export function applyBulletTrailPreset(config: BulletTrailConfig, id: BulletTrailPresetId): void {
    const next = normalizeBulletTrailConfig(PRESETS[id].config).config;
    Object.assign(config.trail, next.trail);
    Object.assign(config.sparks, next.sparks);
    Object.assign(config.wake, next.wake);
}
