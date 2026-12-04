/**
 * A projectile cinematic as data: one JSON file under `src/resources/editor/cinematics/`.
 * The same file drives the game (`CinematicPlayer`) and the C editor, so the editor never shows
 * something the game would play differently.
 *
 * Two clocks: `t` is timeline time (seconds of screen time), `τ` is world time, which the keys'
 * slow motion derives from it. The projectile flies at its real speed in world time; slow motion is
 * only that mapping, so anything the game predicts from the flight (what the shot hits, where the
 * traffic is) agrees with what the cinematic shows.
 *
 * Object kinds and event types are strings the playable defines (`CinematicHost`); everything else
 * here is the kit's.
 */

export type Vec3Tuple = [number, number, number];
export type QuatTuple = [number, number, number, number];
/** CSS-style cubic-bezier control points: x1, y1, x2, y2. */
export type Bezier = [number, number, number, number];

export enum Ease {
    Linear = "linear",
    In = "easeIn",
    Out = "easeOut",
    InOut = "easeInOut",
    // Holds the previous value until the next key.
    Step = "step",
}

export enum ShotMove {
    // A world-space curve through the key cameras: the camera keeps its own pace, so a projectile
    // that speeds up leaves it behind.
    Path = "path",
    // Rides with the projectile: the offset in its frame is blended.
    Follow = "follow",
    // Rides with the projectile, swinging around it on a cylinder.
    Orbit = "orbit",
}

export enum OrbitAxis {
    Up = "up",
    Flight = "flight",
}

/**
 * A moment of the cinematic. Everything on a key describes the instant the playhead reaches it; the
 * fields marked "into this key" describe the stretch from the previous key, so the first key
 * ignores them.
 */
export interface ShotKey {
    id: string;
    // Into this key: screen seconds from the previous key. Solved, not read, while `anchor` names an
    // event the projectile must be at here.
    duration: number;
    anchor: string;
    // Metres past the anchor event the projectile is at here: a beat just after it went through
    // something. Absent = 0.
    anchorOffset?: number;
    // Projectile rate: world seconds per screen second. 1 = real speed, 0 = frozen. The camera never
    // freezes; it lives on screen time.
    slowmo: number;
    // Screen seconds the playhead stays in this key's moment before the stretch to the next key
    // starts. The next stretch is shortened by the ground covered here, so later keys keep their
    // distances. Absent = 0.
    hold?: number;
    // Into this key: shape of the change from the previous key's rate.
    slowmoCurve: Bezier;
    // Into this key: how the camera travels and with what easing.
    move: ShotMove;
    moveCurve: Bezier;
    orbitAxis: OrbitAxis;
    // +1 / -1: the way round; `orbitTurns` adds whole extra turns.
    orbitDirection: number;
    orbitTurns: number;
    // Camera and look point in the projectile's frame at this key (x = right, y = up, z = along the
    // flight).
    camera: Vec3Tuple;
    look: Vec3Tuple;
    // "" = look relative to the projectile; an object id = relative to that object, in world axes.
    lookTarget: string;
    fov: number;
    roll: number;
}

export interface ProjectileSettings {
    // Control points of the flight, from the muzzle to the target.
    points: Vec3Tuple[];
    // Metres per world second. A gameplay shot that predicts its outcome must use the same speed.
    speed: number;
    // Spin about the flight axis, turns per world second.
    spin: number;
    scale: number;
}

export interface TransformKey {
    id: string;
    t: number;
    position: Vec3Tuple;
    rotationY: number;
    ease: Ease;
}

export interface CinematicObject {
    id: string;
    name: string;
    // One of the host's object kinds.
    kind: string;
    // Whatever the kind picks its look by (a skin, a car model); "" when it has one look.
    model: string;
    position: Vec3Tuple;
    // Degrees around Y.
    rotationY: number;
    // Degrees around the object's own X and Z after the yaw (Euler YXZ). Absent = upright.
    tilt?: [number, number];
    scale: number;
    // Shown outside the cinematic too (the host decides what that means in gameplay).
    visibleInGameplay: boolean;
    // Timeline window in which it is shown during the cinematic. A negative `visibleTo` means "to
    // the end".
    visibleFrom: number;
    visibleTo: number;
    // Optional transform keys over timeline time; empty = static.
    keys: TransformKey[];
    // Metres per world second along its facing, from `driveFrom` world seconds: a car driving under
    // the shot. 0 = parked.
    driveSpeed: number;
    driveFrom: number;
    // Held by another object: its id and the node (bone) name. Position is then an offset in the
    // node's frame.
    attachTo: string;
    attachNode: string;
    // Attached objects: full rotation in the node's frame, degrees XYZ. Absent = only `rotationY`
    // about the node's Y.
    attachRotation?: Vec3Tuple;
    // Kind-specific numbers and strings (a clip name, a pane size…), edited through the kind's
    // `params` in the editor.
    params?: Record<string, number | string>;
}

