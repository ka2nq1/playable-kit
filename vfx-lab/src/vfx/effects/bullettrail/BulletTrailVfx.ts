/**
 * The trail a round leaves in the air: a hot core inside a soft glow, stretched along the path the
 * round actually flew, shedding sparks, with a cone of disturbed air around the round itself.
 *
 * Nothing here is simulated. The whole frame is a function of where the round is along its path
 * and of the world clock — `pose(path, travelled, worldTime, screenTime)` — so a host that scrubs
 * a slow-motion shot back and forth (a bullet cinematic) gets the same frame for the same moment
 * every time, and a near-freeze keeps the trail exactly as long as at full speed. The screen clock
 * only crawls the patches and spins the wake, so a frozen frame still breathes.
 *
 * Geometry lives in world space: the path is sampled in world units and the shaders ignore the
 * object's own transform. `object3d` is only the container (and the origin of the demo flight).
 *
 * Three draw calls, all additive: the ribbon (camera-facing around the path's tangent, built in the
 * vertex shader), the sparks (instanced quads), the wake (an open cone shaded by its silhouette).
 *
 *     trail.pose(path, metresFlown, worldSeconds, screenSeconds);  // the host drives it
 *     trail.hide();                                                // no shot in the air
 *
 * Without a host driving it, `start()` holds the round still at the object's origin, heading along
 * its local X, while the air streams past and the trail plays on and on — what the lab and the
 * editors show; `burst()` flies one straight shot past instead. The round shown is the sniper
 * playables' own bullet (`round.ts`).
 */

import {
    AdditiveBlending,
    BufferAttribute,
    BufferGeometry,
    Color,
    DoubleSide,
    DynamicDrawUsage,
    Group,
    InstancedBufferGeometry,
    Material,
    Mesh,
    Quaternion,
    ShaderMaterial,
    Vector3,
} from "three";
import { resolveColor } from "../../core/colorCache";
import { addInstancedAttribute, createQuadGeometry, flushPrefix } from "../../core/instancing";
import type { VfxEffect } from "../../core/VfxEffect";
import { MAX_SEGMENTS, MAX_SPARKS, normalizeBulletTrailConfig, type BulletTrailConfig } from "./config";
import { createBulletRoundMesh } from "./round";

/** The flight the trail follows. Distances are arc length in metres from the muzzle. */
export interface BulletTrailPath {
    readonly length: number;
    /** World metres per world second: when each point was passed, for the sparks' ages. */
    readonly metresPerSecond: number;
    pointAt(distance: number, out: Vector3): Vector3;
}

export interface BulletTrailVfxOptions {
    seed?: number;
}

const NOISE = /* glsl */ `
float hash1(float n) { return fract(sin(n) * 43758.5453123); }
float noise1(float x) {
    float i = floor(x);
    float f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(hash1(i), hash1(i + 1.0), f);
}
`;

const RIBBON_VERTEX = /* glsl */ `
attribute vec3 aTangent;
// x: metres behind the round, y: path distance (noise is anchored to the air, not to the round)
attribute vec2 aAlong;
attribute float aSide;

uniform float uLength;
uniform float uWidth;
uniform float uTaper;
uniform float uWobble;
uniform float uMinScreen;

varying float vSide;
varying float vK;
varying float vS;
varying float vBehind;
varying float vThin;
varying float vDepth;

${NOISE}

void main() {
    vec3 c = position;
    float k = clamp(aAlong.x / uLength, 0.0, 1.0);

    // Faces the camera around the tangent. Looking straight down the path the cross product
    // vanishes; any side then is as good as another, the ribbon is edge-on either way.
    vec3 side = cross(aTangent, cameraPosition - c);
    float sl = length(side);
    side = sl > 1e-6 ? side / sl : vec3(0.0, 1.0, 0.0);
    vec3 up = cross(side, aTangent);

    // The older the air, the further it has drifted: none at the round, full at the tail.
    float n1 = noise1(aAlong.y * 0.35) - 0.5;
    float n2 = noise1(aAlong.y * 0.35 + 41.0) - 0.5;
    c += (side * n1 + up * n2) * 2.0 * uWobble * k;

    float width = uWidth * mix(1.0, uTaper, k);
    vec4 mv = viewMatrix * vec4(c, 1.0);
    // projectionMatrix[1][1] = 1 / tan(fov / 2): world size of the viewport height at this depth.
    float floorWidth = uMinScreen * 2.0 * max(-mv.z, 1e-4) / projectionMatrix[1][1];
    float drawn = max(width, floorWidth);
    // A floored line is drawn wider than it is, so it is dimmed to the same total light.
    vThin = width / drawn;
    vDepth = -mv.z;

    vSide = aSide;
    vK = k;
    vS = aAlong.y;
    vBehind = aAlong.x;
    gl_Position = projectionMatrix * viewMatrix * vec4(c + side * aSide * drawn * 0.5, 1.0);
}
`;

