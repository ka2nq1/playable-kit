import {
    AdditiveBlending,
    Color,
    DynamicDrawUsage,
    IcosahedronGeometry,
    InstancedMesh,
    Matrix4,
    MeshBasicMaterial,
    NormalBlending,
    Object3D,
    Quaternion,
    Vector3,
} from "three";
import { BurstPreset } from "./types";
import { hash01 } from "./easing";

interface BurstPresetSettings {
    readonly count: number;
    readonly color: number;
    readonly additive: boolean;
    readonly opacity: number;
    readonly size: [number, number];
    readonly speed: [number, number];
    // Bias of the launch direction: +y up, and how much spread around it.
    readonly upBias: number;
    readonly gravity: number;
    readonly drag: number;
    readonly lifetime: [number, number];
    // Particles grow (smoke) or shrink (debris) over their life.
    readonly growth: number;
}

// Lifetimes are world seconds: slow motion slows the debris with the world.
const BURST_PRESETS: Readonly<Record<BurstPreset, BurstPresetSettings>> = {
    [BurstPreset.Smoke]: {
        count: 18, color: 0xd8d8d8, additive: false, opacity: 0.45,
        size: [0.012, 0.022], speed: [0.05, 0.25], upBias: 1.4, gravity: -0.15,
        drag: 0.6, lifetime: [0.9, 1.8], growth: 3,
    },
    [BurstPreset.Liquid]: {
        count: 40, color: 0x5a3417, additive: false, opacity: 1,
        size: [0.006, 0.016], speed: [0.8, 3.2], upBias: 0.4, gravity: 9.8,
        drag: 0.2, lifetime: [0.5, 1.1], growth: 0.3,
    },
    [BurstPreset.Glass]: {
        count: 26, color: 0xffffff, additive: false, opacity: 1,
        size: [0.006, 0.014], speed: [1.2, 3.6], upBias: 0.3, gravity: 9.8,
        drag: 0.1, lifetime: [0.6, 1.2], growth: 1,
    },
    [BurstPreset.Sparks]: {
        count: 24, color: 0xffc46b, additive: true, opacity: 1,
        size: [0.004, 0.009], speed: [2, 6], upBias: 0.5, gravity: 6,
        drag: 0.4, lifetime: [0.15, 0.45], growth: 0.2,
    },
    [BurstPreset.Dust]: {
        count: 22, color: 0xb9a68c, additive: false, opacity: 0.5,
        size: [0.03, 0.06], speed: [0.3, 1.2], upBias: 0.6, gravity: 0.4,
        drag: 1.2, lifetime: [0.8, 1.6], growth: 2.5,
    },
};

/** A particle effect the cinematic drives by its age; nothing is simulated. */
export interface CinematicBurst {
    readonly mesh: Object3D;
    readonly origin: Vector3;
    // `worldAge` < 0 hides it.
    apply(worldAge: number, screenAge: number): void;
    dispose(): void;
}

const matrix = new Matrix4();
const particlePosition = new Vector3();
const particleScale = new Vector3();
const identityRotation = new Quaternion();
const direction = new Vector3();

/**
 * One burst of particles whose every frame is a closed-form function of its
 * age: p = origin + v·k(age) - ½g·age², where k folds in the drag. Scrubbing
 * back past its start hides it again; nothing is simulated or allocated.
 */
export class ParticleBurst implements CinematicBurst {
    readonly mesh: InstancedMesh;
    readonly origin = new Vector3();
    private readonly settings: BurstPresetSettings;
    private readonly seeds: Float32Array;

    constructor(preset: BurstPreset, seed: number, intensity: number) {
        this.settings = BURST_PRESETS[preset];
        const count = Math.max(1, Math.round(this.settings.count * Math.max(0.1, intensity)));
        const material = new MeshBasicMaterial({
            color: new Color(this.settings.color),
            transparent: this.settings.opacity < 1 || this.settings.additive,
            opacity: this.settings.opacity,
            blending: this.settings.additive ? AdditiveBlending : NormalBlending,
            depthWrite: !this.settings.additive && this.settings.opacity >= 1,
        });
        this.mesh = new InstancedMesh(new IcosahedronGeometry(1, 0), material, count);
        this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        this.mesh.frustumCulled = false;
        this.mesh.visible = false;
        // Per particle: direction (3), speed, size, lifetime.
        this.seeds = new Float32Array(count * 6);
        for (let i = 0; i < count; i++) {
            const base = seed * 97 + i * 13;
            direction.set(
                hash01(base + 1) * 2 - 1,
                hash01(base + 2) * 2 - 1 + this.settings.upBias,
                hash01(base + 3) * 2 - 1,
            ).normalize();
            const s = this.settings;
            this.seeds.set([
                direction.x, direction.y, direction.z,
                s.speed[0] + (s.speed[1] - s.speed[0]) * hash01(base + 4),
                s.size[0] + (s.size[1] - s.size[0]) * hash01(base + 5),
                s.lifetime[0] + (s.lifetime[1] - s.lifetime[0]) * hash01(base + 6),
            ], i * 6);
        }
    }

