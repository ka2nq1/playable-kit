/**
 * A coffee cup a round goes through: the cup comes apart in its pre-cut pieces (the ones around
 * the exit hole on their own clock), coffee coronas at both holes tear into threads with a drop
 * on every tip, a jet follows the round out, a crown rises off the surface, cracks squirt, streams
 * run down the outside, spray flies, and hand-placed leaks do what they were placed for.
 *
 * Ported from the sniper playable's bullet cinematic without changing the maths (`CupBreak.ts`,
 * `CoffeeSplash.ts`). Nothing is simulated: every frame is a function of the break's age, so a
 * host that scrubs a slow-motion shot gets the same frame for the same moment every time.
 *
 * The cup is either the caller's — any root laid out like the game's Cup.glb (origin at the bottom
 * centre, a whole `Cup_Full` node and `Crack_*` pieces) — or, unattached, a procedural stand-in
 * under `object3d`. The splash lives under the cup's root, in its frame, exactly as in the game.
 *
 *     const cup = new CupBreakVfx(json);
 *     scene.add(cup.object3d);
 *     cup.attach(cupRoot);                          // optional: the game's own cup
 *     cup.break(worldPoint, worldDirection);        // the round's line at the cup; runs on its own clock
 *     // or a host clock, scrubbable:  cup.break(point, dir); then each frame cup.pose(worldAge, screenAge);
 *     cup.reset();                                  // whole again
 */

import { Group, Object3D, Quaternion, Vector3 } from "three";
import type { VfxEffect } from "../../core/VfxEffect";
import { normalizeCupBreakConfig, type CupBreakConfig } from "./config";
import { applyCupBreak, cupBreakActiveCount, cupBreakAge, prepareCup, releaseCupBreak, warmCupBreak } from "./CupBreak";
import { createProceduralCup, disposeProceduralCup } from "./ProceduralCup";

const DEG = Math.PI / 180;

export class CupBreakVfx implements VfxEffect {
    readonly id = "cupbreak";
    readonly object3d = new Group();
    readonly config: CupBreakConfig;

    /** The game's flat CupBreak params, refreshed from `config` before every pose. */
    private readonly params: Record<string, number> = {};
    private readonly standIn: Group;
    private attached: Object3D | null = null;

    private fired = false;
    private driven = false;
    private looping = false;
    private worldAge = 0;
    private screenAge = 0;
    private bulletRadius = -1;

    // The round's line in the cup's own frame, so it stays on the cup if the cup moves.
    private readonly linePoint = new Vector3();
    private readonly lineDirection = new Vector3(1, 0, 0);

    private readonly _point = new Vector3();
    private readonly _direction = new Vector3();
    private readonly _q = new Quaternion();

    constructor(rawConfig?: unknown) {
        const { config, issues } = normalizeCupBreakConfig(rawConfig);
        issues.report("cupbreak");
        this.config = config;
        this.object3d.name = "vfx:cupbreak";
        this.standIn = createProceduralCup();
        this.object3d.add(this.standIn);
        prepareCup(this.standIn);
        warmCupBreak(this.standIn);
        this.applyConfig();
    }

    get enabled(): boolean {
        return this.config.enabled;
    }

    set enabled(v: boolean) {
        this.config.enabled = v;
        if (!v) this.reset();
    }

    /** The cup being broken: the attached one, else the stand-in. */
    get cup(): Object3D {
        return this.attached ?? this.standIn;
    }

    get broken(): boolean {
        return this.fired;
    }

    /** Live drops and threads of the splash. */
    get activeCount(): number {
        return cupBreakActiveCount(this.cup);
    }

    /**
     * Breaks `root` from now on instead of the stand-in (null: back to the stand-in). The root is
     * prepared if it was not (the game prepares its template once and clones it); it must already
     * have its origin at the bottom centre — `createCupRoot` does that to a loaded model.
     */
    attach(root: Object3D | null): void {
        if (root === this.attached) return;
        if (this.attached) {
            this.pose(-1, -1);
            releaseCupBreak(this.attached);
        }
        this.attached = root;
        if (root && !root.userData.cup) prepareCup(root);
        if (root) warmCupBreak(root);
        this.standIn.visible = !root;
        this.reset();
    }

    /**
     * The round goes through the cup along this line (world space) now. Without a point, along the
     * configured aim. Runs on the effect's own clock until a host calls `pose`.
     */
    break(point?: Vector3 | null, direction?: Vector3 | null, bulletRadius?: number): void {
        if (!this.config.enabled) return;
        const cup = this.cup;
        cup.updateWorldMatrix(true, false);
        if (point) cup.worldToLocal(this.linePoint.copy(point));
        else this.aimPoint(this.linePoint);
        if (direction) this.lineDirection.copy(direction).applyQuaternion(cup.getWorldQuaternion(this._q).invert()).normalize();
        else this.aimDirection(this.lineDirection);
        this.bulletRadius = bulletRadius ?? -1;
        this.fired = true;
        this.driven = false;
        this.worldAge = 0;
        this.screenAge = 0;
        this.apply();
    }

    /**
     * The break at a host's clock: `worldAge` world seconds and `screenAge` screen seconds since
     * the round passed (worldAge < 0: whole). Stops the effect's own clock until the next `break`.
     */
    pose(worldAge: number, screenAge: number): void {
        this.driven = true;
        this.fired = worldAge >= 0;
        this.worldAge = Math.max(0, worldAge);
        this.screenAge = Math.max(0, screenAge);
        this.apply();
    }