const RIBBON_FRAGMENT = /* glsl */ `
uniform vec3 uCoreColor;
uniform vec3 uGlowColor;
uniform float uCoreWidth;
uniform float uGlow;
uniform float uIntensity;
uniform float uFade;
uniform float uHeadSoft;
uniform float uBreakup;
uniform float uBreakupScale;
uniform float uShimmer;
uniform float uTime;
uniform float uNearFade;

varying float vSide;
varying float vK;
varying float vS;
varying float vBehind;
varying float vThin;
varying float vDepth;

${NOISE}

void main() {
    float a = abs(vSide);
    float core = 1.0 - smoothstep(uCoreWidth * 0.5, uCoreWidth, a);
    float glow = exp(-a * a * 5.0) * (1.0 - a);

    float along = pow(1.0 - vK, uFade) * smoothstep(0.0, uHeadSoft, vBehind);
    // Where the trail runs past the lens it would fill the frame with a blown-out bar.
    along *= smoothstep(uNearFade * 0.25, uNearFade, vDepth);

    float x = vS * uBreakupScale;
    float n = noise1(x - uTime * uShimmer * 0.37) * 0.6 + noise1(x * 2.7 + uTime * uShimmer) * 0.4;
    float patches = mix(1.0, smoothstep(0.2, 0.8, n) * 1.6, uBreakup);

    // The core burns toward white: what reads as a light rather than a coloured line.
    vec3 color = uGlowColor * glow * uGlow + mix(uCoreColor, vec3(1.0), core * 0.35) * core;
    color *= uIntensity * along * patches * vThin;
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
}
`;

const SPARK_VERTEX = /* glsl */ `
attribute vec3 aPos;
// x: world size, y: brightness
attribute vec2 aLook;

uniform float uMinScreen;

varying vec2 vUv;
varying float vBright;

void main() {
    vUv = uv;
    vec4 mv = viewMatrix * vec4(aPos, 1.0);
    float floorSize = uMinScreen * 2.0 * max(-mv.z, 1e-4) / projectionMatrix[1][1];
    float size = max(aLook.x, floorSize);
    vBright = aLook.y * (aLook.x / size) * (aLook.x / size);
    mv.xy += position.xy * size * 2.0;
    gl_Position = projectionMatrix * mv;
}
`;

const SPARK_FRAGMENT = /* glsl */ `
uniform vec3 uColor;

varying vec2 vUv;
varying float vBright;

void main() {
    vec2 d = vUv * 2.0 - 1.0;
    float r2 = dot(d, d);
    float core = exp(-r2 * 14.0);
    float halo = exp(-r2 * 3.0) * 0.25;
    float a = (core + halo) * vBright;
    if (a <= 0.002) discard;
    gl_FragColor = vec4(mix(uColor, vec3(1.0), core * 0.5) * a, 1.0);
    #include <colorspace_fragment>
}
`;

