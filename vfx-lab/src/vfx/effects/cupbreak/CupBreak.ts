import {
    Box3,
    CanvasTexture,
    CircleGeometry,
    CylinderGeometry,
    Group,
    Matrix4,
    Mesh,
    MeshStandardMaterial,
    Object3D,
    Quaternion,
    SRGBColorSpace,
    Vector3,
} from "three";
import { CoffeeSplash, coffeeFillMaterial, excludeFromRaycast, type CupInterior, liquidEnvironment, type SplashSettings } from "./CoffeeSplash";
import type { CupLeak } from "./config";

/*
 * The cup break, ported unchanged from the sniper playable (CupBreak.ts there): the cup is any
 * root holding a whole-cup node `Cup_Full` and pre-fractured pieces `Crack_*`, prepared once by
 * `prepareCup`, then posed as a function of break age by `applyCupBreak`. The one change: the
 * measuring in `prepareCup` is done in the root's own frame instead of world space, so a root that
 * is already placed in a scene measures the same as the game's template at the origin.
 */

export const CUP_BODY_NODE = "Cup_Full";
export const CUP_SHARD_PREFIX = "Crack_";
const COFFEE_NODE = "Coffee";
const COFFEE_BODY_NODE = "CoffeeBody";
const MAX_CRACK_POINTS = 200;
// Crack points closer than this (cup units) are one point.
const CRACK_SPACING = 0.004;
// Longer edges between two seam vertices run across a piece, not along a crack.
const MAX_SEAM_EDGE = 0.03;
// Two pieces' vertices this close (cup units) sit on the same seam.
const SEAM = 0.0015;

/**
 * The CupBreak event's numbers (event.params) with what an absent one means.
 * Distances and speeds are in the cup's own units (metres before the object's
 * scale), so the break grows with the cup.
 */
export const CUP_BREAK_DEFAULTS = {
    // Break age the cup is already at when the round passes, world seconds.
    stage: 0.02,
    // Extra break age per screen second, on top of the world clock: keeps the
    // break moving through a freeze or deep slow motion.
    screenRate: 0.12,
    // Fragments. They hold together, cracked, for `hold` world seconds
    // while the coffee bursts out, then come apart.
    hold: 0.1,
    // The fragments around the hole where the round leaves, fully on their
    // own: which ones (within `exitReach` cup units of the hole), and their
    // own clock on the cinematic's screen time, so a freeze or slow motion
    // does not stop them - they start `exitHold` screen seconds after the
    // hit and move `exitTimeScale` seconds per screen second. Then how hard,
    // in what shape (cone, 0 jet .. 1 burst), where, and their own gravity
    // and drag.
    exitReach: 0.03,
    exitHold: 0.5,
    exitTimeScale: 0.15,
    exitGravity: 9.8,
    exitDrag: 0.4,
    exitForce: 1,
    exitForceVariation: 0.5,
    exitSpread: 40,
    exitRadial: 0.4,
    exitDirYaw: 0,
    exitDirPitch: 10,
    exitSpin: 6,
    force: 0.12,
    forceVariation: 0.5,
    spread: 35,
    radial: 0.55,
    dirYaw: 0,
    dirPitch: 10,
    spin: 2,
    gravity: 9.8,
    drag: 0.4,
    // Coffee.
    coffeeLevel: 0.85,
    // Radius of the coffee (surface and volume) as a share of the inside.
    fillRadius: 1,
    splashTime: 0.15,
    // When each hole starts to spill, world seconds after the hit: the near
    // one first, the far one once the round is through.
    entryDelay: 0,
    exitDelay: 0.04,
    // Coffee squirting out of every crack, harder the deeper the crack sits
    // under the surface: how many cracks leak, how hard, and from when.
    cracks: 1,
    crackForce: 0.7,
    crackDelay: 0.03,
    liquidForce: 1,
    crown: 1,
    crownRadius: 1,
    crownDrops: 1,
    corona: 1,
    jet: 1,
    spray: 1,
    drips: 1,
    holeFlow: 1,
    // The splash where the round goes in, fitted to the fill (see
    // SplashSettings in CoffeeSplash).
    entryOffset: 0,
    plugAlong: 0,
    plugSide: 0,
    plugUp: 0,
    entryPlug: 1,
    entryDepth: 0.014,
    entryCorona: 1,
    entryAngle: 58,
    entryYaw: 0,
    entryPitch: 0,
    // Coffee welling out along the cracks around the bullet holes: how far
    // from a hole (cup units) and how thick.
    seamReach: 0.035,
    seamLeak: 1,
    dropSize: 1,
    // ParticleBurst intensities (the older puff on top), 0 = off.
    glass: 0,
    coffee: 0,
} as const;

