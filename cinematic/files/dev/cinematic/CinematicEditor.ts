import { Box3, Euler, MathUtils, Matrix4, Object3D, PerspectiveCamera, Quaternion, Sphere, Vector2, Vector3 } from "three";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import type { CinematicPlayer } from "../../src/kit/cinematic/CinematicPlayer";
import { applyEase, keyIndexAt, sampleBezier } from "../../src/kit/cinematic/easing";
import {
    createCameraPose,
    createProjectileFrame,
    MIN_SEGMENT,
    orbitSweep,
    ShotTimeline,
    worldToFrame,
} from "../../src/kit/cinematic/ShotTimeline";
import {
    CinematicConfig,
    CinematicEvent,
    CinematicObject,
    Ease,
    EventTrigger,
    OrbitAxis,
    ShotKey,
    ShotMove,
    TransformKey,
    Vec3Tuple,
} from "../../src/kit/cinematic/types";
import type { CinematicEditorConfig, CinematicFile } from "./config";
import { FlyCamera } from "./FlyCamera";
import { History } from "./History";
import { EditorHost, ObjectGizmo, Selection } from "./Host";
import { Inspector } from "./Inspector";
import { Pick, SceneHelpers } from "./SceneHelpers";
import { TimeBar } from "./TimeBar";
import "./editor.css";

const SAVE_ENDPOINT = "/__cinematic/save";
const LOAD_ENDPOINT = "/__cinematic/load";
const EDIT_FOV = 55;
const SPEEDS = [0.1, 0.25, 0.5, 1, 2] as const;
const FRAME_STEP = 1 / 30;
// A key dragged this close to a distance event along the flight snaps onto it.
const SNAP_METRES = 2;

type View = "director" | "camera";
type Orientation = "window" | "portrait" | "landscape";
// Phone screen proportions. The keyed FOV is vertical, so a preview only
// needs the aspect: the frame mask and the PiP take it, the render FOV is
// widened to match (framedFov).
const ORIENTATION_ASPECT = { portrait: 9 / 19.5, landscape: 19.5 / 9 } as const;
const ORIENTATION_LABELS: Record<Orientation, string> = { window: "Window", portrait: "Portrait 9:19.5", landscape: "Landscape 19.5:9" };
const PIP_LONG_SIDE = 320;
type GizmoPart = "camera" | "look";
type AlongDrag = { kind: "keyProjectile"; index: number } | { kind: "event"; id: string };

const frame = createProjectileFrame();
const pose = createCameraPose();
const scratch = new Vector3();
const scratchB = new Vector3();
const lookOffset = new Vector3();
const keyTarget = new Vector3();
const lookDirection = new Vector3();
const rendererSize = new Vector2();
const nodePosition = new Vector3();
const nodeQuaternion = new Quaternion();
const nodeScale = new Vector3();
const heldPosition = new Vector3();
const heldQuaternion = new Quaternion();
const attachQuaternion = new Quaternion();
const attachEuler = new Euler();
const objectEuler = new Euler(0, 0, 0, "YXZ");
const eyeMatrix = new Matrix4();
const parentInverse = new Matrix4();
const ignoredScale = new Vector3();
const UNIT_SCALE = new Vector3(1, 1, 1);
const bounds = new Box3();
const boundsSphere = new Sphere();

function round(value: number, digits = 3): number {
    const scale = 10 ** digits;
    return Math.round(value * scale) / scale;
}

function tuple(vector: Vector3, digits = 3): Vec3Tuple {
    return [round(vector.x, digits), round(vector.y, digits), round(vector.z, digits)];
}

function degrees(radians: number): number {
    return round(MathUtils.radToDeg(radians), 2);
}

function button(text: string, title: string, onClick: () => void): HTMLButtonElement {
    const node = document.createElement("button");
    node.textContent = text;
    node.title = title;
    node.addEventListener("click", onClick);
    return node;
}

function orbitAngleOf(offset: Vec3Tuple, axis: string): number {
    return axis === OrbitAxis.Flight ? Math.atan2(offset[0], offset[1]) : Math.atan2(offset[0], -offset[2]);
}

function turnsFor(sweep: number, from: number, to: number): number {
    const base = orbitSweep(from, to, Math.sign(sweep) || 1, 0);
    return Math.max(0, Math.round((Math.abs(sweep) - Math.abs(base)) / (Math.PI * 2)));
}

function uniqueId(base: string, list: readonly { id: string }[]): string {
    const stem = base.replace(/[^\w-]+/g, "_") || "item";
    const used = new Set(list.map((item) => item.id));
    for (let n = list.length + 1; ; n++) {
        const id = `${stem}${n}`;
        if (!used.has(id)) return id;
    }
}

// Files written before a list existed (or by hand) still open; the saved copy
// is normalized the same way, so this alone never marks a file dirty.
function normalize(config: CinematicConfig): CinematicConfig {
    const loose = config as Partial<CinematicConfig>;
    loose.keys ??= [];
    loose.objects ??= [];
    loose.events ??= [];
    loose.vfx ??= [];
    loose.shakes ??= [];
    for (const object of config.objects) object.keys ??= [];
    for (const event of config.events) event.params ??= {};
    return config;
}

// The transform keys' placement at t, as the cast samples it (without a drive).
function sampleObjectKeys(object: CinematicObject, t: number, out: Vector3): number {
    const keys = object.keys;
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
    out.lerp(keyTarget.set(...to.position), weight);
    return MathUtils.lerp(from.rotationY, to.rotationY, weight);
}

/**
 * The cinematic editor (C). A 3D view of the shot: the projectile's flight,
 * the camera's curve around it and the keys along both. It edits the config
 * the game's own CinematicPlayer plays, in the game's scene, with the game's
 * renderer, and saves the JSON the build imports.
 *
 * Director view flies freely around the shot; Camera view is the cinematic
 * exactly as the game shows it; Pilot puts the free camera into one key and
 * writes where it is and where it looks back into that key.
 */
class CinematicEditor implements EditorHost {
    time = 0;
    selection: Selection = null;
    pilotIndex = -1;
    objectGizmo: ObjectGizmo = "move";

    private built = false;
    private enabled = false;
    private view: View = "director";
    private playing = false;
    private speed = 1;
    private loop = false;
    private showPip = true;
    private orientation: Orientation = "window";
    private readonly frameRect = { left: 0, top: 0, width: 0, height: 0, canvasWidth: 0, canvasHeight: 0 };
    private frameStyleKey = "";
    private pipStyleKey = "";
    private statusText = "";
    private file: CinematicFile;
    // What the player held when the editor opened, given back on close.
    private gameConfig: CinematicConfig | null = null;
    private readonly cameraRestore = { position: new Vector3(), quaternion: new Quaternion(), fov: 50 };
    // Per cinematic: the JSON last read from or written to its file.
    private readonly savedJson = new Map<string, string>();
    private readonly histories = new Map<string, History>();
    // The dirty marks compare whole configs as JSON: only after a change.
    private dirtyCheckPending = true;
    private helpersDirty = true;
    private inspectorDirty = true;
    private inspectorElapsed = 0;
    private gizmoPart: GizmoPart = "camera";
    // Set by a click on a key's look point just before it is selected.
    private nextPart: GizmoPart = "camera";
    private gizmoDragging = false;
    private alongDrag: AlongDrag | null = null;
    private anchorWarned = false;
    private pilotLookDistance = 3;
    private readonly pilotLast = { position: new Vector3(), quaternion: new Quaternion() };
    private readonly directorPose = { position: new Vector3(), quaternion: new Quaternion(), saved: false };
    private readonly previewCamera = new PerspectiveCamera(45, 16 / 9, 0.05, 1500);
    // The editor's own view in world space; copied onto the render camera every
    // frame, so a camera parented under a game rig still lands where it should.
    private readonly eye = new Object3D();
    private readonly proxy = new Object3D();
    private renderOriginal: ((scene: Object3D, camera: PerspectiveCamera) => void) | null = null;
    private pipRendering = false;

    private root!: HTMLDivElement;
    private picker!: HTMLSelectElement;
    // Takes the editor's pointer input over the canvas: the game's own input
    // and UI layers sit on top of the canvas and would swallow it.
    private surface!: HTMLDivElement;
    private labelLayer!: HTMLDivElement;
    private pipFrame!: HTMLDivElement;
    private frameMask!: HTMLDivElement;
    private orientationSelect!: HTMLSelectElement;
    private status!: HTMLSpanElement;
    private message!: HTMLSpanElement;
    private playButton!: HTMLButtonElement;
    private viewButton!: HTMLButtonElement;
    private pilotButton!: HTMLButtonElement;
    private loopButton!: HTMLButtonElement;
    private saveButton!: HTMLButtonElement;
    private loadButton!: HTMLButtonElement;
    private baseButton!: HTMLButtonElement;
    private inspector!: Inspector;
    private timeBar!: TimeBar;
    private helpers!: SceneHelpers;
    private gizmo!: TransformControls;
    private fly!: FlyCamera;
    private messageTimer = 0;

