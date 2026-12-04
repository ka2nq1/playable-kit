import {
    BufferAttribute,
    BufferGeometry,
    CylinderGeometry,
    CanvasTexture,
    Color,
    DoubleSide,
    DynamicDrawUsage,
    EquirectangularReflectionMapping,
    InstancedMesh,
    Matrix4,
    Mesh,
    MeshStandardMaterial,
    Object3D,
    Quaternion,
    SphereGeometry,
    SRGBColorSpace,
    Vector3,
} from "three";
import type { CupLeak } from "./config";

/*
 * Ported unchanged from the sniper playable's bullet cinematic. Shared resources (materials, the
 * painted environment, the teardrop) are module singletons as there, so `dispose()` frees only
 * what one splash owns.
 */

// three raycasts invisible objects too and only skips a subtree when raycast() returns false, so
// decoration under a shootable root opts out explicitly.
const skipRaycast = (): false => false;

export function excludeFromRaycast(object: Object3D): void {
    object.raycast = skipRaycast;
}

/** The cup's inside, in its own units (metres before the object's scale). */
export interface CupInterior {
    readonly center: Vector3;
    readonly radius: number;
    readonly outer: number;
    readonly floor: number;
    readonly level: number;
    // Seam points on the outside wall: x, y, z, outward x, outward z.
    readonly cracks: readonly number[][];
    // Crack line segments: ax, ay, az, bx, by, bz, outward x, outward z.
    readonly seams: readonly number[][];
}

export interface SplashSettings {
    // World seconds the splash takes to fully develop.
    time: number;
    // World seconds after the hit each hole starts to spill: the round
    // reaches the far wall later than the near one.
    entryDelay: number;
    exitDelay: number;
    // Coffee squirting out of the cracks: share of cracks leaking (above 1
    // thicker), pressure scale, and world seconds after the hit it starts.
    cracks: number;
    crackForce: number;
    crackDelay: number;
    // Distances and speeds scale.
    force: number;
    crown: number;
    // Crown base radius as a share of the cup's inside, and how many drops
    // jump up out of the surface inside it.
    crownRadius: number;
    crownDrops: number;
    corona: number;
    jet: number;
    spray: number;
    drips: number;
    // The liquid filling each bullet hole and pouring out of it: thickness
    // of the plug that hides the hole and of the gush below it.
    holeFlow: number;
    // The splash where the round goes in, to fit it to the cup's fill: moved
    // along the wall's outward direction (negative = into the cup), its plug's
    // thickness scale and how deep into the cup it starts, the fan's size
    // scale and opening angle, and its direction turned by yaw/pitch.
    entryOffset: number;
    // Where the coffee filling the entry hole sits, moved from the hole:
    // along the round (+ out of the cup), sideways and up, cup units.
    plugAlong: number;
    plugSide: number;
    plugUp: number;
    // The round's radius in cup units: the liquid in a hole is always thicker.
    bulletRadius: number;
    entryPlug: number;
    entryDepth: number;
    entryCorona: number;
    entryAngle: number;
    entryYaw: number;
    entryPitch: number;
    // Liquid welling out along the seams around the holes: reach from a hole
    // (cup units) and thickness.
    seamReach: number;
    seamLeak: number;
    // Hand-placed leaks (CupBreak event).
    leaks: readonly CupLeak[];
    dropSize: number;
}

const SEGMENTS = 72;
const ROWS = 7;
const EXIT_SPIKES = 18;
const ENTRY_SPIKES = 12;
const CROWN_SPIKES = 16;
const DRIP_STREAMS = 3;
// Threads (fingers, jet, drips) are tubes: rings along, sides around.
const MAX_CRACK_JETS = 40;
const MAX_SEAMS = 120;
const MAX_LEAKS = 16;
const MAX_FAN = 12;
const MAX_TUBES = EXIT_SPIKES + ENTRY_SPIKES + CROWN_SPIKES + 1 + 2 * DRIP_STREAMS + MAX_CRACK_JETS + 4 + 2 * MAX_SEAMS + MAX_LEAKS * MAX_FAN;
// Radius of the liquid filling a bullet hole, cup units, at holeFlow 1.
const HOLE_PLUG = 0.0048;
const CORONA_BASE = 0.0035;
// The liquid in a hole is this many times the round's radius.
const BULLET_COVER = 1.4;
// A crack stream stays one thread for this many world seconds of its
// flight, then breaks into CRACK_BEADS drops along the same arc.
const CRACK_NECK_TIME = 0.03;
const CRACK_BEADS = 4;
const CRACK_BEAD_SPACING = 0.012;
const TUBE_RINGS = 9;
const TUBE_SIDES = 7;
const RIM_SIDES = 6;
const MAX_SPRAY = 220;
const MAX_CROWN_DROPS = 210;
const MAX_DROPS = MAX_SPRAY + MAX_TUBES + MAX_CRACK_JETS * CRACK_BEADS + MAX_CROWN_DROPS + 2 * MAX_SEAMS + MAX_LEAKS * (CRACK_BEADS + 2);
const CORONA_SPREAD = Math.tan((58 * Math.PI) / 180);
const CROWN_FLARE = Math.tan((16 * Math.PI) / 180);
// When along the splash the tip beads let go of their threads.
const DETACH = 0.6;
// Thick liquid reads dark, thin films and threads go amber.
const DARK = new Color(0x220b02);
const AMBER = new Color(0x8f4512);
const THICK = 0.0035;

let sheetMaterial: MeshStandardMaterial | null = null;
let beadMaterial: MeshStandardMaterial | null = null;
let dropGeometry: BufferGeometry | null = null;
let envTexture: CanvasTexture | null = null;

const entry = new Vector3();
const exit = new Vector3();
const entryNormal = new Vector3();
const exitNormal = new Vector3();
const axis = new Vector3();
const basisU = new Vector3();
const basisW = new Vector3();
const radial = new Vector3();
const point = new Vector3();
const tip = new Vector3();
const direction = new Vector3();
const velocity = new Vector3();
const down = new Vector3();
const scale = new Vector3();
const color = new Color();
const tangent = new Vector3();
const normal = new Vector3();
const binormal = new Vector3();
const previous = new Vector3();
const holeOuter = new Vector3();
const holeDirection = new Vector3();
const holeInward = new Vector3();
const seamA = new Vector3();
const leakOrigin = new Vector3();
const leakAxis = new Vector3();
const seamB = new Vector3();
const rotation = new Quaternion();
const matrix = new Matrix4();
const UP = new Vector3(0, 1, 0);

interface Sheet {
    readonly mesh: Mesh;
    readonly positions: Float32Array;
}

