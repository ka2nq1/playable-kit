/**
 * The glass itself: a breakable pane and the static intact-glass batch, ported unchanged from the
 * Hostage Shot Window playable (`CinematicGlass.ts`). Shaders, fracture pattern and shard flight
 * are the game's; the only change is that the look (tint, sun, wear, opacity) is a set of shared
 * uniforms instead of literals, so the lab and the editors can tune it live.
 */

import {
    BufferAttribute,
    BufferGeometry,
    Color,
    DoubleSide,
    Group,
    Matrix4,
    Mesh,
    PlaneGeometry,
    ShaderMaterial,
    Vector3,
    Vector4,
} from "three";
import { resolveColor } from "../../core/colorCache";

export interface GlassBreakParams {
    /** Scales every launch speed. */
    force: number;
    /** Radius around the impact whose shards leave with the round, metres. */
    hole: number;
    /**
     * How fast the air stops the shards, 1/s. The default stops them within a few world
     * milliseconds — right for a close slow-motion shot; a milder slow motion wants a lower drag
     * or the shards freeze in mid-air a frame after the break.
     */
    drag?: number;
    /** Scales the glitter slivers, for a pane seen from metres away. */
    chip?: number;
    /** 0..1: share of the cracked ring just past the hole knocked out too, so its edge is jagged. */
    crumble?: number;
    /**
     * 0..1: share of the punched-out glass that bursts back towards the shooter instead of on
     * with the round — for a pane with something solid right behind it.
     */
    spray?: number;
}

export interface GlassLook {
    tint: string;
    /** How worn and hazy the pane is: 0 = spotless, 1 = clean street glass, 2 = filthy. */
    roughness: number;
    /** Direction towards the scene's sun; normalized on use. */
    sun: [number, number, number];
    /** Base opacity of whole glass. */
    opacity: number;
    /** Base opacity of the broken shards. */
    shardOpacity: number;
}

export const DEFAULT_GLASS_LOOK: Readonly<GlassLook> = {
    tint: "#a9cdd6",
    roughness: 2,
    sun: [8, 10, 4],
    opacity: 0.09,
    shardOpacity: 0.1,
};

/** Holes one pane can show at once: the shard shader's impact array is sized by it. */
export const MAX_GLASS_IMPACTS = 6;

// Speeds are world metres per second and the drag is strong: at the 600 m/s round's pace the
// shards have to keep up with it for the frozen beat just past the pane (a fraction of a
// millisecond), yet come to rest within a few metres instead of flying down the street.
const GLASS = {
    thickness: 0.01,
    gap: 0.0015,
    spokes: 17,
    rings: [0.03, 0.07, 0.13, 0.22, 0.35, 0.55, 0.85, 1.3, 2, 3.2, 6],
    // Cracks outrun the round, so the pane is broken through before the shards start moving;
    // past this ring the pane only cracks.
    crackSpeed: 1600,
    looseRings: 3.2,
    drag: 70,
    spinDrag: 30,
    gravity: 9.8,
    dust: 170,
} as const;