export type CupBreakParam = keyof typeof CUP_BREAK_DEFAULTS;

// World seconds after which nothing moves any more: everything is out of frame.
const MAX_AGE = 2;

// JSON-safe (Object3D.clone() copies userData through JSON).
interface CupShape {
    // Rim height, the inside floor, and the inner/outer wall radii.
    height: number;
    floor: number;
    radius: number;
    outer: number;
    center: [number, number];
    // Points along the seams between the pieces on the outside wall, with
    // the wall's outward direction: where coffee squirts out once it cracks.
    cracks: number[][];
    // The crack lines themselves on the outside wall, as segments:
    // ax, ay, az, bx, by, bz, outward x, outward z.
    seams: number[][];
}

interface ShardData {
    rest: number[];
    outward: number[];
    seed: number;
    stays: boolean;
}

interface CupRig {
    readonly body: Object3D | null;
    readonly coffee: Object3D | null;
    readonly coffeeBody: Object3D | null;
    readonly shards: Object3D[];
    splash: CoffeeSplash | null;
}

const rigs = new WeakMap<Object3D, CupRig>();
const toRoot = new Matrix4();
const bounds = new Box3();
const boundsCenter = new Vector3();
const worldQuaternion = new Quaternion();
const worldScale = new Vector3();
const gravity = new Vector3();
const liquidGravity = new Vector3();
// Coffee always falls at real gravity; the fragments' gravity is art-directed.
const LIQUID_GRAVITY = 9.8;
const direction = new Vector3();
const localPoint = new Vector3();
const localDirection = new Vector3();
const exitLocal = new Vector3();
const basisU = new Vector3();
const basisW = new Vector3();
const cone = new Vector3();
const velocity = new Vector3();
const outward = new Vector3();
const axis = new Vector3();
const interiorCenter = new Vector3();
const UP = new Vector3(0, 1, 0);
const interior: { center: Vector3; radius: number; outer: number; floor: number; level: number; cracks: number[][]; seams: number[][] } = {
    center: interiorCenter, radius: 0, outer: 0, floor: 0, level: 0, cracks: [], seams: [],
};
let cupParams: Record<string, number> = {};
const p = (key: CupBreakParam): number => cupBreakParam(cupParams, key);
const mainGroup: ShardGroup = { time: 0, force: 0, forceVariation: 0, spread: 0, radial: 0, dirYaw: 0, dirPitch: 0, spin: 0, gravity: 0, drag: 0 };
const exitGroup: ShardGroup = { ...mainGroup };
const splash: SplashSettings = { time: 0, entryDelay: 0, exitDelay: 0, cracks: 0, crackForce: 0, crackDelay: 0, crownRadius: 1, crownDrops: 0, holeFlow: 0, entryOffset: 0, plugAlong: 0, plugSide: 0, plugUp: 0, bulletRadius: 0, entryPlug: 1, entryDepth: 0, entryCorona: 1, entryAngle: 58, entryYaw: 0, entryPitch: 0, seamReach: 0, seamLeak: 0, leaks: [], force: 0, crown: 0, corona: 0, jet: 0, spray: 0, drips: 0, dropSize: 0 };

export function cupBreakParam(params: Record<string, number>, key: CupBreakParam): number {
    return params[key] ?? CUP_BREAK_DEFAULTS[key];
}