// One dynamic mesh for many tubes: rings of `sides` vertices each.
interface Tubes {
    readonly mesh: Mesh;
    readonly positions: Float32Array;
    readonly normals: Float32Array;
    readonly colors: Float32Array;
    readonly rings: number;
    readonly sides: number;
    count: number;
}

/**
 * Coffee leaving a cup a round went through, as a closed-form function of
 * its age, so scrubbing and slow motion show the same frame every time:
 * a short corona at each bullet hole that tears into a fan of threads with a
 * drop on every tip (the bigger fan where the round leaves), a jet along the
 * round, a crown rising from the surface, streams running down the outside
 * under the holes, and teardrop spray. Everything is in the cup's own frame.
 */
export class CoffeeSplash {
    readonly root = new Object3D();
    private readonly exitCorona: Sheet;
    private readonly entryCorona: Sheet;
    private readonly crown: Sheet;
    private readonly tubes: Tubes;
    private readonly rims: Tubes;
    private readonly drops: InstancedMesh;
    private dropCount = 0;
    private readonly entryPlug: Object3D;
    private readonly exitPlug: Object3D;
    private seamCount = 0;

    constructor() {
        this.root.name = "CoffeeSplash";
        this.exitCorona = createSheet();
        this.entryCorona = createSheet();
        this.crown = createSheet();
        this.tubes = createTubes(MAX_TUBES, TUBE_RINGS, TUBE_SIDES);
        this.rims = createTubes(3, SEGMENTS + 1, RIM_SIDES);
        this.drops = new InstancedMesh(teardrop(), liquidBeads(), MAX_DROPS);
        this.drops.instanceMatrix.setUsage(DynamicDrawUsage);
        this.drops.setColorAt(0, DARK);
        this.drops.frustumCulled = false;
        excludeFromRaycast(this.drops);
        this.entryPlug = createPlug();
        this.exitPlug = createPlug();
        this.root.add(this.exitCorona.mesh, this.entryCorona.mesh, this.crown.mesh, this.tubes.mesh, this.rims.mesh, this.drops,
            this.entryPlug, this.exitPlug);
        this.root.visible = false;
    }

    /** Drops and threads drawn on the last update. */
    get activeCount(): number {
        return this.root.visible ? this.dropCount + this.tubes.count : 0;
    }

    dispose(): void {
        this.root.removeFromParent();
        for (const sheet of [this.exitCorona, this.entryCorona, this.crown]) sheet.mesh.geometry.dispose();
        this.tubes.mesh.geometry.dispose();
        this.rims.mesh.geometry.dispose();
        this.drops.dispose();
        for (const plug of [this.entryPlug, this.exitPlug]) {
            for (const child of plug.children) (child as Mesh).geometry.dispose();
        }
    }

    /**
     * `age` world seconds since the hit (< 0 hides it). `bulletPoint` and
     * `bulletDirection` are the round's line in the cup's frame; `gravity`
     * too, in cup units per second².
     */
    update(age: number, cup: CupInterior, settings: SplashSettings, bulletPoint: Vector3, bulletDirection: Vector3, gravity: Vector3, unit: number): void {
        if (age < 0 || cup.level <= cup.floor) {
            this.root.visible = false;
            return;
        }
        this.root.visible = true;
        const u = age / Math.max(1e-3, settings.time);
        down.copy(gravity).normalize();
        holes(cup, bulletPoint, bulletDirection);

        this.tubes.count = 0;
        this.rims.count = 0;
        this.dropCount = 0;
        const thread = 0.0014 * settings.dropSize;
        const flight = settings.force * 0.5 * unit;

        const entryAge = age - Math.max(0, settings.entryDelay);
        const exitAge = age - Math.max(0, settings.exitDelay);
        const entryU = entryAge / Math.max(1e-3, settings.time);
        const exitU = exitAge / Math.max(1e-3, settings.time);

        entry.addScaledVector(entryNormal, settings.entryOffset);
        holeInward.copy(bulletDirection).negate();
        this.holePlug(this.exitPlug, exit, holeInward, exitU, settings, settings.holeFlow, cup.outer - cup.radius * 0.85, 0, 0, 0);
        holeInward.copy(bulletDirection);
        this.holePlug(this.entryPlug, entry, holeInward, entryU, settings, settings.entryPlug, settings.entryDepth + settings.entryOffset,
            settings.plugAlong, settings.plugSide, settings.plugUp);
        // Exit: out along the round and away from the wall.
        axis.copy(exitNormal).multiplyScalar(0.6).addScaledVector(bulletDirection, 0.8).normalize();
        this.corona(this.exitCorona, exit, 0.012 * settings.corona * settings.force, EXIT_SPIKES, 1, exitU, thread, flight, gravity, exitAge, settings.time, CORONA_SPREAD);
        // Entry: back towards the shooter, smaller, turned as set.
        axis.copy(entryNormal).multiplyScalar(0.85).addScaledVector(bulletDirection, -0.4).normalize();
        turn(axis, settings.entryYaw, settings.entryPitch);
        const entrySpread = Math.tan((Math.min(85, Math.max(0, settings.entryAngle)) * Math.PI) / 180);
        this.corona(this.entryCorona, entry, 0.008 * settings.corona * settings.entryCorona * settings.force, ENTRY_SPIKES, 2, entryU,
            thread * 0.85, flight, gravity, entryAge, settings.time, entrySpread);

        this.jet(exitU, thread, settings, bulletDirection);
        this.crownSheet(u, cup, thread, settings, flight, gravity, age);
        this.dripStreams(exitU, entryU, cup, thread, settings);
        this.crackJets(cup, thread, settings, gravity, age, unit);
        this.seamCount = 0;
        this.seamLeaks(cup, thread, settings, entryU, exitU);
        this.customLeaks(cup, thread, settings, gravity, unit, age);

        this.spray(cup, settings, bulletDirection, gravity, age, entryAge, exitAge, unit);
        this.crownDrops(cup, settings, gravity, age, unit);
        for (let i = this.dropCount; i < MAX_DROPS; i++) {
            this.drops.setMatrixAt(i, matrix.makeScale(0, 0, 0));
        }
        this.drops.instanceMatrix.needsUpdate = true;
        if (this.drops.instanceColor) this.drops.instanceColor.needsUpdate = true;
        finishTubes(this.tubes);
        finishTubes(this.rims);
    }

