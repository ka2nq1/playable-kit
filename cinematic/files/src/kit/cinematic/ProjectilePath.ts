import { CatmullRomCurve3, Vector3 } from "three";
import { ProjectileSettings } from "./types";

const UP = new Vector3(0, 1, 0);
const ARC_LENGTH_DIVISIONS = 2000;

/**
 * The one flight the projectile takes. A game that predicts a shot's outcome should predict it on
 * this same path, so the prediction and the cinematic agree. Centripetal Catmull-Rom so uneven
 * control-point spacing never overshoots or loops; arc-length parametrized so a constant speed is a
 * constant speed.
 */
export class ProjectilePath {
    private curve: CatmullRomCurve3 | null = null;
    private totalLength = 0;
    private speed = 1;

    rebuild(settings: ProjectileSettings): void {
        this.speed = Math.max(0.01, settings.speed);
        if (settings.points.length < 2) {
            this.curve = null;
            this.totalLength = 0;
            return;
        }
        const curve = new CatmullRomCurve3(settings.points.map((p) => new Vector3(p[0], p[1], p[2])), false, "centripetal");
        curve.arcLengthDivisions = ARC_LENGTH_DIVISIONS;
        curve.updateArcLengths();
        this.curve = curve;
        this.totalLength = curve.getLength();
    }

    get length(): number {
        return this.totalLength;
    }

    get metresPerSecond(): number {
        return this.speed;
    }

    get flightTime(): number {
        return this.totalLength / this.speed;
    }

    distanceAtWorldTime(tau: number): number {
        return Math.min(this.totalLength, Math.max(0, tau * this.speed));
    }

    timeAt(distance: number): number {
        return distance / this.speed;
    }

    pointAt(distance: number, out: Vector3): Vector3 {
        if (!this.curve || this.totalLength <= 0) return out.set(0, 0, 0);
        return this.curve.getPointAt(Math.min(1, Math.max(0, distance / this.totalLength)), out);
    }

    tangentAt(distance: number, out: Vector3): Vector3 {
        if (!this.curve || this.totalLength <= 0) return out.set(0, 0, -1);
        return this.curve.getTangentAt(Math.min(1, Math.max(0, distance / this.totalLength)), out);
    }

    // Right/up/forward frame, world up kept as the reference so the tracking cameras never roll
    // with the curve.
    frameAt(distance: number, forward: Vector3, right: Vector3, up: Vector3): void {
        this.tangentAt(distance, forward).normalize();
        right.crossVectors(forward, UP);
        if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
        right.normalize();
        up.crossVectors(right, forward).normalize();
    }

    /** Arc-length distance of the curve point nearest to `point`. Editor-time, not per frame. */
    distanceNearest(point: Vector3, samples = 400): number {
        let best = 0;
        let bestDistance = Infinity;
        const probe = new Vector3();
        for (let i = 0; i <= samples; i++) {
            const d = (i / samples) * this.totalLength;
            const dist = this.pointAt(d, probe).distanceToSquared(point);
            if (dist < bestDistance) {
                bestDistance = dist;
                best = d;
            }
        }
        return best;
    }
}