/** Break age at a frame: < 0 = whole. */
export function cupBreakAge(params: Record<string, number>, fired: boolean, worldAge: number, screenAge: number): number {
    if (!fired) return -1;
    return cupBreakParam(params, "stage") + Math.max(0, worldAge) + Math.max(0, screenAge) * cupBreakParam(params, "screenRate");
}

/**
 * Once on the cup template (its origin already at the bottom centre): the
 * pieces are re-centred so they tumble in place, the inside is measured for
 * the coffee, and the coffee surface is added.
 */
export function prepareCup(root: Object3D): void {
    root.updateWorldMatrix(true, true);
    toRoot.copy(root.matrixWorld).invert();
    const body = root.getObjectByName(CUP_BODY_NODE);
    const shape = measureCup(body ?? root);
    shape.cracks = findCracks(root, shape);
    shape.seams = findSeams(root, shape);
    root.userData.cup = shape;

    const pieces: { mesh: Mesh; size: number }[] = [];
    root.traverse((node) => {
        if (node.name.startsWith(CUP_SHARD_PREFIX) && node instanceof Mesh) {
            node.geometry.computeBoundingBox();
            const size = node.geometry.boundingBox!.getSize(new Vector3());
            pieces.push({ mesh: node, size: size.x * size.y * size.z });
        }
    });
    let stays: Mesh | null = null;
    let biggest = -1;
    for (const piece of pieces) {
        if (piece.size > biggest) {
            biggest = piece.size;
            stays = piece.mesh;
        }
    }
    const world = new Vector3();
    pieces.forEach(({ mesh }, index) => {
        const local = mesh.geometry.boundingBox!.getCenter(new Vector3());
        mesh.geometry.translate(-local.x, -local.y, -local.z);
        mesh.position.add(local);
        mesh.visible = false;
        mesh.updateMatrixWorld(true);
        mesh.getWorldPosition(world).applyMatrix4(toRoot);
        const out = new Vector3(world.x - shape.center[0], 0, world.z - shape.center[1]);
        if (out.lengthSq() < 1e-8) out.set(1, 0, 0);
        out.normalize();
        mesh.userData.shard = {
            rest: mesh.position.toArray(),
            outward: out.toArray(),
            seed: index + 1,
            stays: mesh === stays,
        } satisfies ShardData;
    });

    // Crema under a glossy surface: it catches the same reflections as the
    // splash rising out of it.
    const coffee = new Mesh(
        new CircleGeometry(1, 48).rotateX(-Math.PI / 2),
        new MeshStandardMaterial({ map: crema(), roughness: 0.22, metalness: 0, envMap: liquidEnvironment(), envMapIntensity: 0.9 }),
    );
    coffee.name = COFFEE_NODE;
    excludeFromRaycast(coffee);
    root.add(coffee);

    // The liquid's own volume, seen through the cracks once the cup breaks.
    const volume = new Mesh(
        new CylinderGeometry(1, 1, 1, 40, 1, true).translate(0, 0.5, 0),
        coffeeFillMaterial(),
    );
    volume.name = COFFEE_BODY_NODE;
    volume.visible = false;
    excludeFromRaycast(volume);
    root.add(volume);
}

