import {
    BufferAttribute,
    BufferGeometry,
    Color,
    Group,
    Line,
    LineBasicMaterial,
    LineSegments,
    MathUtils,
    Mesh,
    MeshBasicMaterial,
    Object3D,
    OctahedronGeometry,
    PerspectiveCamera,
    Quaternion,
    SphereGeometry,
    TorusGeometry,
    Vector2,
    Vector3,
} from "three";
import type { CinematicPlayer } from "../../src/kit/cinematic/CinematicPlayer";
import { createCameraPose, type ObjectLocator } from "../../src/kit/cinematic/ShotTimeline";
import { EventTrigger, ShotMove } from "../../src/kit/cinematic/types";

export type Pick =
    | { kind: "keyCamera"; index: number }
    | { kind: "keyLook"; index: number }
    | { kind: "keyProjectile"; index: number }
    | { kind: "event"; id: string }
    | { kind: "point"; index: number }
    | { kind: "object"; id: string }
    | { kind: "cameraCurve"; t: number }
    | { kind: "flightLine"; distance: number };

/** What the scene highlights; mirrors the editor's selection. */
export interface Highlight {
    key: number;
    event: string;
    point: number;
    object: string;
}

export const MOVE_COLORS: Record<ShotMove, number> = {
    [ShotMove.Path]: 0x39d0ff,
    [ShotMove.Follow]: 0x7dff9b,
    [ShotMove.Orbit]: 0xff7ad9,
};

const COLORS = {
    flightLine: 0xffc83d,
    point: 0xff8a00,
    keyProjectile: 0xff3355,
    look: 0x9dff4d,
    lookLine: 0xffffff,
    offsetLine: 0x9dff4d,
    event: 0xffe066,
    eventOff: 0x6b6f7a,
    object: 0x4dd2ff,
    selected: 0xffffff,
    playhead: 0xffffff,
    playheadProjectile: 0xff3355,
} as const;

const FLIGHT_SAMPLES = 400;
const SAMPLES_PER_SEGMENT = 48;
const HANDLE_PX = 14;
const CURVE_PX = 9;
const FRUSTUM_DEPTH = 0.45;

const probe = new Vector3();
const eye = new Vector3();
const screen = new Vector2();
const screenB = new Vector2();
const pose = createCameraPose();
const corners = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
const edgeMiddle = new Vector3();
const tick = new Vector3();
const lookScratch = new Vector3();
const FRUSTUM_CORNERS: readonly (readonly [number, number])[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

function onTop<T extends Mesh | Line>(object: T, order = 1000): T {
    const material = object.material as MeshBasicMaterial;
    material.depthTest = false;
    material.depthWrite = false;
    material.transparent = true;
    object.renderOrder = order;
    object.frustumCulled = false;
    return object;
}

function dynamicLine(capacity: number, color: number, segments = false, vertexColors = false): Line {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(capacity * 3), 3));
    if (vertexColors) {
        geometry.setAttribute("color", new BufferAttribute(new Float32Array(capacity * 3), 3));
    }
    const material = new LineBasicMaterial({ color: vertexColors ? 0xffffff : color, vertexColors, opacity: 0.95 });
    const line = segments ? new LineSegments(geometry, material) : new Line(geometry, material);
    return onTop(line, 999);
}

/** A growing pool of points, refilled in place so per-frame lines allocate nothing. */
class PointList {
    readonly points: Vector3[] = [];
    count = 0;

    clear(): void {
        this.count = 0;
    }

    push(point: Vector3): void {
        let slot = this.points[this.count];
        if (!slot) {
            slot = new Vector3();
            this.points.push(slot);
        }
        slot.copy(point);
        this.count++;
    }
}

function writeLine(line: Line, points: readonly Vector3[], count: number, colors?: readonly Color[]): void {
    let geometry = line.geometry;
    let position = geometry.getAttribute("position") as BufferAttribute;
    if (position.count < count) {
        geometry.dispose();
        geometry = new BufferGeometry();
        geometry.setAttribute("position", new BufferAttribute(new Float32Array(count * 2 * 3), 3));
        if (colors) {
            geometry.setAttribute("color", new BufferAttribute(new Float32Array(count * 2 * 3), 3));
        }
        line.geometry = geometry;
        position = geometry.getAttribute("position") as BufferAttribute;
    }
    for (let i = 0; i < count; i++) {
        position.setXYZ(i, points[i].x, points[i].y, points[i].z);
    }
    position.needsUpdate = true;
    if (colors) {
        const color = geometry.getAttribute("color") as BufferAttribute;
        for (let i = 0; i < count; i++) {
            color.setXYZ(i, colors[i].r, colors[i].g, colors[i].b);
        }
        color.needsUpdate = true;
    }
    geometry.setDrawRange(0, count);
}

