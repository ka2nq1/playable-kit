/**
 * A candle flame that flickers, is blown out by a passing bullet's wake — the candle bends away in
 * an arc, the flame bends further, stretches and tears off — and the smoke that rises after.
 *
 * Ported from the sniper playable's bullet cinematic (`CandleFlame.ts`, `CandleSmoke.ts`): same
 * shaders, same maths, same defaults. Everything is a closed-form function of the shot's age, so a
 * host that scrubs a slow-motion shot gets the same frame for the same moment:
 *
 *     candle.pose(worldAge, screenAge, worldTime);  // worldAge < 0: not shot yet
 *
 * `worldAge`/`screenAge` are seconds since the bullet passed on the world and the screen clock;
 * the smoke runs on `worldAge + smokeScreenRate × screenAge`, so it still tears off in bullet time.
 * `worldTime` drives the flicker, which freezes with the world.
 *
 * Without a host driving it, `update(dt)` keeps its own clocks: `blowOut(direction?)` (or `burst()`)
 * shoots it out, the world then runs at `demo.bulletTime`, `reset()` relights, `start()` loops.
 *
 * The flame stands on a candle: by default a stand-in built here, or a real model given to
 * `attach(root)`. As in the game, the wick is the model's highest point, the candle runs down from
 * it until a vertex strays off its axis, and every material above the candle's base is patched to
 * bend with the wake.
 *
 * Three draw calls (halo, flame, smoke) plus the stand-in candle's two.
 */

import {
    AdditiveBlending,
    BufferAttribute,
    CylinderGeometry,
    Group,
    Material,
    MathUtils,
    Matrix4,
    Mesh,
    MeshStandardMaterial,
    Object3D,
    PlaneGeometry,
    ShaderMaterial,
    Vector2,
    Vector3,
} from "three";
import { QuadParticleRenderer } from "../../core/QuadParticleRenderer";
import { TextureProvider } from "../../core/textures";
import type { VfxEffect } from "../../core/VfxEffect";
import { normalizeCandleConfig, type CandleConfig, type CandleSmokeConfig } from "./config";

export interface CandleVfxOptions {
    /** Seeds the smoke; the same seed replays the same smoke. */
    seed?: number;
}

// Rows along the flame's height, so it can bend in an arc.
const FLAME_SEGMENTS = 12;

// Going down from the wick, the candle ends at the first vertex farther than
// this from its axis (what it stands in), metres in the candle root's frame.
const CANDLE_MAX_RADIUS = 0.015;

// Per smoke particle: emit time, wake speed, life, size, phase, rotation, side, lift.
const STRIDE = 8;

const NOISE = /* glsl */ `
float hash1(float n) { return fract(sin(n) * 43758.5453); }
float noise1(float x) {
    float i = floor(x);
    float f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(hash1(i), hash1(i + 1.0), f);
}
`;

// The candle as a rod standing on uCandleBase (local frame, +y up) bent away from the
// bullet: the angle grows along it from a rigid tilt (arc 0) to an even curvature
// (arc 1), the centreline is its closed-form integral and each cross-section turns
// with it. Above the top it carries on straight.
const CANDLE_BEND = /* glsl */ `
uniform vec3 uBlowDir;
uniform float uCandleBend;
uniform float uCandleArc;
uniform vec3 uCandleBase;
uniform float uCandleLength;

vec3 candleSide() {
    vec3 side = transpose(mat3(modelMatrix)) * uBlowDir;
    side.y = 0.0;
    return dot(side, side) > 1e-12 ? normalize(side) : vec3(0.0, 0.0, 1.0);
}

vec2 bendSpine(float tilt, float curvature, float s) {
    return abs(curvature) < 1e-4
        ? vec2(sin(tilt), cos(tilt)) * s
        : vec2(cos(tilt) - cos(tilt + curvature * s), sin(tilt + curvature * s) - sin(tilt)) / curvature;
}

vec3 candleBend(vec3 p, vec3 side, out float angle) {
    angle = 0.0;
    float h = p.y - uCandleBase.y;
    if (h <= 0.0 || uCandleBend == 0.0) return p;
    float s = h / uCandleLength;
    float along = min(s, 1.0);
    float tilt = uCandleBend * (1.0 - uCandleArc);
    float curvature = uCandleBend * uCandleArc;
    angle = tilt + curvature * along;
    vec3 up = vec3(0.0, 1.0, 0.0);
    vec2 bent = bendSpine(tilt, curvature, along) + vec2(sin(angle), cos(angle)) * max(s - 1.0, 0.0);
    vec3 spine = uCandleBase + (side * bent.x + up * bent.y) * uCandleLength;
    vec3 offset = vec3(p.x - uCandleBase.x, 0.0, p.z - uCandleBase.z);
    vec3 axis = cross(up, side);
    float c = cos(angle);
    offset = offset * c + cross(axis, offset) * sin(angle) + axis * dot(axis, offset) * (1.0 - c);
    return spine + offset;
}
`;

