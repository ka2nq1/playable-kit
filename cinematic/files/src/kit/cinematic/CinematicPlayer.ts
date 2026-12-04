import { Box3, Euler, MathUtils, Matrix4, Object3D, PerspectiveCamera, Quaternion, Vector3 } from "three";
import { CinematicCast } from "./CinematicCast";
import { CinematicBurst, CinematicOverlay, ParticleBurst } from "./CinematicVfx";
import type { CinematicEventContext, CinematicEventType, CinematicHost, CinematicObjectView, TrailPath } from "./host";
import { ProjectilePath } from "./ProjectilePath";
import { CameraPose, createCameraPose, ObjectLocator, ShotTimeline } from "./ShotTimeline";
import { BurstPreset, CinematicConfig, CinematicEvent, EventTrigger, ShakeKey, VfxKey, VfxType } from "./types";

export interface CinematicCallbacks {
    /** An enabled event the playhead just crossed — sounds, gameplay hooks. Playback only. */
    onEvent?(event: CinematicEvent): void;
    /** World time of every played frame, for things the game animates itself (a shooter's clip). */
    onWorldTime?(tau: number): void;
    onComplete?(): void;
}

interface BurstSlot {
    burst: CinematicBurst;
    start: number;
}

const FORWARD = new Vector3(0, 0, 1);
const spinQuaternion = new Quaternion();
const probe = new Vector3();
const side = new Vector3();
const up = new Vector3();
const basis = new Matrix4();
const shakeOffset = new Vector3();
const shakeEuler = new Euler();
const shakeQuaternion = new Quaternion();
const PROJECTILE_ANCHOR = "projectile";

/** The mutable half of the context handed to event types; one per player, reused every frame. */
interface EventContextState {
    player: CinematicPlayer;
    event: CinematicEvent;
    target: CinematicObjectView | null;
    secondary: CinematicObjectView | null;
    fired: boolean;
    worldAge: number;
    screenAge: number;
    t: number;
    tau: number;
    point: Vector3;
    direction: Vector3;
}

/**
 * Plays a `CinematicConfig`: the projectile along its path at its real speed in world time, the
 * camera from the keys on screen time, the cast, the host's events, bursts, shakes and the screen
 * overlay. Every frame is a function of timeline time `t` (`evaluate`), so the game's playback and
 * the editor's scrub are the same code.
 */
export class CinematicPlayer {
    readonly path = new ProjectilePath();
    readonly timeline = new ShotTimeline();
    readonly cast: CinematicCast;
    readonly cameraPose: CameraPose = createCameraPose();
    readonly projectile: Object3D;
    config!: CinematicConfig;

    private readonly overlay: CinematicOverlay;
    private readonly bursts = new Map<string, BurstSlot>();
    private readonly eventTimes = new Map<string, number>();
    private readonly eventTypes = new Map<string, CinematicEventType>();
    private readonly context: EventContextState;
    private readonly trailPath: TrailPath;
    private readonly projectileRadius: number;
    private readonly projectileLength: number;
    private readonly locate: ObjectLocator = (id, out) => this.cast.focusPosition(id, out);
    private prepared = false;
    private playing = false;
    private playTime = 0;
    private callbacks: CinematicCallbacks = {};
    private overlayEnabled = true;

    constructor(readonly host: CinematicHost, config: CinematicConfig) {
        this.cast = new CinematicCast(host);
        this.projectile = host.createProjectile();
        // Radius of the projectile at scale 1: half of the two short sides of its box (the long one
        // is its length). The trail sizes itself from these.
        const size = new Box3().setFromObject(this.projectile).getSize(new Vector3()).toArray().sort((a, b) => a - b);
        this.projectileRadius = (size[0] + size[1]) / 4;
        this.projectileLength = size[2];
        this.projectile.visible = false;
        host.scene.add(this.projectile);
        this.overlay = new CinematicOverlay(host.overlayParent);
        for (const type of host.eventTypes) this.eventTypes.set(type.type, type);
        this.context = {
            player: this, event: null!, target: null, secondary: null, fired: false,
            worldAge: -1, screenAge: -1, t: 0, tau: 0, point: new Vector3(), direction: new Vector3(),
        };
        this.trailPath = {
            length: 0,
            metresPerSecond: 1,
            pointAt: (distance, out) => this.path.pointAt(distance, out),
        };
        this.load(config);
    }

    get isPlaying(): boolean {
        return this.playing;
    }