    // A short cone of liquid around `axis` opening from the hole at `origin`,
    // its rim scalloped into spikes; each spike carries on as a thread with a
    // drop on the tip, and the drops let go late on.
    private corona(
        sheet: Sheet, origin: Vector3, size: number, spikeCount: number, seed: number, u: number,
        thread: number, flight: number, gravity: Vector3, age: number, time: number, spread: number,
    ): void {
        const base = CORONA_BASE;
        // Opens fast, then the film drains into its threads and is gone.
        const grow = easeOut(Math.min(1, u * 1.4)) * fade(u, 1.1, 0.8);
        const length = size * grow;
        sheet.mesh.visible = length > 1e-5;
        if (!sheet.mesh.visible) return;
        frame(axis);
        const sag = 0.5 * Math.min(1, u);
        const positions = sheet.positions;
        let v = 0;
        for (let j = 0; j <= ROWS; j++) {
            const f = j / ROWS;
            for (let i = 0; i <= SEGMENTS; i++) {
                const theta = (i / SEGMENTS) * Math.PI * 2;
                const rim = waviness(theta, seed) + 0.3 * spikes(theta, seed, spikeCount) * f * f;
                ring(theta);
                const along = length * f * rim;
                point.copy(origin).addScaledVector(axis, along).addScaledVector(radial, base + along * spread)
                    .addScaledVector(down, sag * along * f);
                positions[v++] = point.x;
                positions[v++] = point.y;
                positions[v++] = point.z;
            }
        }
        commit(sheet);
        this.rim(sheet, thread * 1.1);

        const late = easeOut(Math.min(1, Math.max(0, (u - 0.08) / 0.7)));
        for (let k = 0; k < spikeCount; k++) {
            const theta = spikeAngle(seed, k, spikeCount);
            ring(theta);
            const along = length * (waviness(theta, seed) + 0.3 * spikes(theta, seed, spikeCount));
            tip.copy(origin).addScaledVector(axis, along).addScaledVector(radial, base + along * spread)
                .addScaledVector(down, sag * along);
            direction.copy(axis).addScaledVector(radial, spread).normalize();
            const reach = size * late * fade(u, 1.1, 0.8) * (0.8 + 2.2 * hash(seed * 31 + k, 1)) + (u > 1.1 ? size * 0.4 : 0);
            this.thread(tip, direction, reach, thread * (0.8 + 0.5 * hash(seed * 31 + k, 2)), u, flight, gravity, age, time);
        }
    }

    // A thin wall rising from the surface and flaring out, uneven along its
    // rim, every spike ending in a thread and a drop.
    private crownSheet(u: number, cup: CupInterior, thread: number, settings: SplashSettings, flight: number, gravity: Vector3, age: number): void {
        const rise = easeOut(Math.min(1, u * 1.2)) * fade(u, 1.2, 0.9);
        const height = 0.015 * settings.crown * settings.force * rise;
        const sheet = this.crown;
        sheet.mesh.visible = height > 1e-5;
        if (!sheet.mesh.visible) return;
        const base = cup.radius * 0.97 * Math.max(0.05, settings.crownRadius);
        const positions = sheet.positions;
        let v = 0;
        for (let j = 0; j <= ROWS; j++) {
            const f = j / ROWS;
            for (let i = 0; i <= SEGMENTS; i++) {
                const theta = (i / SEGMENTS) * Math.PI * 2;
                const h = height * f * (waviness(theta, 7) + 0.4 * spikes(theta, 7, CROWN_SPIKES) * f * f);
                const r = base + h * CROWN_FLARE * (0.6 + f);
                positions[v++] = cup.center.x + Math.cos(theta) * r;
                positions[v++] = cup.level + h;
                positions[v++] = cup.center.z + Math.sin(theta) * r;
            }
        }
        commit(sheet);
        this.rim(sheet, thread * 1.2);
        const late = easeOut(Math.min(1, Math.max(0, (u - 0.1) / 0.7)));
        for (let k = 0; k < CROWN_SPIKES; k++) {
            const theta = spikeAngle(7, k, CROWN_SPIKES);
            const h = height * (waviness(theta, 7) + 0.4 * spikes(theta, 7, CROWN_SPIKES));
            const r = base + h * CROWN_FLARE * 1.6;
            tip.set(cup.center.x + Math.cos(theta) * r, cup.level + h, cup.center.z + Math.sin(theta) * r);
            direction.set(Math.cos(theta) * CROWN_FLARE * 1.4, 1, Math.sin(theta) * CROWN_FLARE * 1.4).normalize();
            const reach = 0.016 * settings.crown * settings.force * late * (0.3 + 0.8 * hash(70 + k, 1));
            this.thread(tip, direction, reach, thread * (0.7 + 0.5 * hash(70 + k, 2)), u, flight * 0.8, gravity, age, settings.time);
        }
    }

    // The hole is never open: from the moment it exists, coffee from the
    // cup's fill sits in it around the round's path - a rounded column along
    // the bullet line, always thicker than the (scaled) round, from inside the
    // cup to just outside the wall, in the fill's own colour. `inward` points
    // along the round into the cup; along/side/up move it from the hole. It is
    // independent of the fan around the hole.
    private holePlug(
        plug: Object3D, hole: Vector3, inward: Vector3, u: number, settings: SplashSettings, scale: number, depth: number,
        along: number, side: number, up: number,
    ): void {
        plug.visible = u > 0 && scale > 0;
        if (!plug.visible) return;
        const full = Math.max(HOLE_PLUG * scale, settings.bulletRadius * BULLET_COVER * Math.max(1, scale), settings.bulletRadius * 1.15);
        const radius = full * (0.75 + 0.25 * easeOut(Math.min(1, u * 6)));
        // Through a slanted hole the path inside the wall is longer.
        const slant = Math.max(0.3, Math.abs(inward.dot(holeNormalOf(hole))));
        holeDirection.copy(inward).negate();
        basisU.crossVectors(UP, holeDirection);
        if (basisU.lengthSq() < 1e-8) basisU.set(1, 0, 0);
        basisU.normalize();
        basisW.crossVectors(holeDirection, basisU);
        point.copy(hole).addScaledVector(holeDirection, along).addScaledVector(basisU, side).addScaledVector(basisW, up);
        tip.copy(point).addScaledVector(inward, Math.max(radius, depth) / slant + radius);
        holeOuter.copy(point).addScaledVector(inward, -radius * 0.6);
        const length = tip.distanceTo(holeOuter);
        const column = plug.children[0];
        const inner = plug.children[1];
        const outer = plug.children[2];
        column.position.copy(tip).add(holeOuter).multiplyScalar(0.5);
        column.quaternion.setFromUnitVectors(UP, holeDirection);
        column.scale.set(radius, Math.max(1e-5, length), radius);
        inner.position.copy(tip);
        inner.scale.setScalar(radius);
        outer.position.copy(holeOuter);
        outer.scale.setScalar(radius * 1.05);
    }