// The pieces are closed solids, so a crack is where two pieces meet: a
// vertex on the outside wall with another piece's vertex right next to it.
function findCracks(root: Object3D, shape: CupShape): number[][] {
    const wall: { point: Vector3; piece: number }[] = [];
    const v = new Vector3();
    let piece = 0;
    root.updateMatrixWorld(true);
    root.traverse((node) => {
        if (!node.name.startsWith(CUP_SHARD_PREFIX) || !(node instanceof Mesh)) return;
        const positions = node.geometry.getAttribute("position");
        for (let i = 0; i < positions.count; i++) {
            v.fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld).applyMatrix4(toRoot);
            const r = Math.hypot(v.x - shape.center[0], v.z - shape.center[1]);
            if (r < shape.outer * 0.93 || r > shape.outer * 1.06) continue;
            if (v.y < shape.floor + 0.003 || v.y > shape.height - 0.003) continue;
            wall.push({ point: v.clone(), piece });
        }
        piece++;
    });
    const found: Vector3[] = [];
    for (const a of wall) {
        if (wall.some((b) => b.piece !== a.piece && b.point.distanceToSquared(a.point) < SEAM * SEAM)) found.push(a.point);
    }
    const kept: Vector3[] = [];
    for (const point of found) {
        if (kept.every((other) => other.distanceTo(point) > CRACK_SPACING)) kept.push(point);
    }
    const picked: number[][] = [];
    for (const p of kept.slice(0, MAX_CRACK_POINTS)) {
        const nx = p.x - shape.center[0];
        const nz = p.z - shape.center[1];
        const l = Math.hypot(nx, nz) || 1;
        picked.push([p.x, p.y, p.z, nx / l, nz / l]);
    }
    return picked;
}

// The crack lines: edges of a piece whose both ends sit on a seam (another
// piece's vertex right next to them) on the outside wall.
function findSeams(root: Object3D, shape: CupShape): number[][] {
    const pieces: { mesh: Mesh; world: Vector3[] }[] = [];
    root.updateMatrixWorld(true);
    root.traverse((node) => {
        if (!node.name.startsWith(CUP_SHARD_PREFIX) || !(node instanceof Mesh)) return;
        const positions = node.geometry.getAttribute("position");
        const world: Vector3[] = [];
        for (let i = 0; i < positions.count; i++) {
            world.push(new Vector3().fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld).applyMatrix4(toRoot));
        }
        pieces.push({ mesh: node, world });
    });
    const onWall = (v: Vector3) => {
        const r = Math.hypot(v.x - shape.center[0], v.z - shape.center[1]);
        return r > shape.outer * 0.93 && r < shape.outer * 1.06 && v.y > shape.floor + 0.002 && v.y < shape.height - 0.002;
    };
    const seams: number[][] = [];
    const seen = new Set<string>();
    pieces.forEach(({ mesh, world }, self) => {
        const onSeam = world.map((v) => onWall(v)
            && pieces.some((other, k) => k !== self && other.world.some((w) => w.distanceToSquared(v) < SEAM * SEAM)));
        const index = mesh.geometry.getIndex();
        const count = index ? index.count : world.length;
        const at = (n: number) => (index ? index.getX(n) : n);
        for (let n = 0; n + 2 < count; n += 3) {
            for (let e = 0; e < 3; e++) {
                const i = at(n + e);
                const j = at(n + ((e + 1) % 3));
                if (!onSeam[i] || !onSeam[j]) continue;
                const a = world[i];
                const b = world[j];
                const length = a.distanceTo(b);
                if (length < 1e-4 || length > MAX_SEAM_EDGE) continue;
                const mx = (a.x + b.x) / 2;
                const my = (a.y + b.y) / 2;
                const mz = (a.z + b.z) / 2;
                const key = `${Math.round(mx * 2000)},${Math.round(my * 2000)},${Math.round(mz * 2000)}`;
                if (seen.has(key)) continue;
                seen.add(key);
                const nx = mx - shape.center[0];
                const nz = mz - shape.center[1];
                const l = Math.hypot(nx, nz) || 1;
                seams.push([a.x, a.y, a.z, b.x, b.y, b.z, nx / l, nz / l]);
            }
        }
    });
    return seams;
}