const SHADING = /* glsl */ `
    uniform vec3 uTint;
    uniform vec3 uSun;
    uniform float uRoughness;
    uniform float uOpacity;
    uniform float uPaneHeight;
    varying vec3 vNormal;
    varying vec3 vWorld;
    varying float vEdge;
    // Pane metres, origin at the bottom centre: the surface wear sticks to
    // the glass, so each shard carries its own piece of it away.
    varying vec2 vPane;

    float glassHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    float glassNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(glassHash(i), glassHash(i + vec2(1.0, 0.0)), f.x),
            mix(glassHash(i + vec2(0.0, 1.0)), glassHash(i + vec2(1.0, 1.0)), f.x), f.y);
    }

    float glassFbm(vec2 p) {
        float sum = 0.0;
        float amplitude = 0.5;
        for (int i = 0; i < 4; i++) {
            sum += amplitude * glassNoise(p);
            p *= 2.03;
            amplitude *= 0.5;
        }
        return sum;
    }

    // Street glass is never clean: smudges, wipe marks, grime settled along
    // the frame. That wear scatters light, which is what makes the pane read
    // as a surface before it breaks.
    float glassRoughness(vec2 pane) {
        float smudge = smoothstep(0.42, 0.78, glassFbm(pane * 1.3 + 3.7));
        float wipe = smoothstep(0.55, 0.9, glassFbm(vec2(pane.x * 0.6 + pane.y * 0.9, pane.y * 3.5)));
        float grime = 1.0 - smoothstep(0.0, 0.45, pane.y) + (1.0 - smoothstep(0.0, 0.3, uPaneHeight - pane.y)) * 0.6;
        float speck = step(0.97, glassHash(floor(pane * 30.0)));
        return 0.35 + smudge * 0.6 + wipe * 0.35 + grime * 0.5 + speck * 0.3;
    }

    vec4 glassColor(float streak) {
        vec3 view = normalize(cameraPosition - vWorld);
        vec3 normal = normalize(vNormal);
        if (!gl_FrontFacing) normal = -normal;
        float facing = abs(dot(normal, view));
        float fresnel = pow(1.0 - facing, 3.0);
        float spec = pow(max(dot(reflect(-uSun, normal), view), 0.0), 48.0);
        float glint = pow(max(dot(reflect(-uSun, normal), view), 0.0), 6.0);
        float scatter = pow(max(dot(reflect(-uSun, normal), view), 0.0), 1.5);
        float rough = glassRoughness(vPane);
        float haze = uRoughness * rough * (0.09 + 0.18 * scatter + 0.2 * fresnel);
        vec3 color = uTint * (0.8 + 0.2 * facing) + vec3(0.9, 0.96, 1.0) * (fresnel * 0.45 + glint * 0.3 + vEdge * 0.55 + haze * 1.6) + vec3(spec * 1.3);
        float alpha = uOpacity + fresnel * 0.22 + glint * 0.1 + spec * 0.9 + vEdge * 0.3 + streak + haze;
        return vec4(color, clamp(alpha, 0.0, 1.0));
    }
`;

const PANE_VERTEX = /* glsl */ `
    varying vec3 vNormal;
    varying vec3 vWorld;
    varying float vEdge;
    varying vec2 vUv;
    varying vec2 vPane;
    uniform float uPaneHeight;
    void main() {
        vPane = vec2(position.x, position.y + uPaneHeight * 0.5);
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vEdge = 0.0;
        vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * world;
    }
`;

const PANE_FRAGMENT = /* glsl */ `
    ${SHADING}
    varying vec2 vUv;
    void main() {
        // Two soft diagonal reflection bands: what tells a clean pane apart
        // from empty air without hiding what is behind it.
        float band = fract(vUv.x * 0.9 + vUv.y * 0.55);
        float streak = smoothstep(0.0, 0.12, band) * smoothstep(0.3, 0.12, band) * 0.09
            + smoothstep(0.42, 0.47, band) * smoothstep(0.52, 0.47, band) * 0.05;
        gl_FragColor = glassColor(streak);
        #include <colorspace_fragment>
    }
`;

// Every shard is a closed-form function of its age, so a scrub lands on the same frame in either
// direction and the whole break is one draw call with a single uniform per frame.
const SHARD_VERTEX = /* glsl */ `
    uniform float uAge;
    uniform vec3 uGravity;
    attribute vec3 aCenter;
    attribute vec3 aVelocity;
    attribute vec4 aSpin;
    attribute float aRelease;
    attribute float aEdge;
    attribute float aFall;
    uniform float uDrag;
    varying vec3 vNormal;
    varying vec3 vWorld;
    varying float vEdge;
    varying vec2 vPane;

    vec3 spin(vec3 v, vec3 axis, float angle) {
        float c = cos(angle);
        return v * c + cross(axis, v) * sin(angle) + axis * dot(axis, v) * (1.0 - c);
    }

    void main() {
        vPane = aCenter.xy + position.xy;
        float age = max(uAge - aRelease, 0.0);
        float travel = (1.0 - exp(-uDrag * age)) / uDrag;
        float spinDrag = uDrag * ${(GLASS.spinDrag / GLASS.drag).toFixed(4)};
        float angle = aSpin.w * (1.0 - exp(-spinDrag * age)) / spinDrag;
        vec3 local = spin(position, aSpin.xyz, angle) + aCenter + aVelocity * travel + 0.5 * uGravity * age * age * aFall;
        vec4 world = modelMatrix * vec4(local, 1.0);
        vWorld = world.xyz;
        vNormal = normalize(mat3(modelMatrix) * spin(normal, aSpin.xyz, angle));
        vEdge = aEdge;
        gl_Position = projectionMatrix * viewMatrix * world;
    }
`;

