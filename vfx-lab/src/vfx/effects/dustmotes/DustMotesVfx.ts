/**
 * Dust hanging in the air: small matte specks, normal-blended so they do not read as glowing on a
 * bright street (additive floodlight dust only works against a night sky).
 *
 * Fixed point sets are wrapped around the camera in the vertex shader rather than a CPU pool with
 * per-frame emission: no per-frame CPU work beyond a few uniforms. The host's delta drives the
 * drift, so feeding it world time makes the dust slow down with a cinematic's slow motion.
 *
 * Two layers crossfaded by the rendering camera's FOV:
 * - wide: a box of points wrapped around the camera in world space, for a camera that travels;
 * - scope: a uniform box would put ~0.1 points into a scope's 5° frustum, so here the points are
 *   anchored to world directions instead, wrapped in an angular window around the aim. Through a
 *   scope the camera only rotates, so this reads as world-locked dust, at the density and
 *   on-screen size of the wide layer.
 *
 * The camera and drawing-buffer size are read in each layer's `onBeforeRender`, so the effect
 * needs no camera handed to it and follows whichever camera renders it. Positions are world space
 * around that camera: where `object3d` stands does not matter.
 *
 *     const dust = new DustMotesVfx(config);
 *     scene.add(dust.object3d);
 *     dust.update(worldDelta);
 */

import {
    BufferAttribute,
    BufferGeometry,
    Color,
    Group,
    MathUtils,
    NormalBlending,
    Points,
    ShaderMaterial,
    Vector2,
    Vector3,
    type Camera,
    type WebGLRenderer,
} from "three";
import { resolveColor } from "../../core/colorCache";
import { createRng, type Range, type Rng } from "../../core/random";
import { MAX_MOTES, normalizeDustMotesConfig, type DustMotesConfig } from "./config";

const SHARED_UNIFORMS = /* glsl */ `
    attribute vec3 aVel;
    attribute float aSize;
    attribute float aSeed;
    uniform float uTime;
    uniform float uPixelScale;
    uniform float uAlpha;
    uniform float uTwinkle;
    uniform float uMaxPixels;
    varying float vAlpha;
    float dustAlpha(float fade) {
        float life = 0.55 + 0.45 * sin(uTime * (0.6 + aSeed * 0.8) + aSeed * 40.0);
        float tw = 1.0 - uTwinkle * (0.5 + 0.5 * sin(uTime * 38.0 + aSeed * 50.0));
        return uAlpha * fade * life * tw;
    }
    void dustPoint(vec3 world, float size, float fade) {
        vec4 mv = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mv;
        vAlpha = dustAlpha(fade);
        gl_PointSize = vAlpha <= 0.0 ? 0.0 : min(size * uPixelScale / max(-mv.z, 0.05), uMaxPixels);
    }
`;

const WIDE_VERTEX = /* glsl */ `
    ${SHARED_UNIFORMS}
    uniform float uBox;
    uniform vec2 uNear;
    uniform vec2 uFar;
    void main() {
        vec3 p = position + aVel * uTime;
        vec3 local = mod(p - cameraPosition, uBox) - 0.5 * uBox;
        float d = length(local);
        float fade = smoothstep(uNear.x, uNear.y, d) * (1.0 - smoothstep(uFar.x, uFar.y, d));
        dustPoint(cameraPosition + local, aSize, fade);
    }
`;

// position: x, y = yaw, pitch inside the window (radians), z = normalized distance.
const SCOPE_VERTEX = /* glsl */ `
    ${SHARED_UNIFORMS}
    uniform float uWindow;
    uniform float uScale;
    uniform vec3 uForward;
    void main() {
        float dist = position.z * uScale;
        vec2 angle = position.xy + aVel.xy * uTime / dist;
        float camYaw = atan(uForward.x, uForward.z);
        float camPitch = asin(clamp(uForward.y, -1.0, 1.0));
        vec2 offset = mod(angle - vec2(camYaw, camPitch), uWindow) - 0.5 * uWindow;
        float yaw = camYaw + offset.x;
        float pitch = camPitch + offset.y;
        vec3 dir = vec3(cos(pitch) * sin(yaw), sin(pitch), cos(pitch) * cos(yaw));
        vec2 edge = abs(offset) / (0.5 * uWindow);
        float fade = 1.0 - smoothstep(0.8, 1.0, max(edge.x, edge.y));
        dustPoint(cameraPosition + dir * dist, aSize, fade);
    }
`;

