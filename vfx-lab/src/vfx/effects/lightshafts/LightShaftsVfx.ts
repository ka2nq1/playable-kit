/**
 * Sun shafts falling through an opening — an alley mouth, a gap between buildings — plus the pool
 * of light they leave on the ground.
 *
 * Built as geometry in the scene rather than a screen-space god-ray pass: a playable has no depth
 * texture or composer to spare, and screen-space rays only radiate from a sun that is on screen,
 * while these come in from the side and have to be placed by hand, one opening at a time.
 *
 * The layout is the physical one, so it can be lined up with shadows baked into a map: the opening
 * stands in the local XY plane on the origin, light passes through it towards +Z under `elevation`
 * and `skew`, and the pool is exactly the opening's projection onto the ground. Matching the
 * baked light patch with those two angles also aims the shafts.
 *
 * Two draw calls, no per-frame CPU work beyond the clock:
 *  - shafts: one instanced draw of ribbons that turn about their own axis to face the camera, so a
 *    shaft has no visible edge-on side the way crossed quads do;
 *  - pool: one quad blended as `dst * (1 + k)`, which brightens what the ground already shows. A
 *    baked shadow is dark, so it stays dark: the light cannot land in it, whatever the pool covers.
 *
 *     const shafts = new LightShaftsVfx(config);
 *     shafts.object3d.position.copy(alleyMouth);   // ground level, +Z facing the street
 *     scene.add(shafts.object3d);
 *     shafts.update(delta);
 */

import {
    AddEquation,
    BufferAttribute,
    BufferGeometry,
    Color,
    CustomBlending,
    DoubleSide,
    DstColorFactor,
    AdditiveBlending,
    Group,
    InstancedBufferGeometry,
    LinearSRGBColorSpace,
    Mesh,
    OneFactor,
    ShaderMaterial,
    Vector2,
    Vector3,
} from "three";
import { resolveColor } from "../../core/colorCache";
import { addInstancedAttribute, createQuadGeometry, flushPrefix } from "../../core/instancing";
import { createRng } from "../../core/random";
import { MAX_SHAFTS, normalizeLightShaftsConfig, type LightShaftsConfig } from "./config";

const SHAFT_VERTEX = /* glsl */ `
attribute vec3 aStart;
attribute vec3 aEnd;
// x: world width, y: brightness, z: dust phase, w: flicker phase
attribute vec4 aLook;

uniform float uTime;
uniform float uFlicker;
uniform float uFlickerSpeed;
uniform float uMinScreenWidth;
uniform float uViewFade;

varying vec2 vUv;
varying vec3 vView;
varying float vAlong;
varying float vGain;
varying float vPhase;

void main() {
    vec3 s = (modelViewMatrix * vec4(aStart, 1.0)).xyz;
    vec3 e = (modelViewMatrix * vec4(aEnd, 1.0)).xyz;
    float t = position.y + 0.5;
    vec3 p = mix(s, e, t);

    vec3 dir = normalize(e - s);
    vec3 side = cross(dir, normalize(-p));
    float sinView = length(side);
    side = sinView > 1e-4 ? side / sinView : vec3(1.0, 0.0, 0.0);

    // Screen-space floor on width: through a scope the far shafts fall under a pixel and shimmer.
    float viewPerScreen = 2.0 * max(-p.z, 1e-4) / projectionMatrix[1][1];
    float width = max(aLook.x, uMinScreenWidth * viewPerScreen);
    p += side * (position.x * width);

    // Looked at along its axis the ribbon collapses to a line; fade it before that shows.
    float view = mix(1.0, smoothstep(0.05, 0.4, sinView), uViewFade);
    float flicker = 1.0 - uFlicker * (0.5 + 0.5 * sin(uTime * uFlickerSpeed * (0.6 + 0.8 * fract(aLook.w * 0.159)) + aLook.w));
    // A shaft widened to the floor spreads the same light thinner instead of getting brighter.
    vGain = aLook.y * flicker * view * (aLook.x / width);

    vUv = vec2(position.x + 0.5, t);
    vView = p;
    vAlong = t * length(aEnd - aStart);
    vPhase = aLook.z;
    gl_Position = projectionMatrix * vec4(p, 1.0);
}
`;