    constructor(private readonly setup: CinematicEditorConfig) {
        this.file = setup.cinematics[0];
    }

    get player(): CinematicPlayer {
        return this.setup.player();
    }

    get config(): CinematicConfig {
        return this.file.data;
    }

    private get history(): History {
        let history = this.histories.get(this.file.id);
        if (!history) {
            history = new History();
            this.histories.set(this.file.id, history);
        }
        return history;
    }

    private get timeline(): ShotTimeline {
        return this.player.timeline;
    }

    private get camera(): PerspectiveCamera {
        return this.setup.camera();
    }

    private get canvas(): HTMLCanvasElement {
        return this.setup.renderer.domElement;
    }

    toggle(): void {
        if (this.enabled) {
            this.disable();
        } else {
            void this.enable();
        }
    }

    // --- lifecycle -------------------------------------------------------------

    private async enable(): Promise<void> {
        const setup = this.setup;
        if (setup.cinematics.length === 0) {
            console.warn("[cinematic-editor] the config lists no cinematics");
            return;
        }
        const player = this.player;
        if (!player) {
            return;
        }
        this.build();
        this.enabled = true;
        this.gameConfig = player.config;
        for (const file of setup.cinematics) normalize(file.data);
        // Open on what the game is showing, unless the last session says otherwise.
        this.file = setup.cinematics.find((file) => file.data === player.config) ?? this.file;

        setup.setPaused(true);
        setup.onEnable?.();
        const camera = this.camera;
        this.gizmo.camera = camera;
        this.cameraRestore.position.copy(camera.position);
        this.cameraRestore.quaternion.copy(camera.quaternion);
        this.cameraRestore.fov = camera.fov;
        camera.updateWorldMatrix(true, false);
        camera.matrixWorld.decompose(this.eye.position, this.eye.quaternion, ignoredScale);
        this.eye.updateMatrixWorld(true);

        const framed = this.loadUiState();
        player.load(this.config);
        this.picker.value = this.file.id;
        this.syncFileButtons();
        await this.readSaved(this.file);
        if (!this.enabled) {
            return;
        }
        this.root.style.display = "";
        this.syncSurface();
        this.changed();
        if (!framed) {
            this.frameWholeShot();
        }
        this.fly.syncFromTarget();
        const view = this.view;
        this.view = "director";
        this.setView(view);
        this.select(this.selection);
    }

    private disable(): void {
        if (this.pilotIndex >= 0) {
            this.exitPilot();
        }
        if (this.view === "camera") {
            this.restoreDirectorPose();
        }
        this.saveUiState();
        this.enabled = false;
        this.playing = false;
        this.clearFrame();
        this.root.style.display = "none";
        this.helpers.setVisible(false);
        this.gizmo.detach();
        this.fly.enabled = false;

        const setup = this.setup;
        const player = this.player;
        player.setOverlayEnabled(true);
        if (this.gameConfig) player.load(this.gameConfig);
        this.gameConfig = null;
        const camera = this.camera;
        camera.position.copy(this.cameraRestore.position);
        camera.quaternion.copy(this.cameraRestore.quaternion);
        camera.fov = this.cameraRestore.fov;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        if (!player.isPlaying) {
            player.showGameplay(setup.gameplayTime?.() ?? 0);
        }
        setup.onDisable?.();
        setup.setPaused(false);
    }

    private build(): void {
        if (this.built) {
            return;
        }
        this.built = true;
        this.buildDom();
        this.helpers = new SceneHelpers(this.labelLayer);
        this.setup.scene.add(this.helpers.group);
        this.setup.scene.add(this.proxy);
        this.fly = new FlyCamera(() => this.eye, this.surface);
        this.buildGizmo();

        this.surface.addEventListener("pointerdown", this.onCanvasDown);
        this.surface.addEventListener("dblclick", this.onCanvasDoubleClick);
        window.addEventListener("pointermove", this.onPointerMove);
        window.addEventListener("pointerup", this.onPointerUp);
        window.addEventListener("keydown", this.onKeyDown, true);
        window.addEventListener("beforeunload", (event) => {
            if (this.enabled && this.setup.cinematics.some((file) => this.isFileDirty(file))) event.preventDefault();
        });
        this.setup.onFrame((dt) => this.frame(MathUtils.clamp(dt, 0, 0.1)));
        this.patchRender();
    }

    // The picture-in-picture view of the cinematic camera is drawn right after
    // the game's own frame, into a corner of the same canvas. Wrapping the
    // renderer is the one hook every playable has; a render into a target
    // (shadow maps, post passes) is not the frame, so it is skipped.
    private patchRender(): void {
        const renderer = this.setup.renderer;
        const render = renderer.render.bind(renderer);
        this.renderOriginal = render as (scene: Object3D, camera: PerspectiveCamera) => void;
        renderer.render = (scene, camera) => {
            render(scene, camera);
            if (this.enabled && !this.pipRendering && renderer.getRenderTarget() === null) this.afterRender();
        };
    }

    private buildGizmo(): void {
        this.gizmo = new TransformControls(this.camera, this.surface);
        this.gizmo.setSize(0.75);
        this.helpers.group.add(this.gizmo.getHelper());
        this.gizmo.addEventListener("dragging-changed", (event) => {
            this.gizmoDragging = Boolean(event.value);
            if (this.gizmoDragging) {
                this.beginEdit();
            } else {
                this.commitEdit();
            }
        });
        this.gizmo.addEventListener("objectChange", () => this.applyGizmo());
    }

    private buildDom(): void {
        const root = document.createElement("div");
        root.className = "cin-root";
        root.style.display = "none";
        this.root = root;

        this.surface = document.createElement("div");
        this.surface.className = "cin-surface";
        root.appendChild(this.surface);

        this.frameMask = document.createElement("div");
        this.frameMask.className = "cin-frame";
        this.frameMask.style.display = "none";
        root.appendChild(this.frameMask);

        this.labelLayer = document.createElement("div");
        this.labelLayer.className = "cin-labels";
        root.appendChild(this.labelLayer);

        this.pipFrame = document.createElement("div");
        this.pipFrame.className = "cin-pip";
        this.pipFrame.title = "The cinematic camera at the playhead (Tab — full screen)";
        root.appendChild(this.pipFrame);

        this.inspector = new Inspector(this);
        root.appendChild(this.inspector.element);
        root.appendChild(this.buildPicker());

        const bottom = document.createElement("div");
        bottom.className = "cin-bottom";
        const toolbar = document.createElement("div");
        toolbar.className = "cin-toolbar";

        this.playButton = button("▶", "Play / pause (Space)", () => this.togglePlay());
        this.status = document.createElement("span");
        this.status.className = "cin-status";
        const speed = document.createElement("select");
        speed.title = "Playback speed";
        for (const value of SPEEDS) {
            const option = document.createElement("option");
            option.value = String(value);
            option.textContent = `×${value}`;
            speed.appendChild(option);
        }
        speed.value = "1";
        speed.addEventListener("change", () => { this.speed = Number(speed.value); });
        this.loopButton = button("⟲ Loop", "Loop the stretch into the selected key, or the whole cinematic (L)", () => this.toggleLoop());
        this.viewButton = button("", "View: director / cinematic camera (Tab)", () => this.setView(this.view === "director" ? "camera" : "director"));
        this.pilotButton = button("Pilot", "Fly the selected key's camera from its own view (P)", () => this.togglePilot(this.pilotTarget()));
        const addKey = button("+ Key", "A new key at the playhead (K)", () => this.addKeyAt(this.time));
        const pip = this.toggleButton("Camera inset", () => this.showPip, (value) => { this.showPip = value; });
        this.orientationSelect = document.createElement("select");
        this.orientationSelect.title = "Screen shape for the camera view and the inset";
        for (const value of Object.keys(ORIENTATION_LABELS) as Orientation[]) {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = ORIENTATION_LABELS[value];
            this.orientationSelect.appendChild(option);
        }
        this.orientationSelect.value = this.orientation;
        this.orientationSelect.addEventListener("change", () => {
            this.orientation = this.orientationSelect.value as Orientation;
        });
        const undo = button("↶", "Undo (Ctrl+Z)", () => this.undo());
        const redo = button("↷", "Redo (Ctrl+Shift+Z)", () => this.redo());
        this.saveButton = button("Save", "Save to the cinematic's file (Ctrl+S)", () => void this.save());
        this.loadButton = button("Load", "Load the saved file from disk", () => void this.loadFrom(this.file.file, "Loaded the saved file"));
        this.baseButton = button("Base", "Load the starting version", () => {
            if (this.file.base) void this.loadFrom(this.file.base, "Loaded the base version");
        });
        const close = button("✕", "Close the editor (C)", () => this.disable());
        this.message = document.createElement("span");
        this.message.className = "cin-message";
        const spacer = () => {
            const node = document.createElement("span");
            node.className = "cin-spacer";
            return node;
        };
        toolbar.append(
            this.playButton, this.status, speed, this.loopButton, spacer(),
            this.viewButton, this.pilotButton, addKey, spacer(),
            pip, this.orientationSelect, spacer(), undo, redo, this.message, spacer(),
            this.saveButton,
        );
        if (this.setup.saveDisabled) {
            const note = document.createElement("span");
            note.className = "cin-save-note";
            note.textContent = this.setup.saveDisabled;
            toolbar.appendChild(note);
            this.loadButton.disabled = true;
            this.baseButton.disabled = true;
        }
        toolbar.append(this.loadButton, this.baseButton, close);
        bottom.appendChild(toolbar);
        this.timeBar = new TimeBar(this);
        bottom.appendChild(this.timeBar.element);
        root.appendChild(bottom);
        document.body.appendChild(root);
    }