// Every impact cracks the whole pane, so with several on one pane each web is drawn only where its
// own impact is the nearest: one layer of glass, and one round's static web never fills another
// round's hole.
const SHARD_FRAGMENT = /* glsl */ `
    ${SHADING}
    uniform vec4 uImpacts[${MAX_GLASS_IMPACTS}];
    uniform int uSelf;
    void main() {
        float own = distance(vPane, uImpacts[uSelf].xy);
        for (int i = 0; i < ${MAX_GLASS_IMPACTS}; i++) {
            if (i != uSelf && uImpacts[i].w > 0.0 && distance(vPane, uImpacts[i].xy) < own) discard;
        }
        gl_FragColor = glassColor(0.0);
        #include <colorspace_fragment>
    }
`;

/** The look uniforms one pane (or one static batch) shares across all its materials. */
export interface GlassLookUniforms {
    uTint: { value: Color };
    uSun: { value: Vector3 };
    uRoughness: { value: number };
    uOpacity: { value: number };
}

export function createGlassLook(look: Readonly<GlassLook> = DEFAULT_GLASS_LOOK): GlassLookUniforms {
    const uniforms: GlassLookUniforms = {
        uTint: { value: new Color() },
        uSun: { value: new Vector3() },
        uRoughness: { value: 0 },
        uOpacity: { value: 0 },
    };
    applyGlassLook(uniforms, look);
    return uniforms;
}

export function applyGlassLook(uniforms: GlassLookUniforms, look: Readonly<GlassLook>): void {
    uniforms.uTint.value.copy(resolveColor(look.tint));
    uniforms.uSun.value.set(look.sun[0], look.sun[1], look.sun[2]);
    if (uniforms.uSun.value.lengthSq() < 1e-8) uniforms.uSun.value.set(0, 1, 0);
    uniforms.uSun.value.normalize();
    uniforms.uRoughness.value = look.roughness;
    uniforms.uOpacity.value = look.opacity;
}

function glassMaterial(vertexShader: string, fragmentShader: string, uniforms: Record<string, { value: unknown }>): ShaderMaterial {
    // Double-sided transparent without forceSinglePass draws back faces then front faces; the
    // game's look was tuned on that, so it is kept.
    return new ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
    });
}

// Deterministic 0..1 hash, so a fracture looks the same on every replay and every scrub.
function hash01(seed: number): number {
    const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
}

/** [centre x, bottom y, width, height, z]: an upright pane facing +z, metres. */
export type StaticPaneRect = readonly [number, number, number, number, number];

/**
 * Whole panes that never break, merged into one draw call with the intact pane's look. Its wear
 * pattern runs in world metres instead of per pane, without the grime along each frame. Pass a
 * pane's `look` to share its tuning.
 */
export function createStaticGlass(rects: readonly StaticPaneRect[], look: GlassLookUniforms = createGlassLook()): Mesh {
    const position: number[] = [];
    const normal: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    for (const [x, y, width, height, z] of rects) {
        const base = position.length / 3;
        const half = width / 2;
        position.push(x - half, y, z, x + half, y, z, x + half, y + height, z, x - half, y + height, z);
        normal.push(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1);
        uv.push(0, 0, 1, 0, 1, 1, 0, 1);
        index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    geometry.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
    geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
    geometry.setIndex(index);
    geometry.computeBoundingSphere();
    // A pane height far past any real one keeps the frame grime (measured from a pane's bottom
    // and top) off the merged panes.
    const mesh = new Mesh(geometry, glassMaterial(PANE_VERTEX, PANE_FRAGMENT, { ...look, uPaneHeight: { value: 1000 } }));
    mesh.name = "vfx:glassshatter:static";
    return mesh;
}

type Point2 = [number, number];

// Sutherland-Hodgman against the pane's rectangle.
function clipToRect(polygon: Point2[], minX: number, maxX: number, minY: number, maxY: number): Point2[] {
    const edges: [number, number, number][] = [[0, 1, minX], [0, -1, -maxX], [1, 1, minY], [1, -1, -maxY]];
    let result = polygon;
    for (const [axis, sign, limit] of edges) {
        const input = result;
        result = [];
        for (let i = 0; i < input.length; i++) {
            const a = input[i];
            const b = input[(i + 1) % input.length];
            const da = a[axis] * sign - limit;
            const db = b[axis] * sign - limit;
            if (da >= 0) result.push(a);
            if ((da >= 0) !== (db >= 0)) {
                const k = da / (da - db);
                result.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
            }
        }
        if (result.length < 3) return [];
    }
    return result;
}

function polygonArea(polygon: Point2[]): number {
    let area = 0;
    for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i];
        const b = polygon[(i + 1) % polygon.length];
        area += a[0] * b[1] - b[0] * a[1];
    }
    return area / 2;
}