    // `age` in world seconds since the burst; negative hides it.
    apply(age: number): void {
        const s = this.settings;
        if (age < 0) {
            this.mesh.visible = false;
            return;
        }
        let alive = false;
        const dragFactor = s.drag > 0 ? (1 - Math.exp(-s.drag * age)) / s.drag : age;
        for (let i = 0; i < this.mesh.count; i++) {
            const o = i * 6;
            const life = this.seeds[o + 5];
            const progress = age / life;
            if (progress >= 1) {
                matrix.makeScale(0, 0, 0);
            } else {
                alive = true;
                const speed = this.seeds[o + 3];
                particlePosition.set(
                    this.origin.x + this.seeds[o] * speed * dragFactor,
                    this.origin.y + this.seeds[o + 1] * speed * dragFactor - 0.5 * s.gravity * age * age,
                    this.origin.z + this.seeds[o + 2] * speed * dragFactor,
                );
                const size = this.seeds[o + 4] * (1 + (s.growth - 1) * progress) * (1 - progress * progress * 0.5);
                particleScale.setScalar(Math.max(0, size));
                matrix.compose(particlePosition, identityRotation, particleScale);
            }
            this.mesh.setMatrixAt(i, matrix);
        }
        this.mesh.instanceMatrix.needsUpdate = true;
        this.mesh.visible = alive;
    }

    dispose(): void {
        this.mesh.removeFromParent();
        this.mesh.geometry.dispose();
        (this.mesh.material as MeshBasicMaterial).dispose();
    }
}

// Sweep times are real seconds: the streaks keep their speed whatever the
// projectile's slow motion is.
const SPEED_LINES = {
    resolutionScale: 0.5,
    maxLines: 40,
    sweepSeconds: [0.3, 0.6],
    alpha: [0.2, 0.55],
    // Shares of the short side of the view.
    width: [0.018, 0.048],
    startRadius: [0.2, 0.5],
    // Share of the long side the streaks run out to.
    endRadius: [0.92, 1.08],
    maxOpacity: 0.92,
    // Real seconds a frame may count for, so a stalled tab doesn't jump.
    maxFrameSeconds: 0.1,
} as const;

const between = (range: readonly [number, number]): number => range[0] + Math.random() * (range[1] - range[0]);

class SpeedLine {
    active = false;
    private elapsed = 0;
    private duration = 1;
    private alpha = 0;
    private width = 0;
    private angle = 0;
    private startRadius = 0;
    private endRadius = 0;

    reset(viewMin: number, viewMax: number, intensity: number): void {
        this.active = true;
        this.elapsed = 0;
        this.duration = between(SPEED_LINES.sweepSeconds) / (0.85 + intensity * 0.65);
        this.alpha = between(SPEED_LINES.alpha);
        this.width = between(SPEED_LINES.width) * viewMin;
        this.angle = Math.random() * Math.PI * 2;
        this.startRadius = between(SPEED_LINES.startRadius) * viewMin;
        this.endRadius = between(SPEED_LINES.endRadius) * viewMax;
    }

    draw(ctx: CanvasRenderingContext2D, dt: number, intensity: number): void {
        this.elapsed += dt;
        const sweep = this.elapsed / this.duration;
        if (sweep >= 1) {
            this.active = false;
            return;
        }
        const remaining = 1 - sweep;
        const inner = this.startRadius + (this.endRadius - this.startRadius) * sweep;
        const half = this.width * remaining;
        const cos = Math.cos(this.angle);
        const sin = Math.sin(this.angle);
        ctx.globalAlpha = this.alpha * remaining * (0.3 + intensity * 0.7);
        ctx.beginPath();
        ctx.moveTo(-sin * inner, cos * inner);
        ctx.lineTo(cos * half - sin * this.endRadius, sin * half + cos * this.endRadius);
        ctx.lineTo(-cos * half - sin * this.endRadius, -sin * half + cos * this.endRadius);
        ctx.closePath();
        ctx.fill();
    }
}

/**
 * Anime-style white streaks rushing out from the centre. Runs its own
 * animation frame loop only while visible, so the C editor's preview shows
 * them as the game does. Random, not a function of time: it is a texture of
 * motion, not something anyone scrubs to a frame of.
 */
class SpeedLines {
    private readonly canvas: HTMLCanvasElement;
    private readonly ctx: CanvasRenderingContext2D | null;
    private readonly lines: SpeedLine[] = [];
    private intensity = 0;
    private frame = 0;
    private lastTime = 0;
    private width = 1;
    private height = 1;
    private readonly onResize = (): void => this.measure();