    private buildPicker(): HTMLDivElement {
        const box = document.createElement("div");
        box.className = "cin-picker";
        const label = document.createElement("span");
        label.textContent = this.setup.title;
        this.picker = document.createElement("select");
        this.picker.title = "Which cinematic to edit. Unsaved changes to the others are kept while the page is open.";
        for (const file of this.setup.cinematics) {
            const option = document.createElement("option");
            option.value = file.id;
            option.textContent = file.label;
            this.picker.appendChild(option);
        }
        this.picker.addEventListener("change", () => void this.switchCinematic(this.picker.value));
        box.append(label, this.picker);
        return box;
    }

    private async switchCinematic(id: string): Promise<void> {
        const file = this.setup.cinematics.find((candidate) => candidate.id === id);
        if (!file || file === this.file) {
            return;
        }
        if (this.pilotIndex >= 0) {
            this.exitPilot();
        }
        this.playing = false;
        this.file = file;
        this.player.load(file.data);
        this.syncFileButtons();
        await this.readSaved(file);
        this.time = 0;
        this.select(null);
        this.changed();
        this.flash(`Cinematic: ${file.label}`);
    }

    private syncFileButtons(): void {
        if (this.setup.saveDisabled) return;
        this.baseButton.disabled = !this.file.base;
        this.baseButton.title = this.file.base ? `Load the starting version (${this.file.base.split("/").pop()})` : "This cinematic has no base version";
    }

    // Dirty marks in the picker, rewritten only when one changes.
    private syncPicker(): void {
        for (const option of Array.from(this.picker.options)) {
            const file = this.setup.cinematics.find((candidate) => candidate.id === option.value);
            if (!file) continue;
            const text = this.isFileDirty(file) ? `${file.label} ●` : file.label;
            if (option.textContent !== text) option.textContent = text;
        }
    }

    private toggleButton(text: string, get: () => boolean, set: (value: boolean) => void): HTMLButtonElement {
        const node = button(text, text, () => {
            set(!get());
            node.classList.toggle("cin-on", get());
        });
        node.classList.toggle("cin-on", get());
        return node;
    }

    // --- per frame -------------------------------------------------------------

    private frame(dt: number): void {
        if (!this.enabled) {
            return;
        }
        this.syncSurface();
        const player = this.player;
        const duration = this.timeline.duration;
        if (this.playing && this.pilotIndex < 0) {
            this.time += dt * this.speed;
            const [start, end] = this.loopRange();
            if (this.time >= end) {
                if (this.loop) {
                    this.time = start;
                } else {
                    this.time = end;
                    this.playing = false;
                }
            }
        }
        this.time = MathUtils.clamp(this.time, 0, duration);

        const camera = this.camera;
        if (this.pilotIndex >= 0) {
            this.fly.update(dt);
            this.writePilot();
            player.evaluate(this.time, null);
            this.setFov(this.framedFov(this.config.keys[this.pilotIndex]?.fov ?? EDIT_FOV));
        } else if (this.view === "camera") {
            player.evaluate(this.time, null);
            this.eye.position.copy(player.cameraPose.position);
            this.eye.quaternion.copy(player.cameraPose.quaternion);
            this.eye.updateMatrixWorld(true);
            this.setFov(this.framedFov(player.cameraPose.fov));
        } else {
            this.fly.update(dt);
            this.setFov(EDIT_FOV);
            player.evaluate(this.time, null);
        }
        this.applyEye();
        this.syncFrame(this.view === "camera" || this.pilotIndex >= 0);

        if (this.helpersDirty) {
            this.helpersDirty = false;
            this.helpers.rebuild(player, {
                key: this.selection?.kind === "key" ? this.selection.index : -1,
                event: this.selection?.kind === "event" ? this.selection.id : "",
                point: this.selection?.kind === "point" ? this.selection.index : -1,
                object: this.selection?.kind === "object" ? this.selection.id : "",
            });
            this.placeProxy();
        } else if (this.selection?.kind === "object") {
            // A held or keyed object moves with the playhead; its gizmo follows.
            const object = this.selectedObject();
            if (object && (object.attachTo || object.keys.length > 0)) this.placeProxy();
        }
        this.helpers.update(player, this.time, camera, this.canvas);

        this.timeBar.draw();
        this.inspectorElapsed += dt;
        if (this.inspectorDirty || (this.playing && this.inspectorElapsed > 0.15)) {
            this.inspectorDirty = false;
            this.inspectorElapsed = 0;
            this.inspector.refresh();
        }
        this.pipFrame.style.display = this.showPip && this.view === "director" && this.pilotIndex < 0 ? "" : "none";
        const playText = this.playing ? "❚❚" : "▶";
        if (this.playButton.textContent !== playText) this.playButton.textContent = playText;
        const rate = this.timeline.rateAt(this.time);
        const status = `${this.time.toFixed(2)} / ${duration.toFixed(2)} s · projectile ${this.timeline.distanceAt(this.time).toFixed(1)} m · ${rate <= 0 ? "freeze" : `×${+rate.toFixed(4)}`}`;
        if (status !== this.statusText) {
            this.statusText = status;
            this.status.textContent = status;
        }
        if (this.dirtyCheckPending) {
            this.dirtyCheckPending = false;
            const dirty = this.isFileDirty(this.file);
            this.saveButton.classList.toggle("cin-dirty", dirty);
            this.saveButton.textContent = dirty ? "Save ●" : "Save";
            this.syncPicker();
        }
        if (this.messageTimer > 0) {
            this.messageTimer -= dt;
            if (this.messageTimer <= 0) this.message.textContent = "";
        }
    }

    private applyEye(): void {
        const camera = this.camera;
        const parent = camera.parent;
        if (parent) {
            parent.updateWorldMatrix(true, false);
            eyeMatrix.compose(this.eye.position, this.eye.quaternion, UNIT_SCALE);
            parentInverse.copy(parent.matrixWorld).invert();
            eyeMatrix.premultiply(parentInverse).decompose(camera.position, camera.quaternion, ignoredScale);
        } else {
            camera.position.copy(this.eye.position);
            camera.quaternion.copy(this.eye.quaternion);
        }
        camera.updateMatrixWorld(true);
    }

    private syncSurface(): void {
        const rect = this.canvas.getBoundingClientRect();
        const style = this.surface.style;
        style.left = `${rect.left}px`;
        style.top = `${rect.top}px`;
        style.width = `${rect.width}px`;
        style.height = `${rect.height}px`;

        const frameRect = this.frameRect;
        frameRect.canvasWidth = rect.width;
        frameRect.canvasHeight = rect.height;
        if (rect.width <= 0 || rect.height <= 0) {
            frameRect.width = frameRect.height = 0;
            return;
        }
        const canvasAspect = rect.width / rect.height;
        const aspect = this.orientation === "window" ? canvasAspect : ORIENTATION_ASPECT[this.orientation];
        frameRect.width = aspect < canvasAspect ? rect.height * aspect : rect.width;
        frameRect.height = aspect < canvasAspect ? rect.height : rect.width / aspect;
        frameRect.left = rect.left + (rect.width - frameRect.width) / 2;
        frameRect.top = rect.top + (rect.height - frameRect.height) / 2;
    }