interface ShardMotion {
    velocity: Vector3;
    axis: Vector3;
    spin: number;
    release: number;
    // 1 = drops out of the frame: only what the round punches out. The ring it loosens and the
    // cracked rest of the pane stay.
    fall: number;
}

const sliverNormal = new Vector3();
const sliverTangent = new Vector3();
const sliverBitangent = new Vector3();

function slabVertexCount(sides: number): number {
    return 6 * (sides - 2) + 6 * sides;
}

// Sized exactly up front and written in place: a fracture runs on the frame a round goes through
// a pane, and growing plain arrays vertex by vertex was most of its cost.
class ShardBuilder {
    private readonly position: Float32Array;
    private readonly normal: Float32Array;
    private readonly center: Float32Array;
    private readonly velocity: Float32Array;
    private readonly spin: Float32Array;
    private readonly release: Float32Array;
    private readonly edge: Float32Array;
    private readonly fall: Float32Array;
    private count = 0;

    constructor(vertices: number) {
        this.position = new Float32Array(vertices * 3);
        this.normal = new Float32Array(vertices * 3);
        this.center = new Float32Array(vertices * 3);
        this.velocity = new Float32Array(vertices * 3);
        this.spin = new Float32Array(vertices * 4);
        this.release = new Float32Array(vertices);
        this.edge = new Float32Array(vertices);
        this.fall = new Float32Array(vertices);
    }