const SHAFT_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
uniform float uSoftness;
uniform float uSourceFade;
uniform float uEndFade;
uniform float uDustAmount;
uniform float uDustScale;
uniform float uDustSpeed;
uniform float uTime;
uniform vec2 uNearFade;

varying vec2 vUv;
varying vec3 vView;
varying float vAlong;
varying float vGain;
varying float vPhase;

void main() {
    float profile = pow(max(1.0 - abs(vUv.x * 2.0 - 1.0), 0.0), uSoftness);
    float along = smoothstep(0.0, uSourceFade, vUv.y) * (1.0 - smoothstep(1.0 - uEndFade, 1.0, vUv.y));

    // Bands in world metres along the shaft, drifting with the light: dust lit as it passes.
    float x = (vAlong * uDustScale - uTime * uDustSpeed) * 6.2831 + vPhase;
    float dust = 0.5 + 0.5 * sin(x) * sin(x * 0.37 + vPhase * 1.7);
    float dustGain = mix(1.0, 0.35 + 1.3 * dust, uDustAmount);

    // Per fragment, not per vertex: a 20 m ribbon has its vertices far away while the camera
    // (the bullet cam) passes through its middle.
    float near = smoothstep(uNearFade.x, uNearFade.y, length(vView));

    float a = profile * along * dustGain * near * vGain * uIntensity;
    if (a < 0.002) discard;
    gl_FragColor = vec4(uColor, min(a, 1.0));
    #include <colorspace_fragment>
}
`;

const POOL_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// Output is a blend factor, not a colour: no colour-space transform on it.
const POOL_FRAGMENT = /* glsl */ `
uniform vec3 uPoolColor;
uniform float uPoolIntensity;
uniform float uEdge;
uniform float uStripes;
uniform float uStripeScale;
uniform float uWidth;

varying vec2 vUv;