    // With the cinematic camera on the whole canvas, a forced orientation is
    // shown as a centred phone-shaped frame. Three keeps the vertical FOV, so
    // the render FOV is widened until the frame's height spans the key's FOV.
    private framedFov(fov: number): number {
        const frameRect = this.frameRect;
        if (this.orientation === "window" || frameRect.height <= 0 || frameRect.height >= frameRect.canvasHeight) {
            return fov;
        }
        const half = Math.tan(MathUtils.degToRad(fov) / 2) * (frameRect.canvasHeight / frameRect.height);
        return MathUtils.radToDeg(2 * Math.atan(half));
    }

    private syncFrame(cameraShown: boolean): void {
        const frameRect = this.frameRect;
        const framed = this.orientation !== "window" && frameRect.height > 0 && cameraShown;
        const key = framed ? `${frameRect.left}|${frameRect.top}|${frameRect.width}|${frameRect.height}` : "";
        if (key !== this.frameStyleKey) {
            this.frameStyleKey = key;
            const mask = this.frameMask.style;
            const overlayElement = this.player.overlayElement;
            const overlay = overlayElement.style;
            if (framed) {
                mask.display = "";
                mask.left = `${frameRect.left}px`;
                mask.top = `${frameRect.top}px`;
                mask.width = `${frameRect.width}px`;
                mask.height = `${frameRect.height}px`;
                const parent = overlayElement.parentElement?.getBoundingClientRect();
                overlay.left = `${frameRect.left - (parent?.left ?? 0)}px`;
                overlay.top = `${frameRect.top - (parent?.top ?? 0)}px`;
                overlay.width = `${frameRect.width}px`;
                overlay.height = `${frameRect.height}px`;
                overlay.right = overlay.bottom = "auto";
            } else {
                mask.display = "none";
                overlay.left = overlay.top = overlay.width = overlay.height = overlay.right = overlay.bottom = "";
            }
        }

        const aspect = this.orientation === "window"
            ? frameRect.canvasWidth / Math.max(1, frameRect.canvasHeight)
            : ORIENTATION_ASPECT[this.orientation];
        const pipWidth = Math.round(aspect >= 1 ? PIP_LONG_SIDE : PIP_LONG_SIDE * aspect);
        const pipHeight = Math.round(aspect >= 1 ? PIP_LONG_SIDE / aspect : PIP_LONG_SIDE);
        const pipKey = `${pipWidth}|${pipHeight}`;
        if (pipKey !== this.pipStyleKey) {
            this.pipStyleKey = pipKey;
            this.pipFrame.style.width = `${pipWidth}px`;
            this.pipFrame.style.height = `${pipHeight}px`;
        }
    }

    private clearFrame(): void {
        this.frameStyleKey = "";
        this.frameMask.style.display = "none";
        const overlay = this.player.overlayElement.style;
        overlay.left = overlay.top = overlay.width = overlay.height = overlay.right = overlay.bottom = "";
    }