    private vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, cx: number, cy: number, cz: number, motion: ShardMotion, edge: number): void {
        const i = this.count++;
        const i3 = i * 3;
        const i4 = i * 4;
        this.position[i3] = x;
        this.position[i3 + 1] = y;
        this.position[i3 + 2] = z;
        this.normal[i3] = nx;
        this.normal[i3 + 1] = ny;
        this.normal[i3 + 2] = nz;
        this.center[i3] = cx;
        this.center[i3 + 1] = cy;
        this.center[i3 + 2] = cz;
        this.velocity[i3] = motion.velocity.x;
        this.velocity[i3 + 1] = motion.velocity.y;
        this.velocity[i3 + 2] = motion.velocity.z;
        this.spin[i4] = motion.axis.x;
        this.spin[i4 + 1] = motion.axis.y;
        this.spin[i4 + 2] = motion.axis.z;
        this.spin[i4 + 3] = motion.spin;
        this.release[i] = motion.release;
        this.edge[i] = edge;
        this.fall[i] = motion.fall;
    }

    // An extruded polygon, vertices relative to its centroid. `edge` is how bright its broken
    // sides read.
    slab(polygon: Point2[], cx: number, cy: number, thickness: number, motion: ShardMotion, edge: number): void {
        const half = thickness / 2;
        const n = polygon.length;
        const p0 = polygon[0];
        for (let i = 1; i < n - 1; i++) {
            const a = polygon[i];
            const b = polygon[i + 1];
            this.vertex(p0[0] - cx, p0[1] - cy, half, 0, 0, 1, cx, cy, 0, motion, 0);
            this.vertex(a[0] - cx, a[1] - cy, half, 0, 0, 1, cx, cy, 0, motion, 0);
            this.vertex(b[0] - cx, b[1] - cy, half, 0, 0, 1, cx, cy, 0, motion, 0);
            this.vertex(p0[0] - cx, p0[1] - cy, -half, 0, 0, -1, cx, cy, 0, motion, 0);
            this.vertex(b[0] - cx, b[1] - cy, -half, 0, 0, -1, cx, cy, 0, motion, 0);
            this.vertex(a[0] - cx, a[1] - cy, -half, 0, 0, -1, cx, cy, 0, motion, 0);
        }
        for (let i = 0; i < n; i++) {
            const a = polygon[i];
            const b = polygon[(i + 1) % n];
            const ax = a[0] - cx;
            const ay = a[1] - cy;
            const bx = b[0] - cx;
            const by = b[1] - cy;
            const ex = b[0] - a[0];
            const ey = b[1] - a[1];
            const length = Math.hypot(ex, ey) || 1;
            const nx = ey / length;
            const ny = -ex / length;
            this.vertex(ax, ay, half, nx, ny, 0, cx, cy, 0, motion, edge);
            this.vertex(ax, ay, -half, nx, ny, 0, cx, cy, 0, motion, edge);
            this.vertex(bx, by, -half, nx, ny, 0, cx, cy, 0, motion, edge);
            this.vertex(ax, ay, half, nx, ny, 0, cx, cy, 0, motion, edge);
            this.vertex(bx, by, -half, nx, ny, 0, cx, cy, 0, motion, edge);
            this.vertex(bx, by, half, nx, ny, 0, cx, cy, 0, motion, edge);
        }
    }

    sliver(cx: number, cy: number, cz: number, size: number, seed: number, motion: ShardMotion): void {
        const normal = sliverNormal.set(hash01(seed + 7) - 0.5, hash01(seed + 8) - 0.5, hash01(seed + 9) - 0.5).normalize();
        const tangent = sliverTangent.set(0, 0, 1).cross(normal);
        if (tangent.lengthSq() < 1e-6) tangent.set(1, 0, 0);
        tangent.normalize();
        const bitangent = sliverBitangent.crossVectors(normal, tangent);
        for (let k = 0; k < 3; k++) {
            const angle = (k / 3) * Math.PI * 2 + hash01(seed + 10 + k) * 1.2;
            const radius = size * (0.5 + hash01(seed + 13 + k));
            const x = Math.cos(angle) * radius;
            const y = Math.sin(angle) * radius;
            this.vertex(
                tangent.x * x + bitangent.x * y, tangent.y * x + bitangent.y * y, tangent.z * x + bitangent.z * y,
                normal.x, normal.y, normal.z, cx, cy, cz, motion, 0.5,
            );
        }
    }

    build(): BufferGeometry {
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new BufferAttribute(this.position, 3));
        geometry.setAttribute("normal", new BufferAttribute(this.normal, 3));
        geometry.setAttribute("aCenter", new BufferAttribute(this.center, 3));
        geometry.setAttribute("aVelocity", new BufferAttribute(this.velocity, 3));
        geometry.setAttribute("aSpin", new BufferAttribute(this.spin, 4));
        geometry.setAttribute("aRelease", new BufferAttribute(this.release, 1));
        geometry.setAttribute("aEdge", new BufferAttribute(this.edge, 1));
        geometry.setAttribute("aFall", new BufferAttribute(this.fall, 1));
        return geometry;
    }
}

const inverse = new Matrix4();
const localImpact = new Vector3();
const localDirection = new Vector3();
const radial = new Vector3();

function randomAxis(seed: number, out: Vector3): Vector3 {
    out.set(hash01(seed) - 0.5, hash01(seed + 1) - 0.5, hash01(seed + 2) - 0.5);
    if (out.lengthSq() < 1e-6) out.set(0, 1, 0);
    return out.normalize();
}

interface Impact {
    readonly mesh: Mesh;
    readonly uniforms: Record<string, { value: unknown }>;
    // Shared with every impact's shader: pane-local x/y, w = 1 while broken.
    readonly slot: Vector4;
    key: string;
}

/**
 * A pane bullets go through. Whole it is a plain quad; each impact is pre-fractured — radial
 * cracks and concentric rings across the whole pane, the pattern a round leaves — into shards
 * whose flight runs in the vertex shader. Shards inside `hole` leave with the round and drop, the
 * next rings shift, the rest stays in its frame, cracked. Impacts are named slots, so a
 * cinematic's break and the holes earlier rounds left show together.
 *
 * `root` is the pane's frame: origin at the bottom centre, the glass in its XY plane facing +z.
 */
export class GlassPane {
    readonly root = new Group();
    /** Shared by the intact pane and every shard material; `applyGlassLook` retunes them all. */
    readonly look: GlassLookUniforms;
    private readonly shardOpacity = { value: DEFAULT_GLASS_LOOK.shardOpacity };
    private readonly intact: Mesh;
    private readonly slots: Vector4[] = [];
    private readonly impacts = new Map<string, Impact>();
    private readonly paneHeight = { value: 1 };
    private width = 0;
    private height = 0;