    // The core punched out after the round, thinning and bending down.
    private jet(u: number, thread: number, settings: SplashSettings, bulletDirection: Vector3): void {
        const length = 0.03 * settings.jet * settings.force * easeOut(Math.min(1, u * 1.3));
        if (length <= 1e-5) return;
        direction.copy(bulletDirection).multiplyScalar(0.85).addScaledVector(exitNormal, 0.35).normalize();
        this.tube(exit, direction, length, 0.3 * Math.min(1, u), thread * 2.6, thread * 0.9);
        this.drop(point, thread * 1.8, tangent, 1.3);
    }

    // Liquid escaping the holes runs down the outside of the wall.
    private dripStreams(exitU: number, entryU: number, cup: CupInterior, thread: number, settings: SplashSettings): void {
        if (settings.drips <= 0) return;
        for (let h = 0; h < 2; h++) {
            const hole = h === 0 ? exit : entry;
            const outward = h === 0 ? exitNormal : entryNormal;
            const u = h === 0 ? exitU : entryU;
            const flow = easeOut(Math.min(1, Math.max(0, (u - 0.1) / 0.9)));
            if (flow <= 0) continue;
            const angle = Math.atan2(outward.z, outward.x);
            for (let k = 0; k < DRIP_STREAMS; k++) {
                const a = angle + (k - 1) * 0.14 + (hash(k + 50, 3) - 0.5) * 0.08;
                const length = Math.min(hole.y - cup.floor, 0.03 * settings.drips * flow * (0.5 + 0.7 * hash(k + 50, 4)));
                if (length <= 1e-4) continue;
                const r = cup.outer + thread * 0.6;
                tip.set(cup.center.x + Math.cos(a) * r, hole.y - 0.002, cup.center.z + Math.sin(a) * r);
                this.tube(tip, previous.set(0, -1, 0), length, 0, thread * 1.1, thread * 0.8);
                this.drop(point, thread * 1.5, tangent, 1.25);
            }
        }
    }

    // Each leaking crack squirts a thin arc, faster the deeper it sits under
    // the surface (Torricelli), each starting a little apart from the others.
    private crackJets(cup: CupInterior, thread: number, settings: SplashSettings, gravity: Vector3, age: number, unit: number): void {
        const jets = Math.min(cup.cracks.length, Math.round(MAX_CRACK_JETS * Math.min(1, Math.max(0, settings.cracks))));
        const weight = Math.sqrt(Math.max(0, settings.cracks));
        const g = gravity.length();
        for (let k = 0; k < jets; k++) {
            // Spread over every seam of the cup, not the first ones found.
            const i = Math.floor((k * cup.cracks.length) / jets);
            const c = cup.cracks[i];
            if (c[1] > cup.level - 0.002) continue;
            const since = age - crackStart(i, settings);
            if (since <= 0) continue;
            crackVelocity(c, cup, i, settings, unit);
            const speed = velocity.length();
            if (speed <= 1e-6) continue;
            const neck = Math.min(since, CRACK_NECK_TIME);
            tip.set(c[0], c[1], c[2]);
            direction.copy(velocity).divideScalar(speed);
            this.tube(tip, direction, speed * neck, (0.5 * g * neck) / speed, thread * 0.6 * weight, thread * 0.3 * weight);
            // Round off where the thread leaves the wall.
            this.drop(tip, thread * 0.6 * weight, direction, 1);
            // Further along the arc the thread has already broken up.
            for (let k = 0; k < CRACK_BEADS; k++) {
                const s = CRACK_NECK_TIME + (k + 0.5) * CRACK_BEAD_SPACING;
                if (s > since) break;
                point.set(c[0], c[1], c[2]).addScaledVector(velocity, s).addScaledVector(gravity, 0.5 * s * s);
                tangent.copy(velocity).addScaledVector(gravity, s);
                this.drop(point, thread * (0.75 - 0.1 * k) * weight, tangent, 1.5 + 0.2 * hash(i * 7 + k, 4));
            }
        }
    }

    // Near a hole the cracks well up with coffee: a bead of liquid along the
    // seam with drops at its joints, and short runs hanging off it. It spreads
    // out from the hole along the cracks and thins with distance.
    private seamLeaks(cup: CupInterior, thread: number, settings: SplashSettings, entryU: number, exitU: number): void {
        if (settings.seamLeak <= 0 || settings.seamReach <= 0) return;
        this.seamWell(cup, thread, entry, settings.seamReach, settings.seamLeak, entryU, 0);
        this.seamWell(cup, thread, exit, settings.seamReach, settings.seamLeak, exitU, 1);
    }

    // The cracks within `reach` of `origin` well up with coffee: a bead of
    // liquid along each seam with drops at its joints, and short runs hanging
    // off it. It spreads out from `origin` and thins with distance.
    private seamWell(cup: CupInterior, thread: number, origin: Vector3, reach: number, size: number, u: number, seed: number): void {
        if (u <= 0 || reach <= 0 || size <= 0) return;
        for (let n = 0; n < cup.seams.length && this.seamCount < MAX_SEAMS; n++) {
            const seam = cup.seams[n];
            const midY = (seam[1] + seam[4]) / 2;
            if (midY > cup.level - 0.001) continue;
            const near = Math.hypot((seam[0] + seam[3]) / 2 - origin.x, midY - origin.y, (seam[2] + seam[5]) / 2 - origin.z);
            if (near > reach) continue;
            const along = near / reach;
            const grow = easeOut(Math.min(1, Math.max(0, u * 1.4 - along * 0.7)));
            if (grow <= 0) continue;
            const weight = 1 - along;
            const r = thread * 2.3 * size * (0.35 + 0.65 * weight) * grow;
            if (r < 1e-5) continue;
            this.seamCount++;
            seamA.set(seam[0] + seam[6] * r * 0.6, seam[1], seam[2] + seam[7] * r * 0.6);
            seamB.set(seam[3] + seam[6] * r * 0.6, seam[4], seam[5] + seam[7] * r * 0.6);
            holeDirection.copy(seamB).sub(seamA);
            const length = holeDirection.length();
            if (length < 1e-6) continue;
            holeDirection.divideScalar(length);
            this.tube(seamA, holeDirection, length, 0, r, r);
            this.drop(seamA, r * 1.02, holeDirection, 1);
            this.drop(seamB, r * 1.02, holeDirection, 1);
            if (weight > 0.35 && hash(n + 500 + seed * 37, 1) < 0.3) {
                tip.copy(seamA).add(seamB).multiplyScalar(0.5);
                holeDirection.set(seam[6], 0, seam[7]).addScaledVector(down, 0.9).normalize();
                const run = 0.012 * size * weight * grow * (0.5 + hash(n + 500 + seed * 37, 2));
                this.tube(tip, holeDirection, run, 0.5, r * 0.75, r * 0.35);
                this.drop(point, r * 0.6, tangent, 1.5);
            }
        }
    }