// No colorspace_fragment, as in the game this was taken from: the look was tuned that way.
const FRAGMENT = /* glsl */ `
    uniform vec3 uColor;
    varying float vAlpha;
    void main() {
        float a = (1.0 - smoothstep(0.35, 1.0, length(gl_PointCoord * 2.0 - 1.0))) * vAlpha;
        if (a < 0.01) discard;
        gl_FragColor = vec4(uColor, a);
    }
`;

const MIN_WEIGHT = 0.001;

export class DustMotesVfx {
    readonly id = "dustmotes";
    readonly object3d: Group;
    readonly config: DustMotesConfig;

    private readonly wide: Points;
    private readonly scoped: Points;
    private readonly wideMaterial: ShaderMaterial;
    private readonly scopeMaterial: ShaderMaterial;
    private time = 0;
    private running = true;
    private baked = "";
    private referenceTan = 1;
    private crossfadeFrom = 0;
    private crossfadeTo = 1;
    private scopeWeight = 0;
    private readonly drawSize = new Vector2();
    private readonly forward = new Vector3();

    constructor(rawConfig?: unknown) {
        const { config, issues } = normalizeDustMotesConfig(rawConfig);
        issues.report("DustMotesVfx");
        this.config = config;

        this.wideMaterial = createMaterial(WIDE_VERTEX, {
            uBox: { value: 1 },
            uNear: { value: new Vector2() },
            uFar: { value: new Vector2() },
        });
        this.scopeMaterial = createMaterial(SCOPE_VERTEX, {
            uWindow: { value: 1 },
            uScale: { value: 1 },
            uForward: { value: this.forward },
        });

        this.wide = new Points(new BufferGeometry(), this.wideMaterial);
        this.scoped = new Points(new BufferGeometry(), this.scopeMaterial);
        for (const points of [this.wide, this.scoped]) {
            points.frustumCulled = false;
            points.matrixAutoUpdate = false;
        }
        this.wide.onBeforeRender = (renderer, _scene, camera) => this.prepare(renderer, camera, this.wideMaterial, false);
        this.scoped.onBeforeRender = (renderer, _scene, camera) => this.prepare(renderer, camera, this.scopeMaterial, true);

        this.object3d = new Group();
        this.object3d.name = "vfx:dustmotes";
        this.object3d.add(this.wide, this.scoped);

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
        return this.object3d.visible ? this.config.wide.count + this.config.scope.count : 0;
    }

    /** How much of the dust the scope layer draws on the last rendered frame, 0–1. */
    get scopeShare(): number {
        return this.scopeWeight;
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
        this.time += dt;
        this.wideMaterial.uniforms.uTime.value = this.time;
        this.scopeMaterial.uniforms.uTime.value = this.time;
    }

    reset(): void {
        this.time = 0;
        this.wideMaterial.uniforms.uTime.value = 0;
        this.scopeMaterial.uniforms.uTime.value = 0;
        this.applyConfig();
    }

    applyConfig(): void {
        const c = this.config;
        for (const material of [this.wideMaterial, this.scopeMaterial]) {
            const u = material.uniforms;
            (u.uColor.value as Color).copy(resolveColor(c.color));
            u.uTwinkle.value = c.twinkle;
            u.uMaxPixels.value = c.maxPixels;
        }
        const w = this.wideMaterial.uniforms;
        w.uBox.value = c.wide.box;
        // smoothstep needs edge0 < edge1.
        (w.uNear.value as Vector2).set(c.wide.nearFade[0], Math.max(c.wide.nearFade[1], c.wide.nearFade[0] + 1e-3));
        (w.uFar.value as Vector2).set(c.wide.farFade[0], Math.max(c.wide.farFade[1], c.wide.farFade[0] + 1e-3));

        this.referenceTan = Math.tan(MathUtils.degToRad(c.referenceFov) * 0.5);
        const s = this.scopeMaterial.uniforms;
        s.uWindow.value = (Math.PI * 2) / Math.max(1, Math.round(c.scope.windowsPerTurn));
        s.uScale.value = this.referenceTan / Math.tan(MathUtils.degToRad(c.scope.fov) * 0.5);
        this.crossfadeFrom = Math.log(c.crossfade[0]);
        this.crossfadeTo = Math.log(c.crossfade[1]);

        this.wide.renderOrder = c.renderOrder;
        this.scoped.renderOrder = c.renderOrder;
        this.object3d.visible = c.enabled;

        const signature = JSON.stringify([c.seed, c.wide.count, c.wide.box, c.wide.size, c.scope.count, c.scope.windowsPerTurn, c.scope.distance]);
        if (signature === this.baked) return;
        this.baked = signature;
        this.rebuild();
    }