    constructor(parent: HTMLElement) {
        this.canvas = document.createElement("canvas");
        this.canvas.className = "cinematic-overlay__speed-lines";
        this.ctx = this.canvas.getContext("2d");
        parent.appendChild(this.canvas);
        for (let i = 0; i < SPEED_LINES.maxLines; i++) {
            this.lines.push(new SpeedLine());
        }
    }

    set(intensity: number): void {
        const clamped = Math.min(1, Math.max(0, intensity));
        this.intensity = clamped;
        this.canvas.style.opacity = `${clamped * SPEED_LINES.maxOpacity}`;
        if (clamped > 0.001 && this.frame === 0 && this.ctx) {
            this.measure();
            window.addEventListener("resize", this.onResize);
            this.lastTime = performance.now();
            this.frame = requestAnimationFrame(this.tick);
        }
    }

    private readonly tick = (now: number): void => {
        const ctx = this.ctx!;
        ctx.clearRect(0, 0, this.width, this.height);
        if (this.intensity <= 0.001) {
            this.frame = 0;
            window.removeEventListener("resize", this.onResize);
            for (const line of this.lines) {
                line.active = false;
            }
            return;
        }
        const dt = Math.min(SPEED_LINES.maxFrameSeconds, Math.max(0, (now - this.lastTime) / 1000));
        this.lastTime = now;
        const viewMin = Math.min(this.width, this.height);
        const viewMax = Math.max(this.width, this.height);
        const count = Math.round(SPEED_LINES.maxLines * this.intensity);
        ctx.save();
        ctx.translate(this.width * 0.5, this.height * 0.5);
        ctx.fillStyle = "#fff";
        for (let i = 0; i < SPEED_LINES.maxLines; i++) {
            const line = this.lines[i];
            if (i >= count) {
                line.active = false;
                continue;
            }
            if (!line.active) {
                line.reset(viewMin, viewMax, this.intensity);
            }
            line.draw(ctx, dt, this.intensity);
        }
        ctx.restore();
        this.frame = requestAnimationFrame(this.tick);
    };

    private measure(): void {
        const parent = this.canvas.parentElement;
        this.width = Math.max(1, parent?.clientWidth || window.innerWidth);
        this.height = Math.max(1, parent?.clientHeight || window.innerHeight);
        const scale = SPEED_LINES.resolutionScale;
        this.canvas.width = Math.max(1, Math.round(this.width * scale));
        this.canvas.height = Math.max(1, Math.round(this.height * scale));
        this.ctx?.setTransform(scale, 0, 0, scale, 0, 0);
    }
}

const OVERLAY_CSS = `
.cinematic-overlay { position: absolute; inset: 0; pointer-events: none; overflow: hidden; z-index: 5; }
.cinematic-overlay > div, .cinematic-overlay > canvas { position: absolute; inset: 0; opacity: 0; }
.cinematic-overlay__speed-lines { width: 100%; height: 100%; display: block; }
.cinematic-overlay__vignette { background: radial-gradient(ellipse at 50% 50%, transparent 45%, rgba(0, 0, 0, 0.75) 100%); }
.cinematic-overlay__flash { background: #fff; }
`;

let overlayStyled = false;

/**
 * Screen-space layer for the effects a post-process would normally do:
 * speed lines, vignette and a white flash. DOM over the canvas, so it costs
 * nothing on the GPU pipeline (playables rarely afford post-processing).
 * Its CSS is injected once, so a playable has no stylesheet to remember.
 */
export class CinematicOverlay {
    readonly root: HTMLDivElement;
    private readonly speedLines: SpeedLines;
    private readonly vignette: HTMLDivElement;
    private readonly flash: HTMLDivElement;

    constructor(parent: HTMLElement) {
        if (!overlayStyled) {
            overlayStyled = true;
            const style = document.createElement("style");
            style.textContent = OVERLAY_CSS;
            document.head.appendChild(style);
        }
        this.root = document.createElement("div");
        this.root.className = "cinematic-overlay";
        this.speedLines = new SpeedLines(this.root);
        this.vignette = this.layer("cinematic-overlay__vignette");
        this.flash = this.layer("cinematic-overlay__flash");
        parent.appendChild(this.root);
        this.set(0, 0, 0);
    }

    set(speedLines: number, vignette: number, flash: number): void {
        this.speedLines.set(speedLines);
        this.vignette.style.opacity = `${vignette}`;
        this.flash.style.opacity = `${flash}`;
    }

    setVisible(visible: boolean): void {
        this.root.style.display = visible ? "" : "none";
    }

    private layer(className: string): HTMLDivElement {
        const element = document.createElement("div");
        element.className = className;
        this.root.appendChild(element);
        return element;
    }
}