// A ribbon along a centreline bent in the bullet's flight plane: across the
// tangent and the view, so unbent it is a cylindrical billboard (upright when the
// camera rolls or looks down) and bent it still faces the camera.
const FLAME_VERTEX = /* glsl */ `
uniform vec2 uSize;
uniform float uBlow;
uniform float uBend;
uniform float uBendArc;
uniform float uStretch;
varying vec2 vUv;
${CANDLE_BEND}

void main() {
    vUv = uv;
    // The flame stands on the bent candle's top and carries on its lean.
    vec3 localSide = candleSide();
    float candleAngle;
    vec3 center = (modelMatrix * vec4(candleBend(vec3(0.0), localSide, candleAngle), 1.0)).xyz;
    float scale = length(modelMatrix[1].xyz);
    vec3 up = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0));
    vec3 side = normalize(mat3(modelMatrix) * localSide);

    float h = position.y;
    float tilt = candleAngle + uBend * (1.0 - uBendArc);
    float curvature = uBend * uBendArc;
    float angle = tilt + curvature * h;
    vec2 bent = bendSpine(tilt, curvature, h);
    float len = uSize.y * (1.0 - uBlow * 0.6) * (1.0 + uStretch) * scale;
    vec3 spine = center + (side * bent.x + up * bent.y) * len;

    vec3 tangent = up * cos(angle) + side * sin(angle);
    vec3 across = cross(tangent, cameraPosition - spine);
    if (dot(across, across) < 1e-10) across = cross(up, cameraPosition - center + vec3(1e-5, 0.0, 0.0));
    vec3 p = spine + normalize(across) * position.x * uSize.x * (1.0 - uBlow * 0.55) * scale;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

// No colorspace_fragment, as in the game: the flame's colours were tuned as written.
const FLAME_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uBlow;
varying vec2 vUv;
${NOISE}

void main() {
    float t = uTime;
    float x = (vUv.x - 0.5) * 2.0;
    float y = vUv.y;

    float sway = (noise1(t * 2.7) - 0.5) * 0.55 + (noise1(t * 11.3 + 7.0) - 0.5) * 0.22;
    x -= sway * y * y;
    x += sin(y * 10.0 - t * 19.0) * 0.035 * y;
    float stretch = 0.88 + 0.17 * noise1(t * 8.1 + 3.0) + uBlow * 0.3;
    float yn = y / stretch;

    // Teardrop: a round belly low down, a pointed tip.
    float halfWidth = 0.92 * pow(max(yn, 0.0), 0.42) * pow(max(1.0 - yn, 0.0), 0.95);
    float f = 1.0 - abs(x) / max(halfWidth, 1e-3);
    if (f <= 0.0 || yn >= 1.0) discard;

    float body = smoothstep(0.0, 0.6, f);
    float core = smoothstep(0.3, 0.95, f) * smoothstep(0.1, 0.32, yn) * (1.0 - smoothstep(0.5, 0.88, yn));
    float base = 1.0 - smoothstep(0.04, 0.3, yn);
    // The dark, cooler zone right around the wick.
    float hollow = smoothstep(0.55, 1.0, f) * (1.0 - smoothstep(0.05, 0.22, yn));

    vec3 color = mix(vec3(1.0, 0.32, 0.04), vec3(1.0, 0.66, 0.2), smoothstep(0.0, 0.7, f)) * body;
    color = mix(color, vec3(1.0, 0.96, 0.82) * 1.5, core);
    color = mix(color, vec3(0.22, 0.38, 1.0) * 0.8, base * body * (1.0 - core));
    color *= 1.0 - hollow * 0.55;

    float tipFade = 1.0 - smoothstep(0.7, 1.0, yn);
    float alpha = body * (0.55 + 0.45 * tipFade) * (1.0 - uBlow);
    gl_FragColor = vec4(color * alpha, 1.0);
}
`;