    dispose(): void {
        this.object3d.removeFromParent();
        this.object3d.clear();
        this.wide.onBeforeRender = () => {};
        this.scoped.onBeforeRender = () => {};
        this.wide.geometry.dispose();
        this.scoped.geometry.dispose();
        this.wideMaterial.dispose();
        this.scopeMaterial.dispose();
    }

    private rebuild(): void {
        const c = this.config;
        const rng = createRng(c.seed);
        const box = c.wide.box;
        const window = this.scopeMaterial.uniforms.uWindow.value as number;
        const distance = c.scope.distance;

        this.wide.geometry.dispose();
        this.wide.geometry = createGeometry(rng, Math.min(c.wide.count, MAX_MOTES), c.wide.size, (position, i3) => {
            position[i3] = rng() * box;
            position[i3 + 1] = rng() * box;
            position[i3 + 2] = rng() * box;
        });
        this.scoped.geometry.dispose();
        this.scoped.geometry = createGeometry(rng, Math.min(c.scope.count, MAX_MOTES), c.wide.size, (position, i3) => {
            position[i3] = rng() * window;
            position[i3 + 1] = rng() * window;
            position[i3 + 2] = distance[0] + rng() * (distance[1] - distance[0]);
        });
    }

    // Worked out per layer and per render rather than once per frame, so two cameras (an editor
    // tile and the main view) each get their own crossfade. A few multiplies.
    private prepare(renderer: WebGLRenderer, camera: Camera, material: ShaderMaterial, scope: boolean): void {
        // projectionMatrix[5] is 1 / tan(fov / 2).
        const focal = camera.projectionMatrix.elements[5];
        const scopeWeight = MathUtils.smoothstep(
            Math.log(Math.max(focal * this.referenceTan, 1e-3)),
            this.crossfadeFrom,
            this.crossfadeTo,
        );
        this.scopeWeight = scopeWeight;
        const weight = scope ? scopeWeight : 1 - scopeWeight;
        const u = material.uniforms;
        // A zero alpha collapses every point to size 0: the layer costs its vertex pass and nothing else.
        u.uAlpha.value = weight > MIN_WEIGHT ? this.config.alpha * weight : 0;
        if (weight <= MIN_WEIGHT) return;
        // gl_PointSize is in drawing-buffer pixels: size * (half buffer height / tan(fov/2)) / depth.
        renderer.getDrawingBufferSize(this.drawSize);
        u.uPixelScale.value = this.drawSize.y * 0.5 * focal;
        if (scope) camera.getWorldDirection(this.forward);
    }
}

function createMaterial(vertexShader: string, uniforms: Record<string, { value: unknown }>): ShaderMaterial {
    return new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: NormalBlending,
        uniforms: {
            ...uniforms,
            uTime: { value: 0 },
            uPixelScale: { value: 1 },
            uAlpha: { value: 0 },
            uTwinkle: { value: 0 },
            uMaxPixels: { value: 6 },
            uColor: { value: new Color() },
        },
        vertexShader,
        fragmentShader: FRAGMENT,
    });
}

function createGeometry(
    rng: Rng,
    count: number,
    size: Range,
    place: (position: Float32Array, i3: number) => void,
): BufferGeometry {
    const position = new Float32Array(count * 3);
    const velocity = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        place(position, i3);
        velocity[i3] = (rng() - 0.5) * 0.3;
        velocity[i3 + 1] = (rng() - 0.3) * 0.15;
        velocity[i3 + 2] = (rng() - 0.5) * 0.3;
        sizes[i] = size[0] + rng() * (size[1] - size[0]);
        seed[i] = rng();
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(position, 3));
    geometry.setAttribute("aVel", new BufferAttribute(velocity, 3));
    geometry.setAttribute("aSize", new BufferAttribute(sizes, 1));
    geometry.setAttribute("aSeed", new BufferAttribute(seed, 1));
    return geometry;
}
