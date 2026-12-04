/**
 * A ball through a big LED screen: the screen breaks where it went in and stays broken.
 *
 * Two halves:
 *  - **the damage**, painted on a canvas ({@link texture}) over whatever the screen shows — the
 *    host hands its own picture to {@link composite} after each redraw and puts `texture` on the
 *    screen mesh; on its own the effect paints a stand-in picture on a preview panel;
 *  - **the 3D part** — the flash, the fan of sparks and the bits of panel at the hit, and spark
 *    showers out of the torn wiring for as long as the hole is there — simulated in this object's
 *    local space like every lab effect.
 *
 *     const smash = new ScreenSmashVfx(json);
 *     scene.add(smash.object3d);
 *     smash.attach({ center, right, up, normal, width, height });   // the real screen, world space
 *     screenMesh.material.map = smash.texture;
 *     // each redraw of the screen's own canvas:  smash.composite(screenCanvas);
 *     // a hit:  const { u, v } = smash.aim();  …  smash.smash(u, v);
 *
 * The object may sit anywhere (an editor marker puts it where it was placed): attached, every
 * emission converts the screen's world frame into local space, so the sparks come out of the
 * screen wherever the object is. Upright only — gravity is the object's -Y.
 */

import {
    CanvasTexture,
    Color,
    Group,
    Mesh,
    MeshBasicMaterial,
    PlaneGeometry,
    SRGBColorSpace,
    Texture,
    Vector3,
} from "three";
import { ParticleBuffer } from "../../core/ParticleBuffer";
import { QuadParticleRenderer } from "../../core/QuadParticleRenderer";
import { StreakRenderer } from "../../core/StreakRenderer";
import { resolveColor, lerpHex } from "../../core/colorCache";
import { createGlowTexture } from "../../core/textures";
import { createRng, type Range, type Rng } from "../../core/random";
import { normalizeScreenSmashConfig, type ScreenSmashConfig } from "./config";
import { buildHole, drawHole, drawShock, makeNoiseCanvas, type HitRecord, type Hole } from "./DamagePainter";

/** The real screen, in world space: centre of the display area, unit axes of u and v, size in metres. */
export interface ScreenSurface {
    center: Vector3;
    right: Vector3;
    up: Vector3;
    normal: Vector3;
    width: number;
    height: number;
}

const CANVAS_W = 512;
const CANVAS_H = 256;
const SPARK_CAP = 1600;
const GLOW_CAP = 48;
const DEBRIS_CAP = 500;
/** The stand-in picture redraws at this rate, like a real screen's 20 fps content. */
const PREVIEW_FRAME = 1 / 20;
const ZERO = new Vector3();

export class ScreenSmashVfx {
    readonly id = "screensmash";
    readonly object3d = new Group();
    readonly config: ScreenSmashConfig;
    enabled = true;

    private readonly canvas = document.createElement("canvas");
    private readonly ctx: CanvasRenderingContext2D;
    private readonly _texture: CanvasTexture;
    private readonly noise = makeNoiseCanvas();
    private readonly demo = document.createElement("canvas");
    private readonly demoCtx: CanvasRenderingContext2D;
    private readonly panel: Mesh<PlaneGeometry, MeshBasicMaterial>;

    private readonly rng: Rng;
    private readonly rand: () => number;
    private time = 0;
    private shockUntil = -1;
    private previewBudget = 0;
    private holes: Hole[] = [];
    /** Seconds to each hole's next spark shower, by hole index. */
    private nextShower: number[] = [];

    /** The screen in world space while attached; null shows the preview panel instead. */
    private surface: ScreenSurface | null = null;
    // The surface in local space, refreshed before each emission.
    private readonly lc = new Vector3();
    private readonly lr = new Vector3();
    private readonly lu = new Vector3();
    private readonly ln = new Vector3();
    private lw = 1;
    private lh = 1;

    private readonly sparks = new ParticleBuffer(SPARK_CAP);
    private readonly sparkView: StreakRenderer;
    private readonly glows = new ParticleBuffer(GLOW_CAP);
    private readonly glowView: QuadParticleRenderer;
    private readonly debris = new ParticleBuffer(DEBRIS_CAP);
    private readonly debrisView: QuadParticleRenderer;
    private readonly glowTex: Texture;
    private readonly shardTex: Texture;