    // The hand-placed leaks, each with its own shape and timing.
    private customLeaks(cup: CupInterior, thread: number, settings: SplashSettings, gravity: Vector3, unit: number, age: number): void {
        const g = gravity.length();
        const leaks = settings.leaks;
        for (let n = 0; n < leaks.length && n < MAX_LEAKS; n++) {
            const leak = leaks[n];
            const since = age - Math.max(0, leak.delay);
            if (since <= 0 || leak.size <= 0) continue;
            const u = since / Math.max(1e-3, settings.time);
            leakOrigin.fromArray(leak.position);
            leakDirection(cup, leak);
            const radius = thread * leak.size;
            switch (leak.shape) {
                case "seam":
                    this.seamWell(cup, thread, leakOrigin, leak.reach, leak.size, u, n + 2);
                    break;
                case "jet": {
                    const speed = Math.max(0, leak.force) * unit;
                    if (speed <= 0) break;
                    velocity.copy(leakAxis).multiplyScalar(speed);
                    const neck = Math.min(since, CRACK_NECK_TIME);
                    this.drop(leakOrigin, radius * 0.8, leakAxis, 1);
                    this.tube(leakOrigin, leakAxis, speed * neck, (0.5 * g * neck) / speed, radius * 0.75, radius * 0.4);
                    for (let k = 0; k < CRACK_BEADS; k++) {
                        const s = CRACK_NECK_TIME + (k + 0.5) * CRACK_BEAD_SPACING;
                        if (s > since) break;
                        point.copy(leakOrigin).addScaledVector(velocity, s).addScaledVector(gravity, 0.5 * s * s);
                        tangent.copy(velocity).addScaledVector(gravity, s);
                        this.drop(point, radius * (0.85 - 0.1 * k), tangent, 1.5);
                    }
                    break;
                }
                case "fan": {
                    const late = easeOut(Math.min(1, u * 1.3));
                    this.drop(leakOrigin, radius * 1.4 * Math.min(1, u * 3), leakAxis, 1);
                    frame(leakAxis);
                    const spread = (Math.max(0, leak.spread) * Math.PI) / 180;
                    const count = Math.max(1, Math.min(MAX_FAN, Math.round(leak.count)));
                    for (let k = 0; k < count; k++) {
                        const theta = spread * Math.sqrt(hash(n * 31 + k, 4));
                        ring(hash(n * 31 + k, 5) * Math.PI * 2);
                        direction.copy(leakAxis).multiplyScalar(Math.cos(theta)).addScaledVector(radial, Math.sin(theta));
                        const reach = 0.014 * leak.force * late * (0.5 + hash(n * 31 + k, 6));
                        this.thread(leakOrigin, direction, reach, radius * (0.7 + 0.5 * hash(n * 31 + k, 7)), u,
                            leak.force * 0.5 * unit, gravity, since, settings.time);
                    }
                    break;
                }
                case "drip": {
                    const flow = easeOut(Math.min(1, u));
                    const length = Math.min(leakOrigin.y - cup.floor + 0.02, 0.03 * leak.force * flow);
                    if (length <= 1e-4) break;
                    const r = cup.outer + radius * 0.6;
                    const a = Math.atan2(leakOrigin.z - cup.center.z, leakOrigin.x - cup.center.x);
                    tip.set(cup.center.x + Math.cos(a) * r, leakOrigin.y, cup.center.z + Math.sin(a) * r);
                    this.drop(tip, radius * 1.1, UP, 1);
                    this.tube(tip, previous.set(0, -1, 0), length, 0, radius * 1.1, radius * 0.8);
                    this.drop(point, radius * 1.5, tangent, 1.25);
                    break;
                }
            }
        }
    }

    // A tapering thread from `from` along `dir`, sagging, ending in a drop;
    // after DETACH the drop flies off on its own and the thread shrinks back.
    private thread(
        from: Vector3, dir: Vector3, reach: number, radius: number, u: number,
        speed: number, gravity: Vector3, age: number, time: number,
    ): void {
        if (reach <= 1e-5) return;
        const detached = u > DETACH;
        const length = detached ? reach * Math.max(0.45, 1 - (u - DETACH) * 1.1) : reach;
        const bend = 0.3 * Math.min(1, u);
        this.tube(from, dir, length, bend, radius, radius * (detached ? 0.35 : 0.55));
        if (detached) {
            const free = Math.max(0, age - DETACH * time);
            point.copy(from).addScaledVector(dir, reach).addScaledVector(down, bend * reach);
            velocity.copy(dir).multiplyScalar(speed);
            point.addScaledVector(velocity, free).addScaledVector(gravity, 0.5 * free * free);
            this.drop(point, radius * 1.25, dir, 1.1);
        } else {
            this.drop(point, radius * 1.35, tangent, 1.2);
        }
    }

    // A tube along a curve that starts at `from` along `dir` and sags by
    // `bend`·length at its end; leaves `point` at the end and `tangent` along it.
    private tube(from: Vector3, dir: Vector3, length: number, bend: number, startRadius: number, endRadius: number): void {
        const tubes = this.tubes;
        if (tubes.count >= MAX_TUBES) return;
        const first = tubes.count++ * tubes.rings * tubes.sides;
        for (let j = 0; j < tubes.rings; j++) {
            const f = j / (tubes.rings - 1);
            point.copy(from).addScaledVector(dir, length * f).addScaledVector(down, bend * length * f * f);
            tangent.copy(dir).multiplyScalar(length).addScaledVector(down, 2 * bend * length * f).normalize();
            const r = startRadius + (endRadius - startRadius) * f;
            writeRing(tubes, first + j * tubes.sides, point, tangent, r, thickness(color, r));
        }
    }

