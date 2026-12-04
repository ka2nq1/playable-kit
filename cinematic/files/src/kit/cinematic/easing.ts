import { Bezier, Ease } from "./types";

export const BEZIER_LINEAR: Bezier = [0, 0, 1, 1];
export const BEZIER_IN: Bezier = [0.42, 0, 1, 1];
export const BEZIER_OUT: Bezier = [0, 0, 0.58, 1];
export const BEZIER_IN_OUT: Bezier = [0.42, 0, 0.58, 1];
export const BEZIER_DEFAULT: Bezier = [0.33, 0, 0.67, 1];

/** y of a CSS-style cubic bezier at x (0..1): Newton first, bisection when the slope is flat. */
export function sampleBezier(x: number, bezier: Bezier): number {
    const [x1, y1, x2, y2] = bezier;
    if (x <= 0) return 0;
    if (x >= 1) return 1;

    const epsilon = 1e-5;
    let t = x;
    for (let i = 0; i < 8; i++) {
        const error = bezierCalc(t, x1, x2) - x;
        const slope = bezierSlope(t, x1, x2);
        if (Math.abs(error) < epsilon) return bezierCalc(t, y1, y2);
        if (Math.abs(slope) < epsilon) break;
        t -= error / slope;
    }

    let low = 0;
    let high = 1;
    t = x;
    for (let i = 0; i < 12; i++) {
        const estimate = bezierCalc(t, x1, x2);
        if (Math.abs(estimate - x) < epsilon) break;
        if (estimate > x) high = t;
        else low = t;
        t = (low + high) * 0.5;
    }
    return bezierCalc(t, y1, y2);
}

function bezierCalc(t: number, p1: number, p2: number): number {
    const inverse = 1 - t;
    return 3 * inverse * inverse * t * p1 + 3 * inverse * t * t * p2 + t * t * t;
}

function bezierSlope(t: number, p1: number, p2: number): number {
    const inverse = 1 - t;
    return 3 * inverse * inverse * p1 + 6 * inverse * t * (p2 - p1) + 3 * t * t * (1 - p2);
}

export function applyEase(progress: number, ease: Ease): number {
    const x = progress <= 0 ? 0 : progress >= 1 ? 1 : progress;
    switch (ease) {
        case Ease.In: return sampleBezier(x, BEZIER_IN);
        case Ease.Out: return sampleBezier(x, BEZIER_OUT);
        case Ease.InOut: return sampleBezier(x, BEZIER_IN_OUT);
        case Ease.Step: return x >= 1 ? 1 : 0;
        default: return x;
    }
}

/**
 * Index of the last key at or before `t` in a list sorted by `t`, or -1. Keys are a handful per
 * track, so a linear scan beats any index structure.
 */
export function keyIndexAt<T extends { t: number }>(keys: readonly T[], t: number): number {
    let index = -1;
    for (let i = 0; i < keys.length; i++) {
        if (keys[i].t <= t) index = i;
        else break;
    }
    return index;
}

/** Deterministic 0..1 hash, so bursts look the same on every replay and every scrub. */
export function hash01(seed: number): number {
    const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
}