    get time(): number {
        return this.playTime;
    }

    get duration(): number {
        return this.timeline.duration;
    }

    /** World seconds per screen second right now. */
    get worldRate(): number {
        return this.playing ? this.timeline.rateAt(this.playTime) : 1;
    }

    get overlayElement(): HTMLDivElement {
        return this.overlay.root;
    }

    /** Takes a (possibly edited) config. Cheap: built objects are kept. */
    load(config: CinematicConfig): void {
        this.config = config;
        this.path.rebuild(config.projectile);
        this.cast.sync(config.objects);
        this.rebuildTimeline();
        this.prepared = false;
    }

    invalidate(): void {
        this.load(this.config);
    }

    setOverlayEnabled(enabled: boolean): void {
        this.overlayEnabled = enabled;
        this.overlay.setVisible(enabled);
    }

    eventType(type: string): CinematicEventType | undefined {
        return this.eventTypes.get(type);
    }

    /** Timeline time of an event, resolved from its trigger. */
    eventTime(event: CinematicEvent): number {
        if (event.trigger === EventTrigger.Distance) {
            return this.timeline.timelineTime(this.path.timeAt(Math.min(event.at, this.path.length)));
        }
        return event.at;
    }

    /** Distance along the flight an anchored key lands on, or null when the id names no distance event. */
    anchorDistance(id: string): number | null {
        const event = this.config.events.find((candidate) => candidate.id === id);
        return event && event.trigger === EventTrigger.Distance ? Math.min(event.at, this.path.length) : null;
    }

    vfxStart(vfx: VfxKey): number {
        return this.keyTime(vfx.key) + vfx.t;
    }

    vfxEnd(vfx: VfxKey): number {
        return vfx.duration < 0 ? this.timeline.duration : this.vfxStart(vfx) + vfx.duration;
    }

    shakeStart(shake: ShakeKey): number {
        return this.keyTime(shake.key) + shake.t;
    }

    /** Projectile position at timeline t. */
    projectileAt(t: number, out: Vector3): Vector3 {
        return this.path.pointAt(this.timeline.distanceAt(t), out);
    }

    /** Outside the cinematic: the gameplay cast stands at its base pose, nothing of the shot shows. */
    showGameplay(worldTime: number): void {
        this.cast.evaluateGameplay(worldTime);
        this.projectile.visible = false;
        this.host.trail?.()?.hide();
        for (const slot of this.bursts.values()) slot.burst.mesh.visible = false;
        this.overlay.set(0, 0, 0);
    }

    play(callbacks: CinematicCallbacks = {}, from = 0): void {
        this.rebuildTimeline();
        this.callbacks = callbacks;
        this.playTime = Math.max(0, Math.min(from, this.duration));
        this.playing = true;
        this.prepared = false;
        this.prepare();
    }

    stop(): void {
        this.playing = false;
        this.projectile.visible = false;
        this.host.trail?.()?.hide();
        this.overlay.set(0, 0, 0);
        for (const slot of this.bursts.values()) slot.burst.mesh.visible = false;
    }

    /** Advances playback by real (unscaled) seconds and writes the camera if one is given. */
    tick(dt: number, camera: PerspectiveCamera | null): void {
        if (!this.playing) return;
        const previous = this.playTime;
        this.playTime = Math.min(this.duration, this.playTime + dt);
        if (this.callbacks.onEvent) {
            for (const event of this.config.events) {
                const at = this.eventTimes.get(event.id);
                if (event.enabled && at !== undefined && at > previous && at <= this.playTime) this.callbacks.onEvent(event);
            }
        }
        this.evaluate(this.playTime, camera);
        if (this.playTime >= this.duration) {
            this.playing = false;
            this.callbacks.onComplete?.();
        }
    }

    /** The whole frame at timeline time t. The camera pose is always in `cameraPose`. */
    evaluate(t: number, camera: PerspectiveCamera | null): void {
        this.prepare();
        const tau = this.timeline.worldTime(t);
        const length = this.path.length;
        const distance = this.timeline.distanceAt(t);
        // Gameplay hooks belong to a running playback only, never to an editor scrub.
        if (this.playing) this.callbacks.onWorldTime?.(tau);

        this.cast.evaluate(t, tau);
        this.applyEvents(t, tau);
        this.placeProjectile(distance, tau, distance < length);
        this.poseTrail(t, tau, distance, length);
        this.timeline.evaluate(t, this.locate, this.cameraPose);
        this.applyShakes(t);
        if (camera) {
            camera.position.copy(this.cameraPose.position);
            camera.quaternion.copy(this.cameraPose.quaternion);
            if (camera.fov !== this.cameraPose.fov) {
                camera.fov = this.cameraPose.fov;
                camera.updateProjectionMatrix();
            }
        }
        this.applyVfx(t, tau);
    }