    // The thicker rolled edge every sheet of liquid gathers at its rim.
    private rim(sheet: Sheet, radius: number): void {
        const rims = this.rims;
        if (rims.count >= 3) return;
        const first = rims.count++ * rims.rings * rims.sides;
        const p = sheet.positions;
        const top = ROWS * (SEGMENTS + 1) * 3;
        for (let i = 0; i <= SEGMENTS; i++) {
            const o = top + i * 3;
            const n = top + ((i + 1) % SEGMENTS) * 3;
            const b = top + ((i + SEGMENTS - 1) % SEGMENTS) * 3;
            point.set(p[o], p[o + 1], p[o + 2]);
            tangent.set(p[n] - p[b], p[n + 1] - p[b + 1], p[n + 2] - p[b + 2]).normalize();
            writeRing(rims, first + i * rims.sides, point, tangent, radius, thickness(color, radius * 1.4));
        }
    }

    private drop(position: Vector3, radius: number, along: Vector3, stretch: number): void {
        if (this.dropCount >= MAX_DROPS) return;
        // The teardrop's tail (+Y) points back along the motion.
        rotation.setFromUnitVectors(UP, binormal.copy(along).negate().normalize());
        scale.set(radius, radius * stretch, radius);
        const index = this.dropCount++;
        this.drops.setMatrixAt(index, matrix.compose(position, rotation, scale));
        this.drops.setColorAt(index, thickness(color, radius));
    }

    // Inside the crown the surface throws its own drops straight up, a few
    // at a time over the splash, the big ones slower.
    private crownDrops(cup: CupInterior, settings: SplashSettings, gravity: Vector3, age: number, unit: number): void {
        const count = Math.min(MAX_CROWN_DROPS, Math.round(70 * Math.max(0, settings.crownDrops)));
        const reach = cup.radius * 0.9 * Math.max(0.05, settings.crownRadius);
        for (let i = 0; i < count; i++) {
            const seed = i + 900;
            const emit = hash(seed, 1) * 0.7 * settings.time;
            const free = age - emit;
            if (free <= 0) continue;
            const a = hash(seed, 2) * Math.PI * 2;
            const r = Math.sqrt(hash(seed, 3)) * reach;
            point.set(cup.center.x + Math.cos(a) * r, cup.level, cup.center.z + Math.sin(a) * r);
            const big = hash(seed, 4);
            const lean = 0.35 * (r / Math.max(1e-4, reach));
            velocity.set(Math.cos(a) * lean + (hash(seed, 5) - 0.5) * 0.25, 1, Math.sin(a) * lean + (hash(seed, 6) - 0.5) * 0.25)
                .normalize().multiplyScalar((0.35 + 0.65 * (1 - big)) * settings.crown * settings.force * unit);
            point.addScaledVector(velocity, free).addScaledVector(gravity, 0.5 * free * free);
            if (point.y < cup.level) continue;
            velocity.addScaledVector(gravity, free);
            const size = settings.dropSize * (0.0006 + 0.0022 * big * big);
            this.drop(point, size, velocity, 1.15 + 0.6 * hash(seed, 7));
        }
    }

    private spray(
        cup: CupInterior, settings: SplashSettings, bulletDirection: Vector3, gravity: Vector3,
        age: number, entryAge: number, exitAge: number, unit: number,
    ): void {
        const count = Math.min(MAX_SPRAY, Math.round(180 * Math.max(0, settings.spray)));
        for (let i = 0; i < count; i++) {
            const leaking = cup.cracks.length > 0 && settings.cracks > 0;
            const source = leaking ? hash(i, 2) : hash(i, 2) * 0.75;
            const crack = Math.floor(hash(i, 9) * Math.min(cup.cracks.length, MAX_CRACK_JETS));
            const crackAge = leaking ? age - crackStart(crack, settings) : -1;
            const sourceAge = source < 0.4 ? exitAge : source < 0.58 ? entryAge : source < 0.75 ? age : crackAge;
            const emit = hash(i, 1) * 0.45 * settings.time;
            if (sourceAge < emit) continue;
            if (source >= 0.75) {
                const c = cup.cracks[crack];
                if (c[1] > cup.level - 0.002) continue;
                crackVelocity(c, cup, crack, settings, unit);
                velocity.multiplyScalar(0.6 + 0.6 * hash(i, 6));
                const free = sourceAge - emit;
                point.set(c[0], c[1], c[2]).addScaledVector(velocity, free).addScaledVector(gravity, 0.5 * free * free);
                velocity.addScaledVector(gravity, free);
                this.drop(point, settings.dropSize * (0.0004 + 0.0012 * hash(i, 7) ** 2), velocity, 1.2 + 0.6 * hash(i, 8));
                continue;
            }
            let spread: number;
            if (source < 0.4) {
                point.copy(exit);
                axis.copy(exitNormal).multiplyScalar(0.6).addScaledVector(bulletDirection, 0.8).normalize();
                spread = 0.8;
            } else if (source < 0.58) {
                point.copy(entry);
                axis.copy(entryNormal).multiplyScalar(0.85).addScaledVector(bulletDirection, -0.4).normalize();
                spread = 0.9;
            } else {
                const a = hash(i, 3) * Math.PI * 2;
                point.set(cup.center.x + Math.cos(a) * cup.radius, cup.level + 0.006, cup.center.z + Math.sin(a) * cup.radius);
                axis.set(Math.cos(a) * 0.45, 1, Math.sin(a) * 0.45).normalize();
                spread = 0.4;
            }
            frame(axis);
            const theta = spread * Math.sqrt(hash(i, 4));
            ring(hash(i, 5) * Math.PI * 2);
            direction.copy(axis).multiplyScalar(Math.cos(theta)).addScaledVector(radial, Math.sin(theta));
            velocity.copy(direction).multiplyScalar((0.25 + 0.75 * hash(i, 6)) * settings.force * unit);
            const free = sourceAge - emit;
            point.addScaledVector(velocity, free).addScaledVector(gravity, 0.5 * free * free);
            velocity.addScaledVector(gravity, free);
            const size = settings.dropSize * (0.0005 + 0.0019 * hash(i, 7) ** 2);
            if (velocity.lengthSq() < 1e-12) velocity.set(0, -1, 0);
            this.drop(point, size, velocity, 1.1 + 0.7 * hash(i, 8));
        }
    }
}

let fillMaterial: MeshStandardMaterial | null = null;

/** The coffee's body (the fill seen through the cracks, the coffee in the holes). */
export function coffeeFillMaterial(): MeshStandardMaterial {
    fillMaterial ??= new MeshStandardMaterial({
        color: 0x6b3615, emissive: 0x2a1105, roughness: 0.18, metalness: 0,
        envMap: liquidEnvironment(), envMapIntensity: 0.9, side: DoubleSide,
    });
    return fillMaterial;
}