export enum EventTrigger {
    Time = "time",
    // Fires when the projectile has flown `at` metres.
    Distance = "distance",
}

export interface CinematicEvent {
    id: string;
    // One of the host's event types.
    type: string;
    enabled: boolean;
    trigger: EventTrigger;
    at: number;
    // The object the event acts on, "" for none.
    target: string;
    // A second object (the one who falls after the target, …), "" for none.
    secondary: string;
    // Event-specific numbers, edited in the inspector from the type's `params`.
    params: Record<string, number>;
}

export enum VfxType {
    Burst = "burst",
    SpeedLines = "speedLines",
    Vignette = "vignette",
    Flash = "flash",
}

export enum BurstPreset {
    Smoke = "smoke",
    Liquid = "liquid",
    Glass = "glass",
    Sparks = "sparks",
    Dust = "dust",
}

export interface VfxKey {
    id: string;
    type: VfxType;
    enabled: boolean;
    // Seconds after the key `key` (or after the start when it is ""), so a retimed key carries its
    // effects along. A negative duration runs to the end.
    key: string;
    t: number;
    duration: number;
    // Burst: preset and where (object id or "projectile"; else `position`).
    preset: BurstPreset;
    anchor: string;
    position: Vec3Tuple;
    intensity: number;
}

/**
 * A camera shake: the feel of the projectile passing close by something. A pure function of screen
 * time, so the editor scrub and the game show the same frames.
 */
export interface ShakeKey {
    id: string;
    enabled: boolean;
    // Seconds after the key `key` (or after the start when it is "").
    t: number;
    key: string;
    // Screen seconds the shake lasts.
    duration: number;
    // Peak rotation, degrees (pitch and yaw; roll is `roll` of it).
    amplitude: number;
    // Peak sideways/vertical offset in the camera's frame, metres.
    offset: number;
    // Oscillations per screen second.
    frequency: number;
    // Share of the duration the shake takes to reach its peak, 0..1.
    attack: number;
    // Roll as a share of `amplitude`.
    roll: number;
}

export interface CinematicConfig {
    version: 1;
    projectile: ProjectileSettings;
    keys: ShotKey[];
    objects: CinematicObject[];
    events: CinematicEvent[];
    vfx: VfxKey[];
    shakes: ShakeKey[];
}

/** An empty but playable cinematic: a straight 40 m flight and two keys. */
export function createCinematicConfig(): CinematicConfig {
    return {
        version: 1,
        projectile: { points: [[0, 1.5, 0], [0, 1.5, -40]], speed: 300, spin: 30, scale: 1 },
        keys: [
            {
                id: "start", duration: 0, anchor: "", slowmo: 0.02, slowmoCurve: [0.33, 0, 0.67, 1],
                move: ShotMove.Follow, moveCurve: [0.33, 0, 0.67, 1], orbitAxis: OrbitAxis.Up,
                orbitDirection: 1, orbitTurns: 0, camera: [0.25, 0.05, -0.6], look: [0, 0, 0.5],
                lookTarget: "", fov: 40, roll: 0,
            },
            {
                id: "end", duration: 3, anchor: "", slowmo: 0.02, slowmoCurve: [0.33, 0, 0.67, 1],
                move: ShotMove.Follow, moveCurve: [0.33, 0, 0.67, 1], orbitAxis: OrbitAxis.Up,
                orbitDirection: 1, orbitTurns: 0, camera: [-0.25, 0.08, -0.5], look: [0, 0, 0.5],
                lookTarget: "", fov: 40, roll: 0,
            },
        ],
        objects: [],
        events: [],
        vfx: [],
        shakes: [],
    };
}