    dispose(): void {
        this.stop();
        this.cast.dispose();
        for (const slot of this.bursts.values()) slot.burst.dispose();
        this.bursts.clear();
        this.projectile.removeFromParent();
        this.overlay.root.remove();
    }

    private keyTime(keyId: string): number {
        if (!keyId) return 0;
        const index = this.config.keys.findIndex((key) => key.id === keyId);
        return index >= 0 ? this.timeline.times[index] ?? 0 : 0;
    }

    private rebuildTimeline(): void {
        this.timeline.rebuild(this.config.keys, this.path, (id) => this.anchorDistance(id));
    }

    private placeProjectile(distance: number, tau: number, flying: boolean): void {
        const settings = this.config.projectile;
        const projectile = this.projectile;
        projectile.visible = flying && distance > 0;
        if (!projectile.visible) return;
        this.path.pointAt(distance, projectile.position);
        // A roll-free frame (world up as reference): setFromUnitVectors from +Z is ill-conditioned
        // for a path heading down -Z and flips the roll from frame to frame, so a spin would read
        // as random twitching.
        this.path.frameAt(distance, probe, side, up);
        side.negate();
        basis.makeBasis(side, up, probe);
        projectile.quaternion.setFromRotationMatrix(basis);
        spinQuaternion.setFromAxisAngle(FORWARD, tau * settings.spin * Math.PI * 2);
        projectile.quaternion.multiply(spinQuaternion);
        projectile.scale.setScalar(settings.scale);
    }

    // Past the end of the flight the projectile is gone and the trail drains into the impact on the
    // world clock, so slow motion holds it there too.
    private poseTrail(t: number, tau: number, distance: number, length: number): void {
        const trail = this.host.trail?.();
        if (!trail) return;
        this.trailPath.length = length;
        this.trailPath.metresPerSecond = this.path.metresPerSecond;
        const travelled = distance < length ? distance : tau * this.path.metresPerSecond;
        const scale = this.config.projectile.scale;
        trail.setRoundSize?.(this.projectileRadius * scale, this.projectileLength * scale);
        trail.pose(this.trailPath, travelled, tau, t);
    }

    /** What depends on the whole timeline, once per config change: event times, bursts, `prepare`. */
    private prepare(): void {
        if (this.prepared) return;
        this.prepared = true;
        this.eventTimes.clear();
        for (const event of this.config.events) this.eventTimes.set(event.id, this.eventTime(event));
        this.prepareEvents();
        this.prepareBursts();
    }

    private prepareEvents(): void {
        for (const event of this.config.events) {
            const type = this.eventTypes.get(event.type);
            if (!event.enabled || !type?.prepare) continue;
            const t = this.eventTimes.get(event.id) ?? 0;
            const tau = this.timeline.worldTime(t);
            this.cast.evaluate(t, tau);
            type.prepare(this.contextFor(event, t, tau, t));
        }
    }

    private prepareBursts(): void {
        const wanted = new Set<string>();
        for (const vfx of this.config.vfx) {
            if (!vfx.enabled || vfx.type !== VfxType.Burst || vfx.intensity <= 0) continue;
            const start = this.vfxStart(vfx);
            const tau = this.timeline.worldTime(start);
            if (vfx.anchor === PROJECTILE_ANCHOR) {
                this.path.pointAt(this.path.distanceAtWorldTime(tau), probe);
            } else if (vfx.anchor) {
                this.cast.evaluate(start, tau);
                if (!this.cast.focusPosition(vfx.anchor, probe)) probe.set(...vfx.position);
            } else {
                probe.set(...vfx.position);
            }
            const key = `${vfx.id}:${vfx.preset}:${vfx.intensity}`;
            wanted.add(key);
            let slot = this.bursts.get(key);
            if (!slot) {
                const burst = new ParticleBurst(vfx.preset ?? BurstPreset.Dust, this.bursts.size + 1, vfx.intensity);
                this.host.scene.add(burst.mesh);
                slot = { burst, start };
                this.bursts.set(key, slot);
            }
            slot.start = start;
            slot.burst.origin.copy(probe);
        }
        for (const [key, slot] of this.bursts) {
            if (!wanted.has(key)) {
                slot.burst.dispose();
                this.bursts.delete(key);
            }
        }
    }