// The rim (the top few millimetres) is a clean ring the handle never
// reaches: its middle is the cup's axis, its inner edge the inside wall and
// its outer edge the outside. The inside floor is the lowest point of the
// inner wall. The handle would win any "widest vertex" or bounding-box
// measure of the whole body.
function measureCup(body: Object3D): CupShape {
    const vertices: Vector3[] = [];
    body.updateMatrixWorld(true);
    body.traverse((node) => {
        if (!(node instanceof Mesh)) return;
        const positions = node.geometry.getAttribute("position");
        for (let i = 0; i < positions.count; i++) {
            vertices.push(new Vector3().fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld).applyMatrix4(toRoot));
        }
    });
    const box = new Box3().setFromPoints(vertices);
    const height = box.max.y;
    const rimBand = Math.max(1e-4, (box.max.y - box.min.y) * 0.05);
    const rim = vertices.filter((v) => v.y > box.max.y - rimBand);
    const rimBox = new Box3().setFromPoints(rim);
    const cx = (rimBox.min.x + rimBox.max.x) / 2;
    const cz = (rimBox.min.z + rimBox.max.z) / 2;
    const distance = (v: Vector3) => Math.hypot(v.x - cx, v.z - cz);
    let inner = Infinity;
    let outer = 0;
    for (const v of rim) {
        inner = Math.min(inner, distance(v));
        outer = Math.max(outer, distance(v));
    }
    let floor = box.min.y;
    let lowest = Infinity;
    for (const v of vertices) {
        if (Math.abs(distance(v) - inner) < inner * 0.06 && v.y > box.min.y + rimBand * 0.5) lowest = Math.min(lowest, v.y);
    }
    if (Number.isFinite(lowest)) floor = lowest;
    // A polygonal wall's flats are nearer than its corners.
    return { height, floor, radius: inner * 0.97, outer, center: [cx, cz], cracks: [], seams: [] };
}

/**
 * Snaps a point (cup frame) onto the cup's outside wall at its height, kept
 * between the floor and the rim. For placing leaks in the editor.
 */
export function snapToCupWall(root: Object3D, local: Vector3): boolean {
    const shape = root.userData.cup as CupShape | undefined;
    if (!shape) return false;
    let dx = local.x - shape.center[0];
    let dz = local.z - shape.center[1];
    const l = Math.hypot(dx, dz);
    if (l < 1e-6) {
        dx = 1;
        dz = 0;
    } else {
        dx /= l;
        dz /= l;
    }
    local.set(shape.center[0] + dx * shape.outer, Math.min(shape.height, Math.max(shape.floor, local.y)), shape.center[1] + dz * shape.outer);
    return true;
}

/** Builds the cup's break rig ahead of the cinematic (see rigOf). */
export function warmCupBreak(root: Object3D): void {
    rigOf(root);
}

/** Takes the splash off a cup and frees it; the cup stays prepared and can be rigged again. */
export function releaseCupBreak(root: Object3D): void {
    const rig = rigs.get(root);
    if (!rig) return;
    rig.splash?.dispose();
    rigs.delete(root);
}

/**
 * What the game does to a loaded cup model (CinematicProps.template): moves it so its origin is
 * the bottom centre, wraps it in a root and prepares that root. Clone the result for more cups.
 */
export function createCupRoot(model: Object3D): Group {
    model.updateMatrixWorld(true);
    bounds.setFromObject(model).getCenter(boundsCenter);
    model.position.set(-boundsCenter.x, -bounds.min.y, -boundsCenter.z);
    const root = new Group();
    root.add(model);
    root.updateMatrixWorld(true);
    prepareCup(root);
    return root;
}

/** The splash's live drops and threads, for a stats line. */
export function cupBreakActiveCount(root: Object3D): number {
    return rigs.get(root)?.splash?.activeCount ?? 0;
}

function rigOf(root: Object3D): CupRig {
    let rig = rigs.get(root);
    if (!rig) {
        const shards: Object3D[] = [];
        root.traverse((node) => {
            if (node.userData.shard) shards.push(node);
        });
        rig = {
            body: root.getObjectByName(CUP_BODY_NODE) ?? null,
            coffee: root.getObjectByName(COFFEE_NODE) ?? null,
            coffeeBody: root.getObjectByName(COFFEE_BODY_NODE) ?? null,
            shards,
            splash: null,
        };
        // Built up front, not on the first broken frame: its meshes and
        // materials would otherwise be created and compiled mid-cinematic.
        if (root.userData.cup) {
            rig.splash = new CoffeeSplash();
            root.add(rig.splash.root);
        }
        rigs.set(root, rig);
    }
    return rig;
}

