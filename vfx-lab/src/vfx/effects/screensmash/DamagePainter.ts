/**
 * Draws a broken LCD panel onto a 2D canvas: one {@link Hole} per hit, each made of dead ink,
 * stuck lines and pixels, cracks with a glint, a scorched hole, torn wires and, now and then, the
 * picture round it tearing sideways.
 *
 * A hole is stored as its spot and seed only; its shape is built from the seed and the config by
 * {@link buildHole}, so changing a knob re-shapes the holes already on the screen.
 */

import type { ScreenSmashConfig } from "./config";

/** What a hit leaves: where, which random shape, when (effect clock seconds). */
export interface HitRecord {
    u: number;
    v: number;
    seed: number;
    born: number;
}

export interface Hole {
    hit: HitRecord;
    x: number;
    y: number;
    r: number;
    rim: number[];
    ink: { x: number; y: number; r: number }[];
    cracks: number[][];
    pixels: { x: number; y: number; s: number; c: string }[];
    lines: { at: number; from: number; to: number; w: number; c: string; vertical: boolean; ph: number }[];
    wires: { pts: number[]; c: string }[];
    /** 0..1 flash of the last spark shower and the wire end it came from (canvas px). */
    flash: number;
    flashX: number;
    flashY: number;
    tearAt: number;
    tearUntil: number;
}

const STUCK = ["#ff1fd2", "#18ff6a", "#19e4ff", "#ffffff", "#ffe81a", "#ff2a2a", "#3a5bff"];
const WIRE = ["#b5552b", "#d18a3a", "#2e64c8", "#c42b2b"];