interface Handle {
    readonly mesh: Mesh;
    readonly pixels: number;
    pick: Pick | null;
    follow: Object3D | null;
}

interface Label {
    readonly element: HTMLDivElement;
    readonly world: Vector3;
    follow: Object3D | null;
}

/**
 * Everything the editor draws into the game scene: the projectile's flight with
 * its control points and events, the camera's curve, and for every key its
 * camera, its look point and where the projectile is at that moment. Static
 * parts are rebuilt on edits only; per frame just the playhead moves and
 * the handles keep a constant on-screen size.
 */
export class SceneHelpers {
    readonly group = new Group();
    private readonly sphere = new SphereGeometry(1, 14, 10);
    private readonly diamond = new OctahedronGeometry(1);
    private readonly ring = new TorusGeometry(1, 0.18, 8, 24);
    private readonly materials = new Map<number, MeshBasicMaterial>();
    private readonly handles: Handle[] = [];
    private handleCount = 0;
    private readonly labels: Label[] = [];
    private labelCount = 0;

    private readonly flightLine = dynamicLine(FLIGHT_SAMPLES + 1, COLORS.flightLine);
    private readonly cameraCurve = dynamicLine(512, 0xffffff, false, true);
    private readonly lookLines = dynamicLine(128, COLORS.lookLine, true);
    private readonly offsetLines = dynamicLine(128, COLORS.offsetLine, true);
    private readonly frustums = dynamicLine(512, 0xffffff, true);
    private readonly playheadLines = dynamicLine(32, COLORS.playhead, true);
    private readonly playheadCamera: Mesh;
    private readonly playheadProjectile: Mesh;

    private readonly flightSamples: Vector3[] = [];
    private readonly flightDistances: number[] = [];
    private readonly curveSamples: Vector3[] = [];
    private readonly curveTimes: number[] = [];
    private readonly curveColors: Color[] = [];
    private readonly lookPoints: Vector3[] = [];
    private readonly look = new PointList();
    private readonly offsets = new PointList();
    private readonly frustum = new PointList();
    private readonly playhead = new PointList();
    private player: CinematicPlayer | null = null;
    private readonly locate: ObjectLocator = (id, out) => this.player?.cast.focusPosition(id, out) ?? null;
    private visible = true;

    constructor(private readonly labelLayer: HTMLElement) {
        this.group.name = "CinematicEditorHelpers";
        (this.lookLines.material as LineBasicMaterial).opacity = 0.75;
        (this.offsetLines.material as LineBasicMaterial).opacity = 0.5;
        (this.frustums.material as LineBasicMaterial).opacity = 0.6;
        this.group.add(this.flightLine, this.cameraCurve, this.lookLines, this.offsetLines, this.frustums, this.playheadLines);
        this.playheadCamera = onTop(new Mesh(this.sphere, this.material(COLORS.playhead)), 1002);
        this.playheadProjectile = onTop(new Mesh(this.ring, this.material(COLORS.playheadProjectile)), 1002);
        this.group.add(this.playheadCamera, this.playheadProjectile);
    }

    setVisible(visible: boolean): void {
        this.visible = visible;
        this.group.visible = visible;
        this.labelLayer.style.display = visible ? "" : "none";
    }