/**
 * The whole break as a function of `age` (< 0 = whole cup, full of coffee).
 * `bulletPoint`/`bulletDirection` are the round's world line at the cup: the
 * holes sit where it crosses the wall, and the fragments' direction is set
 * relative to it.
 */
export function applyCupBreak(
    root: Object3D, age: number, params: Record<string, number>, bulletPoint: Vector3, bulletDirection: Vector3,
    leaks: readonly CupLeak[] = [],
    bulletRadius = 0,
    screenAge = -1,
): void {
    const shape = root.userData.cup as CupShape | undefined;
    if (!shape) return;
    const rig = rigOf(root);
    cupParams = params;
    const broken = age >= 0;
    const level = shape.floor + Math.min(1, Math.max(0, p("coffeeLevel"))) * (shape.height - shape.floor);

    if (rig.body) rig.body.visible = !broken;
    if (rig.coffee) {
        rig.coffee.visible = level > shape.floor + 1e-4;
        rig.coffee.position.set(shape.center[0], level, shape.center[1]);
        rig.coffee.scale.setScalar(shape.radius * Math.max(0.05, p("fillRadius")));
    }
    if (rig.coffeeBody) {
        rig.coffeeBody.visible = broken && level > shape.floor + 1e-4;
        rig.coffeeBody.position.set(shape.center[0], shape.floor, shape.center[1]);
        const fill = shape.radius * Math.max(0.05, p("fillRadius"));
        rig.coffeeBody.scale.set(fill, Math.max(1e-4, level - shape.floor), fill);
    }
    if (!broken) {
        for (const shard of rig.shards) shard.visible = false;
        if (rig.splash) rig.splash.root.visible = false;
        return;
    }

    const t = Math.min(age, MAX_AGE);
    root.updateWorldMatrix(true, false);
    root.getWorldQuaternion(worldQuaternion).invert();
    root.getWorldScale(worldScale);
    const unit = 1 / Math.max(1e-4, worldScale.y);
    gravity.set(0, -p("gravity") * unit, 0).applyQuaternion(worldQuaternion);

    localPoint.copy(bulletPoint);
    root.worldToLocal(localPoint);
    localDirection.copy(bulletDirection).applyQuaternion(worldQuaternion).normalize();
    const hasExit = exitHole(shape, localPoint, localDirection, exitLocal);
    setShardGroup(mainGroup, Math.max(0, t - Math.max(0, p("hold"))),
        p("force"), p("forceVariation"), p("spread"), p("radial"), p("dirYaw"), p("dirPitch"), p("spin"), p("gravity"), p("drag"));
    setShardGroup(exitGroup, Math.min(MAX_AGE, Math.max(0, screenAge - Math.max(0, p("exitHold"))) * Math.max(0, p("exitTimeScale"))),
        p("exitForce"), p("exitForceVariation"), p("exitSpread"), p("exitRadial"), p("exitDirYaw"), p("exitDirPitch"),
        p("exitSpin"), p("exitGravity"), p("exitDrag"));
    applyShards(rig, mainGroup, exitGroup, hasExit ? p("exitReach") : -1, bulletDirection, unit);

    interiorCenter.set(shape.center[0], 0, shape.center[1]);
    interior.radius = shape.radius;
    interior.outer = shape.outer;
    interior.floor = shape.floor;
    interior.level = level;
    interior.cracks = shape.cracks;
    interior.seams = shape.seams ?? [];
    splash.time = p("splashTime");
    splash.entryDelay = p("entryDelay");
    splash.exitDelay = p("exitDelay");
    splash.force = p("liquidForce");
    splash.crown = p("crown");
    splash.crownRadius = p("crownRadius");
    splash.crownDrops = p("crownDrops");
    splash.corona = p("corona");
    splash.jet = p("jet");
    splash.spray = p("spray");
    splash.drips = p("drips");
    splash.holeFlow = p("holeFlow");
    splash.entryOffset = p("entryOffset");
    splash.plugAlong = p("plugAlong");
    splash.plugSide = p("plugSide");
    splash.plugUp = p("plugUp");
    splash.bulletRadius = bulletRadius * unit;
    splash.entryPlug = p("entryPlug");
    splash.entryDepth = p("entryDepth");
    splash.entryCorona = p("entryCorona");
    splash.entryAngle = p("entryAngle");
    splash.entryYaw = p("entryYaw");
    splash.entryPitch = p("entryPitch");
    splash.seamReach = p("seamReach");
    splash.seamLeak = p("seamLeak");
    splash.leaks = leaks;
    splash.cracks = p("cracks");
    splash.crackForce = p("crackForce");
    splash.crackDelay = p("crackDelay");
    splash.dropSize = p("dropSize");
    liquidGravity.set(0, -LIQUID_GRAVITY * unit, 0).applyQuaternion(worldQuaternion);
    rig.splash?.update(t, interior as CupInterior, splash, localPoint, localDirection, liquidGravity, unit);
}

