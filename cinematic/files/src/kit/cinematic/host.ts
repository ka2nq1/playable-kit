import type { Object3D, Vector3 } from "three";
import type { CinematicPlayer } from "./CinematicPlayer";
import type { CinematicEvent, CinematicObject } from "./types";

/**
 * What a playable tells the cinematic about itself. The kit plays the flight, the camera, the
 * slow motion, the shakes and the screen effects; what is *in* the shot — which objects exist and
 * what an event does to them — is the game's, described here once and handed to `CinematicPlayer`.
 * The C editor builds its pickers and inspectors from the same descriptions.
 */
export interface CinematicHost {
    /** Where the projectile, its bursts and the cast are added. */
    scene: Object3D;
    /** Element the speed lines / vignette / flash layer goes into — usually the canvas' parent. */
    overlayParent: HTMLElement;
    /** A fresh projectile model, pointing along its local +Z. */
    createProjectile(): Object3D;
    objectKinds: readonly CinematicObjectKind[];
    eventTypes: readonly CinematicEventType[];
    /**
     * The trail drawn behind the projectile, asked every frame (a placed map effect may come and
     * go). The kit's `bullettrail` lab effect fits as it is.
     */
    trail?(): ProjectileTrail | null;
}

/** A tunable on an object kind or an event type, shown in the editor's inspector. */
export interface ParamSpec {
    key: string;
    label?: string;
    /** A number param when numeric; a string param when a string (with `options`, a select). */
    default: number | string;
    min?: number;
    max?: number;
    step?: number;
    options?: readonly string[];
    hint?: string;
}

/** One object of the cast, built by its kind. Placement (keys, drive, attach) is the player's. */
export interface CinematicObjectView {
    readonly root: Object3D;
    /**
     * After the root is placed, every evaluated frame: pose a clip at world time `tau`, apply
     * `object.params`. Keep it a function of `t`/`tau` — the editor scrubs both ways.
     */
    update?(object: CinematicObject, t: number, tau: number): void;
    /** The point a camera frames for this object, world space. Default: the root's position. */
    focus?(out: Vector3): Vector3;
    /** The node an attached object hangs from. Default: `root.getObjectByName(name)`. */
    node?(name: string): Object3D | null;
    /** False when the kind sizes itself (a rig with its own export scale). Default true. */
    readonly scalable?: boolean;
    dispose?(): void;
}

export interface CinematicObjectKind {
    kind: string;
    label: string;
    /** Choices for `object.model`; none = the kind has one look. */
    models?: readonly string[];
    params?: readonly ParamSpec[];
    /** Node names offered when another object attaches to this one (bones, sockets). */
    nodes?: readonly string[];
    create(object: CinematicObject): CinematicObjectView;
}

/** What an event sees on every evaluated frame. */
export interface CinematicEventContext {
    readonly player: CinematicPlayer;
    readonly event: CinematicEvent;
    readonly target: CinematicObjectView | null;
    readonly secondary: CinematicObjectView | null;
    /** The playhead is at or past the event (and it is enabled). */
    readonly fired: boolean;
    /** World seconds since the event; negative before it. Slow motion slows this. */
    readonly worldAge: number;
    /** Screen seconds since the event; negative before it. */
    readonly screenAge: number;
    readonly t: number;
    readonly tau: number;
    /** The projectile where the event happens, and its flight direction there. */
    readonly point: Vector3;
    readonly direction: Vector3;
}

export interface CinematicEventType {
    type: string;
    label: string;
    description?: string;
    /** Numbers in `event.params`. */
    params?: readonly ParamSpec[];
    /** Which object kinds it may target; true = any, absent = it targets nothing. */
    target?: true | readonly string[];
    secondary?: true | readonly string[];
    /** Once per config change, for heavy builds (fractures, baked falls). Ages are at the event. */
    prepare?(context: CinematicEventContext): void;
    /**
     * Every evaluated frame, fired or not. Must be a pure function of the context — reset what it
     * changes when `fired` is false — because the editor scrubs backwards as well as forwards.
     */
    apply(context: CinematicEventContext): void;
}

/** The path a trail needs: how long, how fast, and where a distance along it is. */
export interface TrailPath {
    length: number;
    metresPerSecond: number;
    pointAt(distance: number, out: Vector3): Vector3;
}

export interface ProjectileTrail {
    /** `travelled` runs past `length` after impact, so the trail can drain into it. */
    pose(path: TrailPath, travelled: number, tau: number, t: number): void;
    hide(): void;
    setRoundSize?(radius: number, length: number): void;
}
