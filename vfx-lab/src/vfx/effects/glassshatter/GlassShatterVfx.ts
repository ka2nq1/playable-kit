/**
 * A glass pane rounds go through, as a lab effect: {@link GlassPane} plus a clock per hole.
 *
 * Nothing is simulated. Every shard is a closed-form function of its hole's age (world seconds
 * since the round crossed), so `update(dt)` only advances ages, and a host that scrubs a shot
 * (a bullet cinematic) drives `pane.fracture` / `pane.apply(slot, age)` itself — the game's API,
 * unchanged — or `setAge` on the newest hole.
 *
 *     glass.impact(worldPoint, worldDirection);   // a round goes through
 *     glass.burst(localPoint);                    // same, from the pane's frame, flying along -z
 *     glass.reset();                              // whole again
 *
 * `object3d` is the pane's frame: origin at the bottom centre, glass in its XY plane facing +z.
 * Up to six holes show together; a seventh reuses the oldest slot.
 */

import { Matrix4, Vector3, type Group } from "three";
import { createRng, type Rng } from "../../core/random";
import type { VfxEffect } from "../../core/VfxEffect";
import { normalizeGlassShatterConfig, type GlassShatterConfig } from "./config";
import { GlassPane, MAX_GLASS_IMPACTS } from "./GlassPane";

export interface GlassShatterVfxOptions {
    seed?: number;
}

// Same as the game's settled scars: by then every shard has stopped or fallen out of sight, and
// capping keeps the shader's age² gravity term from growing without bound.
const SETTLED_AGE = 10;
// burst(null) lands this far inside the frame, as a share of the pane's size.
const RANDOM_MARGIN = 0.15;

export class GlassShatterVfx implements VfxEffect {
    readonly id = "glassshatter";
    readonly object3d: Group;
    readonly config: GlassShatterConfig;
    readonly pane: GlassPane;
    enabled = true;

    private readonly slotNames: string[] = [];
    private readonly ages = new Float64Array(MAX_GLASS_IMPACTS);
    private readonly live = new Uint8Array(MAX_GLASS_IMPACTS);
    // Pane-local, so a config change or a moved marker re-fractures the same holes.
    private readonly points: Vector3[] = [];
    private readonly directions: Vector3[] = [];
    private next = 0;
    private latest = -1;
    private readonly rng: Rng;

    private readonly worldPoint = new Vector3();
    private readonly worldDirection = new Vector3();
    private readonly localPoint = new Vector3();
    private readonly inverse = new Matrix4();

    constructor(rawConfig?: unknown, options: GlassShatterVfxOptions = {}) {
        const { config, issues } = normalizeGlassShatterConfig(rawConfig);
        issues.report("GlassShatterVfx");
        this.config = config;
        this.rng = createRng(options.seed ?? 1);
        this.pane = new GlassPane(config.look);
        this.object3d = this.pane.root;
        this.object3d.name = "vfx:glassshatter";
        for (let i = 0; i < MAX_GLASS_IMPACTS; i++) {
            this.slotNames.push(`hit${i}`);
            this.points.push(new Vector3());
            this.directions.push(new Vector3(0, 0, -1));
        }
        this.applyConfig();
    }

    /** Holes currently in the pane. */
    get activeCount(): number {
        let count = 0;
        for (let i = 0; i < MAX_GLASS_IMPACTS; i++) count += this.live[i];
        return count;
    }

    /** Event effect: nothing runs on its own. */
    start(): void {}

    stop(): void {}

    /**
     * A round through the pane at `position` (pane-local; projected onto the glass) flying along
     * the pane's -z. Without a position it lands at a random spot inside the frame.
     */
    burst(position?: Vector3 | null): void {
        const { width, height } = this.config.pane;
        if (position) {
            this.localPoint.set(position.x, position.y, 0);
        } else {
            const x = (this.rng() - 0.5) * width * (1 - 2 * RANDOM_MARGIN);
            const y = height * (RANDOM_MARGIN + this.rng() * (1 - 2 * RANDOM_MARGIN));
            this.localPoint.set(x, y, 0);
        }
        this.object3d.updateWorldMatrix(true, false);
        this.worldPoint.copy(this.localPoint).applyMatrix4(this.object3d.matrixWorld);
        this.worldDirection.set(0, 0, -1).transformDirection(this.object3d.matrixWorld);
        this.impact(this.worldPoint, this.worldDirection);
    }

    /** A round crossing the pane at `point` along `direction`, both world. False when not built. */
    impact(point: Vector3, direction: Vector3): boolean {
        const i = this.next;
        this.object3d.updateWorldMatrix(true, false);
        this.inverse.copy(this.object3d.matrixWorld).invert();
        if (!this.pane.fracture(this.slotNames[i], point, direction, this.config.break)) return false;
        this.points[i].copy(point).applyMatrix4(this.inverse);
        this.directions[i].copy(direction).transformDirection(this.inverse);
        this.next = (i + 1) % MAX_GLASS_IMPACTS;
        this.live[i] = 1;
        this.ages[i] = 0;
        this.latest = i;
        this.pane.apply(this.slotNames[i], 0);
        return true;
    }

    /** Puts the newest hole at `age` world seconds: a scrub. Pair with timeScale 0 to hold it. */
    setAge(age: number): void {
        if (this.latest < 0) return;
        this.ages[this.latest] = Math.min(SETTLED_AGE, Math.max(0, age));
        this.pane.apply(this.slotNames[this.latest], this.ages[this.latest]);
    }

    /** Age of the newest hole, world seconds; -1 while the pane is whole. */
    get latestAge(): number {
        return this.latest < 0 ? -1 : this.ages[this.latest];
    }

    update(dt: number): void {
        const visible = this.enabled && this.config.enabled;
        this.object3d.visible = visible;
        if (!visible) return;
        const step = dt * this.config.time.timeScale;
        for (let i = 0; i < MAX_GLASS_IMPACTS; i++) {
            if (!this.live[i]) continue;
            this.ages[i] = Math.min(SETTLED_AGE, this.ages[i] + step);
            this.pane.apply(this.slotNames[i], this.ages[i]);
        }
    }

    /** Pushes size, look and break settings to the pane, re-fracturing the holes already in it. */
    applyConfig(): void {
        const { pane, look } = this.config;
        this.pane.setSize(pane.width, pane.height);
        this.pane.setLook(look);
        if (!this.activeCount) return;
        this.object3d.updateWorldMatrix(true, false);
        const world = this.object3d.matrixWorld;
        for (let i = 0; i < MAX_GLASS_IMPACTS; i++) {
            if (!this.live[i]) continue;
            this.worldPoint.copy(this.points[i]).applyMatrix4(world);
            this.worldDirection.copy(this.directions[i]).transformDirection(world);
            this.pane.fracture(this.slotNames[i], this.worldPoint, this.worldDirection, this.config.break);
            this.pane.apply(this.slotNames[i], this.ages[i]);
        }
    }

    reset(): void {
        this.pane.reset();
        this.live.fill(0);
        this.next = 0;
        this.latest = -1;
    }

    dispose(): void {
        this.pane.dispose();
    }
}