    /**
     * A break through `position` (this object's local space; only its spot across the cup counts,
     * the height is the aim's) or, without one, along the aim. What a marker's `burstAt` calls.
     */
    burst(position?: Vector3 | null): void {
        if (!position) {
            this.break(null, null);
            return;
        }
        const cup = this.cup;
        this.object3d.updateWorldMatrix(true, false);
        cup.updateWorldMatrix(true, false);
        this._point.copy(position);
        this.object3d.localToWorld(this._point);
        cup.worldToLocal(this._point);
        this._point.y = this.config.aim.height;
        cup.localToWorld(this._point);
        this.aimDirection(this._direction).applyQuaternion(cup.getWorldQuaternion(this._q));
        this.break(this._point, this._direction);
    }

    /** Breaks the cup and breaks it again every `timing.replayAfter` screen seconds. */
    start(): void {
        this.looping = true;
        if (!this.fired || this.driven) this.burst(null);
    }

    stop(): void {
        this.looping = false;
    }

    /** Whole cup, full of coffee. */
    reset(): void {
        this.fired = false;
        this.driven = false;
        this.worldAge = 0;
        this.screenAge = 0;
        this.apply();
    }

    update(dt: number): void {
        if (dt <= 0 || this.driven) return;
        if (this.fired) {
            this.screenAge += dt;
            this.worldAge += Math.min(dt, 0.1) * this.config.timing.timeScale;
            if (this.looping && this.screenAge >= this.config.timing.replayAfter) {
                this.burst(null);
                return;
            }
        } else if (this.looping && this.config.enabled) {
            this.burst(null);
            return;
        }
        this.apply();
    }

    /** Re-reads the config: stand-in size and the pose at the current age. */
    applyConfig(): void {
        this.standIn.scale.setScalar(this.config.preview.scale);
        this.apply();
    }

    dispose(): void {
        if (this.attached) releaseCupBreak(this.attached);
        releaseCupBreak(this.standIn);
        this.object3d.removeFromParent();
        this.object3d.clear();
        disposeProceduralCup(this.standIn);
    }

    private apply(): void {
        const cup = this.cup;
        this.syncParams();
        const fired = this.fired && this.config.enabled;
        cup.updateWorldMatrix(true, false);
        this._point.copy(this.linePoint);
        cup.localToWorld(this._point);
        this._direction.copy(this.lineDirection).applyQuaternion(cup.getWorldQuaternion(this._q)).normalize();
        const radius = this.bulletRadius >= 0 ? this.bulletRadius : this.config.timing.bulletRadius;
        applyCupBreak(cup, cupBreakAge(this.params, fired, this.worldAge, this.screenAge), this.params, this._point, this._direction,
            this.config.leaks, radius, fired ? this.screenAge : -1);
    }

    // The aim line in the cup's frame: through the axis (offset sideways) at the aim height.
    private aimPoint(out: Vector3): Vector3 {
        const a = this.config.aim;
        const yaw = a.yaw * DEG;
        return out.set(Math.sin(yaw) * a.side, a.height, Math.cos(yaw) * a.side);
    }

    private aimDirection(out: Vector3): Vector3 {
        const a = this.config.aim;
        const yaw = a.yaw * DEG;
        const pitch = a.pitch * DEG;
        return out.set(Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), -Math.cos(pitch) * Math.sin(yaw));
    }

    private syncParams(): void {
        const c = this.config;
        const p = this.params;
        p.stage = c.timing.stage;
        p.screenRate = c.timing.screenRate;
        p.hold = c.shards.hold;
        p.force = c.shards.force;
        p.forceVariation = c.shards.forceVariation;
        p.spread = c.shards.spread;
        p.radial = c.shards.radial;
        p.dirYaw = c.shards.dirYaw;
        p.dirPitch = c.shards.dirPitch;
        p.spin = c.shards.spin;
        p.gravity = c.shards.gravity;
        p.drag = c.shards.drag;
        p.exitReach = c.exitShards.reach;
        p.exitHold = c.exitShards.hold;
        p.exitTimeScale = c.exitShards.timeScale;
        p.exitForce = c.exitShards.force;
        p.exitForceVariation = c.exitShards.forceVariation;
        p.exitSpread = c.exitShards.spread;
        p.exitRadial = c.exitShards.radial;
        p.exitDirYaw = c.exitShards.dirYaw;
        p.exitDirPitch = c.exitShards.dirPitch;
        p.exitSpin = c.exitShards.spin;
        p.exitGravity = c.exitShards.gravity;
        p.exitDrag = c.exitShards.drag;
        p.coffeeLevel = c.coffee.level;
        p.fillRadius = c.coffee.fillRadius;
        p.dropSize = c.coffee.dropSize;
        p.splashTime = c.splash.time;
        p.entryDelay = c.splash.entryDelay;
        p.exitDelay = c.splash.exitDelay;
        p.liquidForce = c.splash.force;
        p.crown = c.splash.crown;
        p.crownRadius = c.splash.crownRadius;
        p.crownDrops = c.splash.crownDrops;
        p.corona = c.splash.corona;
        p.jet = c.splash.jet;
        p.spray = c.splash.spray;
        p.drips = c.splash.drips;
        p.holeFlow = c.splash.holeFlow;
        p.cracks = c.cracks.count;
        p.crackForce = c.cracks.force;
        p.crackDelay = c.cracks.delay;
        p.seamReach = c.cracks.seamReach;
        p.seamLeak = c.cracks.seamLeak;
        p.entryOffset = c.entry.offset;
        p.plugAlong = c.entry.plugAlong;
        p.plugSide = c.entry.plugSide;
        p.plugUp = c.entry.plugUp;
        p.entryPlug = c.entry.plug;
        p.entryDepth = c.entry.depth;
        p.entryCorona = c.entry.corona;
        p.entryAngle = c.entry.angle;
        p.entryYaw = c.entry.yaw;
        p.entryPitch = c.entry.pitch;
    }
}