export function mulberry(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** The hole's shape on a `w × h` canvas, from its seed and the config. */
export function buildHole(hit: HitRecord, c: ScreenSmashConfig, w: number, h: number, prev?: Hole): Hole {
    const rnd = mulberry(hit.seed);
    const R = (a: number, b: number) => a + rnd() * (b - a);
    const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)];
    const S = c.damageScale;
    const x = hit.u * w;
    const y = (1 - hit.v) * h;
    const r = R(c.hole.radius[0], c.hole.radius[1]) * S;

    const rim: number[] = [];
    const n = 15;
    const jag = c.hole.jag;
    for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + R(-0.12, 0.12);
        const k = i % 2 ? R(1 - jag * 1.5, 1 - jag * 0.5) : R(1 - jag * 0.15, 1 + jag * 0.85);
        rim.push(x + Math.cos(a) * r * k, y + Math.sin(a) * r * k);
    }

    const ink: Hole["ink"] = [];
    for (let i = 0; i < c.ink.blobs; i++) {
        const a = R(0, Math.PI * 2);
        const d = R(0, r * 1.6);
        ink.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.8, r: r * R(c.ink.size[0], c.ink.size[1]) });
    }

    const cracks: number[][] = [];
    const crackCount = Math.round(R(c.cracks.count[0], c.cracks.count[1]));
    for (let i = 0; i < crackCount; i++) {
        const a0 = (i / crackCount) * Math.PI * 2 + R(-0.25, 0.25);
        const len = r * R(c.cracks.length[0], c.cracks.length[1]);
        const main = crackPath(rnd, x + Math.cos(a0) * r * 0.9, y + Math.sin(a0) * r * 0.9, a0, len, S);
        cracks.push(main);
        // A branch off the middle of the longer cracks.
        if (len > r * 3.5) {
            const m = Math.floor(main.length / 4) * 2;
            cracks.push(crackPath(rnd, main[m], main[m + 1], a0 + R(-0.9, 0.9), len * R(0.3, 0.5), S));
        }
    }
    const ringR = r * R(2.1, 2.8);
    for (let i = 0; i < 5; i++) {
        if (rnd() >= c.cracks.ringChance) continue;
        const a = (i / 5) * Math.PI * 2 + R(0, 0.6);
        const pts: number[] = [];
        for (let s = 0; s <= 4; s++) {
            const b = a + s * 0.18;
            const rr = ringR * R(0.94, 1.06);
            pts.push(x + Math.cos(b) * rr, y + Math.sin(b) * rr);
        }
        cracks.push(pts);
    }

    const pixels: Hole["pixels"] = [];
    for (let i = 0; i < c.pixels.count; i++) {
        const a = R(0, Math.PI * 2);
        const d = r * (1 + Math.pow(rnd(), 1.8) * c.pixels.spread);
        pixels.push({
            x: Math.round(x + Math.cos(a) * d),
            y: Math.round(y + Math.sin(a) * d * 0.85),
            s: Math.max(1, Math.round(R(c.pixels.size[0], c.pixels.size[1]) * S)),
            c: pick(STUCK),
        });
    }

    const lines: Hole["lines"] = [];
    const lineCount = Math.round(R(c.lines.count[0], c.lines.count[1]));
    for (let i = 0; i < lineCount; i++) {
        const vertical = rnd() < 0.75;
        const at = vertical ? x + R(-r * 3, r * 3) : y + R(-r * 2, r * 2);
        const full = rnd() < c.lines.fullChance;
        const span = vertical ? h : w;
        const centre = vertical ? y : x;
        lines.push({
            at: Math.round(at),
            from: full ? 0 : Math.max(0, centre - R(r, span * 0.6)),
            to: full ? span : Math.min(span, centre + R(r, span * 0.6)),
            w: Math.max(1, Math.round(R(c.lines.width[0], c.lines.width[1]) * S)),
            c: rnd() < c.lines.blackChance ? "#000000" : pick(STUCK),
            vertical,
            ph: R(0, 10),
        });
    }

    const wires: Hole["wires"] = [];
    for (let i = 0; i < c.wires.count; i++) {
        const a = R(0, Math.PI * 2);
        const pts = [x + Math.cos(a) * r * 1.05, y + Math.sin(a) * r * 1.05];
        const bend = R(-0.6, 0.6);
        for (let s = 1; s <= 3; s++) {
            const b = a + Math.PI + bend * s * 0.5;
            pts.push(pts[pts.length - 2] + Math.cos(b) * r * 0.28, pts[pts.length - 1] + Math.sin(b) * r * 0.28 + s * 0.8 * S);
        }
        wires.push({ pts, c: pick(WIRE) });
    }

    return {
        hit, x, y, r, rim, ink, cracks, pixels, lines, wires,
        flash: prev?.flash ?? 0,
        flashX: prev?.flashX ?? x,
        flashY: prev?.flashY ?? y,
        tearAt: prev?.tearAt ?? hit.born + R(1.5, 4),
        tearUntil: prev?.tearUntil ?? 0,
    };
}

/**
 * One hole onto `ctx`, at effect time `t`. `self` is the canvas being drawn (for tearing, which
 * copies a band of the picture onto itself shifted); `rand` drives the tear timing.
 */