function setShardGroup(
    group: ShardGroup, time: number, force: number, forceVariation: number, spread: number, radial: number,
    dirYaw: number, dirPitch: number, spin: number, gravity: number, drag: number,
): void {
    group.time = time;
    group.force = force;
    group.forceVariation = forceVariation;
    group.spread = spread;
    group.radial = radial;
    group.dirYaw = dirYaw;
    group.dirPitch = dirPitch;
    group.spin = spin;
    group.gravity = gravity;
    group.drag = drag;
}

interface ShardGroup {
    // Seconds of motion so far.
    time: number;
    force: number;
    forceVariation: number;
    spread: number;
    radial: number;
    dirYaw: number;
    dirPitch: number;
    spin: number;
    gravity: number;
    drag: number;
}

// Sets `direction` and its basis: the round's world direction turned by
// yaw/pitch, in the cup's frame.
function aim(bulletDirection: Vector3, yawDegrees: number, pitchDegrees: number): void {
    const yaw = Math.atan2(bulletDirection.x, bulletDirection.z) + toRadians(yawDegrees);
    const pitch = Math.asin(Math.max(-1, Math.min(1, bulletDirection.y))) + toRadians(pitchDegrees);
    direction.set(Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw))
        .applyQuaternion(worldQuaternion);
    basisU.copy(Math.abs(direction.y) < 0.9 ? UP : axis.set(1, 0, 0)).cross(direction).normalize();
    basisW.crossVectors(direction, basisU);
}

// The pieces within `exitReach` of the exit hole follow `atExit`, the rest
// `main`; each group with its own start, force, shape and direction.
function applyShards(
    rig: CupRig, main: ShardGroup, atExit: ShardGroup, exitReach: number, bulletDirection: Vector3, unit: number,
): void {
    for (let g = 0; g < 2; g++) {
        const group = g === 0 ? main : atExit;
        aim(bulletDirection, group.dirYaw, group.dirPitch);
        const drag = Math.max(0, group.drag);
        gravity.set(0, -group.gravity * unit, 0).applyQuaternion(worldQuaternion);
        const spread = toRadians(group.spread);
        const radial = Math.min(1, Math.max(0, group.radial));
        for (const shard of rig.shards) {
            const data = shard.userData.shard as ShardData;
            // Rest position in the cup's frame (the pieces sit in the model, offset in the cup).
            const parent = shard.parent!.position;
            const nearExit = exitReach >= 0 && !data.stays
                && Math.hypot(data.rest[0] + parent.x - exitLocal.x, data.rest[1] + parent.y - exitLocal.y, data.rest[2] + parent.z - exitLocal.z) <= exitReach;
            if ((group === atExit) !== nearExit) continue;
            shard.visible = true;
            shard.position.fromArray(data.rest);
            if (data.stays) {
                shard.quaternion.identity();
                continue;
            }
            const time = group.time;
            const travel = drag > 0 ? (1 - Math.exp(-drag * time)) / drag : time;
            coneDirection(spread, hash(data.seed, 1), hash(data.seed, 2), cone);
            velocity.copy(cone).multiplyScalar(1 - radial).addScaledVector(outward.fromArray(data.outward), radial).normalize();
            velocity.multiplyScalar(group.force * (1 - group.forceVariation * hash(data.seed, 3)) * unit);
            shard.position.addScaledVector(velocity, travel).addScaledVector(gravity, 0.5 * time * time);
            axis.set(hash(data.seed, 4) - 0.5, hash(data.seed, 5) - 0.5, hash(data.seed, 6) - 0.5);
            if (axis.lengthSq() < 1e-6) axis.set(1, 0, 0);
            shard.quaternion.setFromAxisAngle(axis.normalize(), group.spin * (0.4 + 0.6 * hash(data.seed, 7)) * time);
        }
    }
}