// A column with rounded ends: children are the column (unit height along
// +Y, unit radius) and the two end caps (unit spheres).
function createPlug(): Object3D {
    const plug = new Object3D();
    plug.name = "HolePlug";
    const material = coffeeFillMaterial();
    const column = new Mesh(new CylinderGeometry(1, 1, 1, 24, 1, true), material);
    const cap = new SphereGeometry(1, 20, 14);
    plug.add(column, new Mesh(cap, material), new Mesh(cap, material));
    plug.traverse((node) => {
        node.frustumCulled = false;
        excludeFromRaycast(node);
    });
    plug.visible = false;
    return plug;
}

// The wall's outward direction at a hole: the entry or exit one.
function holeNormalOf(hole: Vector3): Vector3 {
    return hole === entry ? entryNormal : exitNormal;
}

// Turns a unit direction by yaw (around up) and pitch (towards up), degrees.
function turn(v: Vector3, yaw: number, pitch: number): void {
    if (yaw === 0 && pitch === 0) return;
    const a = Math.atan2(v.z, v.x) - (yaw * Math.PI) / 180;
    const p = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, Math.asin(Math.max(-1, Math.min(1, v.y))) + (pitch * Math.PI) / 180));
    v.set(Math.cos(p) * Math.cos(a), Math.sin(p), Math.cos(p) * Math.sin(a));
}

// Out of the wall at the leak, turned by its yaw (around the cup's up) and
// pitch (up from the wall).
function leakDirection(cup: CupInterior, leak: CupLeak): void {
    const a = Math.atan2(leakOrigin.z - cup.center.z, leakOrigin.x - cup.center.x) + (leak.dirYaw * Math.PI) / 180;
    const pitch = (leak.dirPitch * Math.PI) / 180;
    leakAxis.set(Math.cos(pitch) * Math.cos(a), Math.sin(pitch), Math.cos(pitch) * Math.sin(a));
}

function crackStart(index: number, settings: SplashSettings): number {
    return Math.max(0, settings.crackDelay) + hash(index + 300, 1) * 0.03;
}

// Out of the wall with a little scatter; the speed of liquid under `depth`
// of head is √(2·g·depth), in world units, then back to cup units.
function crackVelocity(crack: readonly number[], cup: CupInterior, index: number, settings: SplashSettings, unit: number): void {
    const depth = Math.max(0, cup.level - crack[1]) / unit;
    const speed = Math.max(0, settings.crackForce) * Math.sqrt(2 * 9.8 * depth) * unit;
    const side = (hash(index + 300, 2) - 0.5) * 0.5;
    velocity.set(crack[3] - crack[4] * side, (hash(index + 300, 3) - 0.3) * 0.4, crack[4] + crack[3] * side)
        .normalize().multiplyScalar(speed);
}

// Where the round's line enters and leaves the cup's outer wall, kept below
// the coffee level (only there does liquid come out). A line that misses
// the cup is pulled in so the holes are still on its wall.
function holes(cup: CupInterior, point: Vector3, dir: Vector3): void {
    const ox = point.x - cup.center.x;
    const oz = point.z - cup.center.z;
    const dl = Math.hypot(dir.x, dir.z) || 1;
    const dx = dir.x / dl;
    const dz = dir.z / dl;
    const along = ox * dx + oz * dz;
    let side = ox * -dz + oz * dx;
    side = Math.max(-0.65 * cup.outer, Math.min(0.65 * cup.outer, side));
    const half = Math.sqrt(cup.outer * cup.outer - side * side);
    const cx = cup.center.x + -dz * side;
    const cz = cup.center.z + dx * side;
    const top = Math.max(cup.floor + 0.012, cup.level - 0.008);
    const y = Math.min(top, Math.max(cup.floor + 0.01, point.y - (dir.y / dl) * along));
    entry.set(cx - dx * half, y, cz - dz * half);
    exit.set(cx + dx * half, y, cz + dz * half);
    entryNormal.set(entry.x - cup.center.x, 0, entry.z - cup.center.z).normalize();
    exitNormal.set(exit.x - cup.center.x, 0, exit.z - cup.center.z).normalize();
}

function thickness(out: Color, radius: number): Color {
    return out.copy(DARK).lerp(AMBER, Math.min(1, Math.max(0, 1 - radius / THICK)) ** 1.5);
}

function frame(normal: Vector3): void {
    basisU.copy(Math.abs(normal.y) < 0.9 ? UP : radial.set(1, 0, 0)).cross(normal).normalize();
    basisW.crossVectors(normal, basisU);
}

function ring(theta: number): void {
    radial.copy(basisU).multiplyScalar(Math.cos(theta)).addScaledVector(basisW, Math.sin(theta));
}

function spikeAngle(seed: number, k: number, count: number): number {
    return ((k + 0.5 + (hash(seed * 13 + k, 9) - 0.5) * 0.7) / count) * Math.PI * 2;
}

// Bumps at the spike angles, 0..~1.
function spikes(theta: number, seed: number, count: number): number {
    let value = 0;
    const width = (Math.PI / count) * 0.85;
    for (let k = 0; k < count; k++) {
        let delta = Math.abs(theta - spikeAngle(seed, k, count)) % (Math.PI * 2);
        if (delta > Math.PI) delta = Math.PI * 2 - delta;
        value = Math.max(value, Math.exp(-((delta / width) ** 2)) * (0.5 + 0.5 * hash(seed * 13 + k, 10)));
    }
    return value;
}

// A slow uneven rim, around 1.
function waviness(theta: number, seed: number): number {
    return 0.8 + 0.14 * Math.sin(theta * 3 + seed * 1.7) + 0.08 * Math.sin(theta * 5 + seed * 4.1);
}

// 1 until `from`, down to 0 over `span`.
function fade(u: number, from: number, span: number): number {
    return u <= from ? 1 : Math.max(0, 1 - (u - from) / span);
}

function easeOut(x: number): number {
    return 1 - (1 - x) ** 3;
}

function hash(index: number, salt: number): number {
    const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
    return value - Math.floor(value);
}