void main() {
    vec2 edge = smoothstep(vec2(0.0), vec2(uEdge), vUv) * smoothstep(vec2(0.0), vec2(uEdge), 1.0 - vUv);
    float s = vUv.x * uWidth * uStripeScale * 6.2831;
    float stripe = 0.5 + 0.5 * sin(s + 1.3) * sin(s * 0.43 + 0.4);
    float k = edge.x * edge.y * mix(1.0, stripe, uStripes) * uPoolIntensity;
    gl_FragColor = vec4(uPoolColor * k, 1.0);
}
`;

const DEG = Math.PI / 180;

export class LightShaftsVfx {
    readonly id = "lightshafts";
    readonly object3d: Group;
    readonly config: LightShaftsConfig;

    private readonly shaftMaterial: ShaderMaterial;
    private readonly poolMaterial: ShaderMaterial;
    private readonly shaftMesh: Mesh;
    private readonly poolMesh: Mesh;
    private shaftGeometry: InstancedBufferGeometry;
    private poolGeometry: BufferGeometry;
    private count = 0;
    private baked = "";
    private running = true;
    private readonly dir = new Vector3();

    constructor(rawConfig?: unknown) {
        const { config, issues } = normalizeLightShaftsConfig(rawConfig);
        issues.report("LightShaftsVfx");
        this.config = config;

        this.shaftMaterial = new ShaderMaterial({
            vertexShader: SHAFT_VERTEX,
            fragmentShader: SHAFT_FRAGMENT,
            uniforms: {
                uTime: { value: 0 },
                uColor: { value: new Color() },
                uIntensity: { value: 0 },
                uSoftness: { value: 1 },
                uSourceFade: { value: 0.2 },
                uEndFade: { value: 0.2 },
                uDustAmount: { value: 0 },
                uDustScale: { value: 1 },
                uDustSpeed: { value: 0 },
                uFlicker: { value: 0 },
                uFlickerSpeed: { value: 0 },
                uNearFade: { value: new Vector2() },
                uViewFade: { value: 0 },
                uMinScreenWidth: { value: 0 },
            },
            transparent: true,
            depthWrite: false,
            depthTest: true,
            blending: AdditiveBlending,
            side: DoubleSide,
            forceSinglePass: true,
        });

        this.poolMaterial = new ShaderMaterial({
            vertexShader: POOL_VERTEX,
            fragmentShader: POOL_FRAGMENT,
            uniforms: {
                uPoolColor: { value: new Color() },
                uPoolIntensity: { value: 0 },
                uEdge: { value: 0.2 },
                uStripes: { value: 0 },
                uStripeScale: { value: 1 },
                uWidth: { value: 1 },
            },
            transparent: true,
            depthWrite: false,
            depthTest: true,
            blending: CustomBlending,
            blendEquation: AddEquation,
            blendSrc: DstColorFactor,
            blendDst: OneFactor,
            side: DoubleSide,
            forceSinglePass: true,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
        });

        this.shaftGeometry = createQuadGeometry();
        this.poolGeometry = new BufferGeometry();
        this.shaftMesh = new Mesh(this.shaftGeometry, this.shaftMaterial);
        this.poolMesh = new Mesh(this.poolGeometry, this.poolMaterial);
        // Shaft positions are built in the vertex shader; the pool is small enough not to bother.
        this.shaftMesh.frustumCulled = false;
        this.poolMesh.frustumCulled = false;
        this.shaftMesh.matrixAutoUpdate = false;
        this.poolMesh.matrixAutoUpdate = false;

        this.object3d = new Group();
        this.object3d.name = "vfx:lightshafts";
        this.object3d.add(this.poolMesh, this.shaftMesh);

        this.applyConfig();
    }

    get enabled(): boolean {
        return this.object3d.visible;
    }

    set enabled(v: boolean) {
        this.config.enabled = v;
        this.object3d.visible = v;
    }

    get activeCount(): number {
        return this.object3d.visible && this.shaftMesh.visible ? this.count : 0;
    }

    start(): void {
        this.running = true;
    }

    stop(): void {
        this.running = false;
    }

    burst(): void {}

    update(dt: number): void {
        if (!this.running || !this.object3d.visible || dt <= 0) return;
        this.shaftMaterial.uniforms.uTime.value = (this.shaftMaterial.uniforms.uTime.value as number) + dt;
    }

    reset(): void {
        this.shaftMaterial.uniforms.uTime.value = 0;
        this.applyConfig();
    }

    applyConfig(): void {
        const c = this.config;
        const s = c.shafts;
        const p = c.pool;
        const u = this.shaftMaterial.uniforms;
        (u.uColor.value as Color).copy(resolveColor(c.light.color));
        u.uIntensity.value = s.intensity;
        u.uSoftness.value = s.softness;
        u.uSourceFade.value = Math.max(s.sourceFade, 1e-3);
        u.uEndFade.value = Math.max(s.endFade, 1e-3);
        u.uDustAmount.value = s.dustAmount;
        u.uDustScale.value = s.dustScale;
        u.uDustSpeed.value = s.dustSpeed;
        u.uFlicker.value = s.flicker;
        u.uFlickerSpeed.value = s.flickerSpeed;
        // smoothstep needs edge0 < edge1.
        (u.uNearFade.value as Vector2).set(s.nearFade[0], Math.max(s.nearFade[1], s.nearFade[0] + 1e-3));
        u.uViewFade.value = s.viewFade;
        u.uMinScreenWidth.value = s.minScreenWidth;

        const q = this.poolMaterial.uniforms;
        // A multiplier on the framebuffer, so the hex is taken as-is rather than linearised.
        (q.uPoolColor.value as Color).setStyle(p.color, LinearSRGBColorSpace);
        q.uPoolIntensity.value = p.intensity;
        q.uEdge.value = p.edgeSoftness;
        q.uStripes.value = p.stripes;
        q.uStripeScale.value = p.stripeScale;
        q.uWidth.value = c.opening.width;

        this.object3d.visible = c.enabled;
        this.shaftMesh.visible = s.enabled && s.count > 0 && s.intensity > 0;
        this.poolMesh.visible = p.enabled && p.intensity > 0;
        // The pool multiplies the ground before the shafts add on top, or it would scale them too.
        this.poolMesh.renderOrder = c.renderOrder - 1;
        this.shaftMesh.renderOrder = c.renderOrder;

        if (this.signature() === this.baked) return;
        this.rebuild();
    }

    dispose(): void {
        this.object3d.removeFromParent();
        this.object3d.clear();
        this.shaftGeometry.dispose();
        this.poolGeometry.dispose();
        this.shaftMaterial.dispose();
        this.poolMaterial.dispose();
    }

    private signature(): string {
        const c = this.config;
        const s = c.shafts;
        return JSON.stringify([c.light.elevation, c.light.skew, c.opening, s.count, s.width, s.reach, s.seed, c.pool.lift]);
    }

    /** Light direction in local space: through the opening towards +Z, downward. */
    private lightDirection(): Vector3 {
        const el = this.config.light.elevation * DEG;
        const sk = this.config.light.skew * DEG;
        return this.dir.set(Math.sin(sk) * Math.cos(el), -Math.sin(el), Math.cos(sk) * Math.cos(el));
    }

    private rebuild(): void {
        const c = this.config;
        const L = this.lightDirection();
        const sinEl = -L.y;
        const half = c.opening.width * 0.5;
        const [hMin, hMax] = c.opening.height;

        const count = Math.max(0, Math.min(Math.round(c.shafts.count), MAX_SHAFTS));
        this.count = count;
        const geo = createQuadGeometry();
        const capacity = Math.max(1, count);
        const start = addInstancedAttribute(geo, "aStart", capacity, 3);
        const end = addInstancedAttribute(geo, "aEnd", capacity, 3);
        const look = addInstancedAttribute(geo, "aLook", capacity, 4);
        const rng = createRng((c.shafts.seed + 1) * 2654435761);
        const [wMin, wMax] = c.shafts.width;

        for (let i = 0; i < count; i++) {
            // Stratified across the opening so shafts never clump into one side.
            const x = ((i + rng()) / count - 0.5) * c.opening.width;
            const h = hMin + (hMax - hMin) * rng();
            const toGround = h / sinEl;
            const total = (c.opening.backLength + toGround) * c.shafts.reach;
            const o = i * 3;
            const sx = x - L.x * c.opening.backLength;
            const sy = h - L.y * c.opening.backLength;
            const sz = -L.z * c.opening.backLength;
            start.array[o] = sx;
            start.array[o + 1] = sy;
            start.array[o + 2] = sz;
            end.array[o] = sx + L.x * total;
            end.array[o + 1] = sy + L.y * total;
            end.array[o + 2] = sz + L.z * total;
            const m = i * 4;
            look.array[m] = wMin + (wMax - wMin) * rng();
            look.array[m + 1] = 0.45 + 0.55 * rng();
            look.array[m + 2] = rng() * Math.PI * 2;
            look.array[m + 3] = rng() * Math.PI * 2;
        }
        geo.instanceCount = count;
        for (const attr of [start, end, look]) flushPrefix(attr.attribute, count);

        // The opening's corners carried along the light down to the ground plane.
        const run = 1 / Math.tan(c.light.elevation * DEG);
        const sk = c.light.skew * DEG;
        const lift = c.pool.lift;
        const corner = (x: number, h: number): number[] => [x + Math.sin(sk) * h * run, lift, Math.cos(sk) * h * run];
        const pool = new BufferGeometry();
        pool.setAttribute(
            "position",
            new BufferAttribute(new Float32Array([...corner(-half, hMin), ...corner(half, hMin), ...corner(half, hMax), ...corner(-half, hMax)]), 3),
        );
        pool.setAttribute("uv", new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
        pool.setIndex([0, 1, 2, 0, 2, 3]);

        this.shaftGeometry.dispose();
        this.poolGeometry.dispose();
        this.shaftGeometry = geo;
        this.poolGeometry = pool;
        this.shaftMesh.geometry = geo;
        this.poolMesh.geometry = pool;
        this.baked = this.signature();
    }
}