    private contextFor(event: CinematicEvent, t: number, tau: number, at: number): CinematicEventContext {
        const context = this.context;
        context.event = event;
        context.target = event.target ? this.cast.get(event.target)?.view ?? null : null;
        context.secondary = event.secondary ? this.cast.get(event.secondary)?.view ?? null : null;
        context.fired = event.enabled && t >= at;
        context.worldAge = tau - this.timeline.worldTime(at);
        context.screenAge = t - at;
        context.t = t;
        context.tau = tau;
        const along = event.trigger === EventTrigger.Distance
            ? Math.min(event.at, this.path.length)
            : this.timeline.distanceAt(at);
        this.path.pointAt(along, context.point);
        this.path.tangentAt(along, context.direction).normalize();
        return context;
    }

    private applyEvents(t: number, tau: number): void {
        for (const event of this.config.events) {
            const type = this.eventTypes.get(event.type);
            if (!type) continue;
            type.apply(this.contextFor(event, t, tau, this.eventTimes.get(event.id) ?? 0));
        }
    }

    private applyShakes(t: number): void {
        const shakes = this.config.shakes;
        if (!shakes || shakes.length === 0) return;
        let pitch = 0;
        let yaw = 0;
        let roll = 0;
        let x = 0;
        let y = 0;
        for (let i = 0; i < shakes.length; i++) {
            const shake = shakes[i];
            if (!shake.enabled || shake.duration <= 0) continue;
            const local = (t - this.shakeStart(shake)) / shake.duration;
            if (local <= 0 || local >= 1) continue;
            const attack = MathUtils.clamp(shake.attack, 0.001, 0.999);
            const envelope = local < attack ? MathUtils.smoothstep(local, 0, attack) : (1 - (local - attack) / (1 - attack)) ** 2;
            const phase = local * shake.duration * shake.frequency * Math.PI * 2;
            const seed = i * 1.618;
            const rotation = envelope * MathUtils.DEG2RAD * shake.amplitude;
            pitch += rotation * vibration(phase, seed);
            yaw += rotation * vibration(phase, seed + 2.1);
            roll += rotation * shake.roll * vibration(phase, seed + 4.3);
            x += envelope * shake.offset * vibration(phase, seed + 6.7);
            y += envelope * shake.offset * vibration(phase, seed + 8.9);
        }
        if (pitch === 0 && yaw === 0 && roll === 0 && x === 0 && y === 0) return;
        const pose = this.cameraPose;
        shakeOffset.set(x, y, 0).applyQuaternion(pose.quaternion);
        pose.position.add(shakeOffset);
        pose.quaternion.multiply(shakeQuaternion.setFromEuler(shakeEuler.set(pitch, yaw, roll)));
    }

    private applyVfx(t: number, tau: number): void {
        for (const slot of this.bursts.values()) {
            slot.burst.apply(tau - this.timeline.worldTime(slot.start), t - slot.start);
        }
        let speedLines = 0;
        let vignette = 0;
        let flash = 0;
        if (this.overlayEnabled) {
            for (const vfx of this.config.vfx) {
                const start = this.vfxStart(vfx);
                const end = this.vfxEnd(vfx);
                if (!vfx.enabled || t < start || t > end) continue;
                const local = (t - start) / Math.max(0.001, end - start);
                const envelope = Math.min(1, local * 6, (1 - local) * 6);
                switch (vfx.type) {
                    case VfxType.SpeedLines: speedLines = Math.max(speedLines, envelope * vfx.intensity); break;
                    case VfxType.Vignette: vignette = Math.max(vignette, envelope * vfx.intensity); break;
                    case VfxType.Flash: flash = Math.max(flash, (1 - local) * vfx.intensity); break;
                    default: break;
                }
            }
        }
        this.overlay.set(speedLines, vignette, flash);
    }
}

// Roughly -1..1, irregular enough not to read as a single sine.
function vibration(phase: number, seed: number): number {
    return Math.sin(phase + seed) * 0.6 + Math.sin(phase * 2.13 + seed * 1.7) * 0.3 + Math.sin(phase * 3.71 + seed * 2.3) * 0.1;
}