    rebuild(player: CinematicPlayer, highlight: Highlight): void {
        this.player = player;
        const { path, timeline, config } = player;
        const locate = this.locate;
        this.handleCount = 0;
        this.labelCount = 0;

        // Flight.
        while (this.flightSamples.length <= FLIGHT_SAMPLES) this.flightSamples.push(new Vector3());
        for (let i = 0; i <= FLIGHT_SAMPLES; i++) {
            const distance = (i / FLIGHT_SAMPLES) * path.length;
            this.flightDistances[i] = distance;
            path.pointAt(distance, this.flightSamples[i]);
        }
        writeLine(this.flightLine, this.flightSamples, FLIGHT_SAMPLES + 1);
        config.projectile.points.forEach((point, index) => {
            const handle = this.handle(this.diamond, index === highlight.point ? COLORS.selected : COLORS.point, 7, { kind: "point", index });
            handle.mesh.position.set(point[0], point[1], point[2]);
        });
        for (const event of config.events) {
            const color = event.id === highlight.event ? COLORS.selected : event.enabled ? COLORS.event : COLORS.eventOff;
            const handle = this.handle(this.diamond, color, 12, { kind: "event", id: event.id });
            const along = event.trigger === EventTrigger.Distance
                ? Math.min(event.at, path.length)
                : timeline.distanceAt(player.eventTime(event));
            path.pointAt(along, handle.mesh.position);
            handle.mesh.position.y += 0.25;
            this.label(handle.mesh.position, null, `${event.trigger === EventTrigger.Time ? "◇" : "◆"} ${event.id}`, "cin-label cin-label-event");
        }

        // Objects: a handle at the base placement, or riding the object when keys, a drive or a holder move it.
        for (const object of config.objects) {
            const color = object.id === highlight.object ? COLORS.selected : COLORS.object;
            const handle = this.handle(this.diamond, color, object.attachTo ? 7 : 10, { kind: "object", id: object.id });
            const moving = Boolean(object.attachTo) || object.keys.length > 0 || object.driveSpeed !== 0;
            const root = player.cast.get(object.id)?.view.root ?? null;
            if (moving && root) {
                handle.follow = root;
                root.getWorldPosition(handle.mesh.position);
            } else {
                handle.mesh.position.set(...object.position);
            }
            this.label(handle.mesh.position, handle.follow, `■ ${object.name || object.id}`, "cin-label cin-label-object");
        }

        // Camera curve, coloured by how the camera reaches each key.
        const keys = config.keys;
        const duration = timeline.duration;
        const segments = keys.length - 1;
        const total = segments > 0 ? segments * SAMPLES_PER_SEGMENT + 1 : 1;
        while (this.curveSamples.length < total) this.curveSamples.push(new Vector3());
        while (this.curveColors.length < total) this.curveColors.push(new Color());
        this.curveTimes.length = total;
        if (segments <= 0) {
            this.curveTimes[0] = 0;
            timeline.cameraPositionAt(0, this.curveSamples[0]);
            this.curveColors[0].setHex(MOVE_COLORS[ShotMove.Follow]);
        }
        for (let s = 0; s < segments; s++) {
            const from = timeline.times[s];
            const to = timeline.times[s + 1];
            const color = MOVE_COLORS[keys[s + 1].move];
            const last = s === segments - 1 ? SAMPLES_PER_SEGMENT : SAMPLES_PER_SEGMENT - 1;
            for (let i = 0; i <= last; i++) {
                const index = s * SAMPLES_PER_SEGMENT + i;
                const t = from + ((to - from) * i) / SAMPLES_PER_SEGMENT;
                this.curveTimes[index] = t;
                timeline.cameraPositionAt(Math.min(t, duration), this.curveSamples[index]);
                this.curveColors[index].setHex(color);
            }
        }
        writeLine(this.cameraCurve, this.curveSamples, total, this.curveColors);

        // Keys.
        this.look.clear();
        this.offsets.clear();
        this.frustum.clear();
        while (this.lookPoints.length < keys.length) this.lookPoints.push(new Vector3());
        keys.forEach((key, index) => {
            const selected = index === highlight.key;
            const t = timeline.times[index];
            const cameraPoint = timeline.cameraPoints[index];
            const lookPoint = timeline.lookPointAt(t, locate, this.lookPoints[index]);

            const camera = this.handle(this.sphere, selected ? COLORS.selected : MOVE_COLORS[key.move], selected ? 11 : 8,
                { kind: "keyCamera", index });
            camera.mesh.position.copy(cameraPoint);
            const lookHandle = this.handle(this.sphere, selected ? COLORS.selected : COLORS.look, 6, { kind: "keyLook", index });
            lookHandle.mesh.position.copy(lookPoint);
            const projectile = this.handle(this.sphere, selected ? COLORS.selected : COLORS.keyProjectile, 6, { kind: "keyProjectile", index });
            path.pointAt(timeline.distances[index], projectile.mesh.position);

            this.look.push(cameraPoint);
            this.look.push(lookPoint);
            this.offsets.push(lookPoint);
            this.offsets.push(projectile.mesh.position);
            timeline.evaluate(t, locate, pose);
            this.pushFrustum(this.frustum, pose.position, pose.quaternion, pose.fov);

            const rate = key.slowmo <= 0 ? "❄ freeze" : `×${+key.slowmo.toFixed(4)}`;
            this.label(cameraPoint, null, `${key.anchor ? "⚓ " : ""}${key.id} · ${rate}`,
                `cin-label cin-label-key${selected ? " cin-selected" : ""}`);
        });
        writeLine(this.lookLines, this.look.points, this.look.count);
        writeLine(this.offsetLines, this.offsets.points, this.offsets.count);
        writeLine(this.frustums, this.frustum.points, this.frustum.count);

        for (let i = this.handleCount; i < this.handles.length; i++) this.handles[i].mesh.visible = false;
        for (let i = this.labelCount; i < this.labels.length; i++) this.labels[i].element.style.display = "none";
    }