    private readonly _p = new Vector3();
    private readonly _v = new Vector3();
    private readonly _c = new Color();

    constructor(rawConfig?: unknown) {
        const { config, issues } = normalizeScreenSmashConfig(rawConfig);
        issues.report("screensmash");
        this.config = config;
        // Unseeded on purpose: where the hits land and how the holes look differs from run to run.
        this.rng = createRng(Math.floor(Math.random() * 0x7fffffff));
        this.rand = () => this.rng();
        this.object3d.name = "vfx:screensmash";

        this.canvas.width = CANVAS_W;
        this.canvas.height = CANVAS_H;
        this.ctx = this.canvas.getContext("2d")!;
        this.demo.width = CANVAS_W;
        this.demo.height = CANVAS_H;
        this.demoCtx = this.demo.getContext("2d")!;
        this._texture = new CanvasTexture(this.canvas);
        this._texture.colorSpace = SRGBColorSpace;
        this._texture.anisotropy = 4;

        this.panel = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: this._texture, toneMapped: false }));
        this.panel.name = "screensmash:preview";

        this.glowTex = createGlowTexture(64);
        this.shardTex = createShardTexture();
        this.sparkView = new StreakRenderer({ capacity: SPARK_CAP, coreWhiteness: 0.7, minWidth: 0.0022 });
        this.glowView = new QuadParticleRenderer({ capacity: GLOW_CAP, map: this.glowTex, additive: true });
        this.debrisView = new QuadParticleRenderer({ capacity: DEBRIS_CAP, map: this.shardTex });
        this.sparks.channel("size");
        this.sparks.channel("tint");
        this.glows.channel("size0");
        this.glows.channel("size1");
        this.glows.channel("alpha");
        this.glows.channel("r");
        this.glows.channel("g");
        this.glows.channel("b");
        this.debris.channel("size");
        this.debris.channel("rot");
        this.debris.channel("spin");

        this.object3d.add(this.panel, this.debrisView.mesh, this.sparkView.mesh, this.glowView.mesh);
        this.applyConfig();
        this.composite(null);
    }

    /** The damaged picture. Put it on the screen mesh in place of the screen's own canvas. */
    get texture(): Texture {
        return this._texture;
    }

    get activeCount(): number {
        return this.sparks.count + this.glows.count + this.debris.count;
    }

    /** Holes on the screen now; 0 is an unbroken screen. */
    get holeCount(): number {
        return this.holes.length;
    }

    /** Every hit so far — to carry the damage over to another instance (`restoreHits`). */
    get hits(): readonly HitRecord[] {
        return this.holes.map((h) => h.hit);
    }

    /** Takes over holes made by another instance — already cooled, as they were. */
    restoreHits(hits: readonly HitRecord[]): void {
        this.holes = hits.map((h) => buildHole({ ...h, born: this.time - 1000 }, this.config, CANVAS_W, CANVAS_H));
        this.nextShower = this.holes.map(() => this.randIn(this.config.sparks.every));
    }

    /** Shows the damage on a real screen from now on; the preview panel hides. */
    attach(surface: ScreenSurface): void {
        this.surface = {
            center: surface.center.clone(),
            right: surface.right.clone().normalize(),
            up: surface.up.clone().normalize(),
            normal: surface.normal.clone().normalize(),
            width: surface.width,
            height: surface.height,
        };
        this.panel.visible = false;
    }

    /** A fresh spot for the next hit: random inside `aim`, as far as the tries allow from every hole. */
    aim(): { u: number; v: number } {
        const a = this.config.aim;
        const aspect = this.surface ? this.surface.width / this.surface.height : this.config.preview.width / this.config.preview.height;
        let bu = 0.5;
        let bv = 0.5;
        let best = -1;
        for (let i = 0; i < a.candidates; i++) {
            const u = this.randIn(a.u);
            const v = this.randIn(a.v);
            let score = Infinity;
            for (const h of this.holes) score = Math.min(score, Math.hypot((u - h.hit.u) * aspect, v - h.hit.v));
            if (score === Infinity) score = 1 + this.rng();
            if (score > best) {
                best = score;
                bu = u;
                bv = v;
            }
        }
        return { u: bu, v: bv };
    }

    /** The point at (u, v) on the screen, in world space when attached, else in local space. */
    surfacePoint(u: number, v: number, out: Vector3): Vector3 {
        if (this.surface) {
            const s = this.surface;
            return out.copy(s.center).addScaledVector(s.right, (u - 0.5) * s.width).addScaledVector(s.up, (v - 0.5) * s.height);
        }
        return out.set((u - 0.5) * this.config.preview.width, (v - 0.5) * this.config.preview.height, 0);
    }

    /** The ball has gone through at (u, v): break the screen there for good. */
    smash(u: number, v: number): void {
        if (!this.enabled) return;
        const hit: HitRecord = { u, v, seed: Math.floor(this.rng() * 1e9), born: this.time };
        this.holes.push(buildHole(hit, this.config, CANVAS_W, CANVAS_H));
        this.nextShower.push(this.randIn([0.5, 0.9]));
        this.shockUntil = this.time + this.config.shock.seconds;
        this.impact(hit);
    }

    /**
     * A hit — at `position` (local space, projected onto the screen) or, without one, at a fresh
     * spot. What the editor's "Fire" and a marker's `burstAt` call.
     */
    burst(position?: Vector3 | null): void {
        if (position) {
            this.refreshLocalFrame();
            this._p.copy(position).sub(this.lc);
            const u = 0.5 + this._p.dot(this.lr) / this.lw;
            const v = 0.5 + this._p.dot(this.lu) / this.lh;
            this.smash(Math.min(1, Math.max(0, u)), Math.min(1, Math.max(0, v)));
            return;
        }
        const { u, v } = this.aim();
        this.smash(u, v);
    }

    /** The screen's picture with the damage over it. `source` null: the stand-in picture. */
    composite(source: CanvasImageSource | null): void {
        const ctx = this.ctx;
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
        if (source) ctx.drawImage(source, 0, 0, CANVAS_W, CANVAS_H);
        else {
            drawDemo(this.demoCtx, this.time);
            ctx.drawImage(this.demo, 0, 0);
        }
        if (this.config.enabled) {
            for (const h of this.holes) drawHole(ctx, this.canvas, h, this.config, this.time, this.rand);
            if (this.time < this.shockUntil && this.config.shock.seconds > 0) {
                drawShock(ctx, this.canvas, this.noise, this.config, (this.shockUntil - this.time) / this.config.shock.seconds, this.rand);
            }
        }
        this._texture.needsUpdate = true;
    }

    /** Re-shapes the holes already made and resizes the preview panel. */
    applyConfig(): void {
        this.holes = this.holes.map((h) => buildHole(h.hit, this.config, CANVAS_W, CANVAS_H, h));
        this.panel.scale.set(this.config.preview.width, this.config.preview.height, 1);
    }

    start(): void {}
    stop(): void {}

    /** Clears every hole and particle: an unbroken screen. */
    reset(): void {
        this.holes = [];
        this.nextShower = [];
        this.shockUntil = -1;
        this.sparks.clear();
        this.glows.clear();
        this.debris.clear();
        this.flush();
    }

    update(dt: number): void {
        if (dt <= 0) return;
        const step = Math.min(dt, 0.1);
        this.time += step;
        if (this.enabled && this.config.enabled) {
            for (let i = 0; i < this.holes.length; i++) {
                const h = this.holes[i];
                h.flash = Math.max(0, h.flash - step * 6);
                this.nextShower[i] -= step;
                if (this.nextShower[i] > 0) continue;
                this.nextShower[i] = this.randIn(this.config.sparks.every);
                const sp = this.config.sparks;
                this.shower(h, this.rng() < sp.bigChance ? sp.bigCount : Math.round(this.randIn(sp.count)));
            }
        }
        this.simulate(step);
        this.flush();
        if (!this.surface) {
            this.previewBudget += step;
            if (this.previewBudget >= PREVIEW_FRAME) {
                this.previewBudget = 0;
                this.composite(null);
            }
        }
    }

    dispose(): void {
        this.object3d.removeFromParent();
        this.object3d.clear();
        this.sparkView.dispose();
        this.glowView.dispose();
        this.debrisView.dispose();
        this.glowTex.dispose();
        this.shardTex.dispose();
        this.panel.geometry.dispose();
        this.panel.material.dispose();
        this._texture.dispose();
    }

    // ---- emission ------------------------------------------------------------------------------

    /** The ball goes through: a white-hot flash, a fan of sparks and bits of the panel. */
    private impact(hit: HitRecord): void {
        this.refreshLocalFrame();
        const c = this.config.impact;
        const at = this.localPoint(hit.u, hit.v, 0.2, this._p);
        this.glow(at, c.flashSize, c.flashSize * 1.6, 1, 0.3, "#ffffff");
        this.glow(at, c.flashSize * 0.6, c.flashSize * 1.3, 0.75, 0.7, c.flashColor);
        for (let i = 0; i < c.sparks; i++) {
            const along = this.randIn(c.sparkSpeed);
            this.fan(along, along * 0.9, -0.6, 1);
            this.spark(at, this._v, this.randIn(c.sparkSize), this.randIn(c.sparkLife), i);
        }
        for (let i = 0; i < c.debris; i++) {
            const along = this.randIn(c.debrisSpeed);
            this.fan(along, along * 0.8, -0.3, 1);
            const slot = this.debris.spawn();
            if (slot < 0) break;
            this.place(this.debris, slot, at, this._v, this.randIn(c.debrisLife));
            this.debris.channel("size")[slot] = this.randIn(c.debrisSize);
            this.debris.channel("rot")[slot] = this.rng() * Math.PI * 2;
            this.debris.channel("spin")[slot] = (this.rng() * 2 - 1) * 12;
        }
    }

    /** Sparks out of one torn wire on the rim, falling down the face of the screen. */
    private shower(h: Hole, count: number): void {
        if (!h.wires.length) return;
        this.refreshLocalFrame();
        const sp = this.config.sparks;
        const wire = h.wires[Math.floor(this.rng() * h.wires.length)];
        const px = wire.pts[wire.pts.length - 2];
        const py = wire.pts[wire.pts.length - 1];
        h.flash = 1;
        h.flashX = px;
        h.flashY = py;
        const at = this.localPoint(px / CANVAS_W, 1 - py / CANVAS_H, 0.15, this._p);
        if (sp.flashSize > 0) this.glow(at, sp.flashSize, sp.flashSize * 1.3, 0.9, 0.1, sp.arcColor);
        for (let i = 0; i < count; i++) {
            this._v.copy(this.ln).multiplyScalar(this.randIn(sp.speed))
                .addScaledVector(this.lr, (this.rng() * 2 - 1) * sp.side)
                .addScaledVector(this.lu, (this.rng() * 1.6 - 0.4) * sp.side);
            this.spark(at, this._v, this.randIn(sp.size), this.randIn(sp.life), i);
        }
    }

    /** `_v`: `out` m/s off the face, up to `side` m/s across it, `up0..up1` × side up its height. */
    private fan(out: number, side: number, up0: number, up1: number): void {
        this._v.copy(this.ln).multiplyScalar(out)
            .addScaledVector(this.lr, (this.rng() * 2 - 1) * side)
            .addScaledVector(this.lu, (up0 + this.rng() * (up1 - up0)) * side);
    }

    private spark(at: Vector3, vel: Vector3, size: number, life: number, i: number): void {
        const slot = this.sparks.spawn();
        if (slot < 0) return;
        this.place(this.sparks, slot, at, vel, life);
        this.sparks.channel("size")[slot] = size;
        // Most sparks run hot → cool; one in five is the blue-white of an electric arc.
        this.sparks.channel("tint")[slot] = i % 5 === 4 ? -1 : this.rng() * 0.4;
    }

    private glow(at: Vector3, size0: number, size1: number, alpha: number, life: number, hex: string): void {
        const slot = this.glows.spawn();
        if (slot < 0) return;
        this.place(this.glows, slot, at, ZERO, life);
        this.glows.channel("size0")[slot] = size0;
        this.glows.channel("size1")[slot] = size1;
        this.glows.channel("alpha")[slot] = alpha;
        const col = resolveColor(hex);
        this.glows.channel("r")[slot] = col.r;
        this.glows.channel("g")[slot] = col.g;
        this.glows.channel("b")[slot] = col.b;
    }

    private place(b: ParticleBuffer, slot: number, at: Vector3, vel: { x: number; y: number; z: number }, life: number): void {
        b.px[slot] = at.x;
        b.py[slot] = at.y;
        b.pz[slot] = at.z;
        b.vx[slot] = vel.x;
        b.vy[slot] = vel.y;
        b.vz[slot] = vel.z;
        b.age[slot] = 0;
        b.life[slot] = life;
        b.seed[slot] = this.rng();
    }

    // ---- simulation ----------------------------------------------------------------------------

    private simulate(dt: number): void {
        const g = this.config.sparks.gravity;
        const s = this.sparks;
        const sparkDrag = Math.exp(-0.7 * dt);
        for (let i = 0; i < s.count; i++) {
            s.age[i] += dt;
            if (s.age[i] >= s.life[i]) {
                s.kill(i--);
                continue;
            }
            s.vx[i] *= sparkDrag;
            s.vz[i] *= sparkDrag;
            s.vy[i] = s.vy[i] * sparkDrag - g * dt;
            s.px[i] += s.vx[i] * dt;
            s.py[i] += s.vy[i] * dt;
            s.pz[i] += s.vz[i] * dt;
        }
        const d = this.debris;
        const debrisDrag = Math.exp(-0.5 * dt);
        const rot = d.channel("rot");
        const spin = d.channel("spin");
        for (let i = 0; i < d.count; i++) {
            d.age[i] += dt;
            if (d.age[i] >= d.life[i]) {
                d.kill(i--);
                continue;
            }
            d.vx[i] *= debrisDrag;
            d.vz[i] *= debrisDrag;
            d.vy[i] = d.vy[i] * debrisDrag - 9.8 * dt;
            d.px[i] += d.vx[i] * dt;
            d.py[i] += d.vy[i] * dt;
            d.pz[i] += d.vz[i] * dt;
            rot[i] += spin[i] * dt;
        }
        const gl = this.glows;
        for (let i = 0; i < gl.count; i++) {
            gl.age[i] += dt;
            if (gl.age[i] >= gl.life[i]) gl.kill(i--);
        }
    }

    private flush(): void {
        const sp = this.config.sparks;
        const s = this.sparks;
        const v = this.sparkView;
        const size = s.channel("size");
        const tint = s.channel("tint");
        for (let i = 0; i < s.count; i++) {
            const t = s.age[i] / s.life[i];
            const o = i * 3;
            v.aPos[o] = s.px[i];
            v.aPos[o + 1] = s.py[i];
            v.aPos[o + 2] = s.pz[i];
            v.aVel[o] = s.vx[i];
            v.aVel[o + 1] = s.vy[i];
            v.aVel[o + 2] = s.vz[i];
            const speed = Math.hypot(s.vx[i], s.vy[i], s.vz[i]);
            v.aThickness[i] = size[i] * 0.3;
            v.aLength[i] = size[i] * 1.2 + speed * 0.045;
            if (tint[i] < 0) this._c.copy(resolveColor(sp.arcColor));
            else lerpHex(this._c, sp.hotColor, sp.coolColor, Math.min(1, tint[i] + t));
            v.setColorAt(i, this._c);
            // Twinkle: a spark flickers as it tumbles.
            const tw = 0.6 + 0.4 * Math.sin((s.age[i] * 40 + s.seed[i] * 50));
            v.aAlpha[i] = Math.pow(1 - t, 0.7) * tw;
        }
        v.commit(s.count);

        const gl = this.glows;
        const gv = this.glowView;
        const s0 = gl.channel("size0");
        const s1 = gl.channel("size1");
        const ga = gl.channel("alpha");
        const r = gl.channel("r");
        const g = gl.channel("g");
        const b = gl.channel("b");
        for (let i = 0; i < gl.count; i++) {
            const t = gl.age[i] / gl.life[i];
            gv.setPositionAt(i, gl.px[i], gl.py[i], gl.pz[i]);
            gv.aSize[i] = s0[i] + (s1[i] - s0[i]) * t;
            gv.aRot[i] = 0;
            gv.aAlpha[i] = ga[i] * (1 - t) * (1 - t);
            gv.aFrame[i] = 0;
            const o = i * 3;
            gv.aColor[o] = r[i];
            gv.aColor[o + 1] = g[i];
            gv.aColor[o + 2] = b[i];
        }
        gv.commit(gl.count);

        const d = this.debris;
        const dv = this.debrisView;
        const dsize = d.channel("size");
        const drot = d.channel("rot");
        const dc = resolveColor(this.config.impact.debrisColor);
        for (let i = 0; i < d.count; i++) {
            const t = d.age[i] / d.life[i];
            dv.setPositionAt(i, d.px[i], d.py[i], d.pz[i]);
            dv.aSize[i] = dsize[i];
            dv.aRot[i] = drot[i];
            dv.aAlpha[i] = t > 0.75 ? (1 - t) / 0.25 : 1;
            dv.aFrame[i] = 0;
            // A shard catches the floodlights as it turns.
            const glint = Math.max(0, Math.sin(drot[i] * 2)) * 0.6;
            dv.setColorAt(i, this._c.setRGB(dc.r + glint, dc.g + glint, dc.b + glint));
        }
        dv.commit(d.count);
    }

    // ---- frames --------------------------------------------------------------------------------

    /** The screen's frame in this object's local space, for the emissions that follow. */
    private refreshLocalFrame(): void {
        const s = this.surface;
        if (!s) {
            this.lc.set(0, 0, 0);
            this.lr.set(1, 0, 0);
            this.lu.set(0, 1, 0);
            this.ln.set(0, 0, 1);
            this.lw = this.config.preview.width;
            this.lh = this.config.preview.height;
            return;
        }
        const o = this.object3d;
        o.updateWorldMatrix(true, false);
        this.lc.copy(s.center);
        o.worldToLocal(this.lc);
        this.localDir(s.right, this.lr);
        this.localDir(s.up, this.lu);
        this.localDir(s.normal, this.ln);
        this.lw = s.width;
        this.lh = s.height;
    }

    private localDir(world: Vector3, out: Vector3): void {
        const o = this.object3d;
        out.copy(this.surface!.center).add(world);
        o.worldToLocal(out);
        out.sub(this.lc).normalize();
    }

    /** Local point at (u, v) on the screen, `lift` metres off its face. Call after `refreshLocalFrame`. */
    private localPoint(u: number, v: number, lift: number, out: Vector3): Vector3 {
        return out.copy(this.lc)
            .addScaledVector(this.lr, (u - 0.5) * this.lw)
            .addScaledVector(this.lu, (v - 0.5) * this.lh)
            .addScaledVector(this.ln, lift);
    }

    private randIn(r: Range): number {
        return r[0] + (r[1] - r[0]) * this.rng();
    }
}

/** A dark shard of panel: an irregular white polygon, tinted by the particle colour. */
function createShardTexture(): Texture {
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.beginPath();
    g.moveTo(4, 8);
    g.lineTo(26, 3);
    g.lineTo(29, 19);
    g.lineTo(15, 29);
    g.lineTo(6, 22);
    g.closePath();
    g.fill();
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    return t;
}

/** The stand-in picture of the preview panel: a scoreboard-like card that keeps moving. */
function drawDemo(ctx: CanvasRenderingContext2D, t: number): void {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, "#0d2a8a");
    g.addColorStop(1, "#1a0f4a");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    for (let i = 0; i < 8; i++) ctx.fillRect(((i * 80 + t * 60) % (w + 80)) - 80, 0, 36, h);
    ctx.fillStyle = "#ffcc22";
    ctx.font = "900 92px 'Arial Black', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const s = 1 + 0.04 * Math.sin(t * 4);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(s, s);
    ctx.fillText("SIX!", 0, 4);
    ctx.restore();
    ctx.fillStyle = "#e8323c";
    ctx.fillRect(16, 14, 70, 26);
    ctx.fillStyle = "#fff";
    ctx.font = "800 18px sans-serif";
    ctx.fillText("LIVE", 51, 28);
}