const WAKE_VERTEX = /* glsl */ `
uniform vec3 uHead;
uniform vec3 uDir;
uniform float uLength;
uniform float uR0;
uniform float uR1;

varying float vT;
varying float vU;
varying vec3 vNormal;
varying vec3 vView;

void main() {
    vec3 ref = abs(uDir.y) > 0.99 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
    vec3 right = normalize(cross(uDir, ref));
    vec3 up = cross(right, uDir);
    float t = position.y;
    // sqrt: the cone opens fast right behind the round and then barely, like a shock cone.
    float r = mix(uR0, uR1, sqrt(t));
    vec3 radial = right * position.x + up * position.z;
    vec3 p = uHead - uDir * (t * uLength) + radial * r;
    vNormal = radial;
    vView = cameraPosition - p;
    vT = t;
    vU = uv.x;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const WAKE_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uDir;
uniform float uIntensity;
uniform float uSharpness;
uniform float uStreaks;
uniform float uTwist;
uniform float uTime;

varying float vT;
varying float vU;
varying vec3 vNormal;
varying vec3 vView;

void main() {
    // Only the silhouette of the cone shows: air is seen where you look through more of it.
    vec3 view = normalize(vView);
    float edge = pow(1.0 - abs(dot(normalize(vNormal), view)), uSharpness);
    // Seen down its axis every point of a cone is silhouette; real air shows nothing from there.
    edge *= 1.0 - pow(abs(dot(view, uDir)), 3.0);
    float swirl = 0.5 + 0.5 * sin((vU * uStreaks + vT * uTwist) * 6.2831853 - uTime * 3.0);
    swirl *= swirl * swirl;
    float along = smoothstep(0.0, 0.12, vT) * pow(1.0 - vT, 1.5);
    float a = uIntensity * edge * mix(0.3, 1.0, swirl) * along;
    gl_FragColor = vec4(uColor * a, 1.0);
    #include <colorspace_fragment>
}
`;

const WAKE_RADIAL = 24;
const ROUND_AXIS = new Vector3(0, 1, 0);
const WAKE_RINGS = 8;

function hash(n: number): number {
    const x = Math.sin(n) * 43758.5453123;
    return x - Math.floor(x);
}

function additive(vertexShader: string, fragmentShader: string, uniforms: Record<string, { value: unknown }>): ShaderMaterial {
    return new ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: AdditiveBlending,
        side: DoubleSide,
        // Double-sided transparent draws twice otherwise, and additive light would land twice.
        forceSinglePass: true,
    });
}

/** The demo's straight flight, in world space, re-seated on every burst. */
class LinePath implements BulletTrailPath {
    readonly from = new Vector3();
    readonly to = new Vector3();
    length = 1;
    metresPerSecond = 1;

    pointAt(distance: number, out: Vector3): Vector3 {
        return out.lerpVectors(this.from, this.to, Math.min(1, Math.max(0, distance / this.length)));
    }
}

/**
 * The hovering demo: the round holds still at `centre` and the path slides back under it, so the
 * air (the noise is anchored to path distance), the sparks and the wake stream past a round that
 * never moves. Endless: `length` never runs out.
 */
class HoverPath implements BulletTrailPath {
    readonly centre = new Vector3();
    readonly dir = new Vector3(1, 0, 0);
    readonly length = Infinity;
    metresPerSecond = 1;
    /** Path distance at the round. */
    head = 0;

    pointAt(distance: number, out: Vector3): Vector3 {
        return out.copy(this.centre).addScaledVector(this.dir, distance - this.head);
    }
}

/** Past this many metres the hover starts over: float32 noise along the path gets coarse. */
const HOVER_WRAP = 50000;

export class BulletTrailVfx implements VfxEffect {
    readonly id = "bullettrail";
    readonly object3d: Group;
    readonly config: BulletTrailConfig;

    /** Where the round is after the last pose, and which way it flies. */
    readonly roundPosition = new Vector3();
    readonly roundDirection = new Vector3(1, 0, 0);
    /** The round is in the air (not past the end of its path). */
    flying = false;

    private readonly seed: number;
    private readonly ribbon: Mesh;
    private readonly ribbonMaterial: ShaderMaterial;
    private readonly ribbonGeometry: BufferGeometry;
    private readonly centers: BufferAttribute;
    private readonly tangents: BufferAttribute;
    private readonly alongs: BufferAttribute;
    private readonly samples = new Float32Array((MAX_SEGMENTS + 1) * 3);