// Where the round's line leaves the cup's outer wall (cup frame); false if
// it misses the cup.
function exitHole(shape: CupShape, point: Vector3, dir: Vector3, out: Vector3): boolean {
    const ox = point.x - shape.center[0];
    const oz = point.z - shape.center[1];
    const dl = Math.hypot(dir.x, dir.z);
    if (dl < 1e-6) return false;
    const dx = dir.x / dl;
    const dz = dir.z / dl;
    const along = ox * dx + oz * dz;
    const side = ox * -dz + oz * dx;
    if (Math.abs(side) >= shape.outer) return false;
    const half = Math.sqrt(shape.outer * shape.outer - side * side);
    const s = half - along;
    out.set(point.x + dx * s, point.y + (dir.y / dl) * s, point.z + dz * s);
    return true;
}

// A direction inside the cone of half-angle `spread` around `direction`
// (basis basisU/basisW), denser towards the middle.
function coneDirection(spread: number, a: number, b: number, out: Vector3): Vector3 {
    const theta = spread * Math.sqrt(a);
    const phi = b * Math.PI * 2;
    const sin = Math.sin(theta);
    return out.copy(direction).multiplyScalar(Math.cos(theta))
        .addScaledVector(basisU, Math.cos(phi) * sin)
        .addScaledVector(basisW, Math.sin(phi) * sin);
}

function toRadians(degrees: number): number {
    return (degrees * Math.PI) / 180;
}

// Deterministic 0..1, so every frame and every clone break the same way.
function hash(index: number, salt: number): number {
    const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
    return value - Math.floor(value);
}

// Crema: warm tan foam, darker towards the rim, mottled, with a faint
// trace of the pour.
function crema(): CanvasTexture {
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d")!;
    const c = size / 2;
    const gradient = context.createRadialGradient(c, c, 0, c, c, c);
    gradient.addColorStop(0, "#a36d3d");
    gradient.addColorStop(0.55, "#8d5a2e");
    gradient.addColorStop(0.86, "#6a3d1b");
    gradient.addColorStop(0.97, "#4a260e");
    gradient.addColorStop(1, "#3a1b0a");
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
    for (let i = 0; i < 900; i++) {
        const a = hash(i, 11) * Math.PI * 2;
        const r = Math.sqrt(hash(i, 12)) * c * 0.92;
        const light = hash(i, 13) > 0.5;
        context.fillStyle = light ? "rgba(214, 170, 120, 0.10)" : "rgba(70, 35, 12, 0.10)";
        context.beginPath();
        context.arc(c + Math.cos(a) * r, c + Math.sin(a) * r, 1 + hash(i, 14) * 4, 0, Math.PI * 2);
        context.fill();
    }
    context.strokeStyle = "rgba(220, 180, 130, 0.12)";
    context.lineWidth = 6;
    context.beginPath();
    for (let a = 0; a < Math.PI * 3; a += 0.08) {
        const r = 10 + a * 9;
        context.lineTo(c + 12 + Math.cos(a) * r, c - 8 + Math.sin(a) * r * 0.85);
    }
    context.stroke();
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
}
