import { MathUtils, Vector3 } from "three";
import type { ParamSpec } from "../../src/kit/cinematic/host";
import { createProjectileFrame, orbitSweep, setFromTuple } from "../../src/kit/cinematic/ShotTimeline";
import {
    Bezier,
    BurstPreset,
    CinematicEvent,
    CinematicObject,
    Ease,
    EventTrigger,
    OrbitAxis,
    ShakeKey,
    ShotMove,
    TransformKey,
    Vec3Tuple,
    VfxKey,
    VfxType,
} from "../../src/kit/cinematic/types";
import { CurvePreset, CurveWidget, MOVE_PRESETS, SLOWMO_PRESETS } from "./CurveWidget";
import { EditorHost, ObjectGizmo } from "./Host";

interface NumberOptions {
    step?: number;
    min?: number;
    max?: number;
    digits?: number;
    disabled?: () => boolean;
}

type Options = [string, string][];

const MOVE_LABELS: Record<ShotMove, string> = {
    [ShotMove.Path]: "World curve (camera keeps its own pace)",
    [ShotMove.Follow]: "Rides with the projectile",
    [ShotMove.Orbit]: "Orbits the projectile",
};

const VFX_LABELS: Record<VfxType, string> = {
    [VfxType.Burst]: "Burst",
    [VfxType.SpeedLines]: "Speed lines",
    [VfxType.Vignette]: "Vignette",
    [VfxType.Flash]: "Flash",
};

const BURST_LABELS: Record<BurstPreset, string> = {
    [BurstPreset.Smoke]: "Smoke",
    [BurstPreset.Liquid]: "Liquid",
    [BurstPreset.Glass]: "Glass",
    [BurstPreset.Sparks]: "Sparks",
    [BurstPreset.Dust]: "Dust",
};

const EASE_LABELS: Record<Ease, string> = {
    [Ease.Linear]: "Linear",
    [Ease.In]: "Ease in",
    [Ease.Out]: "Ease out",
    [Ease.InOut]: "Ease in-out",
    [Ease.Step]: "Step (hold)",
};

const PROJECTILE_ANCHOR = "projectile";
const FRAME_AXES = ["right", "up", "forward"] as const;
const WORLD_AXES = ["x", "y", "z"] as const;

const SLOWMO_STOPS: readonly [string, number][] = [["Freeze", 0], ["0.005", 0.005], ["0.02", 0.02], ["0.08", 0.08], ["0.3", 0.3], ["1", 1]];

function round(value: number, digits = 3): number {
    const scale = 10 ** digits;
    return Math.round(value * scale) / scale;
}

function digitsFor(step: number): number {
    return MathUtils.clamp(Math.ceil(-Math.log10(step)), 0, 6);
}

function sliderToRate(position: number): number {
    return position <= 0 ? 0 : round(10 ** (-3 + (3 * position) / 1000), 4);
}