    constructor(look: Readonly<GlassLook> = DEFAULT_GLASS_LOOK) {
        this.look = createGlassLook(look);
        this.shardOpacity.value = look.shardOpacity;
        for (let i = 0; i < MAX_GLASS_IMPACTS; i++) {
            // w = 0: unused. (Vector4's own default w is 1.)
            this.slots.push(new Vector4(0, 0, 0, 0));
        }
        this.intact = new Mesh(new PlaneGeometry(1, 1), glassMaterial(PANE_VERTEX, PANE_FRAGMENT, { ...this.look, uPaneHeight: this.paneHeight }));
        this.root.add(this.intact);
    }

    get impactCount(): number {
        return this.impacts.size;
    }

    setLook(look: Readonly<GlassLook>): void {
        applyGlassLook(this.look, look);
        this.shardOpacity.value = look.shardOpacity;
    }

    setSize(width: number, height: number): void {
        if (width === this.width && height === this.height) {
            return;
        }
        this.width = width;
        this.height = height;
        this.intact.geometry.dispose();
        this.intact.geometry = new PlaneGeometry(width, height);
        this.intact.position.y = height / 2;
        this.paneHeight.value = height;
        for (const impact of this.impacts.values()) {
            impact.key = "";
        }
    }

    /**
     * Fractures the pane in slot `slot` for a round crossing `impact` (world) along `direction`.
     * Cached: an unchanged shot reuses the built shards. False when the pane has no free slot left.
     */
    fracture(slot: string, impact: Vector3, direction: Vector3, params: GlassBreakParams): boolean {
        let entry = this.impacts.get(slot);
        if (!entry) {
            if (this.impacts.size >= MAX_GLASS_IMPACTS) {
                return false;
            }
            entry = this.createImpact(this.impacts.size);
            this.impacts.set(slot, entry);
        }
        // Parents too: a carried pane's group was just placed and its world matrix is still last
        // frame's (or identity before the first render).
        this.root.updateWorldMatrix(true, false);
        inverse.copy(this.root.matrixWorld).invert();
        localImpact.copy(impact).applyMatrix4(inverse);
        localDirection.copy(direction).transformDirection(inverse);
        const key = [localImpact.x, localImpact.y, localDirection.x, localDirection.y, localDirection.z]
            .map((value) => value.toFixed(3))
            .concat([this.width, this.height, params.force, params.hole, params.crumble ?? 0, params.spray ?? 0, params.chip ?? 1].map(String))
            .join(",");
        entry.uniforms.uDrag.value = Math.max(0.5, params.drag ?? GLASS.drag);
        if (key === entry.key) {
            return true;
        }
        entry.key = key;
        entry.slot.x = localImpact.x;
        entry.slot.y = localImpact.y;
        entry.mesh.geometry.dispose();
        entry.mesh.geometry = this.buildShards(localImpact.x, localImpact.y, localDirection.clone(), params);
        // Gravity in the pane's frame; the pane only turns about Y.
        (entry.uniforms.uGravity.value as Vector3).set(0, -GLASS.gravity, 0).transformDirection(inverse).multiplyScalar(GLASS.gravity);
        return true;
    }

    /** World point in the pane's frame (z = depth off the pane); needs current world matrices. */
    toLocal(world: Vector3, out: Vector3): Vector3 {
        inverse.copy(this.root.matrixWorld).invert();
        return out.copy(world).applyMatrix4(inverse);
    }

    contains(local: Vector3): boolean {
        return Math.abs(local.x) <= this.width / 2 && local.y >= 0 && local.y <= this.height;
    }

    /** `age` in world seconds since the round went through; negative = whole. */
    apply(slot: string, age: number): void {
        const impact = this.impacts.get(slot);
        if (!impact) {
            return;
        }
        const broken = age >= 0 && impact.key !== "";
        impact.mesh.visible = broken;
        impact.slot.w = broken ? 1 : 0;
        if (broken) {
            impact.uniforms.uAge.value = age;
            this.intact.visible = false;
        }
    }

    /** Every impact back to whole glass, until apply() breaks it this frame. */
    reset(): void {
        this.intact.visible = true;
        for (const impact of this.impacts.values()) {
            impact.mesh.visible = false;
            impact.slot.w = 0;
        }
    }