    private afterRender(): void {
        const render = this.renderOriginal;
        if (!render || !this.showPip || this.view !== "director" || this.pilotIndex >= 0) {
            return;
        }
        const renderer = this.setup.renderer;
        const canvasRect = this.canvas.getBoundingClientRect();
        const frameRect = this.pipFrame.getBoundingClientRect();
        if (canvasRect.width <= 0 || frameRect.width <= 0) {
            return;
        }
        renderer.getSize(rendererSize);
        const sx = rendererSize.x / canvasRect.width;
        const sy = rendererSize.y / canvasRect.height;
        const x = (frameRect.left - canvasRect.left) * sx;
        const y = (canvasRect.bottom - frameRect.bottom) * sy;
        const width = frameRect.width * sx;
        const height = frameRect.height * sy;

        const camera = this.camera;
        const preview = this.previewCamera;
        const cameraPose = this.player.cameraPose;
        preview.position.copy(cameraPose.position);
        preview.quaternion.copy(cameraPose.quaternion);
        preview.fov = cameraPose.fov;
        preview.near = camera.near;
        preview.far = camera.far;
        preview.layers.mask = camera.layers.mask;
        preview.aspect = width / height;
        preview.updateProjectionMatrix();
        preview.updateMatrixWorld(true);

        const helpersVisible = this.helpers.group.visible;
        this.helpers.group.visible = false;
        this.pipRendering = true;
        renderer.setScissorTest(true);
        renderer.setScissor(x, y, width, height);
        renderer.setViewport(x, y, width, height);
        render(this.setup.scene, preview);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, rendererSize.x, rendererSize.y);
        this.pipRendering = false;
        this.helpers.group.visible = helpersVisible;
    }

    private setFov(fov: number): void {
        const camera = this.camera;
        if (camera.fov !== fov) {
            camera.fov = fov;
            camera.updateProjectionMatrix();
        }
    }

    private loopRange(): [number, number] {
        const duration = this.timeline.duration;
        if (!this.loop || this.selection?.kind !== "key" || this.selection.index === 0) {
            return [0, duration];
        }
        const times = this.timeline.times;
        return [times[this.selection.index - 1] ?? 0, times[this.selection.index] ?? duration];
    }

    // --- views -----------------------------------------------------------------

    private setView(view: View): void {
        if (this.pilotIndex >= 0) {
            this.exitPilot();
        }
        if (view === "camera" && this.view !== "camera") {
            this.saveDirectorPose();
        } else if (view === "director" && this.view === "camera") {
            this.restoreDirectorPose();
        }
        this.view = view;
        this.fly.enabled = view === "director";
        this.player.setOverlayEnabled(view === "camera");
        this.helpers.setVisible(view === "director");
        this.gizmo.enabled = view === "director";
        this.viewButton.textContent = view === "director" ? "🎥 Director" : "🎬 Camera";
        this.viewButton.classList.toggle("cin-on", view === "camera");
        this.pilotButton.classList.toggle("cin-on", false);
    }

    private saveDirectorPose(): void {
        this.directorPose.position.copy(this.eye.position);
        this.directorPose.quaternion.copy(this.eye.quaternion);
        this.directorPose.saved = true;
    }

    private restoreDirectorPose(): void {
        if (!this.directorPose.saved) {
            return;
        }
        this.eye.position.copy(this.directorPose.position);
        this.eye.quaternion.copy(this.directorPose.quaternion);
        this.eye.updateMatrixWorld(true);
        this.fly.syncFromTarget();
    }

    private frameWholeShot(): void {
        const viewFrom = this.setup.viewFrom?.();
        if (viewFrom) {
            this.fly.lookAt(viewFrom.position, viewFrom.target);
            return;
        }
        const path = this.player.path;
        const middle = path.pointAt(path.length * 0.5, new Vector3());
        this.timeline.frameAtDistance(path.length * 0.5, frame);
        const position = middle.clone()
            .addScaledVector(frame.right, path.length * 0.35)
            .addScaledVector(frame.up, path.length * 0.18);
        this.fly.lookAt(position, middle);
    }

    private focusSelection(): void {
        const target = this.selectionWorld(scratchB) ?? this.player.projectileAt(this.time, scratchB);
        lookDirection.set(0, 0, -1).applyQuaternion(this.eye.quaternion);
        const kind = this.selection?.kind;
        let distance = kind === "point" || kind === "event" ? 12 : 4;
        const object = this.selectedObject();
        const root = object ? this.player.cast.get(object.id)?.view.root : null;
        if (root) {
            bounds.setFromObject(root);
            distance = bounds.isEmpty() ? 4 : MathUtils.clamp(bounds.getBoundingSphere(boundsSphere).radius * 3, 0.6, 40);
        }
        this.fly.lookAt(scratch.copy(target).addScaledVector(lookDirection, -distance), target);
    }

    // --- pilot -------------------------------------------------------------------

    private pilotTarget(): number {
        if (this.selection?.kind === "key") {
            return this.selection.index;
        }
        return this.timeline.locate(this.time).index;
    }

    togglePilot(index: number): void {
        if (this.pilotIndex >= 0) {
            const same = this.pilotIndex === index;
            this.exitPilot();
            if (same) return;
        }
        const key = this.config.keys[index];
        if (!key) {
            return;
        }
        if (this.view === "director") {
            this.saveDirectorPose();
        }
        this.playing = false;
        this.select({ kind: "key", index });
        this.time = this.timeline.times[index];
        const locate = (id: string, out: Vector3) => this.player.cast.focusPosition(id, out);
        this.timeline.evaluate(this.time, locate, pose);
        const lookPoint = this.timeline.lookPointAt(this.time, locate, scratch);
        this.pilotLookDistance = Math.max(0.2, lookPoint.distanceTo(pose.position));
        this.eye.position.copy(pose.position);
        this.eye.quaternion.copy(pose.quaternion);
        this.eye.updateMatrixWorld(true);
        this.fly.syncFromTarget();
        this.pilotLast.position.copy(this.eye.position);
        this.pilotLast.quaternion.copy(this.eye.quaternion);

        this.beginEdit();
        this.pilotIndex = index;
        this.fly.enabled = true;
        this.helpers.setVisible(false);
        this.gizmo.detach();
        this.player.setOverlayEnabled(true);
        this.pilotButton.classList.add("cin-on");
        this.root.classList.add("cin-piloting");
        this.flash(`Pilot: ${key.id} — right-drag + WASD moves the key's camera, Esc / P to leave`);
        this.inspector.render();
    }

    private exitPilot(): void {
        this.pilotIndex = -1;
        this.commitEdit();
        this.root.classList.remove("cin-piloting");
        this.pilotButton.classList.remove("cin-on");
        if (this.view === "director") {
            this.restoreDirectorPose();
        }
        this.setView(this.view);
        this.helpersDirty = true;
        this.inspector.render();
    }

    // Writes the free camera into the piloted key whenever it moved: the
    // camera in the projectile's frame at the key, and the look point at the
    // same distance along the view as before.
    private writePilot(): void {
        const eye = this.eye;
        const key = this.config.keys[this.pilotIndex];
        if (!key) {
            this.exitPilot();
            return;
        }
        if (eye.position.distanceToSquared(this.pilotLast.position) < 1e-10
            && Math.abs(eye.quaternion.dot(this.pilotLast.quaternion)) > 1 - 1e-10) {
            return;
        }
        this.pilotLast.position.copy(eye.position);
        this.pilotLast.quaternion.copy(eye.quaternion);
        this.timeline.frameAtDistance(this.timeline.distances[this.pilotIndex], frame);
        key.camera = tuple(worldToFrame(frame, eye.position, scratch));
        lookDirection.set(0, 0, -1).applyQuaternion(eye.quaternion);
        const lookWorld = scratchB.copy(eye.position).addScaledVector(lookDirection, this.pilotLookDistance);
        this.writeLook(key, lookWorld);
        this.changed();
    }

    private writeLook(key: ShotKey, world: Vector3): void {
        if (key.lookTarget && this.player.cast.focusPosition(key.lookTarget, scratch)) {
            key.look = tuple(lookOffset.copy(world).sub(scratch));
        } else {
            const index = this.config.keys.indexOf(key);
            this.timeline.frameAtDistance(this.timeline.distances[index] ?? 0, frame);
            key.look = tuple(worldToFrame(frame, world, scratch));
        }
    }

    // --- gizmo -------------------------------------------------------------------

    private selectionWorld(out: Vector3): Vector3 | null {
        const selection = this.selection;
        if (selection?.kind === "key") {
            const index = selection.index;
            if (!this.config.keys[index]) return null;
            if (this.gizmoPart === "look") {
                const locate = (id: string, target: Vector3) => this.player.cast.focusPosition(id, target);
                return this.timeline.lookPointAt(this.timeline.times[index], locate, out);
            }
            return out.copy(this.timeline.cameraPoints[index]);
        }
        if (selection?.kind === "point") {
            const point = this.config.projectile.points[selection.index];
            return point ? out.set(point[0], point[1], point[2]) : null;
        }
        if (selection?.kind === "event") {
            const event = this.config.events.find((candidate) => candidate.id === selection.id);
            if (!event) return null;
            const path = this.player.path;
            const along = event.trigger === EventTrigger.Distance
                ? Math.min(event.at, path.length)
                : this.timeline.distanceAt(this.player.eventTime(event));
            return path.pointAt(along, out);
        }
        if (selection?.kind === "object") {
            const object = this.selectedObject();
            if (!object) return null;
            if (object.attachTo) {
                const root = this.player.cast.get(object.id)?.view.root;
                return root ? root.getWorldPosition(out) : null;
            }
            if (object.keys.length > 0) {
                sampleObjectKeys(object, this.time, out);
                return out;
            }
            return out.set(...object.position);
        }
        return null;
    }

    private selectedObject(): CinematicObject | null {
        const selection = this.selection;
        if (selection?.kind !== "object") return null;
        return this.config.objects.find((candidate) => candidate.id === selection.id) ?? null;
    }

    private isScalable(object: CinematicObject): boolean {
        return this.player.cast.get(object.id)?.view.scalable !== false;
    }

    // World transform of the node a held object hangs from, without the node's
    // scale (the cast drops it too).
    private nodeWorld(parentId: string, name: string): boolean {
        const parent = this.player.cast.get(parentId);
        const node = parent ? (parent.view.node?.(name) ?? parent.view.root.getObjectByName(name) ?? null) : null;
        if (!node) return false;
        node.updateWorldMatrix(true, false);
        node.matrixWorld.decompose(nodePosition, nodeQuaternion, nodeScale);
        return true;
    }

    objectGizmoFor(object: CinematicObject): ObjectGizmo {
        return this.objectGizmo === "scale" && !this.isScalable(object) ? "move" : this.objectGizmo;
    }

    setObjectGizmo(mode: ObjectGizmo): void {
        this.objectGizmo = mode;
        this.helpersDirty = true;
        this.inspector.render();
    }

    private placeProxy(): void {
        if (this.gizmoDragging) {
            return;
        }
        const kind = this.selection?.kind;
        const movable = kind === "key" || kind === "point" || kind === "object";
        if (!movable || this.view !== "director" || this.pilotIndex >= 0 || !this.selectionWorld(this.proxy.position)) {
            this.gizmo.detach();
            return;
        }
        const object = this.selectedObject();
        const mode = object ? this.objectGizmoFor(object) : "move";
        this.gizmo.setMode(mode === "move" ? "translate" : mode);
        this.gizmo.setSpace(mode === "move" ? "world" : "local");
        this.proxy.scale.setScalar(mode === "scale" && object ? object.scale : 1);
        if (object?.attachTo) {
            const root = this.player.cast.get(object.id)?.view.root;
            if (root) root.getWorldQuaternion(this.proxy.quaternion);
        } else if (object) {
            const yaw = object.keys.length > 0 ? sampleObjectKeys(object, this.time, scratch) : object.rotationY;
            objectEuler.set(
                MathUtils.degToRad(object.tilt?.[0] ?? 0),
                MathUtils.degToRad(yaw),
                MathUtils.degToRad(object.tilt?.[1] ?? 0),
            );
            this.proxy.quaternion.setFromEuler(objectEuler);
        } else {
            this.proxy.quaternion.identity();
        }
        this.proxy.updateMatrixWorld(true);
        if (this.gizmo.object !== this.proxy) {
            this.gizmo.attach(this.proxy);
        }
    }

    // With transform keys, the gizmo edits the key at the playhead, adding one
    // (at the object's current keyed placement) when there is none.
    private keyAtPlayhead(object: CinematicObject): TransformKey {
        const t = round(this.time, 3);
        let key = object.keys.find((candidate) => Math.abs(candidate.t - t) < 1e-3);
        if (!key) {
            const yaw = sampleObjectKeys(object, this.time, scratch);
            key = { id: uniqueId("t", object.keys), t, position: tuple(scratch), rotationY: round(yaw, 2), ease: Ease.InOut };
            object.keys.push(key);
            object.keys.sort((a, b) => a.t - b.t);
            this.inspector.render();
        }
        return key;
    }

    private applyGizmo(): void {
        const selection = this.selection;
        const position = this.proxy.position;
        if (selection?.kind === "point") {
            this.config.projectile.points[selection.index] = tuple(position);
        } else if (selection?.kind === "object") {
            const object = this.selectedObject();
            if (!object) return;
            const mode = this.objectGizmoFor(object);
            if (mode === "scale") {
                // Uniform: whichever handle is dragged sets all three.
                const axis = this.gizmo.axis ?? "X";
                const scale = this.proxy.scale;
                const next = axis.includes("X") ? scale.x : axis.includes("Y") ? scale.y : scale.z;
                object.scale = round(Math.max(0.01, next), 3);
            } else if (object.attachTo) {
                if (!this.nodeWorld(object.attachTo, object.attachNode)) return;
                nodeQuaternion.invert();
                if (mode === "rotate") {
                    attachQuaternion.copy(nodeQuaternion).multiply(this.proxy.quaternion);
                    attachEuler.setFromQuaternion(attachQuaternion);
                    object.attachRotation = [degrees(attachEuler.x), degrees(attachEuler.y), degrees(attachEuler.z)];
                } else {
                    object.position = tuple(scratch.copy(position).sub(nodePosition).applyQuaternion(nodeQuaternion), 4);
                }
            } else if (mode === "rotate") {
                // YXZ keeps the yaw a full ±180° and puts the fold on the tilt.
                objectEuler.setFromQuaternion(this.proxy.quaternion, "YXZ");
                const yaw = degrees(objectEuler.y);
                if (object.keys.length > 0) this.keyAtPlayhead(object).rotationY = yaw;
                else object.rotationY = yaw;
                const tiltX = degrees(objectEuler.x);
                const tiltZ = degrees(objectEuler.z);
                if (tiltX === 0 && tiltZ === 0) delete object.tilt;
                else object.tilt = [tiltX, tiltZ];
            } else if (object.keys.length > 0) {
                this.keyAtPlayhead(object).position = tuple(position);
            } else {
                object.position = tuple(position);
            }
        } else if (selection?.kind === "key") {
            const key = this.config.keys[selection.index];
            if (!key) return;
            if (this.gizmoPart === "look") {
                this.writeLook(key, position);
            } else {
                this.timeline.frameAtDistance(this.timeline.distances[selection.index], frame);
                key.camera = tuple(worldToFrame(frame, position, scratch));
            }
        }
        this.changed();
    }

    // --- canvas pointer ------------------------------------------------------------

    private pickAt(event: MouseEvent): Pick | null {
        return this.helpers.pick(event.clientX, event.clientY, this.camera, this.canvas);
    }

    private readonly onCanvasDown = (event: PointerEvent): void => {
        if (!this.enabled || this.view !== "director" || this.pilotIndex >= 0 || event.button !== 0) return;
        if (this.gizmo.object && this.gizmo.axis !== null) return;
        const pick = this.pickAt(event);
        if (!pick) {
            this.select(null);
            return;
        }
        switch (pick.kind) {
            case "keyCamera":
            case "keyLook":
                this.nextPart = pick.kind === "keyLook" ? "look" : "camera";
                this.select({ kind: "key", index: pick.index });
                break;
            case "keyProjectile":
                this.select({ kind: "key", index: pick.index });
                if (pick.index > 0) {
                    this.anchorWarned = false;
                    this.beginEdit();
                    this.alongDrag = { kind: "keyProjectile", index: pick.index };
                }
                break;
            case "event":
                this.select({ kind: "event", id: pick.id });
                this.beginEdit();
                this.alongDrag = { kind: "event", id: pick.id };
                break;
            case "point":
                this.select({ kind: "point", index: pick.index });
                break;
            case "object":
                this.select({ kind: "object", id: pick.id });
                break;
            case "cameraCurve":
                this.seek(pick.t);
                break;
            case "flightLine":
                this.seek(this.timeAtDistance(pick.distance));
                break;
        }
    };

    private readonly onCanvasDoubleClick = (event: MouseEvent): void => {
        if (!this.enabled || this.view !== "director" || this.pilotIndex >= 0) return;
        const pick = this.pickAt(event);
        if (pick?.kind === "cameraCurve") {
            this.addKeyAt(pick.t);
        } else if (pick?.kind === "flightLine") {
            this.addKeyAt(this.timeAtDistance(pick.distance));
        }
    };

    private readonly onPointerMove = (event: PointerEvent): void => {
        const drag = this.alongDrag;
        if (!drag) return;
        const distance = this.helpers.distanceUnderPointer(event.clientX, event.clientY, this.camera, this.canvas);
        if (distance === null) return;
        if (drag.kind === "event") {
            this.live(() => {
                const target = this.config.events.find((candidate) => candidate.id === drag.id);
                if (!target) return;
                target.at = target.trigger === EventTrigger.Distance ? round(distance, 2) : round(this.timeAtDistance(distance), 3);
            });
            return;
        }
        this.live(() => this.retimeKeyTo(drag.index, distance));
    };

    private readonly onPointerUp = (): void => {
        if (!this.alongDrag) return;
        this.alongDrag = null;
        this.commitEdit();
    };

    // The key lands where the projectile is at `distance`: snapped onto a
    // distance event nearby, otherwise by retiming the stretch into it.
    private retimeKeyTo(index: number, distance: number): void {
        const keys = this.config.keys;
        const key = keys[index];
        const previous = keys[index - 1];
        if (!key || !previous) return;
        const snap = this.config.events.find((event) => event.trigger === EventTrigger.Distance
            && Math.abs(Math.min(event.at, this.player.path.length) - distance) < SNAP_METRES);
        if (snap) {
            if (key.anchor !== snap.id) {
                delete key.anchorOffset;
            }
            key.anchor = snap.id;
            return;
        }
        key.anchor = "";
        delete key.anchorOffset;
        const average = ShotTimeline.averageRate(previous.slowmo, key.slowmo, key.slowmoCurve);
        if (average < 1e-6) {
            if (!this.anchorWarned) {
                this.anchorWarned = true;
                this.flash("Between two freezes the projectile stands still — change the slow motion to move the key", true);
            }
            return;
        }
        const need = (distance - this.timeline.distances[index - 1]) / this.player.path.metresPerSecond;
        key.duration = round(Math.max(MIN_SEGMENT, need / average), 4);
    }

    private timeAtDistance(distance: number): number {
        return this.timeline.timelineTime(this.player.path.timeAt(distance));
    }

    // --- keys -----------------------------------------------------------------------

    addKeyAt(time: number): void {
        const keys = this.config.keys;
        const timeline = this.timeline;
        const t = MathUtils.clamp(time, 0, timeline.duration);
        if (keys.length > 0 && t <= 1e-3) {
            this.select({ kind: "key", index: 0 });
            return;
        }
        const locate = (id: string, out: Vector3) => this.player.cast.focusPosition(id, out);
        let insertAt = keys.length;
        this.edit(() => {
            if (keys.length === 0 || t >= timeline.duration - 1e-3) {
                const last = keys[keys.length - 1];
                const key: ShotKey = last
                    ? { ...structuredClone(last), id: uniqueId("k", keys), anchor: "", duration: 1 }
                    : {
                        id: uniqueId("k", keys), duration: 0, anchor: "", slowmo: 0.05, slowmoCurve: [0.42, 0, 0.58, 1],
                        move: ShotMove.Follow, moveCurve: [0.42, 0, 0.58, 1], orbitAxis: OrbitAxis.Up,
                        orbitDirection: 1, orbitTurns: 0, camera: [0.3, 0.1, -1], look: [0, 0, 5], lookTarget: "", fov: 42, roll: 0,
                    };
                delete key.anchorOffset;
                keys.push(key);
                insertAt = keys.length - 1;
                return;
            }
            const { index, progress } = timeline.locate(t);
            const previous = keys[index];
            const next = keys[index + 1];
            const weight = sampleBezier(progress, next.moveCurve);
            const offset = t - timeline.times[index];

            timeline.evaluate(t, locate, pose);
            const lookWorld = timeline.lookPointAt(t, locate, new Vector3());
            timeline.frameAt(t, frame);

            const key: ShotKey = {
                ...structuredClone(next),
                id: uniqueId("k", keys),
                anchor: "",
                duration: round(offset, 4),
                slowmo: round(timeline.rateAt(t), 4),
                camera: tuple(worldToFrame(frame, pose.position, scratch)),
                fov: round(pose.fov, 2),
                roll: round(MathUtils.lerp(previous.roll, next.roll, weight), 2),
            };
            delete key.anchorOffset;
            delete key.hold;
            if (previous.lookTarget && previous.lookTarget === next.lookTarget && locate(next.lookTarget, scratch)) {
                key.lookTarget = next.lookTarget;
                key.look = tuple(lookWorld.sub(scratch));
            } else {
                key.lookTarget = "";
                key.look = tuple(worldToFrame(frame, lookWorld, scratch));
            }
            if (next.move === ShotMove.Orbit) {
                const axis = next.orbitAxis;
                const a0 = orbitAngleOf(previous.camera, axis);
                const a1 = orbitAngleOf(key.camera, axis);
                const a2 = orbitAngleOf(next.camera, axis);
                const sweep = orbitSweep(a0, a2, next.orbitDirection, next.orbitTurns);
                const first = sweep * weight;
                const second = sweep - first;
                key.orbitDirection = Math.sign(first) || next.orbitDirection;
                key.orbitTurns = turnsFor(first, a0, a1);
                next.orbitDirection = Math.sign(second) || next.orbitDirection;
                next.orbitTurns = turnsFor(second, a1, a2);
            }
            if (!next.anchor) {
                next.duration = round(Math.max(MIN_SEGMENT, next.duration - offset), 4);
            }
            keys.splice(index + 1, 0, key);
            insertAt = index + 1;
        });
        this.select({ kind: "key", index: insertAt });
        this.flash(`Key ${this.config.keys[insertAt]?.id} added`);
    }

    deleteKey(index: number): void {
        const keys = this.config.keys;
        if (keys.length <= 1 || !keys[index]) return;
        this.edit(() => {
            const [removed] = keys.splice(index, 1);
            const following = keys[index];
            if (index > 0 && following && !following.anchor) {
                following.duration = round(following.duration + removed.duration, 4);
            }
            const previous = keys[index - 1];
            for (const vfx of this.config.vfx) {
                if (vfx.key !== removed.id) continue;
                vfx.key = previous?.id ?? "";
                vfx.t = round(vfx.t + (previous ? removed.duration : 0), 4);
            }
            for (const shake of this.config.shakes) {
                if (shake.key !== removed.id) continue;
                shake.key = previous?.id ?? "";
                shake.t = round(shake.t + (previous ? removed.duration : 0), 4);
            }
        });
        this.select(keys.length > 0 ? { kind: "key", index: Math.min(index, keys.length - 1) } : null);
    }

    private deleteSelection(): void {
        const selection = this.selection;
        const config = this.config;
        if (selection?.kind === "key") {
            this.deleteKey(selection.index);
        } else if (selection?.kind === "point" && config.projectile.points.length > 2) {
            this.edit(() => { config.projectile.points.splice(selection.index, 1); });
            this.select(null);
        } else if (selection?.kind === "shake") {
            this.edit(() => { config.shakes = config.shakes.filter((shake) => shake.id !== selection.id); });
            this.select(null);
        } else if (selection?.kind === "vfx") {
            this.edit(() => { config.vfx = config.vfx.filter((vfx) => vfx.id !== selection.id); });
            this.select(null);
        } else if (selection?.kind === "event") {
            this.deleteEvent(selection.id);
        } else if (selection?.kind === "object") {
            this.deleteObject(selection.id);
        }
    }

    private stepKey(direction: number): void {
        const count = this.config.keys.length;
        if (count === 0) return;
        let index: number;
        if (this.selection?.kind === "key") {
            index = MathUtils.clamp(this.selection.index + direction, 0, count - 1);
        } else {
            const { index: current, progress } = this.timeline.locate(this.time);
            index = MathUtils.clamp(direction > 0 ? current + 1 : progress > 0 ? current : current - 1, 0, count - 1);
        }
        this.select({ kind: "key", index });
        this.seek(this.timeline.times[index]);
    }

    // --- objects and events -------------------------------------------------------------

    addObject(kind: string): void {
        const spec = this.player.host.objectKinds.find((candidate) => candidate.kind === kind);
        if (!spec) return;
        const config = this.config;
        const params: Record<string, number | string> = {};
        for (const param of spec.params ?? []) params[param.key] = param.default;
        const point = this.player.projectileAt(this.time, scratch);
        const object: CinematicObject = {
            id: uniqueId(kind, config.objects),
            name: spec.label,
            kind,
            model: spec.models?.[0] ?? "",
            position: tuple(point),
            rotationY: 0,
            scale: 1,
            visibleInGameplay: false,
            visibleFrom: 0,
            visibleTo: -1,
            keys: [],
            driveSpeed: 0,
            driveFrom: 0,
            attachTo: "",
            attachNode: "",
        };
        if (Object.keys(params).length > 0) object.params = params;
        this.edit(() => { config.objects.push(object); });
        this.select({ kind: "object", id: object.id });
        this.flash(`${spec.label} added where the projectile is at the playhead`);
    }

    // Whatever used the object lets go of it in place: held objects stay where
    // they are, looks and bursts keep their world point.
    deleteObject(id: string): void {
        const config = this.config;
        if (!config.objects.some((object) => object.id === id)) return;
        this.edit(() => {
            for (const other of config.objects) {
                if (other.attachTo === id) this.attachInPlace(other, "", "");
            }
            const locate = (target: string, out: Vector3) => this.player.cast.focusPosition(target, out);
            config.keys.forEach((key, index) => {
                if (key.lookTarget !== id) return;
                const world = this.timeline.lookPoint(key, this.timeline.frameAt(this.timeline.times[index] ?? 0, frame), locate, scratchB);
                key.lookTarget = "";
                this.writeLook(key, world);
            });
            for (const vfx of config.vfx) {
                if (vfx.anchor !== id) continue;
                vfx.position = this.player.cast.focusPosition(id, scratch) ? tuple(scratch) : vfx.position;
                vfx.anchor = "";
            }
            for (const event of config.events) {
                if (event.target === id) event.target = "";
                if (event.secondary === id) event.secondary = "";
            }
            config.objects = config.objects.filter((object) => object.id !== id);
        });
        this.select(null);
    }

    attachObject(object: CinematicObject, parentId: string, node: string): void {
        this.edit(() => {
            if (!this.attachInPlace(object, parentId, node) && parentId) {
                this.flash(`“${node || "(no node)"}” not found on ${parentId}: the object is hidden until it is`, true);
            }
        });
    }

    // From the object's current world transform, so attaching or detaching
    // never moves it on screen. False when the holder's node is missing (the
    // link is still written, the placement kept).
    private attachInPlace(object: CinematicObject, parentId: string, node: string): boolean {
        const root = this.player.cast.get(object.id)?.view.root;
        if (root) {
            root.updateWorldMatrix(true, false);
            root.matrixWorld.decompose(heldPosition, heldQuaternion, ignoredScale);
        }
        if (parentId) {
            object.attachTo = parentId;
            object.attachNode = node;
            if (!root || !this.nodeWorld(parentId, node)) return false;
            nodeQuaternion.invert();
            heldPosition.sub(nodePosition).applyQuaternion(nodeQuaternion);
            attachEuler.setFromQuaternion(nodeQuaternion.multiply(heldQuaternion), "XYZ");
            object.position = tuple(heldPosition, 4);
            object.attachRotation = [degrees(attachEuler.x), degrees(attachEuler.y), degrees(attachEuler.z)];
            delete object.tilt;
            return true;
        }
        object.attachTo = "";
        object.attachNode = "";
        delete object.attachRotation;
        if (root) {
            objectEuler.setFromQuaternion(heldQuaternion, "YXZ");
            object.position = tuple(heldPosition, 4);
            object.rotationY = degrees(objectEuler.y);
            const tiltX = degrees(objectEuler.x);
            const tiltZ = degrees(objectEuler.z);
            if (tiltX === 0 && tiltZ === 0) delete object.tilt;
            else object.tilt = [tiltX, tiltZ];
        }
        return true;
    }

    addEvent(type: string): void {
        const spec = this.player.host.eventTypes.find((candidate) => candidate.type === type);
        if (!spec) return;
        const config = this.config;
        const params: Record<string, number> = {};
        for (const param of spec.params ?? []) {
            if (typeof param.default === "number") params[param.key] = param.default;
        }
        const fits = (slot: true | readonly string[] | undefined) =>
            config.objects.find((object) => slot === true || (Array.isArray(slot) && slot.includes(object.kind)))?.id ?? "";
        const event: CinematicEvent = {
            id: uniqueId(type, config.events),
            type,
            enabled: true,
            trigger: EventTrigger.Distance,
            at: round(this.timeline.distanceAt(this.time), 2),
            target: fits(spec.target),
            secondary: "",
            params,
        };
        this.edit(() => { config.events.push(event); });
        this.select({ kind: "event", id: event.id });
    }

    deleteEvent(id: string): void {
        const config = this.config;
        if (!config.events.some((event) => event.id === id)) return;
        this.edit(() => {
            // Anchored keys keep the duration the anchor last solved for them.
            for (const key of config.keys) {
                if (key.anchor !== id) continue;
                key.anchor = "";
                delete key.anchorOffset;
            }
            config.events = config.events.filter((event) => event.id !== id);
        });
        this.select(null);
    }

    // --- EditorHost -------------------------------------------------------------------

    private isFileDirty(file: CinematicFile): boolean {
        const saved = this.savedJson.get(file.id);
        return saved !== undefined && JSON.stringify(file.data) !== saved;
    }

    select(selection: Selection): void {
        const config = this.config;
        if (selection?.kind === "key" && !config.keys[selection.index]) selection = null;
        if (selection?.kind === "point" && !config.projectile.points[selection.index]) selection = null;
        if (selection?.kind === "object" && !config.objects.some((object) => object.id === selection.id)) selection = null;
        if (selection?.kind === "event" && !config.events.some((event) => event.id === selection.id)) selection = null;
        if (selection?.kind === "shake" && !config.shakes.some((shake) => shake.id === selection.id)) selection = null;
        if (selection?.kind === "vfx" && !config.vfx.some((vfx) => vfx.id === selection.id)) selection = null;
        this.gizmoPart = this.nextPart;
        this.nextPart = "camera";
        this.selection = selection;
        this.helpersDirty = true;
        this.inspectorDirty = true;
        this.inspector.render();
    }

    seek(t: number): void {
        this.time = MathUtils.clamp(t, 0, this.timeline.duration);
        this.inspectorDirty = true;
    }

    beginEdit(): void {
        this.history.begin(this.snapshot());
    }

    live(mutate: () => void): void {
        mutate();
        this.changed();
    }

    commitEdit(): void {
        this.history.commit(this.snapshot());
    }

    edit(mutate: () => void): void {
        this.beginEdit();
        this.live(mutate);
        this.commitEdit();
    }

    flash(text: string, error = false): void {
        if (!this.message) return;
        this.message.textContent = text;
        this.message.classList.toggle("cin-error", error);
        this.messageTimer = 4;
    }

    private changed(): void {
        this.dirtyCheckPending = true;
        this.player.load(this.config);
        this.helpersDirty = true;
        this.inspectorDirty = true;
    }

    private snapshot(): string {
        return JSON.stringify(this.config);
    }

    // In place: the game imported this very object, so it plays the edit too.
    private replaceConfig(json: string): void {
        const next = normalize(JSON.parse(json) as CinematicConfig);
        const data = this.file.data as unknown as Record<string, unknown>;
        for (const key of Object.keys(data)) delete data[key];
        Object.assign(data, next);
        this.changed();
        this.select(this.selection);
    }

    private undo(): void {
        const previous = this.history.undo(this.snapshot());
        if (previous !== null) this.replaceConfig(previous);
    }

    private redo(): void {
        const next = this.history.redo(this.snapshot());
        if (next !== null) this.replaceConfig(next);
    }

    // --- playback -------------------------------------------------------------------

    private togglePlay(): void {
        if (this.pilotIndex >= 0) this.exitPilot();
        const [start, end] = this.loopRange();
        if (!this.playing && (this.time >= end - 1e-4 || (this.loop && this.time < start))) {
            this.time = start;
        }
        this.playing = !this.playing;
    }

    private toggleLoop(): void {
        this.loop = !this.loop;
        this.loopButton.classList.toggle("cin-on", this.loop);
    }

    // --- files ----------------------------------------------------------------------

    private async readFile(file: string): Promise<string> {
        const response = await fetch(`${LOAD_ENDPOINT}?file=${encodeURIComponent(file)}&t=${Date.now()}`);
        if (!response.ok) throw new Error(await response.text());
        return response.text();
    }

    // Once per cinematic and page: later visits compare against what is
    // already known, so unsaved edits survive switching away and back.
    private async readSaved(file: CinematicFile): Promise<void> {
        if (this.savedJson.has(file.id)) {
            return;
        }
        const fallback = JSON.stringify(file.data);
        const json = this.setup.saveDisabled
            ? fallback
            : await this.readFile(file.file)
                .then((text) => JSON.stringify(normalize(JSON.parse(text) as CinematicConfig)))
                .catch(() => fallback);
        this.savedJson.set(file.id, json);
        this.dirtyCheckPending = true;
    }

    private async save(): Promise<void> {
        if (this.setup.saveDisabled) {
            this.flash(this.setup.saveDisabled, true);
            return;
        }
        const file = this.file;
        const json = `${JSON.stringify(file.data, null, 4)}\n`;
        try {
            const response = await fetch(SAVE_ENDPOINT, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ file: file.file, json }),
            });
            if (!response.ok) throw new Error(await response.text());
        } catch (error) {
            this.flash(`Not saved: ${String(error)}`, true);
            return;
        }
        this.savedJson.set(file.id, JSON.stringify(file.data));
        this.dirtyCheckPending = true;
        this.flash(`Saved ${file.file.split("/").pop()}`);
    }

    private async loadFrom(path: string, label: string): Promise<void> {
        try {
            const text = await this.readFile(path);
            const parsed = JSON.parse(text) as CinematicConfig;
            if (parsed.version !== 1 || !Array.isArray(parsed.keys)) {
                throw new Error("expected a version 1 cinematic");
            }
            this.beginEdit();
            this.replaceConfig(JSON.stringify(parsed));
            this.commitEdit();
            this.flash(label);
        } catch (error) {
            this.flash(`Not loaded: ${String(error)}`, true);
        }
    }

    // --- per-viewer UI state ---------------------------------------------------------------

    private get storageKey(): string {
        return `cinematic-editor:${this.setup.title}`;
    }

    private saveUiState(): void {
        const eye = this.eye;
        try {
            localStorage.setItem(this.storageKey, JSON.stringify({
                cinematic: this.file.id,
                time: this.time,
                view: this.view,
                showPip: this.showPip,
                orientation: this.orientation,
                selection: this.selection,
                eye: [...eye.position.toArray(), ...eye.quaternion.toArray()],
            }));
        } catch {
            // Storage blocked: the editor simply opens fresh next time.
        }
    }

    private loadUiState(): boolean {
        try {
            const state = JSON.parse(localStorage.getItem(this.storageKey) ?? "null");
            if (!state) return false;
            const file = this.setup.cinematics.find((candidate) => candidate.id === state.cinematic);
            if (file) this.file = file;
            this.time = Number(state.time) || 0;
            this.view = state.view === "camera" ? "camera" : "director";
            this.showPip = state.showPip !== false;
            this.orientation = state.orientation in ORIENTATION_LABELS ? state.orientation : "window";
            this.orientationSelect.value = this.orientation;
            this.selection = state.selection ?? null;
            if (Array.isArray(state.eye) && state.eye.length === 7) {
                this.eye.position.fromArray(state.eye.slice(0, 3));
                this.eye.quaternion.fromArray(state.eye.slice(3));
                this.eye.updateMatrixWorld(true);
                return true;
            }
        } catch {
            // Unreadable state: start fresh.
        }
        return false;
    }

    // --- keyboard -------------------------------------------------------------------------

    private readonly onKeyDown = (event: KeyboardEvent): void => {
        if (!this.enabled) return;
        const tag = (event.target as Element | null)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        const mod = event.metaKey || event.ctrlKey;
        const flying = this.fly.isDragging;
        let handled = true;
        if (mod && event.code === "KeyZ") {
            if (event.shiftKey) this.redo(); else this.undo();
        } else if (mod && event.code === "KeyY") {
            this.redo();
        } else if (mod && event.code === "KeyS") {
            void this.save();
        } else if (mod) {
            handled = false;
        } else if (event.code === "Space") {
            this.togglePlay();
        } else if (event.code === "Tab") {
            this.setView(this.view === "director" ? "camera" : "director");
        } else if (event.code === "Escape") {
            if (this.pilotIndex >= 0) this.exitPilot(); else this.select(null);
        } else if (flying) {
            handled = false;
        } else if (event.code === "KeyP") {
            this.togglePilot(this.pilotIndex >= 0 ? this.pilotIndex : this.pilotTarget());
        } else if (event.code === "KeyK") {
            this.addKeyAt(this.time);
        } else if (event.code === "KeyL") {
            this.toggleLoop();
        } else if (event.code === "KeyR" && this.selection?.kind === "object") {
            const object = this.selectedObject();
            if (object) {
                const modes: ObjectGizmo[] = this.isScalable(object) ? ["move", "rotate", "scale"] : ["move", "rotate"];
                this.setObjectGizmo(modes[(modes.indexOf(this.objectGizmoFor(object)) + 1) % modes.length]);
            }
        } else if (event.code === "KeyF") {
            if (this.view === "director" && this.pilotIndex < 0) this.focusSelection();
        } else if (event.code === "Delete" || event.code === "Backspace") {
            this.deleteSelection();
        } else if (event.code === "BracketLeft") {
            this.stepKey(-1);
        } else if (event.code === "BracketRight") {
            this.stepKey(1);
        } else if (event.code === "ArrowLeft" || event.code === "ArrowRight") {
            const step = (event.shiftKey ? 5 : 1) * FRAME_STEP * (event.code === "ArrowLeft" ? -1 : 1);
            this.playing = false;
            this.seek(this.time + step);
        } else if (event.code === "Home") {
            this.seek(0);
        } else if (event.code === "End") {
            this.seek(this.timeline.duration);
        } else {
            handled = false;
        }
        if (handled) {
            event.preventDefault();
            event.stopPropagation();
        }
    };
}

let instance: CinematicEditor | null = null;

/** The one editor of the page, created on the first call (boot.ts calls it on the first C). */
export function cinematicEditor(config: CinematicEditorConfig): { toggle(): void } {
    instance ??= new CinematicEditor(config);
    return instance;
}
