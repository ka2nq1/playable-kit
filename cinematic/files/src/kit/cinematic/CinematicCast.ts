import { Euler, MathUtils, Matrix4, Object3D, Quaternion, Vector3 } from "three";
import type { CinematicHost, CinematicObjectKind, CinematicObjectView } from "./host";
import { CinematicObject } from "./types";
import { applyEase, keyIndexAt } from "./easing";

export interface CastEntry {
    readonly config: CinematicObject;
    readonly view: CinematicObjectView;
}

const WORLD_UP = new Vector3(0, 1, 0);
const keyPosition = new Vector3();
const nextPosition = new Vector3();
const forward = new Vector3();
const offset = new Vector3();
const nodePosition = new Vector3();
const nodeQuaternion = new Quaternion();
const nodeScale = new Vector3();
const nodeMatrix = new Matrix4();
const localQuaternion = new Quaternion();
const attachEuler = new Euler();
const placeEuler = new Euler(0, 0, 0, "YXZ");

// What makes two configs the same built object: a changed kind or model rebuilds it.
function identityOf(config: CinematicObject): string {
    return `${config.kind}|${config.model}`;
}

/**
 * The cinematic's objects, built by the host's kinds and placed here: transform keys over timeline
 * time, a drive along the facing over world time, or a hold on another object's node. Built objects
 * are kept across config edits unless their kind or model changes.
 */
export class CinematicCast {
    private readonly entries = new Map<string, CastEntry>();
    private readonly identities = new Map<string, string>();
    // Holders before the held, so an attached object reads its holder's pose of this frame.
    private ordered: CastEntry[] = [];

    constructor(private readonly host: CinematicHost) {}

    get all(): readonly CastEntry[] {
        return this.ordered;
    }

    get(id: string): CastEntry | null {
        return this.entries.get(id) ?? null;
    }

    kindOf(kind: string): CinematicObjectKind | undefined {
        return this.host.objectKinds.find((candidate) => candidate.kind === kind);
    }

    sync(objects: readonly CinematicObject[]): void {
        const seen = new Set<string>();
        for (const config of objects) {
            seen.add(config.id);
            const identity = identityOf(config);
            const existing = this.entries.get(config.id);
            if (existing && this.identities.get(config.id) === identity) {
                // The config object may be a new one (undo, load): keep the view, take the data.
                (existing as { config: CinematicObject }).config = config;
                continue;
            }
            if (existing) this.destroy(existing);
            const kind = this.kindOf(config.kind);
            if (!kind) {
                this.entries.delete(config.id);
                this.identities.delete(config.id);
                console.warn(`[cinematic] no object kind "${config.kind}" for "${config.id}"`);
                continue;
            }
            const view = kind.create(config);
            this.host.scene.add(view.root);
            this.entries.set(config.id, { config, view });
            this.identities.set(config.id, identity);
        }
        for (const [id, entry] of this.entries) {
            if (!seen.has(id)) {
                this.destroy(entry);
                this.entries.delete(id);
                this.identities.delete(id);
            }
        }
        const attached = (entry: CastEntry) => (entry.config.attachTo ? 1 : 0);
        this.ordered = [...this.entries.values()].sort((a, b) => attached(a) - attached(b));
    }

    /** Outside the cinematic: the objects shown in gameplay stand at their base pose. */
    evaluateGameplay(worldTime: number): void {
        for (const entry of this.ordered) {
            const visible = entry.config.visibleInGameplay;
            entry.view.root.visible = visible;
            if (visible) this.place(entry, 0, worldTime, false);
        }
    }

    evaluate(t: number, worldTime: number): void {
        for (const entry of this.ordered) {
            const { visibleFrom, visibleTo } = entry.config;
            entry.view.root.visible = t >= visibleFrom && (visibleTo < 0 || t <= visibleTo);
            this.place(entry, t, worldTime, true);
        }
    }

    /** World point a camera frames for this object. */
    focusPosition(id: string, out: Vector3): Vector3 | null {
        const entry = this.entries.get(id);
        if (!entry) return null;
        if (entry.view.focus) return entry.view.focus(out);
        return entry.view.root.getWorldPosition(out);
    }