function rateToSlider(rate: number): number {
    return rate <= 0 ? 0 : MathUtils.clamp(((Math.log10(rate) + 3) / 3) * 1000, 1, 1000);
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

function isFocused(node: HTMLElement): boolean {
    return document.activeElement === node;
}

function rateLabel(rate: number): string {
    return rate <= 0 ? "freeze" : `×${+rate.toFixed(4)}`;
}

/** Whether an object kind may be picked for an event's target or secondary slot. */
function accepts(slot: true | readonly string[] | undefined, kind: string): boolean {
    return slot === true || (Array.isArray(slot) && slot.includes(kind));
}

/**
 * The right-hand panel. Built once per selection; refresh() pushes the
 * current values into the fields (skipping the one being typed in), so
 * dragging in the scene, undo and playback all read back live.
 */
export class Inspector {
    readonly element = element("div", "cin-inspector");
    private refreshers: (() => void)[] = [];
    private curves: CurveWidget[] = [];

    constructor(private readonly host: EditorHost) {}

    render(): void {
        this.element.replaceChildren();
        this.refreshers = [];
        this.curves = [];
        const { selection, config } = this.host;
        if (selection?.kind === "key" && config.keys[selection.index]) {
            this.renderKey(selection.index);
        } else if (selection?.kind === "event" && config.events.some((event) => event.id === selection.id)) {
            this.renderEvent(selection.id);
        } else if (selection?.kind === "point" && config.projectile.points[selection.index]) {
            this.renderPoint(selection.index);
        } else if (selection?.kind === "object" && config.objects.some((object) => object.id === selection.id)) {
            this.renderObject(selection.id);
        } else if (selection?.kind === "shake" && config.shakes.some((shake) => shake.id === selection.id)) {
            this.renderShake(selection.id);
        } else if (selection?.kind === "vfx" && config.vfx.some((vfx) => vfx.id === selection.id)) {
            this.renderVfx(selection.id);
        } else {
            this.renderOverview();
        }
        this.refresh();
    }

    refresh(): void {
        for (const refresh of this.refreshers) refresh();
        for (const curve of this.curves) curve.draw();
    }

    // --- key ----------------------------------------------------------------

    private renderKey(index: number): void {
        const host = this.host;
        const keys = host.config.keys;
        const key = () => host.config.keys[index];
        const previous = () => host.config.keys[index - 1];

        const head = this.section(`Key ${index + 1} / ${keys.length}`);
        const nav = element("div", "cin-row cin-buttons");
        nav.append(
            this.button("◀", "Previous key ( [ )", () => host.select({ kind: "key", index: Math.max(0, index - 1) })),
            this.button("▶", "Next key ( ] )", () => host.select({ kind: "key", index: Math.min(keys.length - 1, index + 1) })),
            this.button("Go to", "Move the playhead to this key", () => host.seek(host.player.timeline.times[index] ?? 0)),
            this.button(host.pilotIndex === index ? "Exit pilot" : "Pilot (P)", "Fly this key's camera from its own view", () => host.togglePilot(index)),
            this.button("Delete", "Delete the key (Delete)", () => host.deleteKey(index), keys.length <= 1),
        );
        head.appendChild(nav);
        this.textInput(head, "Name", () => key().id, (value) => this.renameKey(index, value));
        this.info(head, () => {
            const t = host.player.timeline.times[index] ?? 0;
            const distance = host.player.timeline.distances[index] ?? 0;
            return `${t.toFixed(2)} s on screen · projectile at ${distance.toFixed(1)} m`;
        });

        const moment = this.section("Moment");
        this.slowmo(moment, () => key().slowmo, (value) => { key().slowmo = value; });
        if (index < keys.length - 1) {
            this.number(moment, "Hold, s", () => key().hold ?? 0,
                (value) => { if (value <= 0) delete key().hold; else key().hold = value; },
                { step: 0.01, min: 0, max: 30, digits: 3 });
            this.info(moment, () => {
                const hold = key().hold ?? 0;
                if (hold <= 0) return "";
                const timeline = host.player.timeline;
                const next = (timeline.times[index + 1] ?? 0) - (timeline.starts[index] ?? 0);
                return `Camera and slow motion hold for ${hold.toFixed(2)} s; the stretch on is shortened to ${next.toFixed(2)} s, later keys stay put.`;
            });
        }
        this.number(moment, "FOV", () => key().fov, (value) => { key().fov = value; }, { step: 0.5, min: 5, max: 120, digits: 1 });
        this.number(moment, "Roll", () => key().roll, (value) => { key().roll = value; }, { step: 0.5, min: -180, max: 180, digits: 1 });
        this.vector(moment, "Camera from the projectile", FRAME_AXES, () => key().camera, (value) => { key().camera = value; });
        this.select(moment, "Look at", () => [["", "Projectile"], ...this.objectOptions()],
            () => key().lookTarget, (value) => this.setLookTarget(index, value));
        this.vector(moment, key().lookTarget ? "Look offset (world axes)" : "Look offset", key().lookTarget ? WORLD_AXES : FRAME_AXES,
            () => key().look, (value) => { key().look = value; });

        if (index === 0) {
            this.note(moment, "First key: the moment of the shot. The projectile leaves the muzzle.");
            return;
        }

        const into = this.section(`Into ${previous().id} → ${key().id}`);
        this.select(into, "Timing", () => [
            ["", "Set duration"],
            ...host.config.events
                .filter((event) => event.trigger === EventTrigger.Distance)
                .map((event): [string, string] => [event.id, `Projectile at “${event.id}”`]),
        ], () => key().anchor, (value) => { key().anchor = value; }, true);
        if (key().anchor) {
            this.number(into, "Past the event, m", () => key().anchorOffset ?? 0,
                (value) => { if (value === 0) delete key().anchorOffset; else key().anchorOffset = value; },
                { step: 0.01, min: -10, max: 10, digits: 3 });
        }
        this.number(into, "Duration, s", () => key().duration, (value) => { key().duration = Math.max(0.02, value); },
            { step: 0.01, min: 0.02, max: 120, digits: 3, disabled: () => Boolean(key().anchor) });
        this.info(into, () => {
            const prev = previous();
            if (!prev) return "";
            if (key().anchor) return "Duration is solved: the projectile reaches the event exactly at this key.";
            if (prev.slowmo <= 0 && key().slowmo <= 0) return `Freeze: the projectile stands still for ${key().duration.toFixed(2)} s while the camera moves.`;
            return "";
        });

        into.appendChild(element("div", "cin-label-row", "Slow motion change"));
        this.curve(into, () => key().slowmoCurve, (curve) => { key().slowmoCurve = curve; }, SLOWMO_PRESETS,
            () => [previous()?.slowmo ?? 0, key().slowmo]);

        this.select(into, "Camera move", () => Object.values(ShotMove).map((move): [string, string] => [move, MOVE_LABELS[move]]),
            () => key().move, (value) => { key().move = value as ShotMove; }, true);
        into.appendChild(element("div", "cin-label-row", "Camera pace"));
        this.curve(into, () => key().moveCurve, (curve) => { key().moveCurve = curve; }, MOVE_PRESETS);

        if (key().move === ShotMove.Orbit) {
            const orbit = this.section("Orbit");
            this.select(orbit, "Axis", () => [[OrbitAxis.Up, "Vertical (round, like a carousel)"], [OrbitAxis.Flight, "Flight line (like a barrel roll)"]],
                () => key().orbitAxis, (value) => { key().orbitAxis = value as OrbitAxis; });
            this.select(orbit, "Direction", () => [["1", "Clockwise ↻"], ["-1", "Counter-clockwise ↺"]],
                () => String(key().orbitDirection < 0 ? -1 : 1), (value) => { key().orbitDirection = Number(value); });
            this.number(orbit, "Extra turns", () => key().orbitTurns, (value) => { key().orbitTurns = Math.max(0, Math.round(value)); },
                { step: 1, min: 0, max: 10, digits: 0 });
            this.info(orbit, () => {
                const from = previous();
                const to = key();
                if (!from) return "";
                const angle = (offset: Vec3Tuple) => {
                    const v = setFromTuple(new Vector3(), offset);
                    return to.orbitAxis === OrbitAxis.Flight ? Math.atan2(v.x, v.y) : Math.atan2(v.x, -v.z);
                };
                const sweep = orbitSweep(angle(from.camera), angle(to.camera), to.orbitDirection, to.orbitTurns);
                const radius = (offset: Vec3Tuple) => to.orbitAxis === OrbitAxis.Flight
                    ? Math.hypot(offset[0], offset[1])
                    : Math.hypot(offset[0], offset[2]);
                const r0 = radius(from.camera);
                const r1 = radius(to.camera);
                const distanceNote = Math.abs(r1 - r0) > 0.01
                    ? ` Distance to the projectile ${r0.toFixed(2)} → ${r1.toFixed(2)} m: the camera ${r1 > r0 ? "pulls away" : "closes in"} while orbiting.`
                    : ` Distance to the projectile ${r0.toFixed(2)} m.`;
                return `The camera sweeps ${Math.abs(MathUtils.radToDeg(sweep)).toFixed(0)}° in ${to.duration.toFixed(2)} s. The arc runs between the two keys' cameras.${distanceNote}`;
            });
            const arc = element("div", "cin-row cin-buttons");
            arc.append(this.button("½ orbit", "Mirror the previous key's camera to the other side of the projectile: a 180° arc the chosen way round, easing in and out",
                () => this.setHalfOrbit(index), !previous()));
            orbit.appendChild(arc);
        }
    }

    private renameKey(index: number, value: string): void {
        const id = value.trim().replace(/\s+/g, "_");
        const config = this.host.config;
        if (!id || config.keys.some((key, i) => i !== index && key.id === id)) {
            this.host.flash("That name is taken", true);
            this.refresh();
            return;
        }
        const old = config.keys[index].id;
        this.host.edit(() => {
            config.keys[index].id = id;
            for (const vfx of config.vfx) if (vfx.key === old) vfx.key = id;
            for (const shake of config.shakes) if (shake.key === old) shake.key = id;
        });
    }

    // Mirroring through the orbit axis keeps radius and height, so the arc is
    // exactly 180° and the direction alone decides which way round it goes.
    private setHalfOrbit(index: number): void {
        const keys = this.host.config.keys;
        const from = keys[index - 1];
        const to = keys[index];
        if (!from || !to) {
            return;
        }
        this.host.edit(() => {
            const [x, y, z] = from.camera;
            to.camera = to.orbitAxis === OrbitAxis.Flight ? [-x, -y, z] : [-x, y, -z];
            to.orbitTurns = 0;
            to.moveCurve = [0.42, 0, 0.58, 1];
        });
    }

    // The look offset keeps its world position when the frame it is in changes.
    private setLookTarget(index: number, target: string): void {
        const host = this.host;
        const { player } = host;
        const key = host.config.keys[index];
        const t = player.timeline.times[index] ?? 0;
        const locate = (id: string, out: Vector3) => player.cast.focusPosition(id, out);
        const world = player.timeline.lookPoint(key, player.timeline.frameAt(t, createProjectileFrame()), locate, new Vector3());
        host.edit(() => {
            key.lookTarget = target;
            const base = new Vector3();
            if (target && locate(target, base)) {
                const offset = world.sub(base);
                key.look = [round(offset.x), round(offset.y), round(offset.z)];
            } else {
                key.look = [0, 0, 0];
            }
        });
        this.render();
    }

    // --- event ----------------------------------------------------------------

    private renderEvent(id: string): void {
        const host = this.host;
        let currentId = id;
        const event = () => host.config.events.find((candidate) => candidate.id === currentId)!;
        const type = host.player.eventType(event().type);

        const section = this.section(`Event “${id}”`);
        this.info(section, () => `${type?.label ?? event().type} · ${host.player.eventTime(event()).toFixed(2)} s on screen`);
        if (!type) {
            this.note(section, `The playable defines no event type “${event().type}”: the event does nothing.`);
        } else if (type.description) {
            this.note(section, type.description);
        }
        this.textInput(section, "Id", () => event().id, (value) => {
            const renamed = this.renameEvent(currentId, value);
            if (renamed) currentId = renamed;
        });
        this.checkbox(section, "Enabled", () => event().enabled, (value) => { event().enabled = value; });
        this.select(section, "Trigger", () => [[EventTrigger.Distance, "Projectile distance"], [EventTrigger.Time, "Screen time"]],
            () => event().trigger, (value) => this.setTrigger(event(), value as EventTrigger), true);
        if (event().trigger === EventTrigger.Distance) {
            this.number(section, "Distance, m", () => Math.min(event().at, host.player.path.length), (value) => { event().at = value; },
                { step: 0.1, min: 0, max: 100000, digits: 2 });
        } else {
            this.number(section, "Time, s", () => event().at, (value) => { event().at = value; },
                { step: 0.01, min: 0, max: 1000, digits: 3 });
        }
        this.note(section, "Drag the diamond along the flight line or on the timeline. Keys anchored to the event follow it.");

        if (type?.target) {
            this.select(section, "Target", () => [["", "—"], ...this.objectOptions((object) => accepts(type.target, object.kind))],
                () => event().target, (value) => { event().target = value; });
        }
        if (type?.secondary) {
            this.select(section, "Second object", () => [["", "—"], ...this.objectOptions((object) => accepts(type.secondary, object.kind))],
                () => event().secondary, (value) => { event().secondary = value; });
        }

        const specs = (type?.params ?? []).filter((spec) => typeof spec.default === "number");
        const extra = Object.keys(event().params).filter((key) => !specs.some((spec) => spec.key === key));
        if (specs.length > 0 || extra.length > 0) {
            const params = this.section("Parameters");
            this.params(params, specs, (key) => event().params[key], (key, value) => {
                if (typeof value === "number") event().params[key] = value;
            });
            for (const key of extra) {
                this.number(params, key, () => event().params[key] ?? 0, (value) => { event().params[key] = value; }, { step: 0.01, digits: 3 });
            }
        }

        const row = element("div", "cin-row cin-buttons");
        row.append(
            this.button("Go to", "Move the playhead to the event", () => host.seek(host.player.eventTime(event()))),
            this.button("Delete", "Delete the event (Delete)", () => host.deleteEvent(currentId)),
        );
        section.appendChild(row);
    }

    private renameEvent(oldId: string, value: string): string | null {
        const id = value.trim().replace(/\s+/g, "_");
        const config = this.host.config;
        if (id === oldId) return null;
        if (!id || config.events.some((event) => event.id === id)) {
            this.host.flash("That id is taken", true);
            this.refresh();
            return null;
        }
        this.host.edit(() => {
            const event = config.events.find((candidate) => candidate.id === oldId);
            if (event) event.id = id;
            for (const key of config.keys) if (key.anchor === oldId) key.anchor = id;
        });
        this.host.select({ kind: "event", id });
        return id;
    }

    // Switching the trigger keeps the event at the same moment.
    private setTrigger(event: CinematicEvent, trigger: EventTrigger): void {
        if (event.trigger === trigger) return;
        const player = this.host.player;
        const t = player.eventTime(event);
        event.trigger = trigger;
        event.at = trigger === EventTrigger.Distance ? round(player.timeline.distanceAt(t), 2) : round(t, 3);
        if (trigger === EventTrigger.Time) {
            for (const key of this.host.config.keys) {
                if (key.anchor === event.id) key.anchor = "";
            }
        }
    }

    // --- projectile control point ---------------------------------------------------

    private renderPoint(index: number): void {
        const host = this.host;
        const points = () => host.config.projectile.points;
        const section = this.section(`Flight point ${index + 1} / ${points().length}`);
        this.note(section, "A game that predicts its shots should fly the same path, so prediction and cinematic agree.");
        this.vector(section, "Position", WORLD_AXES, () => points()[index], (value) => { points()[index] = value; });
        const row = element("div", "cin-row cin-buttons");
        row.append(
            this.button("Add after", "A new point halfway to the next one", () => {
                host.edit(() => {
                    const list = points();
                    const a = list[index];
                    const b = list[index + 1] ?? [a[0], a[1], a[2] - 10];
                    list.splice(index + 1, 0, [round((a[0] + b[0]) / 2), round((a[1] + b[1]) / 2), round((a[2] + b[2]) / 2)]);
                });
                host.select({ kind: "point", index: index + 1 });
            }),
            this.button("Delete", "Delete the point (Delete)", () => {
                host.edit(() => { points().splice(index, 1); });
                host.select(null);
            }, points().length <= 2),
        );
        section.appendChild(row);
    }

    // --- cast object ----------------------------------------------------------------

    private renderObject(id: string): void {
        const host = this.host;
        const object = () => host.config.objects.find((candidate) => candidate.id === id)!;
        const kind = host.player.cast.kindOf(object().kind);
        const view = host.player.cast.get(id)?.view;
        const scalable = view?.scalable !== false;
        const attached = Boolean(object().attachTo);

        const section = this.section(`Object “${object().name || id}”`);
        this.info(section, () => {
            const o = object();
            const users = host.config.events.filter((event) => event.target === o.id || event.secondary === o.id).map((event) => `◆ ${event.id}`);
            return `${kind?.label ?? o.kind}${o.model ? ` · ${o.model}` : ""}${users.length ? ` · ${users.join(", ")}` : ""}`;
        });
        if (!kind) {
            this.note(section, `The playable defines no object kind “${object().kind}”: nothing is built.`);
        }
        this.textInput(section, "Name", () => object().name, (value) => host.edit(() => { object().name = value.trim(); }));
        if (kind?.models && kind.models.length > 0) {
            const models = kind.models;
            this.select(section, "Model", () => {
                const current = object().model;
                const options = models.map((model): [string, string] => [model, model]);
                return models.includes(current) ? options : [[current, current || "—"], ...options];
            }, () => object().model, (value) => { object().model = value; });
        }

        const mode = host.objectGizmoFor(object());
        const row = element("div", "cin-row cin-buttons");
        const modes: [ObjectGizmo, string, string][] = [["move", "Move", "Move gizmo"], ["rotate", "Rotate", "Rotate gizmo"]];
        if (scalable) modes.push(["scale", "Scale", "Scale gizmo (uniform)"]);
        for (const [value, label, title] of modes) {
            const button = this.button(label, `${title} (R cycles)`, () => host.setObjectGizmo(value));
            button.classList.toggle("cin-on", mode === value);
            row.appendChild(button);
        }
        section.appendChild(row);
        this.vector(section, attached ? "Offset from the node" : "Position", WORLD_AXES, () => object().position, (value) => { object().position = value; });
        if (attached) {
            const rotation = (): Vec3Tuple => object().attachRotation ?? [0, object().rotationY, 0];
            this.vector(section, "Rotation in the node's frame, °", WORLD_AXES, rotation, (value) => { object().attachRotation = value; }, 0.5);
        } else {
            const rotation = (): Vec3Tuple => [object().tilt?.[0] ?? 0, object().rotationY, object().tilt?.[1] ?? 0];
            this.vector(section, "Rotation, ° (Y heading, X/Z tilt)", WORLD_AXES, rotation, (value) => {
                object().rotationY = value[1];
                if (value[0] === 0 && value[2] === 0) delete object().tilt;
                else object().tilt = [value[0], value[2]];
            }, 0.5);
        }
        if (scalable) {
            this.number(section, "Scale", () => object().scale, (value) => { object().scale = Math.max(0.01, value); }, { step: 0.01, min: 0.01, digits: 3 });
        }
        if (object().keys.length > 0) {
            this.note(section, "The object has transform keys: during the cinematic its position and heading come from them, and the gizmo writes a key at the playhead.");
        }
        if (object().driveSpeed !== 0) {
            this.note(section, "The object drives: its position is where the drive starts.");
        }

        if (kind?.params && kind.params.length > 0) {
            const params = this.section("Parameters");
            this.params(params, kind.params, (key) => object().params?.[key], (key, value) => {
                (object().params ??= {})[key] = value;
            });
        }

        this.renderAttach(id);
        this.renderObjectTiming(id);
        this.renderObjectKeys(id);

        const end = element("div", "cin-row cin-buttons");
        end.append(this.button("Delete object", "Delete the object; events and keys that used it let go of it", () => host.deleteObject(id)));
        section.appendChild(end);
    }

    private renderAttach(id: string): void {
        const host = this.host;
        const object = () => host.config.objects.find((candidate) => candidate.id === id)!;
        const section = this.section("Held by");
        // An object cannot hang from itself or from anything that already hangs from it.
        const holdsSelf = (candidate: CinematicObject): boolean => {
            for (let current: CinematicObject | undefined = candidate, depth = 0; current && depth < 32; depth++) {
                if (current.id === id) return true;
                current = current.attachTo ? host.config.objects.find((o) => o.id === current!.attachTo) : undefined;
            }
            return false;
        };
        const nodesOf = (parentId: string): readonly string[] => {
            const parent = host.config.objects.find((candidate) => candidate.id === parentId);
            return (parent && host.player.cast.kindOf(parent.kind)?.nodes) ?? [];
        };
        this.select(section, "Holder", () => [["", "— (stands in the world)"], ...this.objectOptions((candidate) => !holdsSelf(candidate))],
            () => object().attachTo, (value) => {
                host.attachObject(object(), value, value ? object().attachNode || nodesOf(value)[0] || "" : "");
            }, true, false);
        if (object().attachTo) {
            const nodes = nodesOf(object().attachTo);
            if (nodes.length > 0) {
                this.select(section, "Node", () => {
                    const current = object().attachNode;
                    const options = nodes.map((node): [string, string] => [node, node]);
                    return nodes.includes(current) ? options : [[current, current || "—"], ...options];
                }, () => object().attachNode, (value) => host.attachObject(object(), object().attachTo, value), false, false);
            } else {
                this.textInput(section, "Node", () => object().attachNode, (value) => host.attachObject(object(), object().attachTo, value.trim()));
            }
        }
        this.note(section, "Attaching and detaching keep the object where it is on screen; it then moves with the node. Position and rotation become an offset in the node's frame.");
    }

    private renderObjectTiming(id: string): void {
        const host = this.host;
        const object = () => host.config.objects.find((candidate) => candidate.id === id)!;
        const visibility = this.section("Visibility");
        this.checkbox(visibility, "Shown in gameplay", () => object().visibleInGameplay, (value) => { object().visibleInGameplay = value; });
        this.number(visibility, "From, s", () => object().visibleFrom, (value) => { object().visibleFrom = value; }, { step: 0.01, min: 0, digits: 3 });
        this.number(visibility, "To, s (−1 = end)", () => object().visibleTo, (value) => { object().visibleTo = value < 0 ? -1 : value; },
            { step: 0.01, min: -1, digits: 3 });
        const row = element("div", "cin-row cin-buttons");
        row.append(
            this.button("From here", "Show from the playhead", () => host.edit(() => { object().visibleFrom = round(host.time, 3); })),
            this.button("To here", "Hide after the playhead", () => host.edit(() => { object().visibleTo = round(host.time, 3); })),
            this.button("Always", "Shown for the whole cinematic", () => host.edit(() => { object().visibleFrom = 0; object().visibleTo = -1; })),
        );
        visibility.appendChild(row);
        this.note(visibility, "The window is screen time of the cinematic.");

        const drive = this.section("Drive");
        this.number(drive, "Speed, m/s", () => object().driveSpeed, (value) => { object().driveSpeed = value; }, { step: 0.1, digits: 2 });
        this.number(drive, "From, world s", () => object().driveFrom, (value) => { object().driveFrom = value; }, { step: 0.01, digits: 3 });
        this.note(drive, "Moves along its facing on the world clock, so slow motion slows it with the projectile: a car passing under the shot. 0 = parked.");
    }

    private renderObjectKeys(id: string): void {
        const host = this.host;
        const object = () => host.config.objects.find((candidate) => candidate.id === id)!;
        const section = this.section("Transform keys");
        const byId = (keyId: string) => object().keys.find((key) => key.id === keyId);
        // Bound by id, not index: retiming a key re-sorts the list under the open fields.
        const write = (keyId: string, mutate: (key: TransformKey) => void) => {
            const key = byId(keyId);
            if (!key) return;
            mutate(key);
            object().keys.sort((a, b) => a.t - b.t);
        };
        for (const key of object().keys) {
            const keyId = key.id;
            const box = element("div", "cin-box");
            section.appendChild(box);
            const title = element("div", "cin-row");
            const buttons = element("span", "cin-inline");
            buttons.append(
                this.button("Go to", "Move the playhead to this key", () => host.seek(byId(keyId)?.t ?? 0)),
                this.button("✕", "Delete the key", () => {
                    host.edit(() => { object().keys = object().keys.filter((candidate) => candidate.id !== keyId); });
                    this.render();
                }),
            );
            title.append(element("b", "", keyId), buttons);
            box.appendChild(title);
            this.number(box, "Time, s", () => byId(keyId)?.t ?? 0, (value) => write(keyId, (k) => { k.t = Math.max(0, value); }), { step: 0.01, min: 0, digits: 3 });
            this.select(box, "Easing into it", () => Object.values(Ease).map((ease): [string, string] => [ease, EASE_LABELS[ease]]),
                () => byId(keyId)?.ease ?? Ease.Linear, (value) => write(keyId, (k) => { k.ease = value as Ease; }));
            this.vector(box, "Position", WORLD_AXES, () => byId(keyId)?.position ?? [0, 0, 0], (value) => write(keyId, (k) => { k.position = value; }));
            this.number(box, "Heading Y, °", () => byId(keyId)?.rotationY ?? 0, (value) => write(keyId, (k) => { k.rotationY = value; }),
                { step: 0.5, min: -720, max: 720, digits: 2 });
        }
        const row = element("div", "cin-row cin-buttons");
        row.append(this.button("+ Key here", "A key at the playhead with the object's current placement", () => this.addObjectKey(id)));
        section.appendChild(row);
        this.note(section, "Keys place the object over screen time, easing into each key from the one before. The first key also holds before it, the last after it.");
    }

    private addObjectKey(id: string): void {
        const host = this.host;
        const object = host.config.objects.find((candidate) => candidate.id === id);
        if (!object) return;
        const t = round(host.time, 3);
        if (object.keys.some((key) => Math.abs(key.t - t) < 1e-3)) {
            host.flash("There is a key at the playhead already", true);
            return;
        }
        const used = new Set(object.keys.map((key) => key.id));
        let n = object.keys.length + 1;
        while (used.has(`t${n}`)) n++;
        const root = object.attachTo ? null : host.player.cast.get(id)?.view.root;
        // The key starts where the object is shown now, minus any drive (the cast adds that on top).
        const placed = root && object.driveSpeed === 0 ? root : null;
        const position: Vec3Tuple = placed
            ? [round(placed.position.x), round(placed.position.y), round(placed.position.z)]
            : [...object.position];
        let heading = object.rotationY;
        if (placed && object.keys.length > 0) {
            const facing = new Vector3(0, 0, 1).applyQuaternion(placed.quaternion);
            heading = round(MathUtils.radToDeg(Math.atan2(facing.x, facing.z)), 2);
        }
        host.edit(() => {
            object.keys.push({ id: `t${n}`, t, position, rotationY: heading, ease: Ease.InOut });
            object.keys.sort((a, b) => a.t - b.t);
        });
        this.render();
    }

    // --- nothing selected ---------------------------------------------------------

    private renderOverview(): void {
        const host = this.host;
        const config = host.config;

        const help = this.section("Controls");
        const helpLines = element("div", "cin-help");
        help.appendChild(helpLines);
        for (const line of [
            "Right-drag + WASD/QE — fly (Shift faster, Alt slower), wheel — dolly",
            "Click the camera curve — scrub; double-click — new key",
            "Click a key — select; drag the gizmo — camera / look point",
            "Blue diamonds (■) — objects: drag the gizmo, R — move / rotate / scale",
            "A key's red dot — drag along the flight line",
            "Space — play · Tab — camera view · P — pilot · K — key here",
            "[ ] — neighbour keys · F — frame selection · Del — delete · Ctrl+Z / Ctrl+S",
        ]) {
            helpLines.appendChild(element("div", "", line));
        }

        const keys = this.section("Keys");
        const list = element("div", "cin-list");
        config.keys.forEach((key, index) => {
            const item = element("button", "cin-list-item");
            item.addEventListener("click", () => host.select({ kind: "key", index }));
            list.appendChild(item);
            this.refreshers.push(() => {
                const t = host.player.timeline.times[index] ?? 0;
                item.textContent = `${key.anchor ? "⚓ " : ""}${key.id} — ${t.toFixed(2)} s · ${rateLabel(key.slowmo)}`;
            });
        });
        keys.appendChild(list);
        this.info(keys, () => `Cinematic length: ${host.player.timeline.duration.toFixed(2)} s`);

        const events = this.section("Events");
        const eventList = element("div", "cin-list");
        for (const event of config.events) {
            const label = host.player.eventType(event.type)?.label ?? event.type;
            const item = element("button", "cin-list-item", `${event.trigger === EventTrigger.Time ? "◇" : "◆"} ${event.id} — ${label}${event.enabled ? "" : " · off"}`);
            item.addEventListener("click", () => host.select({ kind: "event", id: event.id }));
            eventList.appendChild(item);
        }
        events.appendChild(eventList);
        const eventTypes = host.player.host.eventTypes;
        if (eventTypes.length > 0) {
            this.adder(events, "+ Event", "A new event where the projectile is at the playhead",
                eventTypes.map((type): [string, string] => [type.type, type.label]), (value) => host.addEvent(value));
        } else {
            this.note(events, "The playable's cinematic host defines no event types.");
        }

        const objects = this.section("Objects");
        const objectList = element("div", "cin-list");
        for (const object of config.objects) {
            const item = element("button", "cin-list-item", `■ ${object.name || object.id}${object.attachTo ? ` → ${object.attachTo}` : ""}`);
            item.addEventListener("click", () => host.select({ kind: "object", id: object.id }));
            objectList.appendChild(item);
        }
        objects.appendChild(objectList);
        const kinds = host.player.host.objectKinds;
        if (kinds.length > 0) {
            this.adder(objects, "+ Object", "A new object where the projectile is at the playhead",
                kinds.map((kind): [string, string] => [kind.kind, kind.label]), (value) => host.addObject(value));
        } else {
            this.note(objects, "The playable's cinematic host defines no object kinds.");
        }

        const projectile = this.section("Projectile");
        const settings = () => config.projectile;
        this.number(projectile, "Speed, m/s", () => settings().speed, (value) => { settings().speed = Math.max(1, value); }, { step: 1, min: 1, digits: 0 });
        this.number(projectile, "Spin, turns/s", () => settings().spin, (value) => { settings().spin = value; }, { step: 0.1, digits: 2 });
        this.number(projectile, "Scale", () => settings().scale, (value) => { settings().scale = Math.max(0.01, value); }, { step: 0.05, digits: 2 });
        this.info(projectile, () => `Flight ${host.player.path.length.toFixed(1)} m in ${host.player.path.flightTime.toFixed(3)} world s`);
        this.note(projectile, "Flight points are the orange diamonds on the flight line: click one to move it with the gizmo.");

        this.renderVfxList();
        this.renderShakeList();
    }

    // --- shakes ---------------------------------------------------------------------

    private renderShakeList(): void {
        const host = this.host;
        const config = host.config;
        const section = this.section("Camera shakes");
        const list = element("div", "cin-list");
        for (const shake of config.shakes) {
            const item = element("button", "cin-list-item");
            item.addEventListener("click", () => host.select({ kind: "shake", id: shake.id }));
            list.appendChild(item);
            this.refreshers.push(() => {
                item.textContent = `〰 ${shake.id} — ${host.player.shakeStart(shake).toFixed(2)} s${shake.enabled ? "" : " · off"}`;
            });
        }
        section.appendChild(list);
        section.appendChild(this.button("+ Shake", "A camera shake at the playhead", () => this.addShake()));
        this.note(section, "The feel of the projectile passing close by something. A shake only moves the camera. On the timeline it is the orange zigzag: click to select, drag to move.");
    }

    private addShake(): void {
        const host = this.host;
        const config = host.config;
        const [keyId, offset] = this.keyAnchor();
        const shake: ShakeKey = {
            id: this.uniqueId("shake", config.shakes), enabled: true,
            key: keyId, t: offset, duration: 0.35,
            amplitude: 1.2, offset: 0.02, frequency: 18, attack: 0.15, roll: 0.5,
        };
        host.edit(() => { config.shakes.push(shake); });
        host.select({ kind: "shake", id: shake.id });
    }

    private renderShake(id: string): void {
        const host = this.host;
        const config = host.config;
        const get = () => config.shakes.find((shake) => shake.id === id)!;
        const section = this.section(`Shake “${id}”`);
        this.info(section, () => {
            const start = host.player.shakeStart(get());
            return `${start.toFixed(2)} – ${(start + get().duration).toFixed(2)} s on screen`;
        });
        this.checkbox(section, "Enabled", () => get().enabled, (value) => { get().enabled = value; });
        this.select(section, "From key", () => this.keyOptions(), () => get().key, (value) => { get().key = value; });
        this.number(section, "Offset, s", () => get().t, (value) => { get().t = value; }, { step: 0.01, digits: 3 });
        this.number(section, "Duration, s", () => get().duration, (value) => { get().duration = value; }, { step: 0.01, min: 0.01, digits: 3 });
        this.number(section, "Strength, °", () => get().amplitude, (value) => { get().amplitude = value; }, { step: 0.05, min: 0, digits: 2 });
        this.number(section, "Offset, m", () => get().offset, (value) => { get().offset = value; }, { step: 0.001, min: 0, digits: 3 });
        this.number(section, "Frequency, Hz", () => get().frequency, (value) => { get().frequency = value; }, { step: 0.5, min: 0, digits: 1 });
        this.number(section, "Attack (share)", () => get().attack, (value) => { get().attack = value; }, { step: 0.01, min: 0, max: 1, digits: 2 });
        this.number(section, "Roll (share of strength)", () => get().roll, (value) => { get().roll = value; }, { step: 0.05, min: 0, digits: 2 });
        const row = element("div", "cin-row cin-buttons");
        row.append(
            this.button("Go to", "Move the playhead to the start of the shake", () => host.seek(host.player.shakeStart(get()))),
            this.button("Here", "Move the start to the playhead (from the same key)", () => {
                const shake = get();
                host.edit(() => { shake.t = round(shake.t + host.time - host.player.shakeStart(shake), 4); });
            }),
            this.button("Delete", "Delete the shake (Delete)", () => {
                host.edit(() => { config.shakes = config.shakes.filter((shake) => shake.id !== id); });
                host.select(null);
            }),
        );
        section.appendChild(row);
        this.note(section, "Noise is a function of screen time, so the scrub and the game show the same frames. Strength is the peak pitch/yaw, offset the peak sideways/vertical shift. Attack is the share of the duration it takes to peak; then it fades.");
    }

    // --- screen effects -----------------------------------------------------------------

    private renderVfxList(): void {
        const host = this.host;
        const config = host.config;
        const section = this.section("Effects");
        const list = element("div", "cin-list");
        for (const vfx of config.vfx) {
            const item = element("button", "cin-list-item");
            item.addEventListener("click", () => host.select({ kind: "vfx", id: vfx.id }));
            list.appendChild(item);
            this.refreshers.push(() => {
                item.textContent = `✦ ${vfx.id} — ${VFX_LABELS[vfx.type] ?? vfx.type} · ${host.player.vfxStart(vfx).toFixed(2)} s${vfx.enabled ? "" : " · off"}`;
            });
        }
        section.appendChild(list);
        section.appendChild(this.button("+ Effect", "A screen effect at the playhead", () => {
            const [keyId, offset] = this.keyAnchor();
            const vfx: VfxKey = {
                id: this.uniqueId("vfx", config.vfx), type: VfxType.SpeedLines, enabled: true,
                key: keyId, t: offset, duration: 0.6,
                preset: BurstPreset.Sparks, anchor: PROJECTILE_ANCHOR, position: [0, 0, 0], intensity: 0.5,
            };
            host.edit(() => { config.vfx.push(vfx); });
            host.select({ kind: "vfx", id: vfx.id });
        }));
        this.note(section, "Bursts are particles in the scene; speed lines, vignette and flash are drawn over the cinematic camera. On the timeline they are the green bars.");
    }

    private renderVfx(id: string): void {
        const host = this.host;
        const config = host.config;
        const get = () => config.vfx.find((vfx) => vfx.id === id)!;
        const section = this.section(`Effect “${id}”`);
        this.info(section, () => `${host.player.vfxStart(get()).toFixed(2)} – ${host.player.vfxEnd(get()).toFixed(2)} s on screen`);
        this.checkbox(section, "Enabled", () => get().enabled, (value) => { get().enabled = value; });
        this.select(section, "Type", () => Object.values(VfxType).map((type): [string, string] => [type, VFX_LABELS[type]]),
            () => get().type, (value) => { get().type = value as VfxType; }, true);
        this.select(section, "From key", () => this.keyOptions(), () => get().key, (value) => { get().key = value; });
        this.number(section, "Offset, s", () => get().t, (value) => { get().t = value; }, { step: 0.01, digits: 3 });
        this.number(section, "Duration, s (−1 = end)", () => get().duration, (value) => { get().duration = value; }, { step: 0.01, min: -1, digits: 3 });
        this.number(section, "Intensity", () => get().intensity, (value) => { get().intensity = value; }, { step: 0.01, min: 0, digits: 2 });
        if (get().type === VfxType.Burst) {
            this.select(section, "Preset", () => Object.values(BurstPreset).map((preset): [string, string] => [preset, BURST_LABELS[preset]]),
                () => get().preset, (value) => { get().preset = value as BurstPreset; });
            this.select(section, "Where", () => [[PROJECTILE_ANCHOR, "On the projectile"], ["", "At a position"], ...this.objectOptions()],
                () => get().anchor, (value) => { get().anchor = value; }, true);
            if (!get().anchor) {
                this.vector(section, "Position", WORLD_AXES, () => get().position, (value) => { get().position = value; });
                const place = element("div", "cin-row cin-buttons");
                place.append(this.button("At the projectile now", "Position = where the projectile is at the playhead", () => {
                    const point = host.player.projectileAt(host.time, new Vector3());
                    host.edit(() => { get().position = [round(point.x), round(point.y), round(point.z)]; });
                }));
                section.appendChild(place);
            }
            this.note(section, "A burst starts at the effect's start and lives on the world clock: slow motion slows the debris too. Its duration is ignored.");
        }
        const row = element("div", "cin-row cin-buttons");
        row.append(
            this.button("Go to", "Move the playhead to the start of the effect", () => host.seek(host.player.vfxStart(get()))),
            this.button("Here", "Move the start to the playhead (from the same key)", () => {
                const vfx = get();
                host.edit(() => { vfx.t = round(vfx.t + host.time - host.player.vfxStart(vfx), 4); });
            }),
            this.button("Delete", "Delete the effect (Delete)", () => {
                host.edit(() => { config.vfx = config.vfx.filter((vfx) => vfx.id !== id); });
                host.select(null);
            }),
        );
        section.appendChild(row);
    }

    // --- shared -------------------------------------------------------------------------

    /** The key at or before the playhead and the playhead's offset from it, for things timed "after a key". */
    private keyAnchor(): [string, number] {
        const host = this.host;
        const times = host.player.timeline.times;
        let keyIndex = 0;
        while (keyIndex + 1 < times.length && times[keyIndex + 1] <= host.time) keyIndex++;
        return [host.config.keys[keyIndex]?.id ?? "", round(host.time - (times[keyIndex] ?? 0))];
    }

    private uniqueId(base: string, list: readonly { id: string }[]): string {
        const used = new Set(list.map((item) => item.id));
        for (let n = list.length + 1; ; n++) {
            const id = `${base}${n}`;
            if (!used.has(id)) return id;
        }
    }

    private keyOptions(): Options {
        return [["", "Start of the cinematic"], ...this.host.config.keys.map((key): [string, string] => [key.id, key.id])];
    }

    private objectOptions(filter: (object: CinematicObject) => boolean = () => true): Options {
        return this.host.config.objects.filter(filter).map((object): [string, string] => [object.id, object.name || object.id]);
    }

    /** Fields for a kind's or an event type's ParamSpec list; a missing value reads as the spec's default. */
    private params(
        parent: HTMLElement,
        specs: readonly ParamSpec[],
        get: (key: string) => number | string | undefined,
        set: (key: string, value: number | string) => void,
    ): void {
        for (const spec of specs) {
            const label = spec.label ?? spec.key;
            if (typeof spec.default === "number") {
                const step = spec.step ?? 0.01;
                const value = () => {
                    const current = get(spec.key);
                    return typeof current === "number" ? current : Number(spec.default);
                };
                this.number(parent, label, value, (next) => set(spec.key, next),
                    { step, min: spec.min, max: spec.max, digits: Math.max(2, digitsFor(step)) });
            } else if (spec.options && spec.options.length > 0) {
                const options = spec.options;
                this.select(parent, label, () => options.map((option): [string, string] => [option, option || "—"]),
                    () => String(get(spec.key) ?? spec.default), (next) => set(spec.key, next));
            } else {
                this.textInput(parent, label, () => String(get(spec.key) ?? spec.default),
                    (next) => this.host.edit(() => set(spec.key, next)));
            }
            if (spec.hint) this.note(parent, spec.hint);
        }
    }

    // --- fields -------------------------------------------------------------------

    private section(title: string): HTMLElement {
        const section = element("section", "cin-section");
        section.appendChild(element("h3", "", title));
        this.element.appendChild(section);
        return section;
    }

    private info(parent: HTMLElement, text: () => string): void {
        const node = element("div", "cin-info");
        parent.appendChild(node);
        this.refreshers.push(() => {
            const value = text();
            node.textContent = value;
            node.style.display = value ? "" : "none";
        });
    }

    private note(parent: HTMLElement, text: string): void {
        parent.appendChild(element("div", "cin-note", text));
    }

    private button(text: string, title: string, onClick: () => void, disabled = false): HTMLButtonElement {
        const button = element("button", "", text);
        button.title = title;
        button.disabled = disabled;
        button.addEventListener("click", onClick);
        return button;
    }

    /** A select of choices and a button that adds the chosen one. */
    private adder(parent: HTMLElement, text: string, title: string, options: Options, add: (value: string) => void): void {
        const row = element("div", "cin-row");
        const select = element("select");
        for (const [value, label] of options) {
            const option = element("option", "", label);
            option.value = value;
            select.appendChild(option);
        }
        row.append(select, this.button(text, title, () => add(select.value)));
        parent.appendChild(row);
    }

    private row(parent: HTMLElement, label: string): HTMLDivElement {
        const row = element("div", "cin-row");
        row.appendChild(element("label", "", label));
        parent.appendChild(row);
        return row;
    }

    private number(parent: HTMLElement, label: string, get: () => number, set: (value: number) => void, options: NumberOptions = {}): void {
        const row = this.row(parent, label);
        this.numberInput(row, row.firstElementChild as HTMLElement, get, set, options);
    }

    // The label scrubs: drag it sideways to change the value.
    private numberInput(
        row: HTMLElement,
        handle: HTMLElement,
        get: () => number,
        set: (value: number) => void,
        options: NumberOptions,
    ): HTMLInputElement {
        const { step = 0.01, min = -Infinity, max = Infinity, digits = 3 } = options;
        const input = element("input");
        input.type = "number";
        input.step = String(step);
        row.appendChild(input);
        const clamp = (value: number) => round(MathUtils.clamp(value, min, max), digits);
        input.addEventListener("change", () => {
            const value = Number(input.value);
            if (Number.isFinite(value)) this.host.edit(() => set(clamp(value)));
        });
        handle.classList.add("cin-scrub");
        handle.addEventListener("pointerdown", (event) => {
            if (options.disabled?.()) return;
            event.preventDefault();
            handle.setPointerCapture(event.pointerId);
            const start = get();
            const startX = event.clientX;
            this.host.beginEdit();
            const move = (moveEvent: PointerEvent) => {
                const fine = moveEvent.altKey ? 0.1 : moveEvent.shiftKey ? 10 : 1;
                this.host.live(() => set(clamp(start + (moveEvent.clientX - startX) * step * fine)));
            };
            const up = () => {
                handle.removeEventListener("pointermove", move);
                handle.removeEventListener("pointerup", up);
                handle.removeEventListener("pointercancel", up);
                this.host.commitEdit();
            };
            handle.addEventListener("pointermove", move);
            handle.addEventListener("pointerup", up);
            handle.addEventListener("pointercancel", up);
        });
        this.refreshers.push(() => {
            input.disabled = options.disabled?.() ?? false;
            if (!isFocused(input)) input.value = String(round(get(), digits));
        });
        return input;
    }

    private vector(parent: HTMLElement, label: string, axes: readonly string[], get: () => Vec3Tuple, set: (value: Vec3Tuple) => void, step = 0.01): void {
        parent.appendChild(element("div", "cin-label-row", label));
        const row = element("div", "cin-vector");
        parent.appendChild(row);
        for (let axis = 0; axis < 3; axis++) {
            const cell = element("div", "cin-vector-cell");
            const name = element("span", "", axes[axis]);
            cell.appendChild(name);
            row.appendChild(cell);
            this.numberInput(cell, name, () => get()[axis], (value) => {
                const next = [...get()] as Vec3Tuple;
                next[axis] = value;
                set(next);
            }, { step, digits: 3 });
        }
    }

    /**
     * `wrap` = false when `set` records its own history step (it calls `host.edit` itself);
     * `rerender` rebuilds the panel after a change that shows or hides fields.
     */
    private select(
        parent: HTMLElement,
        label: string,
        options: () => Options,
        get: () => string,
        set: (value: string) => void,
        rerender = false,
        wrap = true,
    ): void {
        const row = this.row(parent, label);
        const select = element("select");
        for (const [value, text] of options()) {
            const option = element("option", "", text);
            option.value = value;
            select.appendChild(option);
        }
        select.addEventListener("change", () => {
            if (wrap) this.host.edit(() => set(select.value));
            else set(select.value);
            if (rerender) this.render();
        });
        row.appendChild(select);
        this.refreshers.push(() => {
            if (!isFocused(select)) select.value = get();
        });
    }

    private checkbox(parent: HTMLElement, label: string, get: () => boolean, set: (value: boolean) => void): void {
        const row = this.row(parent, label);
        const input = element("input");
        input.type = "checkbox";
        input.addEventListener("change", () => this.host.edit(() => set(input.checked)));
        row.appendChild(input);
        this.refreshers.push(() => { input.checked = get(); });
    }

    private textInput(parent: HTMLElement, label: string, get: () => string, set: (value: string) => void): void {
        const row = this.row(parent, label);
        const input = element("input");
        input.type = "text";
        input.addEventListener("change", () => set(input.value));
        row.appendChild(input);
        this.refreshers.push(() => {
            if (!isFocused(input)) input.value = get();
        });
    }

    private slowmo(parent: HTMLElement, get: () => number, set: (value: number) => void): void {
        const row = this.row(parent, "Slow motion");
        const slider = element("input");
        slider.type = "range";
        slider.min = "0";
        slider.max = "1000";
        slider.className = "cin-slider";
        row.appendChild(slider);
        const input = this.numberInput(row, row.firstElementChild as HTMLElement, get, set, { step: 0.001, min: 0, max: 1, digits: 4 });
        input.classList.add("cin-short");
        slider.addEventListener("pointerdown", () => this.host.beginEdit());
        slider.addEventListener("input", () => this.host.live(() => set(sliderToRate(Number(slider.value)))));
        slider.addEventListener("change", () => this.host.commitEdit());

        const stops = element("div", "cin-row cin-buttons cin-stops");
        for (const [text, value] of SLOWMO_STOPS) {
            stops.appendChild(this.button(text, value === 0 ? "Full freeze: the projectile stands still" : `Slow motion ×${value}`, () => this.host.edit(() => set(value))));
        }
        parent.appendChild(stops);
        this.refreshers.push(() => {
            if (!isFocused(slider)) slider.value = String(rateToSlider(get()));
        });
    }

    private curve(
        parent: HTMLElement,
        get: () => Bezier,
        set: (curve: Bezier) => void,
        presets: readonly CurvePreset[],
        ends?: () => [number, number],
    ): void {
        const widget = new CurveWidget({
            get,
            begin: () => this.host.beginEdit(),
            live: (curve) => this.host.live(() => set(curve)),
            commit: () => this.host.commitEdit(),
            ends,
        }, presets);
        parent.appendChild(widget.element);
        this.curves.push(widget);
    }
}