    /** Per frame: the playhead, constant-size handles and the labels. */
    update(player: CinematicPlayer, time: number, camera: PerspectiveCamera, canvas: HTMLCanvasElement): void {
        if (!this.visible) {
            return;
        }
        this.player = player;
        const { timeline } = player;
        timeline.evaluate(time, this.locate, pose);
        this.playheadCamera.position.copy(pose.position);
        player.projectileAt(time, this.playheadProjectile.position);
        camera.getWorldPosition(eye);
        this.playheadProjectile.lookAt(eye);
        const lines = this.playhead;
        lines.clear();
        lines.push(pose.position);
        lines.push(timeline.lookPointAt(time, this.locate, lookScratch));
        this.pushFrustum(lines, pose.position, pose.quaternion, pose.fov);
        writeLine(this.playheadLines, lines.points, lines.count);

        this.setPixelSize(this.playheadCamera, 8, eye, camera, canvas);
        this.setPixelSize(this.playheadProjectile, 10, eye, camera, canvas);
        for (let i = 0; i < this.handleCount; i++) {
            const handle = this.handles[i];
            handle.follow?.getWorldPosition(handle.mesh.position);
            this.setPixelSize(handle.mesh, handle.pixels, eye, camera, canvas);
        }

        const rect = canvas.getBoundingClientRect();
        for (let i = 0; i < this.labelCount; i++) {
            const label = this.labels[i];
            label.follow?.getWorldPosition(label.world);
            const onScreen = this.toClient(label.world, camera, rect, screen);
            label.element.style.display = onScreen ? "" : "none";
            if (onScreen) {
                label.element.style.transform = `translate(${screen.x + 10}px, ${screen.y - 22}px)`;
            }
        }
    }

