import { MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import { sampleBezier } from "./easing";
import { Bezier, OrbitAxis, ShotKey, ShotMove, Vec3Tuple } from "./types";
import { ProjectilePath } from "./ProjectilePath";

export interface CameraPose {
    readonly position: Vector3;
    readonly quaternion: Quaternion;
    fov: number;
}

export function createCameraPose(): CameraPose {
    return { position: new Vector3(), quaternion: new Quaternion(), fov: 50 };
}

/** The projectile's point and right/up/forward axes at one distance. */
export interface ProjectileFrame {
    readonly point: Vector3;
    readonly forward: Vector3;
    readonly right: Vector3;
    readonly up: Vector3;
}

export function createProjectileFrame(): ProjectileFrame {
    return { point: new Vector3(), forward: new Vector3(), right: new Vector3(), up: new Vector3() };
}

export type ObjectLocator = (id: string, out: Vector3) => Vector3 | null;

// Fine enough that integrating a freeze-to-slow-motion snap stays exact to
// well under a frame of world time.
const STEP = 1 / 240;
const RATE_SAMPLES = 128;
export const MIN_SEGMENT = 0.02;
const MAX_SEGMENT = 120;

const WORLD_UP = new Vector3(0, 1, 0);
const VIEW_AXIS = new Vector3(0, 0, 1);
const lookMatrix = new Matrix4();
const rollQuaternion = new Quaternion();
const frame = createProjectileFrame();
const offsetA = new Vector3();
const offsetB = new Vector3();
const lookA = new Vector3();
const lookB = new Vector3();
const p0 = new Vector3();
const p3 = new Vector3();
const a1 = new Vector3();
const a2 = new Vector3();
const a3 = new Vector3();

function ease(progress: number, curve: Bezier): number {
    return sampleBezier(progress, curve);
}

function rateBetween(from: number, to: number, curve: Bezier, progress: number): number {
    return Math.max(0, from + (to - from) * ease(progress, curve));
}

export function setFromTuple(out: Vector3, tuple: Vec3Tuple): Vector3 {
    return out.set(tuple[0], tuple[1], tuple[2]);
}

/** Projectile-frame offset -> world point. */
export function frameToWorld(f: ProjectileFrame, offset: Vector3, out: Vector3): Vector3 {
    return out.copy(f.point)
        .addScaledVector(f.right, offset.x)
        .addScaledVector(f.up, offset.y)
        .addScaledVector(f.forward, offset.z);
}

/** World point -> projectile-frame offset (the frame's axes are orthonormal). */
export function worldToFrame(f: ProjectileFrame, world: Vector3, out: Vector3): Vector3 {
    const x = world.x - f.point.x;
    const y = world.y - f.point.y;
    const z = world.z - f.point.z;
    return out.set(
        x * f.right.x + y * f.right.y + z * f.right.z,
        x * f.up.x + y * f.up.y + z * f.up.z,
        x * f.forward.x + y * f.forward.y + z * f.forward.z,
    );
}

function orbitAngle(offset: Vector3, axis: OrbitAxis): number {
    return axis === OrbitAxis.Flight ? Math.atan2(offset.x, offset.y) : Math.atan2(offset.x, -offset.z);
}

function orbitRadius(offset: Vector3, axis: OrbitAxis): number {
    return axis === OrbitAxis.Flight ? Math.hypot(offset.x, offset.y) : Math.hypot(offset.x, offset.z);
}

function orbitHeight(offset: Vector3, axis: OrbitAxis): number {
    return axis === OrbitAxis.Flight ? offset.z : offset.y;
}

function orbitOffset(angle: number, radius: number, height: number, axis: OrbitAxis, out: Vector3): Vector3 {
    return axis === OrbitAxis.Flight
        ? out.set(Math.sin(angle) * radius, Math.cos(angle) * radius, height)
        : out.set(Math.sin(angle) * radius, height, -Math.cos(angle) * radius);
}

/** Signed sweep from a0 to a1 the given way round, plus whole extra turns. */
export function orbitSweep(a0: number, a1: number, direction: number, turns: number): number {
    const full = Math.PI * 2;
    const forward = (((a1 - a0) % full) + full) % full;
    const sweep = direction < 0 ? (forward === 0 ? 0 : forward - full) : forward;
    return sweep + Math.sign(direction || 1) * Math.max(0, Math.round(turns)) * full;
}

// Centripetal Catmull-Rom between p1 and p2 (Barry-Goldman), so uneven key
// spacing never overshoots or loops.
export function catmull(q0: Vector3, q1: Vector3, q2: Vector3, q3: Vector3, s: number, out: Vector3): Vector3 {
    const t1 = Math.max(1e-4, Math.sqrt(q0.distanceTo(q1)));
    const t2 = t1 + Math.max(1e-4, Math.sqrt(q1.distanceTo(q2)));
    const t3 = t2 + Math.max(1e-4, Math.sqrt(q2.distanceTo(q3)));
    const t = t1 + (t2 - t1) * s;
    a1.copy(q0).multiplyScalar((t1 - t) / t1).addScaledVector(q1, t / t1);
    a2.copy(q1).multiplyScalar((t2 - t) / (t2 - t1)).addScaledVector(q2, (t - t1) / (t2 - t1));
    a3.copy(q2).multiplyScalar((t3 - t) / (t3 - t2)).addScaledVector(q3, (t - t2) / (t3 - t2));
    a1.multiplyScalar((t2 - t) / t2).addScaledVector(a2, t / t2);
    a2.multiplyScalar((t3 - t) / (t3 - t1)).addScaledVector(a3, (t - t1) / (t3 - t1));
    return out.copy(a1).multiplyScalar((t2 - t) / (t2 - t1)).addScaledVector(a2, (t - t1) / (t2 - t1));
}

/**
 * The cinematic's keys compiled for playback: when each key happens on
 * screen, where the projectile is then, and the camera at any screen time.
 *
 * Slow motion is the rate dτ/dt between keys; its integral is tabulated once
 * per config change so any t - forwards, backwards, jumped to - maps to the
 * same τ. A key anchored to an event gets the duration that lands the projectile
 * on it, solved here so the game and the editor agree.
 */
export class ShotTimeline {
    keys: readonly ShotKey[] = [];
    readonly times: number[] = [];
    // Where the stretch out of each key starts: its time plus its hold.
    readonly starts: number[] = [];
    readonly distances: number[] = [];
    // World position of each key's camera: the knots of the Path moves.
    readonly cameraPoints: Vector3[] = [];
    private table = new Float32Array(2);
    // Bumped on every rebuild, for caches derived from the rates.
    revision = 0;
    private total = 0;
    private path: ProjectilePath | null = null;
    // A shot cut short (it hits something) ends there; past it nothing moves.
    private distanceLimit = Infinity;

    get duration(): number {
        return this.total;
    }

    rebuild(
        keys: readonly ShotKey[],
        path: ProjectilePath,
        anchorDistance: (id: string) => number | null,
        distanceLimit = Infinity,
    ): void {
        this.keys = keys;
        this.path = path;
        this.distanceLimit = distanceLimit;
        this.times.length = keys.length;
        this.starts.length = keys.length;
        this.distances.length = keys.length;
        let tau = 0;
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            if (i === 0) {
                this.times[0] = 0;
                continue;
            }
            const previous = keys[i - 1];
            const hold = Math.max(0, previous.hold ?? 0);
            const held = hold * previous.slowmo;
            this.starts[i - 1] = this.times[i - 1] + hold;
            tau += held;
            const average = ShotTimeline.averageRate(previous.slowmo, key.slowmo, key.slowmoCurve);
            const target = key.anchor ? anchorDistance(key.anchor) : null;
            let duration = Math.max(MIN_SEGMENT, key.duration);
            if (target !== null) {
                const need = (Math.min(target + (key.anchorOffset ?? 0), path.length) - path.distanceAtWorldTime(tau)) / path.metresPerSecond;
                if (need > 0 && average > 1e-6) {
                    key.duration = Math.round(MathUtils.clamp(need / average, MIN_SEGMENT, MAX_SEGMENT) * 10000) / 10000;
                }
                duration = Math.max(MIN_SEGMENT, key.duration);
            } else if (held > 0 && average > 1e-6) {
                // The hold spends world time the stretch would have: take it back
                // so this key - and every key after it - lands where it did.
                duration = Math.max(MIN_SEGMENT, duration - held / average);
            }
            this.times[i] = this.starts[i - 1] + duration;
            tau += duration * average;
        }
        if (keys.length > 0) this.starts[keys.length - 1] = this.times[keys.length - 1];
        this.total = keys.length > 0 ? this.times[keys.length - 1] : 0;
        this.tabulate();

        while (this.cameraPoints.length < keys.length) this.cameraPoints.push(new Vector3());
        this.cameraPoints.length = keys.length;
        for (let i = 0; i < keys.length; i++) {
            this.distances[i] = this.distanceAt(this.times[i]);
            this.frameAtDistance(this.distances[i], frame);
            frameToWorld(frame, setFromTuple(offsetA, keys[i].camera), this.cameraPoints[i]);
        }
    }

    /** ∫₀¹ rate du of one stretch: world seconds per screen second on average. */
    static averageRate(from: number, to: number, curve: Bezier): number {
        let sum = 0;
        for (let i = 0; i < RATE_SAMPLES; i++) {
            sum += rateBetween(from, to, curve, (i + 0.5) / RATE_SAMPLES);
        }
        return sum / RATE_SAMPLES;
    }

    /** Index of the key that starts the stretch holding t, and the progress in it. */
    locate(t: number): { index: number; progress: number } {
        const times = this.times;
        const last = times.length - 1;
        if (last <= 0 || t <= 0) {
            return { index: 0, progress: 0 };
        }
        if (t >= this.total) {
            return { index: last, progress: 0 };
        }
        let index = 0;
        while (index < last - 1 && times[index + 1] <= t) index++;
        const start = this.starts[index];
        return { index, progress: Math.max(0, (t - start) / Math.max(1e-6, times[index + 1] - start)) };
    }

    rateAt(t: number): number {
        const keys = this.keys;
        if (keys.length === 0) {
            return 1;
        }
        const { index, progress } = this.locate(t);
        const next = keys[index + 1];
        if (!next || t >= this.total) {
            return keys[index].slowmo;
        }
        return rateBetween(keys[index].slowmo, next.slowmo, next.slowmoCurve, progress);
    }

    worldTime(t: number): number {
        const position = Math.max(0, t) / STEP;
        const last = this.table.length - 1;
        const index = Math.min(Math.floor(position), last - 1);
        const fraction = Math.min(1, position - index);
        return this.table[index] + (this.table[index + 1] - this.table[index]) * fraction;
    }

    // Inverse lookup: the first timeline time at which world time reaches `tau`.
    timelineTime(tau: number): number {
        const table = this.table;
        if (tau <= 0) {
            return 0;
        }
        let low = 0;
        let high = table.length - 1;
        if (tau >= table[high]) {
            return this.total;
        }
        while (high - low > 1) {
            const mid = (low + high) >> 1;
            if (table[mid] < tau) {
                low = mid;
            } else {
                high = mid;
            }
        }
        const span = table[high] - table[low];
        const fraction = span > 0 ? (tau - table[low]) / span : 0;
        return Math.min(this.total, (low + fraction) * STEP);
    }

    distanceAt(t: number): number {
        return this.path ? Math.min(this.distanceLimit, this.path.distanceAtWorldTime(this.worldTime(t))) : 0;
    }

    frameAtDistance(distance: number, out: ProjectileFrame): ProjectileFrame {
        if (this.path) {
            this.path.pointAt(distance, out.point);
            this.path.frameAt(distance, out.forward, out.right, out.up);
        }
        return out;
    }

    frameAt(t: number, out: ProjectileFrame): ProjectileFrame {
        return this.frameAtDistance(this.distanceAt(t), out);
    }

    cameraPositionAt(t: number, out: Vector3): Vector3 {
        this.frameAt(t, frame);
        return this.cameraPositionIn(frame, t, out);
    }

    evaluate(t: number, objects: ObjectLocator, out: CameraPose): CameraPose {
        this.frameAt(t, frame);
        const keys = this.keys;
        if (keys.length === 0) {
            out.position.copy(frame.point).addScaledVector(frame.forward, -3);
            this.aim(out, frame.point, 0);
            return out;
        }
        this.cameraPositionIn(frame, t, out.position);
        const { index, progress } = this.locate(t);
        const from = keys[index];
        const to = t < this.total ? keys[index + 1] : undefined;
        const weight = to ? ease(progress, to.moveCurve) : 0;
        this.lookIn(frame, index, to ? weight : -1, objects, lookA);
        out.fov = to ? MathUtils.lerp(from.fov, to.fov, weight) : from.fov;
        this.aim(out, lookA, to ? MathUtils.lerp(from.roll, to.roll, weight) : from.roll);
        return out;
    }

    /** The point the camera looks at at screen time t. */
    lookPointAt(t: number, objects: ObjectLocator, out: Vector3): Vector3 {
        this.frameAt(t, frame);
        if (this.keys.length === 0) {
            return out.copy(frame.point);
        }
        const { index, progress } = this.locate(t);
        const to = t < this.total ? this.keys[index + 1] : undefined;
        return this.lookIn(frame, index, to ? ease(progress, to.moveCurve) : -1, objects, out);
    }

    private lookIn(f: ProjectileFrame, index: number, weight: number, objects: ObjectLocator, out: Vector3): Vector3 {
        this.lookPoint(this.keys[index], f, objects, out);
        if (weight >= 0) {
            this.lookPoint(this.keys[index + 1], f, objects, lookB);
            out.lerp(lookB, weight);
        }
        return out;
    }

    /** Where a key's look point is when the projectile is in `f`. */
    lookPoint(key: ShotKey, f: ProjectileFrame, objects: ObjectLocator, out: Vector3): Vector3 {
        if (key.lookTarget && objects(key.lookTarget, out)) {
            return out.add(setFromTuple(offsetA, key.look));
        }
        return frameToWorld(f, setFromTuple(offsetA, key.look), out);
    }

    private cameraPositionIn(f: ProjectileFrame, t: number, out: Vector3): Vector3 {
        const keys = this.keys;
        if (keys.length === 0) {
            return out.copy(f.point).addScaledVector(f.forward, -3);
        }
        const { index, progress } = this.locate(t);
        const to = t < this.total ? keys[index + 1] : undefined;
        if (!to) {
            return out.copy(this.cameraPoints[index]);
        }
        const from = keys[index];
        const weight = ease(progress, to.moveCurve);
        switch (to.move) {
            case ShotMove.Path: {
                const points = this.cameraPoints;
                const q1 = points[index];
                const q2 = points[index + 1];
                if (index > 0) p0.copy(points[index - 1]); else p0.copy(q1).multiplyScalar(2).sub(q2);
                if (index + 2 < points.length) p3.copy(points[index + 2]); else p3.copy(q2).multiplyScalar(2).sub(q1);
                return catmull(p0, q1, q2, p3, weight, out);
            }
            case ShotMove.Orbit: {
                const axis = to.orbitAxis;
                setFromTuple(offsetA, from.camera);
                setFromTuple(offsetB, to.camera);
                const start = orbitAngle(offsetA, axis);
                const sweep = orbitSweep(start, orbitAngle(offsetB, axis), to.orbitDirection, to.orbitTurns);
                orbitOffset(
                    start + sweep * weight,
                    MathUtils.lerp(orbitRadius(offsetA, axis), orbitRadius(offsetB, axis), weight),
                    MathUtils.lerp(orbitHeight(offsetA, axis), orbitHeight(offsetB, axis), weight),
                    axis,
                    offsetA,
                );
                return frameToWorld(f, offsetA, out);
            }
            default:
                setFromTuple(offsetA, from.camera).lerp(setFromTuple(offsetB, to.camera), weight);
                return frameToWorld(f, offsetA, out);
        }
    }

    private aim(pose: CameraPose, target: Vector3, rollDegrees: number): void {
        if (target.distanceToSquared(pose.position) > 1e-8) {
            lookMatrix.lookAt(pose.position, target, WORLD_UP);
            pose.quaternion.setFromRotationMatrix(lookMatrix);
        }
        if (rollDegrees !== 0) {
            rollQuaternion.setFromAxisAngle(VIEW_AXIS, MathUtils.degToRad(rollDegrees));
            pose.quaternion.multiply(rollQuaternion);
        }
    }

    private tabulate(): void {
        this.revision++;
        const count = Math.ceil(this.total / STEP) + 2;
        const table = new Float32Array(Math.max(2, count));
        let tau = 0;
        for (let i = 1; i < table.length; i++) {
            tau += this.rateAt((i - 0.5) * STEP) * STEP;
            table[i] = tau;
        }
        this.table = table;
    }
}