const HALO_VERTEX = /* glsl */ `
uniform float uSize;
uniform float uLift;
varying vec2 vUv;
${CANDLE_BEND}

void main() {
    vUv = uv;
    float scale = length(modelMatrix[1].xyz);
    float angle;
    vec4 mv = modelViewMatrix * vec4(candleBend(vec3(0.0, uLift, 0.0), candleSide(), angle), 1.0);
    mv.xy += position.xy * uSize * scale;
    gl_Position = projectionMatrix * mv;
}
`;

const HALO_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uBlow;
varying vec2 vUv;
${NOISE}

void main() {
    float d = length(vUv - 0.5) * 2.0;
    if (d >= 1.0) discard;
    float glow = exp(-d * d * 6.0) * (1.0 - d);
    float flicker = 0.82 + 0.18 * noise1(uTime * 12.7 + 1.0);
    vec3 color = vec3(1.0, 0.55, 0.2) * glow * 0.4 * flicker * (1.0 - uBlow);
    gl_FragColor = vec4(color, 1.0);
}
`;

type Uniforms = Record<string, { value: unknown }>;

// Deterministic 0..1 hash, so the smoke looks the same on every replay and every scrub.
function hash01(seed: number): number {
    const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
}

function additive(vertexShader: string, fragmentShader: string, uniforms: Uniforms): ShaderMaterial {
    return new ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false,
    });
}

/** A material patched to bend with the wake, and what it had before. */
interface BentMaterial {
    material: Material;
    onBeforeCompile: Material["onBeforeCompile"];
    customProgramCacheKey: Material["customProgramCacheKey"];
}

const vertex = new Vector3();

function eachVertex(meshes: readonly Mesh[], frames: readonly Matrix4[], visit: (v: Vector3) => void): void {
    for (let m = 0; m < meshes.length; m++) {
        const positions = meshes[m].geometry.getAttribute("position") as BufferAttribute | undefined;
        if (!positions) continue;
        for (let i = 0; i < positions.count; i++) visit(vertex.fromBufferAttribute(positions, i).applyMatrix4(frames[m]));
    }
}

/**
 * The blown-out candle's smoke as a closed-form function of its age: scrubbing works and nothing
 * is simulated or allocated per frame. Lives in the effect's local space.
 */
class CandleSmoke {
    readonly origin = new Vector3();
    // The bullet's flight past the wick.
    readonly direction = new Vector3(0, 0, 1);
    renderer: QuadParticleRenderer;
    count = 0;
    live = 0;
    private seeds: Float32Array;

    private readonly up = new Vector3(0, 1, 0);
    private readonly side = new Vector3();
    private readonly lift = new Vector3();

    private readonly textures: TextureProvider;

    constructor(textures: TextureProvider, capacity: number) {
        this.textures = textures;
        this.renderer = this.createRenderer(capacity);
        this.seeds = new Float32Array(capacity * STRIDE);
    }

    get mesh(): Mesh {
        return this.renderer.mesh;
    }

    /** Re-seeds every particle; reallocates only when the count outgrows the pool. */
    bake(cfg: CandleSmokeConfig, seed: number): void {
        this.count = Math.max(8, Math.round(cfg.count * Math.max(0.1, cfg.intensity)));
        if (this.count > this.renderer.capacity) {
            const parent = this.renderer.mesh.parent;
            this.renderer.mesh.removeFromParent();
            this.renderer.dispose();
            this.renderer = this.createRenderer(this.count);
            parent?.add(this.renderer.mesh);
            this.seeds = new Float32Array(this.count * STRIDE);
        }
        const jets = Math.round(this.count * cfg.jetShare);
        const wisps = this.count - jets;
        for (let i = 0; i < this.count; i++) {
            const base = seed * 131 + i * 17;
            const o = i * STRIDE;
            let emit: number;
            let speed: number;
            if (i < jets) {
                emit = cfg.jetEmit * hash01(base + 1);
                const r = hash01(base + 2);
                speed = cfg.jetSpeed[0] + (cfg.jetSpeed[1] - cfg.jetSpeed[0]) * r * r;
            } else {
                emit = cfg.wispDuration * Math.pow((i - jets + hash01(base + 1)) / wisps, 1.7);
                speed = cfg.jetSpeed[1] * 0.5 * Math.exp(-emit / cfg.wakeFade) * (0.4 + 0.6 * hash01(base + 2));
            }
            this.seeds[o] = emit;
            this.seeds[o + 1] = speed;
            this.seeds[o + 2] = cfg.life[0] + (cfg.life[1] - cfg.life[0]) * hash01(base + 3);
            this.seeds[o + 3] = cfg.size[0] + (cfg.size[1] - cfg.size[0]) * hash01(base + 4);
            this.seeds[o + 4] = hash01(base + 5) * Math.PI * 2;
            this.seeds[o + 5] = hash01(base + 6) * Math.PI * 2;
            this.seeds[o + 6] = hash01(base + 7) * 2 - 1;
            this.seeds[o + 7] = hash01(base + 8) * 2 - 1;
        }
    }

    hide(): void {
        this.renderer.mesh.visible = false;
        this.live = 0;
    }

    /** `age` on the smoke clock since the bullet passed. */
    apply(cfg: CandleSmokeConfig, age: number): void {
        const dir = this.direction;
        const side = this.side.crossVectors(dir, this.up);
        if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
        side.normalize();
        const lift = this.lift.crossVectors(side, dir).normalize();

        const r = this.renderer;
        let live = 0;
        for (let i = 0; i < this.count; i++) {
            const o = i * STRIDE;
            const local = age - this.seeds[o];
            const life = this.seeds[o + 2];
            if (local < 0 || local >= life) {
                r.aSize[i] = 0;
                r.aAlpha[i] = 0;
                continue;
            }
            live++;
            const progress = local / life;
            const speed = this.seeds[o + 1];
            const phase = this.seeds[o + 4];

            const pull = speed * (1 - Math.exp(-cfg.drag * local)) / cfg.drag;
            const rise = cfg.rise * local + 0.5 * cfg.buoyancy * local * local;
            const curl = cfg.curl + cfg.curlGrowth * local;
            const wave = local * 3.1 + this.seeds[o] * 9 + phase;
            const spread = cfg.spread * (1 - Math.exp(-local * 5)) * (1 + speed * 0.08);
            const along = pull + Math.cos(wave * 0.8 + phase) * curl * 0.6;
            const across = this.seeds[o + 6] * spread + Math.sin(wave) * curl;
            const lifted = this.seeds[o + 7] * spread * 0.5;

            r.setPositionAt(i,
                this.origin.x + dir.x * along + side.x * across + lift.x * lifted,
                this.origin.y + dir.y * along + side.y * across + lift.y * lifted + rise,
                this.origin.z + dir.z * along + side.z * across + lift.z * lifted,
            );

            r.aSize[i] = this.seeds[o + 3] + cfg.growth * local * (1 + speed * 0.05);
            r.aRot[i] = this.seeds[o + 5] + local * (this.seeds[o + 6] * 0.8);
            const fadeIn = Math.min(1, local / 0.05);
            const fadeOut = Math.pow(1 - progress, 1.6);
            // Fast wake puffs streak thin; spreading smoke thins out.
            const thinning = 1 / ((1 + speed * 0.12) * (1 + local * 1.1));
            r.aAlpha[i] = cfg.opacity * fadeIn * fadeOut * thinning;
            const c = i * 3;
            r.aColor[c] = 0.93 - 0.2 * progress;
            r.aColor[c + 1] = 0.91 - 0.17 * progress;
            r.aColor[c + 2] = 0.89 - 0.1 * progress;
        }
        r.commit(this.count);
        r.mesh.visible = live > 0;
        this.live = live;
    }

    dispose(): void {
        this.renderer.mesh.removeFromParent();
        this.renderer.dispose();
    }

    private createRenderer(capacity: number): QuadParticleRenderer {
        const renderer = new QuadParticleRenderer({ capacity, map: this.textures.get("smoke") });
        renderer.aFrame.fill(0);
        renderer.mesh.visible = false;
        return renderer;
    }
}

export class CandleVfx implements VfxEffect {
    readonly id = "candle";
    readonly object3d: Group;
    readonly config: CandleConfig;

    /** Direction of the last blow-out in the effect's local space. */
    readonly blowDirection = new Vector3(1, 0, 0);
    /** The flame is out (or going out). */
    blown = false;

    private readonly seed: number;
    private readonly textures = new TextureProvider();

    // One set per candle, shared by the flame, the halo and every patched candle material.
    private readonly shared = {
        uTime: { value: 0 },
        uBlow: { value: 0 },
        uBlowDir: { value: new Vector3(0, 0, 1) },
        uBend: { value: 0 },
        uBendArc: { value: 0 },
        uStretch: { value: 0 },
        uCandleBend: { value: 0 },
        uCandleArc: { value: 1 },
    };
    private readonly flameBase = { uCandleBase: { value: new Vector3() }, uCandleLength: { value: 0.05 } };
    private readonly flameSize = new Vector2();
    private readonly flameMaterial: ShaderMaterial;
    private readonly haloMaterial: ShaderMaterial;
    private readonly flameGeometry: PlaneGeometry;
    private readonly haloGeometry: PlaneGeometry;
    /** Halo + flame, parented to the candle root at the wick tip. */
    private readonly flame: Group;
    private readonly smoke: CandleSmoke;

    private candleRoot: Object3D | null = null;
    private bent: BentMaterial[] = [];
    /** Wick tip and candle base height in the candle root's frame. */
    private readonly wickTip = new Vector3();
    private baseY = 0;

    private standIn: Group | null = null;
    private standInKey = "";
    private standInMaterials: MeshStandardMaterial[] = [];

    private looping = false;
    private waited = 0;
    private worldAge = 0;
    private screenAge = 0;
    private worldTime = 0;

    private readonly worldDir = new Vector3();
    private readonly wick = new Vector3();

    constructor(rawConfig?: unknown, options: CandleVfxOptions = {}) {
        const { config, issues } = normalizeCandleConfig(rawConfig);
        issues.report("CandleVfx");
        this.config = config;
        this.seed = options.seed ?? 1;

        this.object3d = new Group();
        this.object3d.name = "vfx:candle";

        this.flameGeometry = new PlaneGeometry(1, 1, 1, FLAME_SEGMENTS);
        this.flameGeometry.translate(0, 0.5, 0);
        this.haloGeometry = new PlaneGeometry(1, 1);
        this.flameMaterial = additive(FLAME_VERTEX, FLAME_FRAGMENT, { ...this.shared, ...this.flameBase, uSize: { value: this.flameSize } });
        this.haloMaterial = additive(HALO_VERTEX, HALO_FRAGMENT, {
            ...this.shared,
            ...this.flameBase,
            uSize: { value: config.flame.haloSize },
            uLift: { value: config.flame.haloLift },
        });
        const flame = new Mesh(this.flameGeometry, this.flameMaterial);
        const halo = new Mesh(this.haloGeometry, this.haloMaterial);
        // The halo draws first so the flame body adds on top of it.
        halo.renderOrder = 1;
        flame.renderOrder = 2;
        flame.frustumCulled = false;
        halo.frustumCulled = false;
        this.flame = new Group();
        this.flame.name = "candle:flame";
        this.flame.add(halo, flame);

        this.smoke = new CandleSmoke(this.textures, Math.max(8, Math.round(config.smoke.count * Math.max(0.1, config.smoke.intensity))));
        this.object3d.add(this.smoke.mesh);
        this.smoke.bake(config.smoke, this.seed);

        this.attach(null);
        this.pose(-1, 0, 0);
    }

    get enabled(): boolean {
        return this.config.enabled;
    }

    set enabled(v: boolean) {
        this.config.enabled = v;
        if (!v) {
            this.flame.visible = false;
            this.smoke.hide();
        }
    }

    get activeCount(): number {
        return this.smoke.live + (this.flame.visible ? 1 : 0);
    }

    /**
     * Puts the flame on a real candle (a model whose highest point is the wick), or back on the
     * stand-in with `null`. The model's materials are patched to bend with the wake until the next
     * `attach` or `dispose`.
     */
    attach(root: Object3D | null): void {
        this.unrig();
        if (root) {
            this.standIn?.removeFromParent();
        } else {
            root = this.buildStandIn();
            this.object3d.add(root);
        }
        this.rig(root);
    }

    /** The bullet passes now. `direction` is its flight in the effect's local space; default `blowout.yaw`. */
    blowOut(direction?: Vector3 | null): void {
        if (direction && direction.lengthSq() > 1e-12) {
            this.blowDirection.copy(direction).normalize();
        } else {
            const yaw = this.config.blowout.yaw * MathUtils.DEG2RAD;
            this.blowDirection.set(Math.sin(yaw), 0, Math.cos(yaw));
        }
        this.smoke.bake(this.config.smoke, this.seed);
        this.blown = true;
        this.worldAge = 0;
        this.screenAge = 0;
        this.waited = 0;
    }

    /** Loops the demo: burn `demo.wait`, blow out, relight after `demo.replay`. */
    start(): void {
        this.looping = true;
    }

    stop(): void {
        this.looping = false;
    }

    /** Blows the candle out; the position is ignored — the candle goes out where it stands. */
    burst(_position?: Vector3 | null): void {
        this.blowOut();
    }

    update(dt: number): void {
        if (dt <= 0) return;
        if (this.blown) {
            const world = dt * this.config.demo.bulletTime;
            this.worldAge += world;
            this.worldTime += world;
            this.screenAge += dt;
            if (this.looping && this.screenAge >= this.config.demo.replay) this.relight();
        } else {
            this.worldTime += dt;
            if (this.looping && (this.waited += dt) >= this.config.demo.wait) this.blowOut();
        }
        this.pose(this.blown ? this.worldAge : -1, this.screenAge, this.worldTime);
    }

    /**
     * The whole effect at one moment. `worldAge` < 0: the bullet has not passed, the flame burns.
     * Uses the last `blowOut` direction.
     */
    pose(worldAge: number, screenAge: number, worldTime: number): void {
        if (!this.config.enabled || !this.candleRoot) {
            this.flame.visible = false;
            this.smoke.hide();
            return;
        }
        this.placeFlame();
        const fired = worldAge >= 0;
        const smokeAge = fired ? Math.max(0, worldAge) + Math.max(0, screenAge) * this.config.blowout.smokeScreenRate : 0;
        this.worldDir.copy(this.blowDirection).transformDirection(this.object3d.matrixWorld);
        this.flame.visible = this.setBlowout(smokeAge, this.worldDir);
        // The flicker runs on the world clock: it freezes in bullet time.
        this.shared.uTime.value = worldTime;

        if (!fired || this.config.smoke.intensity <= 0) {
            this.smoke.hide();
            return;
        }
        this.candleRoot.localToWorld(this.wick.copy(this.wickTip));
        this.object3d.worldToLocal(this.smoke.origin.copy(this.wick));
        this.smoke.direction.copy(this.blowDirection);
        this.smoke.apply(this.config.smoke, smokeAge);
    }

    /** Relights the candle and clears the smoke. */
    reset(): void {
        this.relight();
        this.pose(-1, 0, this.worldTime);
    }

    /** Re-reads what the config changes outside `pose`: the stand-in's size, the smoke's seeds. */
    applyConfig(): void {
        if (this.standIn?.parent === this.object3d && this.standInKey !== this.standInSignature()) this.attach(null);
        else this.paintStandIn();
        this.smoke.bake(this.config.smoke, this.seed);
    }

    dispose(): void {
        this.unrig();
        this.disposeStandIn();
        this.object3d.removeFromParent();
        this.object3d.clear();
        this.flameGeometry.dispose();
        this.haloGeometry.dispose();
        this.flameMaterial.dispose();
        this.haloMaterial.dispose();
        this.smoke.dispose();
        this.textures.dispose();
    }

    private relight(): void {
        this.blown = false;
        this.worldAge = 0;
        this.screenAge = 0;
        this.waited = 0;
    }

    /**
     * The bullet's wake bends the candle and its flame away in an arc, then tears the flame off.
     * `age` is the smoke clock since the bullet passed (0 before it); `direction` the bullet's
     * world flight. Returns false once the flame is gone.
     */
    private setBlowout(age: number, direction: Vector3): boolean {
        const b = this.config.blowout;
        const u = this.shared;
        const linear = age <= 0 ? 0 : b.bendTime > 0 ? Math.min(1, age / b.bendTime) : 1;
        const bend = 1 - (1 - linear) ** 3;
        const fade = age <= b.fadeStart ? 0 : b.fadeTime > 0 ? Math.min(1, (age - b.fadeStart) / b.fadeTime) : 1;
        u.uBlow.value = fade;
        u.uBlowDir.value.copy(direction);
        u.uBend.value = b.bendAngle * MathUtils.DEG2RAD * bend;
        u.uBendArc.value = b.bendArc;
        u.uStretch.value = b.bendStretch * bend;
        const back = b.candleReturnTime > 0 ? MathUtils.smoothstep(age - b.bendTime, 0, b.candleReturnTime) : 0;
        u.uCandleBend.value = b.candleBendAngle * MathUtils.DEG2RAD * bend * (1 - back);
        u.uCandleArc.value = b.candleBendArc;
        return fade < 1;
    }

    private placeFlame(): void {
        const f = this.config.flame;
        this.flameSize.set(f.width, f.height);
        this.haloMaterial.uniforms.uSize.value = f.haloSize;
        this.haloMaterial.uniforms.uLift.value = f.haloLift;
        this.flame.position.set(this.wickTip.x, this.wickTip.y - f.sink, this.wickTip.z);
        this.flameBase.uCandleBase.value.set(0, this.baseY - this.wickTip.y + f.sink, 0);
        this.flameBase.uCandleLength.value = this.wickTip.y - this.baseY;
    }

    /** Finds the wick and the candle in `root`, patches the candle to bend and stands the flame on it. One-off. */
    private rig(root: Object3D): void {
        root.updateWorldMatrix(true, true);
        const toRoot = new Matrix4().copy(root.matrixWorld).invert();
        const meshes: Mesh[] = [];
        root.traverse((child) => {
            if ((child as Mesh).isMesh) meshes.push(child as Mesh);
        });
        const frames = meshes.map((mesh) => new Matrix4().multiplyMatrices(toRoot, mesh.matrixWorld));

        // The wick is the highest point; its tip is the average of the vertices within a few millimetres of it.
        let maxY = -Infinity;
        eachVertex(meshes, frames, (v) => { maxY = Math.max(maxY, v.y); });
        if (!Number.isFinite(maxY)) maxY = 0;
        let count = 0;
        let sumX = 0;
        let sumZ = 0;
        eachVertex(meshes, frames, (v) => {
            if (v.y > maxY - 0.003) {
                sumX += v.x;
                sumZ += v.z;
                count++;
            }
        });
        const tip = this.wickTip.set(sumX / Math.max(1, count), maxY, sumZ / Math.max(1, count));

        // The candle's base is the lowest vertex reached going down from the wick before one strays off its axis.
        let ceiling = -Infinity;
        eachVertex(meshes, frames, (v) => {
            if (Math.hypot(v.x - tip.x, v.z - tip.z) > CANDLE_MAX_RADIUS) ceiling = Math.max(ceiling, v.y);
        });
        let baseY = tip.y;
        eachVertex(meshes, frames, (v) => {
            if (Math.hypot(v.x - tip.x, v.z - tip.z) <= CANDLE_MAX_RADIUS && v.y > ceiling) baseY = Math.min(baseY, v.y);
        });
        this.baseY = baseY;

        for (let m = 0; m < meshes.length; m++) {
            const mesh = meshes[m];
            mesh.geometry.computeBoundingBox();
            const box = mesh.geometry.boundingBox!.clone().applyMatrix4(frames[m]);
            if (box.max.y <= baseY) continue;
            const toLocal = frames[m].clone().invert();
            const base = new Vector3(tip.x, baseY, tip.z).applyMatrix4(toLocal);
            const localTip = tip.clone().applyMatrix4(toLocal);
            for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
                this.bendCandle(material, base, localTip.y - base.y);
            }
        }

        this.candleRoot = root;
        root.add(this.flame);
        this.placeFlame();
    }

    private bendCandle(material: Material, base: Vector3, length: number): void {
        if (!this.bent.some((b) => b.material === material)) {
            this.bent.push({ material, onBeforeCompile: material.onBeforeCompile, customProgramCacheKey: material.customProgramCacheKey });
        }
        const own = { uCandleBase: { value: base }, uCandleLength: { value: length } };
        const shared = this.shared;
        material.onBeforeCompile = (shader) => {
            Object.assign(shader.uniforms, shared, own);
            shader.vertexShader = shader.vertexShader
                .replace("void main() {", `${CANDLE_BEND}\nvoid main() {`)
                .replace("#include <begin_vertex>", "#include <begin_vertex>\nfloat candleAngle;\ntransformed = candleBend(transformed, candleSide(), candleAngle);");
        };
        material.customProgramCacheKey = () => "candleBend";
        material.needsUpdate = true;
    }

    private unrig(): void {
        for (const b of this.bent) {
            b.material.onBeforeCompile = b.onBeforeCompile;
            b.material.customProgramCacheKey = b.customProgramCacheKey;
            b.material.needsUpdate = true;
        }
        this.bent = [];
        this.flame.removeFromParent();
        this.candleRoot = null;
    }

    private standInSignature(): string {
        const c = this.config.candle;
        return `${c.height}:${c.radius}:${c.wickHeight}:${c.wickRadius}`;
    }

    /** A plain candle standing on the effect's origin, with a wick on top. */
    private buildStandIn(): Group {
        const key = this.standInSignature();
        if (this.standIn && this.standInKey === key) {
            this.paintStandIn();
            return this.standIn;
        }
        this.disposeStandIn();
        const c = this.config.candle;
        const wax = new MeshStandardMaterial({ roughness: 0.6 });
        const wick = new MeshStandardMaterial({ roughness: 0.9 });
        // Height segments: the bend moves vertices, it cannot curve a single tall face.
        const body = new Mesh(new CylinderGeometry(c.radius, c.radius, c.height, 16, 24), wax);
        body.position.y = c.height / 2;
        const thread = new Mesh(new CylinderGeometry(c.wickRadius, c.wickRadius, c.wickHeight, 6, 3), wick);
        thread.position.y = c.height + c.wickHeight / 2;
        const group = new Group();
        group.name = "candle:stand-in";
        group.add(body, thread);
        this.standIn = group;
        this.standInKey = key;
        this.standInMaterials = [wax, wick];
        this.paintStandIn();
        return group;
    }

    private paintStandIn(): void {
        if (this.standInMaterials.length < 2) return;
        this.standInMaterials[0].color.set(this.config.candle.color);
        this.standInMaterials[1].color.set(this.config.candle.wickColor);
    }

    private disposeStandIn(): void {
        if (!this.standIn) return;
        this.standIn.removeFromParent();
        this.standIn.traverse((child) => (child as Mesh).geometry?.dispose());
        for (const material of this.standInMaterials) material.dispose();
        this.standIn = null;
        this.standInMaterials = [];
        this.standInKey = "";
    }
}