function createSheet(): Sheet {
    const geometry = new BufferGeometry();
    const count = (ROWS + 1) * (SEGMENTS + 1);
    const positions = new Float32Array(count * 3);
    const attribute = new BufferAttribute(positions, 3);
    attribute.setUsage(DynamicDrawUsage);
    geometry.setAttribute("position", attribute);
    // Thick at the base, a thin amber film towards the rim.
    const colors = new Float32Array(count * 4);
    for (let j = 0; j <= ROWS; j++) {
        const f = j / ROWS;
        color.copy(DARK).lerp(AMBER, f ** 1.4);
        for (let i = 0; i <= SEGMENTS; i++) {
            const o = (j * (SEGMENTS + 1) + i) * 4;
            colors[o] = color.r;
            colors[o + 1] = color.g;
            colors[o + 2] = color.b;
            colors[o + 3] = 1 - 0.18 * f;
        }
    }
    geometry.setAttribute("color", new BufferAttribute(colors, 4));
    const index: number[] = [];
    for (let j = 0; j < ROWS; j++) {
        for (let i = 0; i < SEGMENTS; i++) {
            const a = j * (SEGMENTS + 1) + i;
            const b = a + SEGMENTS + 1;
            index.push(a, b, a + 1, a + 1, b, b + 1);
        }
    }
    geometry.setIndex(index);
    const mesh = new Mesh(geometry, liquidSheet());
    mesh.frustumCulled = false;
    excludeFromRaycast(mesh);
    return { mesh, positions };
}

function createTubes(count: number, rings: number, sides: number): Tubes {
    const vertices = count * rings * sides;
    const geometry = new BufferGeometry();
    const positions = new Float32Array(vertices * 3);
    const normals = new Float32Array(vertices * 3);
    const colors = new Float32Array(vertices * 3);
    for (const [name, array] of [["position", positions], ["normal", normals], ["color", colors]] as const) {
        const attribute = new BufferAttribute(array, 3);
        attribute.setUsage(DynamicDrawUsage);
        geometry.setAttribute(name, attribute);
    }
    const index: number[] = [];
    for (let t = 0; t < count; t++) {
        for (let j = 0; j < rings - 1; j++) {
            for (let i = 0; i < sides; i++) {
                const a = (t * rings + j) * sides + i;
                const b = (t * rings + j) * sides + ((i + 1) % sides);
                index.push(a, a + sides, b, b, a + sides, b + sides);
            }
        }
    }
    geometry.setIndex(index);
    const mesh = new Mesh(geometry, liquidTubes());
    mesh.frustumCulled = false;
    excludeFromRaycast(mesh);
    return { mesh, positions, normals, colors, rings, sides, count: 0 };
}

function writeRing(tubes: Tubes, first: number, center: Vector3, along: Vector3, radius: number, tint: Color): void {
    normal.copy(Math.abs(along.y) < 0.95 ? UP : binormal.set(1, 0, 0)).cross(along).normalize();
    binormal.crossVectors(along, normal);
    for (let i = 0; i < tubes.sides; i++) {
        const a = (i / tubes.sides) * Math.PI * 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const o = (first + i) * 3;
        const nx = normal.x * c + binormal.x * s;
        const ny = normal.y * c + binormal.y * s;
        const nz = normal.z * c + binormal.z * s;
        tubes.normals[o] = nx;
        tubes.normals[o + 1] = ny;
        tubes.normals[o + 2] = nz;
        tubes.positions[o] = center.x + nx * radius;
        tubes.positions[o + 1] = center.y + ny * radius;
        tubes.positions[o + 2] = center.z + nz * radius;
        tubes.colors[o] = tint.r;
        tubes.colors[o + 1] = tint.g;
        tubes.colors[o + 2] = tint.b;
    }
}

// Unused tubes collapse to a point and draw nothing.
function finishTubes(tubes: Tubes): void {
    tubes.positions.fill(0, tubes.count * tubes.rings * tubes.sides * 3);
    const geometry = tubes.mesh.geometry;
    geometry.getAttribute("position").needsUpdate = true;
    geometry.getAttribute("normal").needsUpdate = true;
    geometry.getAttribute("color").needsUpdate = true;
}

function commit(sheet: Sheet): void {
    const geometry = sheet.mesh.geometry;
    geometry.getAttribute("position").needsUpdate = true;
    geometry.computeVertexNormals();
}

// Glossy liquid. The reflections come from a small painted sky, so the coffee
// catches highlights even where the scene has no light.
function liquidSheet(): MeshStandardMaterial {
    sheetMaterial ??= new MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        transparent: true,
        roughness: 0.05,
        metalness: 0,
        envMap: liquidEnvironment(),
        envMapIntensity: 2.2,
        side: DoubleSide,
    });
    return sheetMaterial;
}

let tubeMaterial: MeshStandardMaterial | null = null;

function liquidTubes(): MeshStandardMaterial {
    tubeMaterial ??= new MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.1,
        metalness: 0,
        envMap: liquidEnvironment(),
        envMapIntensity: 1.6,
    });
    return tubeMaterial;
}

function liquidBeads(): MeshStandardMaterial {
    beadMaterial ??= new MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.05,
        metalness: 0,
        envMap: liquidEnvironment(),
        envMapIntensity: 2.2,
    });
    return beadMaterial;
}

export function liquidEnvironment(): CanvasTexture {
    if (envTexture) return envTexture;
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 128;
    const context = canvas.getContext("2d")!;
    const sky = context.createLinearGradient(0, 0, 0, 128);
    sky.addColorStop(0, "#8f8578");
    sky.addColorStop(0.4, "#4f463d");
    sky.addColorStop(0.52, "#221c17");
    sky.addColorStop(1, "#080604");
    context.fillStyle = sky;
    context.fillRect(0, 0, 256, 128);
    // Soft windows: the bright dots every glossy drop shows.
    for (const [x, y, w, h] of [[36, 16, 26, 20], [120, 8, 40, 14], [196, 22, 18, 24], [80, 34, 12, 10]]) {
        const glow = context.createRadialGradient(x + w / 2, y + h / 2, 1, x + w / 2, y + h / 2, Math.max(w, h));
        glow.addColorStop(0, "rgba(255,255,255,1)");
        glow.addColorStop(0.5, "rgba(255,255,255,0.8)");
        glow.addColorStop(1, "rgba(255,255,255,0)");
        context.fillStyle = glow;
        context.fillRect(x - w / 2, y - h / 2, w * 2, h * 2);
    }
    envTexture = new CanvasTexture(canvas);
    envTexture.mapping = EquirectangularReflectionMapping;
    envTexture.colorSpace = SRGBColorSpace;
    return envTexture;
}

// A drop with its tail along +Y: a sphere whose upper half is drawn out to a
// point.
function teardrop(): BufferGeometry {
    if (!dropGeometry) {
        dropGeometry = new SphereGeometry(1, 16, 12);
        const positions = dropGeometry.getAttribute("position");
        for (let i = 0; i < positions.count; i++) {
            const y = positions.getY(i);
            if (y <= 0) continue;
            const pinch = 1 - y * 0.85;
            positions.setXYZ(i, positions.getX(i) * pinch, y * 1.9, positions.getZ(i) * pinch);
        }
        dropGeometry.computeVertexNormals();
    }
    return dropGeometry;
}