    dispose(): void {
        this.root.removeFromParent();
        this.intact.geometry.dispose();
        (this.intact.material as ShaderMaterial).dispose();
        for (const impact of this.impacts.values()) {
            impact.mesh.geometry.dispose();
            (impact.mesh.material as ShaderMaterial).dispose();
        }
        this.impacts.clear();
    }

    private createImpact(index: number): Impact {
        const uniforms = {
            ...this.look,
            uOpacity: this.shardOpacity,
            uPaneHeight: this.paneHeight,
            uAge: { value: 0 },
            uDrag: { value: GLASS.drag },
            uGravity: { value: new Vector3(0, -GLASS.gravity, 0) },
            uImpacts: { value: this.slots },
            uSelf: { value: index },
        };
        const mesh = new Mesh(new BufferGeometry(), glassMaterial(SHARD_VERTEX, SHARD_FRAGMENT, uniforms));
        // The shards are displaced in the shader, past any bounds three knows.
        mesh.frustumCulled = false;
        mesh.visible = false;
        this.root.add(mesh);
        return { mesh, uniforms, slot: this.slots[index], key: "" };
    }

    private buildShards(ix: number, iy: number, forward: Vector3, params: GlassBreakParams): BufferGeometry {
        const halfWidth = this.width / 2;
        const spokes = GLASS.spokes;
        const rings = GLASS.rings;
        const force = Math.max(0, params.force);
        const hole = Math.max(0.01, params.hole);
        const loose = hole * GLASS.looseRings;
        const crumble = Math.min(1, Math.max(0, params.crumble ?? 0));
        const crumbleReach = hole * 1.9;
        const spray = Math.min(1, Math.max(0, params.spray ?? 0));
        forward.normalize();

        // Crack lattice: ring r, spoke s, jittered so no two cells match.
        const lattice: Point2[][] = rings.map((ringRadius, r) => {
            const row: Point2[] = [];
            for (let s = 0; s < spokes; s++) {
                const seed = r * 131 + s * 17;
                const angle = ((s + (hash01(seed) - 0.5) * 0.55) / spokes) * Math.PI * 2;
                const distance = ringRadius * (1 + (hash01(seed + 3) - 0.5) * 0.35);
                row.push([ix + Math.cos(angle) * distance, iy + Math.sin(angle) * distance]);
            }
            return row;
        });

        const cells: Point2[][] = [];
        for (let s = 0; s < spokes; s++) {
            const next = (s + 1) % spokes;
            cells.push([[ix, iy], lattice[0][s], lattice[0][next]]);
            for (let r = 0; r < rings.length - 1; r++) {
                const quad: Point2[] = [lattice[r][s], lattice[r + 1][s], lattice[r + 1][next], lattice[r][next]];
                const split = hash01(r * 59 + s * 7 + 1);
                if (split < 0.3) {
                    cells.push([quad[0], quad[1], quad[2]], [quad[0], quad[2], quad[3]]);
                } else if (split < 0.6) {
                    cells.push([quad[0], quad[1], quad[3]], [quad[1], quad[2], quad[3]]);
                } else {
                    cells.push(quad);
                }
            }
        }

        const pieces: { polygon: Point2[]; cx: number; cy: number; index: number }[] = [];
        let vertices = GLASS.dust * 3;
        let index = 0;
        for (const cell of cells) {
            index++;
            const clipped = clipToRect(cell, -halfWidth, halfWidth, 0, this.height);
            const area = clipped.length < 3 ? 0 : polygonArea(clipped);
            if (Math.abs(area) < 2e-5) {
                continue;
            }
            // Counter-clockwise, so the faces' winding agrees with their normals.
            if (area < 0) {
                clipped.reverse();
            }
            let cx = 0;
            let cy = 0;
            for (const p of clipped) {
                cx += p[0];
                cy += p[1];
            }
            cx /= clipped.length;
            cy /= clipped.length;
            const shrunk = clipped.map((p): Point2 => {
                const dx = p[0] - cx;
                const dy = p[1] - cy;
                const length = Math.hypot(dx, dy);
                const k = length > 1e-6 ? Math.max(0.6, 1 - GLASS.gap / length) : 1;
                return [cx + dx * k, cy + dy * k];
            });
            pieces.push({ polygon: shrunk, cx, cy, index });
            vertices += slabVertexCount(shrunk.length);
        }

        const builder = new ShardBuilder(vertices);
        const motion: ShardMotion = { velocity: new Vector3(), axis: new Vector3(), spin: 0, release: 0, fall: 0 };
        for (const { polygon, cx, cy, index } of pieces) {
            const distance = Math.hypot(cx - ix, cy - iy);
            const seed = index * 29;
            radial.set(cx - ix, cy - iy, 0).normalize();
            motion.release = distance / GLASS.crackSpeed;
            randomAxis(seed + 1, motion.axis);
            const crumbled = distance >= hole && distance < crumbleReach
                && hash01(seed + 4) < crumble * (1 - (distance - hole) / (crumbleReach - hole));
            motion.fall = distance < hole || crumbled ? 1 : 0;
            if (crumbled) {
                // Knocked out of the rim slower and wider than the core.
                const back = hash01(seed + 5) < spray ? -1 : 1;
                motion.velocity.copy(forward).multiplyScalar(back * force * (60 + 140 * hash01(seed + 6)))
                    .addScaledVector(radial, force * (90 + 180 * hash01(seed + 7)));
                motion.spin = force * (600 + 1800 * hash01(seed + 8));
            } else if (distance < hole) {
                const core = 1 - distance / hole;
                const backward = hash01(seed + 5) < Math.max(0.12, spray);
                const pace = (140 + 330 * core) * (0.65 + 0.35 * hash01(seed + 6));
                const along = force * (!backward ? pace : spray > 0 ? -0.7 * pace : -(30 + 90 * hash01(seed + 6)));
                motion.velocity.copy(forward).multiplyScalar(along)
                    .addScaledVector(radial, force * (70 + 230 * hash01(seed + 7)) * (0.4 + 0.6 * (1 - core)));
                motion.spin = force * (900 + 2600 * hash01(seed + 8));
            } else if (distance < loose) {
                // Knocked a few centimetres out of plane and left hanging in the frame: big cells
                // reach far past the hole (to the pane's edge), so dropping them would cut whole
                // strips out.
                const falloff = 1 - (distance - hole) / (loose - hole);
                motion.velocity.copy(forward).multiplyScalar(force * (0.5 + 4 * falloff) * (0.5 + 0.5 * hash01(seed + 6)))
                    .addScaledVector(radial, force * 0.8 * falloff * hash01(seed + 7));
                motion.spin = 6 * falloff * hash01(seed + 8);
            } else {
                motion.velocity.set(0, 0, 0);
                motion.spin = 0;
            }
            // The web is densest and brightest at the hole and fades out to hairlines towards
            // the frame.
            const edge = distance < loose ? 1 : Math.max(0.12, 1 - (distance - loose) / 1.2);
            builder.slab(polygon, cx, cy, GLASS.thickness, motion, edge);
        }

        // Glitter: slivers ground off around the hole, the fastest of the spray.
        for (let i = 0; i < GLASS.dust; i++) {
            const seed = 7000 + i * 31;
            const angle = hash01(seed) * Math.PI * 2;
            const distance = hole * (crumble > 0 ? 1.2 : 0.7) * Math.sqrt(hash01(seed + 1));
            const cx = ix + Math.cos(angle) * distance;
            const cy = iy + Math.sin(angle) * distance;
            radial.set(Math.cos(angle), Math.sin(angle), 0);
            const backward = hash01(seed + 2) < Math.max(0.2, spray);
            const pace = 160 + 420 * hash01(seed + 3);
            const along = force * (!backward ? pace : spray > 0 ? -0.7 * pace : -(40 + 160 * hash01(seed + 3)));
            motion.velocity.copy(forward).multiplyScalar(along)
                .addScaledVector(radial, force * (60 + 420 * hash01(seed + 4)));
            motion.velocity.y += force * (hash01(seed + 5) - 0.5) * 60;
            randomAxis(seed + 6, motion.axis);
            motion.spin = force * (2000 + 5000 * hash01(seed + 9));
            motion.release = distance / GLASS.crackSpeed;
            motion.fall = 1;
            builder.sliver(cx, cy, 0, (0.003 + 0.006 * hash01(seed + 11)) * Math.max(0.1, params.chip ?? 1), seed, motion);
        }
        return builder.build();
    }
}