    private readonly sparks: Mesh;
    private readonly sparkMaterial: ShaderMaterial;
    private readonly sparkGeometry: InstancedBufferGeometry;
    private readonly sparkPositions: ReturnType<typeof addInstancedAttribute>;
    private readonly sparkLooks: ReturnType<typeof addInstancedAttribute>;
    private sparkCount = 0;

    private readonly wake: Mesh;
    private readonly wakeMaterial: ShaderMaterial;

    // The round, shown on demo flights only: a host draws its own round.
    private readonly round: Group;
    private readonly turn = new Quaternion();

    private readonly demoPath = new LinePath();
    private readonly hoverPath = new HoverPath();
    private readonly demoCentre = new Vector3();
    private demoActive = false;
    private hovering = false;
    /** A fly-by interrupted the hover: it comes back `demo.pause` after the shot. */
    private resumeHover = false;
    private hoverWorld = 0;
    private demoWorld = 0;
    private demoWait = 0;
    private demoEnd = 0;
    private screenClock = 0;

    private readonly p = new Vector3();
    private readonly q = new Vector3();
    private readonly dir = new Vector3();

    constructor(rawConfig?: unknown, options: BulletTrailVfxOptions = {}) {
        const { config, issues } = normalizeBulletTrailConfig(rawConfig);
        issues.report("BulletTrailVfx");
        this.config = config;
        this.seed = options.seed ?? 1;

        this.object3d = new Group();
        this.object3d.name = "vfx:bullettrail";

        const vertices = (MAX_SEGMENTS + 1) * 2;
        this.ribbonGeometry = new BufferGeometry();
        this.centers = new BufferAttribute(new Float32Array(vertices * 3), 3).setUsage(DynamicDrawUsage);
        this.tangents = new BufferAttribute(new Float32Array(vertices * 3), 3).setUsage(DynamicDrawUsage);
        this.alongs = new BufferAttribute(new Float32Array(vertices * 2), 2).setUsage(DynamicDrawUsage);
        const sides = new Float32Array(vertices);
        for (let i = 0; i < vertices; i++) sides[i] = i % 2 === 0 ? -1 : 1;
        const index: number[] = [];
        for (let i = 0; i < MAX_SEGMENTS; i++) {
            const a = i * 2;
            index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
        this.ribbonGeometry.setAttribute("position", this.centers);
        this.ribbonGeometry.setAttribute("aTangent", this.tangents);
        this.ribbonGeometry.setAttribute("aAlong", this.alongs);
        this.ribbonGeometry.setAttribute("aSide", new BufferAttribute(sides, 1));
        this.ribbonGeometry.setIndex(index);
        this.ribbonMaterial = additive(RIBBON_VERTEX, RIBBON_FRAGMENT, {
            uLength: { value: 1 },
            uWidth: { value: 0.03 },
            uTaper: { value: 1 },
            uWobble: { value: 0 },
            uMinScreen: { value: 0 },
            uCoreColor: { value: resolveColor("#ffffff").clone() },
            uGlowColor: { value: resolveColor("#ffffff").clone() },
            uCoreWidth: { value: 0.2 },
            uGlow: { value: 1 },
            uIntensity: { value: 1 },
            uFade: { value: 1 },
            uHeadSoft: { value: 0.05 },
            uBreakup: { value: 0 },
            uBreakupScale: { value: 1 },
            uShimmer: { value: 0 },
            uTime: { value: 0 },
            uNearFade: { value: 1 },
        });
        this.ribbon = new Mesh(this.ribbonGeometry, this.ribbonMaterial);

        this.sparkGeometry = createQuadGeometry();
        this.sparkPositions = addInstancedAttribute(this.sparkGeometry, "aPos", MAX_SPARKS, 3);
        this.sparkLooks = addInstancedAttribute(this.sparkGeometry, "aLook", MAX_SPARKS, 2);
        this.sparkMaterial = additive(SPARK_VERTEX, SPARK_FRAGMENT, {
            uColor: { value: resolveColor("#ffffff").clone() },
            uMinScreen: { value: 0 },
        });
        this.sparks = new Mesh(this.sparkGeometry, this.sparkMaterial);

        this.wakeMaterial = additive(WAKE_VERTEX, WAKE_FRAGMENT, {
            uHead: { value: new Vector3() },
            uDir: { value: new Vector3(1, 0, 0) },
            uLength: { value: 0.4 },
            uR0: { value: 0 },
            uR1: { value: 0.05 },
            uColor: { value: resolveColor("#ffffff").clone() },
            uIntensity: { value: 0 },
            uSharpness: { value: 2 },
            uStreaks: { value: 7 },
            uTwist: { value: 0 },
            uTime: { value: 0 },
        });
        this.wake = new Mesh(createWakeGeometry(), this.wakeMaterial);

        this.round = new Group();
        this.round.add(createBulletRoundMesh());
        this.round.visible = false;
        this.object3d.add(this.round);

        // Every vertex is placed in the shaders, in world space: bounds and transforms mean nothing.
        for (const mesh of [this.ribbon, this.sparks, this.wake]) {
            mesh.frustumCulled = false;
            mesh.matrixAutoUpdate = false;
            mesh.visible = false;
            mesh.renderOrder = 10;
            this.object3d.add(mesh);
        }
    }

    get enabled(): boolean {
        return this.config.enabled;
    }

    set enabled(v: boolean) {
        this.config.enabled = v;
        if (!v) this.hide();
    }

    get activeCount(): number {
        return this.sparkCount + (this.ribbon.visible ? 1 : 0);
    }

    /**
     * The trail as it stands when the round has flown `travelled` metres along `path`. Past the
     * path's end the round is gone and the trail drains into the end point. `worldTime` is world
     * seconds since the shot, on the same clock as `travelled` (`travelled = worldTime × speed`
     * while in the air); `screenTime` only animates the shimmer.
     */
    pose(path: BulletTrailPath, travelled: number, worldTime: number, screenTime: number): void {
        if (!this.config.enabled || path.length <= 0 || travelled <= 0) {
            this.hide();
            return;
        }
        this.flying = travelled <= path.length;
        this.round.visible = false;
        this.placeRound(path, travelled);
        this.poseRibbon(path, travelled, screenTime);
        this.poseSparks(path, travelled, worldTime);
        this.poseWake(screenTime);
    }

    /** A demo flight or the hover is running. */
    get demoRunning(): boolean {
        return this.hovering || this.demoActive || this.resumeHover;
    }

    hide(): void {
        this.round.visible = false;
        this.ribbon.visible = false;
        this.sparks.visible = false;
        this.wake.visible = false;
        this.sparkCount = 0;
        this.flying = false;
    }

    /**
     * Holds the round still at the origin (local), heading along local X, with the trail playing
     * behind it until `stop()`. It starts a whole trail in, not at the muzzle.
     */
    start(): void {
        this.demoActive = false;
        this.resumeHover = false;
        this.hovering = true;
        this.hoverWorld = 0;
    }

    stop(): void {
        this.hovering = false;
        this.resumeHover = false;
    }

    /** One demo flight across the effect's local X, centred on `position` (local) or the origin. */
    burst(position?: Vector3 | null): void {
        if (!this.config.enabled) return;
        if (this.hovering) this.resumeHover = true;
        this.hovering = false;
        const demo = this.config.demo;
        this.demoCentre.copy(position ?? this.p.set(0, 0, 0));
        this.object3d.updateWorldMatrix(true, false);
        this.demoPath.from.set(this.demoCentre.x - demo.distance / 2, this.demoCentre.y, this.demoCentre.z);
        this.demoPath.to.set(this.demoCentre.x + demo.distance / 2, this.demoCentre.y, this.demoCentre.z);
        this.object3d.localToWorld(this.demoPath.from);
        this.object3d.localToWorld(this.demoPath.to);
        this.demoPath.length = Math.max(1e-3, this.demoPath.from.distanceTo(this.demoPath.to));
        this.demoPath.metresPerSecond = demo.speed;
        this.demoActive = true;
        this.demoWorld = 0;
        this.demoWait = 0;
        this.demoEnd = 0;
    }

    update(dt: number): void {
        if (dt <= 0) return;
        this.screenClock += dt;
        if (this.hovering) {
            this.updateHover(dt);
            return;
        }
        if (!this.demoActive) {
            if (this.resumeHover && (this.demoWait += dt) >= this.config.demo.pause) this.start();
            return;
        }
        const demo = this.config.demo;
        this.demoWorld += Math.min(dt, 0.1) * demo.timeScale;
        const travelled = this.demoWorld * this.demoPath.metresPerSecond;
        // Past the end the demo lingers a moment on the trail rather than waiting for it to drain.
        if (travelled > this.demoPath.length && (this.demoEnd += dt) > 0.5) {
            this.demoActive = false;
            this.demoWait = 0;
            this.hide();
            return;
        }
        this.pose(this.demoPath, travelled, this.demoWorld, this.screenClock);
        this.showRound();
    }

    private updateHover(dt: number): void {
        if (!this.config.enabled) {
            this.hide();
            return;
        }
        const demo = this.config.demo;
        const path = this.hoverPath;
        const speed = Math.max(1e-3, demo.speed);
        const lead = this.config.trail.length + this.config.trail.gap + 1;
        this.hoverWorld += Math.min(dt, 0.1) * demo.timeScale;
        let travelled = lead + this.hoverWorld * speed;
        if (travelled > HOVER_WRAP) {
            this.hoverWorld = 0;
            travelled = lead;
        }
        this.object3d.updateWorldMatrix(true, false);
        this.object3d.localToWorld(path.centre.set(0, 0, 0));
        path.dir.set(1, 0, 0).transformDirection(this.object3d.matrixWorld);
        path.metresPerSecond = speed;
        path.head = travelled;
        this.pose(path, travelled, travelled / speed, this.screenClock);
        this.showRound();
    }

    private showRound(): void {
        this.round.visible = this.flying && this.config.demo.round;
        if (this.round.visible) {
            this.round.position.copy(this.roundPosition);
            this.object3d.worldToLocal(this.round.position);
            this.round.quaternion.copy(this.turn.setFromUnitVectors(ROUND_AXIS, this.roundDirection));
        }
    }

    reset(): void {
        this.hovering = false;
        this.resumeHover = false;
        this.demoActive = false;
        this.demoWait = 0;
        this.hide();
    }

    dispose(): void {
        this.object3d.removeFromParent();
        this.object3d.clear();
        this.ribbonGeometry.dispose();
        this.ribbonMaterial.dispose();
        this.sparkGeometry.dispose();
        this.sparkMaterial.dispose();
        this.wake.geometry.dispose();
        this.wakeMaterial.dispose();
        this.round.traverse((child) => {
            (child as Mesh).geometry?.dispose();
            ((child as Mesh).material as Material | undefined)?.dispose?.();
        });
    }

    private placeRound(path: BulletTrailPath, travelled: number): void {
        const at = Math.min(travelled, path.length);
        path.pointAt(at, this.roundPosition);
        // A short chord rather than a tangent: the path only promises points.
        const step = Math.min(0.05, path.length);
        if (at >= step) path.pointAt(at - step, this.q).subVectors(this.roundPosition, this.q);
        else path.pointAt(step, this.q).sub(this.roundPosition);
        if (this.q.lengthSq() > 1e-12) this.roundDirection.copy(this.q).normalize();
    }

    private poseRibbon(path: BulletTrailPath, travelled: number, screenTime: number): void {
        const c = this.config.trail;
        const headBase = travelled - c.gap;
        const head = Math.min(headBase, path.length);
        const tail = Math.max(0, headBase - c.length);
        if (head <= tail + 1e-4) {
            this.ribbon.visible = false;
            return;
        }
        const segments = Math.max(4, Math.min(MAX_SEGMENTS, Math.round(c.segments)));
        const samples = this.samples;
        for (let i = 0; i <= segments; i++) {
            path.pointAt(tail + ((head - tail) * i) / segments, this.p);
            samples[i * 3] = this.p.x;
            samples[i * 3 + 1] = this.p.y;
            samples[i * 3 + 2] = this.p.z;
        }
        const centers = this.centers.array as Float32Array;
        const tangents = this.tangents.array as Float32Array;
        const alongs = this.alongs.array as Float32Array;
        for (let i = 0; i <= segments; i++) {
            const a = Math.max(0, i - 1) * 3;
            const b = Math.min(segments, i + 1) * 3;
            this.dir.set(samples[b] - samples[a], samples[b + 1] - samples[a + 1], samples[b + 2] - samples[a + 2]);
            if (this.dir.lengthSq() > 1e-14) this.dir.normalize();
            else this.dir.copy(this.roundDirection);
            const s = tail + ((head - tail) * i) / segments;
            for (let side = 0; side < 2; side++) {
                const v = i * 2 + side;
                centers[v * 3] = samples[i * 3];
                centers[v * 3 + 1] = samples[i * 3 + 1];
                centers[v * 3 + 2] = samples[i * 3 + 2];
                tangents[v * 3] = this.dir.x;
                tangents[v * 3 + 1] = this.dir.y;
                tangents[v * 3 + 2] = this.dir.z;
                alongs[v * 2] = headBase - s;
                alongs[v * 2 + 1] = s;
            }
        }
        const used = (segments + 1) * 2;
        for (const attribute of [this.centers, this.tangents, this.alongs]) {
            attribute.clearUpdateRanges();
            attribute.addUpdateRange(0, used * attribute.itemSize);
            attribute.needsUpdate = true;
        }
        this.ribbonGeometry.setDrawRange(0, segments * 6);

        const u = this.ribbonMaterial.uniforms;
        u.uLength.value = c.length;
        u.uWidth.value = c.width;
        u.uTaper.value = c.taper;
        u.uWobble.value = c.wobble;
        u.uMinScreen.value = c.minScreenSize;
        (u.uCoreColor.value as Color).copy(resolveColor(c.coreColor));
        (u.uGlowColor.value as Color).copy(resolveColor(c.glowColor));
        u.uCoreWidth.value = Math.max(0.01, c.coreWidth);
        u.uGlow.value = c.glow;
        u.uIntensity.value = c.intensity;
        u.uFade.value = c.fade;
        u.uHeadSoft.value = Math.max(1e-4, c.headSoft);
        u.uBreakup.value = c.breakup;
        u.uBreakupScale.value = c.breakupScale;
        u.uShimmer.value = c.shimmer;
        u.uTime.value = screenTime;
        u.uNearFade.value = Math.max(1e-3, c.nearFade);
        this.ribbon.visible = true;
    }

    /**
     * Spark k is shed at a hashed point of the k-th slice of the path, the moment the round
     * passes it, and lives a hashed share of `life`. Only slices passed within the longest life
     * can hold a live spark, so the loop walks back from the round over just those.
     */
    private poseSparks(path: BulletTrailPath, travelled: number, worldTime: number): void {
        const sp = this.config.sparks;
        this.sparkCount = 0;
        const limit = Math.min(MAX_SPARKS, Math.max(0, Math.round(sp.max)));
        if (!sp.enabled || sp.density <= 0 || limit === 0) {
            this.sparks.visible = false;
            return;
        }
        const spacing = 1 / sp.density;
        const speed = Math.max(1e-3, path.metresPerSecond);
        const passed = Math.min(travelled, path.length);
        const oldest = Math.max(0, (worldTime - sp.life[1]) * speed);
        const first = Math.max(0, Math.floor(oldest / spacing));
        const positions = this.sparkPositions.array;
        const looks = this.sparkLooks.array;
        for (let k = Math.floor(passed / spacing); k >= first && this.sparkCount < limit; k--) {
            const h = k * 7.137 + this.seed * 131.7;
            const s = (k + hash(h + 1)) * spacing;
            if (s > passed) continue;
            const life = sp.life[0] + (sp.life[1] - sp.life[0]) * hash(h + 2);
            const age = worldTime - s / speed;
            if (age < 0 || age >= life) continue;
            const progress = age / life;
            const z = hash(h + 3) * 2 - 1;
            const phi = hash(h + 4) * Math.PI * 2;
            const r = Math.sqrt(1 - z * z);
            const drift = sp.spread + (sp.speed[0] + (sp.speed[1] - sp.speed[0]) * hash(h + 5)) * age;
            path.pointAt(s, this.p);
            const o = this.sparkCount * 3;
            positions[o] = this.p.x + r * Math.cos(phi) * drift;
            positions[o + 1] = this.p.y + z * drift - 0.5 * sp.gravity * age * age;
            positions[o + 2] = this.p.z + r * Math.sin(phi) * drift;
            const l = this.sparkCount * 2;
            looks[l] = (sp.size[0] + (sp.size[1] - sp.size[0]) * hash(h + 6)) * (1 - 0.5 * progress);
            looks[l + 1] = sp.intensity * Math.pow(1 - progress, 1.5) * (0.55 + 0.45 * hash(h + 7));
            this.sparkCount++;
        }
        flushPrefix(this.sparkPositions.attribute, this.sparkCount);
        flushPrefix(this.sparkLooks.attribute, this.sparkCount);
        this.sparkGeometry.instanceCount = this.sparkCount;
        this.sparkMaterial.uniforms.uColor.value.copy(resolveColor(sp.color));
        this.sparkMaterial.uniforms.uMinScreen.value = sp.minScreenSize;
        this.sparks.visible = this.sparkCount > 0;
    }

    private poseWake(screenTime: number): void {
        const w = this.config.wake;
        if (!w.enabled || !this.flying || w.intensity <= 0) {
            this.wake.visible = false;
            return;
        }
        const u = this.wakeMaterial.uniforms;
        (u.uHead.value as Vector3).copy(this.roundPosition).addScaledVector(this.roundDirection, -this.config.trail.gap);
        (u.uDir.value as Vector3).copy(this.roundDirection);
        u.uLength.value = w.length;
        u.uR0.value = w.radius[0];
        u.uR1.value = w.radius[1];
        u.uColor.value.copy(resolveColor(w.color));
        u.uIntensity.value = w.intensity;
        u.uSharpness.value = w.sharpness;
        u.uStreaks.value = Math.round(w.streaks);
        u.uTwist.value = w.twist;
        u.uTime.value = screenTime;
        this.wake.visible = true;
    }
}

/** An open tube: x/z on the unit circle, y = 0 at the round to 1 at the far end, u around it. */
function createWakeGeometry(): BufferGeometry {
    const columns = WAKE_RADIAL + 1;
    const positions = new Float32Array(columns * (WAKE_RINGS + 1) * 3);
    const uvs = new Float32Array(columns * (WAKE_RINGS + 1) * 2);
    const index: number[] = [];
    for (let ring = 0; ring <= WAKE_RINGS; ring++) {
        for (let j = 0; j < columns; j++) {
            const v = ring * columns + j;
            const angle = (j / WAKE_RADIAL) * Math.PI * 2;
            positions[v * 3] = Math.cos(angle);
            positions[v * 3 + 1] = ring / WAKE_RINGS;
            positions[v * 3 + 2] = Math.sin(angle);
            // The seam column is doubled with u = 1, so nothing interpolates across 2π → 0.
            uvs[v * 2] = j / WAKE_RADIAL;
            uvs[v * 2 + 1] = ring / WAKE_RINGS;
            if (ring < WAKE_RINGS && j < WAKE_RADIAL) {
                const next = v + columns;
                index.push(v, next, v + 1, v + 1, next, next + 1);
            }
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new BufferAttribute(uvs, 2));
    geometry.setIndex(index);
    return geometry;
}