    dispose(): void {
        for (const entry of this.entries.values()) this.destroy(entry);
        this.entries.clear();
        this.identities.clear();
        this.ordered = [];
    }

    private place(entry: CastEntry, t: number, worldTime: number, useKeys: boolean): void {
        const { config, view } = entry;
        const root = view.root;
        let yaw = config.rotationY;
        keyPosition.set(...config.position);
        if (useKeys && config.keys.length > 0) yaw = this.sampleKeys(config, t, keyPosition);

        const yawRadians = MathUtils.degToRad(yaw);
        const driven = config.driveSpeed !== 0 ? Math.max(0, worldTime - config.driveFrom) * config.driveSpeed : 0;
        if (driven !== 0) {
            forward.set(Math.sin(yawRadians), 0, Math.cos(yawRadians));
            keyPosition.addScaledVector(forward, driven);
        }

        if (config.attachTo) {
            this.placeAttached(entry, yawRadians);
        } else {
            root.position.copy(keyPosition);
            const tilt = config.tilt;
            if (tilt) {
                placeEuler.set(MathUtils.degToRad(tilt[0]), yawRadians, MathUtils.degToRad(tilt[1]));
                root.quaternion.setFromEuler(placeEuler);
            } else {
                root.rotation.set(0, yawRadians, 0);
            }
            if (view.scalable !== false) root.scale.setScalar(config.scale);
        }
        view.update?.(config, t, worldTime);
    }

    // Keys interpolate position and yaw over timeline time with the later key's ease, the same way
    // the camera blends.
    private sampleKeys(config: CinematicObject, t: number, out: Vector3): number {
        const keys = config.keys;
        const index = keyIndexAt(keys, t);
        if (index < 0) {
            out.set(...keys[0].position);
            return keys[0].rotationY;
        }
        const from = keys[index];
        const to = keys[index + 1];
        out.set(...from.position);
        if (!to || to.t <= from.t) return from.rotationY;
        const weight = applyEase((t - from.t) / (to.t - from.t), to.ease);
        out.lerp(nextPosition.set(...to.position), weight);
        return MathUtils.lerp(from.rotationY, to.rotationY, weight);
    }

    // Position is an offset in the node's frame (metres), yaw turns the object about the node. The
    // node's own scale (a rig's export scale) is dropped so the object keeps its size.
    private placeAttached(entry: CastEntry, yawRadians: number): void {
        const { config, view } = entry;
        const parent = this.entries.get(config.attachTo);
        const node = parent ? (parent.view.node?.(config.attachNode) ?? parent.view.root.getObjectByName(config.attachNode) ?? null) : null;
        if (!parent || !node) {
            view.root.visible = false;
            return;
        }
        view.root.visible = view.root.visible && parent.view.root.visible;
        node.updateWorldMatrix(true, false);
        nodeMatrix.copy(node.matrixWorld).decompose(nodePosition, nodeQuaternion, nodeScale);
        offset.set(...config.position).applyQuaternion(nodeQuaternion);
        view.root.position.copy(nodePosition).add(offset);
        const rotation = config.attachRotation;
        if (rotation) {
            attachEuler.set(MathUtils.degToRad(rotation[0]), MathUtils.degToRad(rotation[1]), MathUtils.degToRad(rotation[2]));
            localQuaternion.setFromEuler(attachEuler);
        } else {
            localQuaternion.setFromAxisAngle(WORLD_UP, yawRadians);
        }
        view.root.quaternion.copy(nodeQuaternion).multiply(localQuaternion);
        if (view.scalable !== false) view.root.scale.setScalar(config.scale);
    }

    private destroy(entry: CastEntry): void {
        entry.view.root.removeFromParent();
        entry.view.dispose?.();
    }
}

export function toTuple(vector: Vector3): [number, number, number] {
    return [vector.x, vector.y, vector.z];
}

/** For a host kind whose look needs no work per frame. */
export function staticView(root: Object3D): CinematicObjectView {
    return { root };
}