    pick(clientX: number, clientY: number, camera: PerspectiveCamera, canvas: HTMLCanvasElement): Pick | null {
        const rect = canvas.getBoundingClientRect();
        let best: Pick | null = null;
        let bestDistance = HANDLE_PX;
        for (let i = 0; i < this.handleCount; i++) {
            const handle = this.handles[i];
            if (!this.toClient(handle.mesh.position, camera, rect, screen)) {
                continue;
            }
            const distance = Math.hypot(screen.x - clientX, screen.y - clientY);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = handle.pick;
            }
        }
        if (best) {
            return best;
        }
        const curve = this.nearestOnPolyline(this.curveSamples, this.curveTimes, clientX, clientY, camera, rect);
        if (curve && curve.pixels < CURVE_PX) {
            return { kind: "cameraCurve", t: curve.value };
        }
        const line = this.nearestOnPolyline(this.flightSamples, this.flightDistances, clientX, clientY, camera, rect);
        if (line && line.pixels < CURVE_PX) {
            return { kind: "flightLine", distance: line.value };
        }
        return null;
    }

    /** Projectile distance under the pointer: for dragging things along the flight. */
    distanceUnderPointer(clientX: number, clientY: number, camera: PerspectiveCamera, canvas: HTMLCanvasElement): number | null {
        const rect = canvas.getBoundingClientRect();
        return this.nearestOnPolyline(this.flightSamples, this.flightDistances, clientX, clientY, camera, rect)?.value ?? null;
    }

    private nearestOnPolyline(
        points: readonly Vector3[],
        values: readonly number[],
        clientX: number,
        clientY: number,
        camera: PerspectiveCamera,
        rect: DOMRect,
    ): { value: number; pixels: number } | null {
        let best: { value: number; pixels: number } | null = null;
        const count = values.length;
        for (let i = 0; i + 1 < count; i++) {
            if (!this.toClient(points[i], camera, rect, screen) || !this.toClient(points[i + 1], camera, rect, screenB)) {
                continue;
            }
            const dx = screenB.x - screen.x;
            const dy = screenB.y - screen.y;
            const lengthSq = dx * dx + dy * dy;
            const along = lengthSq > 0 ? MathUtils.clamp(((clientX - screen.x) * dx + (clientY - screen.y) * dy) / lengthSq, 0, 1) : 0;
            const pixels = Math.hypot(screen.x + dx * along - clientX, screen.y + dy * along - clientY);
            if (!best || pixels < best.pixels) {
                best = { value: MathUtils.lerp(values[i], values[i + 1], along), pixels };
            }
        }
        return best;
    }

    private toClient(world: Vector3, camera: PerspectiveCamera, rect: DOMRect, out: Vector2): boolean {
        probe.copy(world).applyMatrix4(camera.matrixWorldInverse);
        if (probe.z > -0.05) {
            return false;
        }
        probe.applyMatrix4(camera.projectionMatrix);
        out.set(rect.left + (probe.x * 0.5 + 0.5) * rect.width, rect.top + (0.5 - probe.y * 0.5) * rect.height);
        return true;
    }

    private setPixelSize(mesh: Mesh, pixels: number, eyePosition: Vector3, camera: PerspectiveCamera, canvas: HTMLCanvasElement): void {
        const height = canvas.clientHeight || 1;
        const worldPerPixel = (2 * Math.tan(MathUtils.degToRad(camera.fov) / 2) * mesh.position.distanceTo(eyePosition)) / height;
        mesh.scale.setScalar(Math.max(1e-4, worldPerPixel * pixels * 0.5));
    }

    private pushFrustum(out: PointList, position: Vector3, quaternion: Quaternion, fov: number): void {
        const halfHeight = Math.tan(MathUtils.degToRad(fov) / 2) * FRUSTUM_DEPTH;
        const halfWidth = halfHeight * 16 / 9;
        for (let i = 0; i < 4; i++) {
            const [x, y] = FRUSTUM_CORNERS[i];
            corners[i].set(x * halfWidth, y * halfHeight, -FRUSTUM_DEPTH).applyQuaternion(quaternion).add(position);
        }
        for (let i = 0; i < 4; i++) {
            out.push(position);
            out.push(corners[i]);
            out.push(corners[i]);
            out.push(corners[(i + 1) % 4]);
        }
        // A tick on the top edge so the frame's "up" reads at a glance.
        edgeMiddle.copy(corners[2]).add(corners[3]).multiplyScalar(0.5);
        tick.set(0, halfHeight * 1.4, -FRUSTUM_DEPTH).applyQuaternion(quaternion).add(position);
        out.push(edgeMiddle);
        out.push(tick);
    }

    private handle(geometry: BufferGeometry, color: number, pixels: number, pick: Pick): Handle {
        let handle = this.handles[this.handleCount];
        if (!handle) {
            handle = { mesh: onTop(new Mesh(geometry, this.material(color)), 1001), pixels, pick, follow: null };
            this.handles.push(handle);
            this.group.add(handle.mesh);
        }
        this.handleCount++;
        handle.follow = null;
        handle.mesh.geometry = geometry;
        handle.mesh.material = this.material(color);
        handle.mesh.visible = true;
        (handle as { pixels: number }).pixels = pixels;
        handle.pick = pick;
        return handle;
    }

    private label(world: Vector3, follow: Object3D | null, text: string, className: string): void {
        let label = this.labels[this.labelCount];
        if (!label) {
            const element = document.createElement("div");
            this.labelLayer.appendChild(element);
            label = { element, world: new Vector3(), follow: null };
            this.labels.push(label);
        }
        this.labelCount++;
        label.world.copy(world);
        label.follow = follow;
        label.element.className = className;
        label.element.textContent = text;
        label.element.style.display = "";
    }

    private material(color: number): MeshBasicMaterial {
        let material = this.materials.get(color);
        if (!material) {
            material = new MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true, opacity: 0.95 });
            this.materials.set(color, material);
        }
        return material;
    }
}