export function drawHole(ctx: CanvasRenderingContext2D, self: HTMLCanvasElement, s: Hole, c: ScreenSmashConfig, t: number, rand: () => number): void {
    const S = c.damageScale;
    const age = t - s.hit.born;
    const w = self.width;

    // Dead LCD ink bleeding out from the hole.
    const io = c.ink.opacity;
    for (const b of s.ink) {
        const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
        g.addColorStop(0, `rgba(0,0,0,${io})`);
        g.addColorStop(0.55, `rgba(2,0,8,${io * 0.76})`);
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.fillRect(b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
    }

    // Dead and stuck lines through the panel.
    for (const l of s.lines) {
        const off = Math.sin(t * 9 + l.ph) <= -0.6;
        ctx.globalAlpha = (l.c === "#000000" ? 0.85 : 0.8) * (off ? 1 - 0.65 * c.lines.flicker : 1);
        ctx.fillStyle = l.c;
        if (l.vertical) ctx.fillRect(l.at, l.from, l.w, l.to - l.from);
        else ctx.fillRect(l.from, l.at, l.to - l.from, l.w);
    }

    // Stuck pixels: steady, as a dead pixel is.
    ctx.globalAlpha = c.pixels.opacity;
    for (const p of s.pixels) {
        ctx.fillStyle = p.c;
        ctx.fillRect(p.x, p.y, p.s, p.s);
    }
    ctx.globalAlpha = 1;

    // Cracks: a dark line with a glint along one edge.
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    if (c.cracks.width > 0) {
        ctx.strokeStyle = "rgba(0,0,0,0.9)";
        ctx.lineWidth = c.cracks.width * S;
        for (const k of s.cracks) strokePath(ctx, k, 0, 0);
    }
    if (c.cracks.glintWidth > 0 && c.cracks.glintOpacity > 0) {
        ctx.strokeStyle = `rgba(225,240,255,${c.cracks.glintOpacity})`;
        ctx.lineWidth = c.cracks.glintWidth * S;
        for (const k of s.cracks) strokePath(ctx, k, 1.6 * S, -1.2 * S);
    }

    // Heat round the hole right after the hit, then a dull ember.
    const heat = c.hole.heatSeconds > 0 ? Math.max(0, 1 - age / c.hole.heatSeconds) : 0;
    const ember = c.hole.ember * (1 + 0.55 * Math.sin(t * 7 + s.hit.seed));
    const hc = hexRgb(c.hole.heatColor);
    ctx.globalCompositeOperation = "lighter";
    const glow = ctx.createRadialGradient(s.x, s.y, s.r * 0.6, s.x, s.y, s.r * (1.6 + heat * 1.6));
    glow.addColorStop(0, `rgba(${hc[0]},${Math.min(255, hc[1] + Math.round(heat * 100))},${hc[2]},${Math.min(1, 0.85 * heat + ember)})`);
    glow.addColorStop(1, `rgba(${hc[0]},${hc[1]},${hc[2]},0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(s.x - s.r * 3.4, s.y - s.r * 3.4, s.r * 6.8, s.r * 6.8);
    ctx.globalCompositeOperation = "source-over";

    // The hole itself, with a scorched rim.
    ctx.beginPath();
    ctx.moveTo(s.rim[0], s.rim[1]);
    for (let i = 2; i < s.rim.length; i += 2) ctx.lineTo(s.rim[i], s.rim[i + 1]);
    ctx.closePath();
    ctx.fillStyle = "#020203";
    ctx.fill();
    ctx.lineWidth = 3 * S;
    ctx.strokeStyle = heat > 0 ? `rgba(255,${Math.round(150 * heat + 60)},60,${0.5 + heat * 0.5})` : "rgba(70,40,28,0.9)";
    ctx.stroke();

    // Torn wires hanging into the hole; their ends glow when they spark.
    if (c.wires.width > 0) {
        ctx.lineWidth = c.wires.width * S;
        for (const wr of s.wires) {
            ctx.strokeStyle = wr.c;
            strokePath(ctx, wr.pts, 0, 0);
            const ex = wr.pts[wr.pts.length - 2];
            const ey = wr.pts[wr.pts.length - 1];
            ctx.fillStyle = `rgba(255,230,160,${0.35 + s.flash * 0.65})`;
            ctx.fillRect(ex - 2 * S, ey - 2 * S, 4 * S, 4 * S);
        }
    }

    // The flash of the last spark shower.
    if (s.flash > 0.02) {
        const ac = hexRgb(c.sparks.arcColor);
        ctx.globalCompositeOperation = "lighter";
        const fr = s.r * (1.2 + s.flash * 1.8);
        const f = ctx.createRadialGradient(s.flashX, s.flashY, 0, s.flashX, s.flashY, fr);
        f.addColorStop(0, `rgba(235,245,255,${s.flash})`);
        f.addColorStop(0.35, `rgba(${ac[0]},${ac[1]},${ac[2]},${s.flash * 0.6})`);
        f.addColorStop(1, `rgba(${ac[0]},${ac[1]},${ac[2]},0)`);
        ctx.fillStyle = f;
        ctx.fillRect(s.flashX - fr, s.flashY - fr, fr * 2, fr * 2);
        ctx.globalCompositeOperation = "source-over";
    }

    // Now and then the picture round the hole tears sideways.
    if (t >= s.tearAt) {
        s.tearUntil = t + lerp(c.tearing.seconds, rand());
        s.tearAt = t + lerp(c.tearing.every, rand());
    }
    if (t < s.tearUntil && c.tearing.shift > 0) {
        for (let i = 0; i < 3; i++) {
            const bh = Math.max(1, Math.round((3 + rand() * 11) * S));
            const by = Math.round(s.y + (rand() * 2 - 1) * s.r * 3);
            const dx = Math.round((rand() * 2 - 1) * c.tearing.shift * S);
            ctx.drawImage(self, 0, by, w, bh, dx, by, w, bh);
        }
    }
}

/** The whole screen losing its signal for a moment; `k` runs 1 → 0 over `shock.seconds`. */
export function drawShock(ctx: CanvasRenderingContext2D, self: HTMLCanvasElement, noise: HTMLCanvasElement, c: ScreenSmashConfig, k: number, rand: () => number): void {
    const w = self.width;
    const h = self.height;
    if (c.shock.shift > 0) {
        for (let i = 0; i < 6; i++) {
            const bh = Math.round(4 + rand() * 26);
            const by = Math.round(rand() * (h - bh));
            ctx.drawImage(self, 0, by, w, bh, Math.round((rand() * 2 - 1) * c.shock.shift * k), by, w, bh);
        }
    }
    if (c.shock.noise > 0) {
        ctx.globalAlpha = c.shock.noise * k;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(noise, Math.floor(rand() * 64), Math.floor(rand() * 32), 64, 32, 0, 0, w, h);
        ctx.imageSmoothingEnabled = true;
        ctx.globalAlpha = 0.5 * k * (rand() < 0.5 ? 1 : 0.3);
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, w, h);
        ctx.globalAlpha = 1;
    }
}

export function makeNoiseCanvas(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 64;
    const g = c.getContext("2d")!;
    const img = g.createImageData(128, 64);
    for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.random() < 0.5 ? Math.random() * 60 : 160 + Math.random() * 95;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
}

function lerp(r: readonly [number, number], t: number): number {
    return r[0] + (r[1] - r[0]) * t;
}

/** A crack: a jittered walk of `len` px from (x, y) heading `a`. */
function crackPath(rnd: () => number, x: number, y: number, a: number, len: number, scale: number): number[] {
    const pts = [x, y];
    const steps = Math.max(3, Math.round(len / (7 * scale)));
    let dir = a;
    for (let i = 0; i < steps; i++) {
        dir += (rnd() - 0.5) * 0.7;
        const step = (len / steps) * (0.7 + rnd() * 0.6);
        x += Math.cos(dir) * step;
        y += Math.sin(dir) * step;
        pts.push(x, y);
    }
    return pts;
}

function strokePath(ctx: CanvasRenderingContext2D, pts: number[], dx: number, dy: number): void {
    ctx.beginPath();
    ctx.moveTo(pts[0] + dx, pts[1] + dy);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i] + dx, pts[i + 1] + dy);
    ctx.stroke();
}

const rgbCache = new Map<string, [number, number, number]>();

function hexRgb(hex: string): [number, number, number] {
    let v = rgbCache.get(hex);
    if (!v) {
        let h = hex.slice(1);
        if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
        const n = parseInt(h, 16);
        v = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
        rgbCache.set(hex, v);
    }
    return v;
}
