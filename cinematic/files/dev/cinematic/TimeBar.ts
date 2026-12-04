import { MathUtils } from "three";
import { MIN_SEGMENT } from "../../src/kit/cinematic/ShotTimeline";
import { EventTrigger } from "../../src/kit/cinematic/types";
import { EditorHost } from "./Host";
import { MOVE_COLORS } from "./SceneHelpers";

const HEIGHT = 148;
const PAD = 16;
const RULER = 18;
const KEYS_TOP = 18;
const KEYS_BOTTOM = 44;
const GRAPH_TOP = 48;
const GRAPH_BOTTOM = 96;
const EVENTS_Y = 106;
const VFX_TOP = 116;
const VFX_LANE = 7;
const VFX_HEIGHT = 5;
const SHAKES_Y = 138;
const KEY_HIT_PX = 8;

function rateY(rate: number): number {
    const level = rate <= 0 ? 0 : MathUtils.clamp((Math.log10(rate) + 3) / 3, 0.04, 1);
    return GRAPH_BOTTOM - level * (GRAPH_BOTTOM - GRAPH_TOP);
}

function hex(color: number): string {
    return `#${color.toString(16).padStart(6, "0")}`;
}

type Drag =
    | { kind: "scrub" }
    | { kind: "key"; index: number; startX: number; startDuration: number; scale: number }
    | { kind: "shake"; id: string; startX: number; startT: number; scale: number }
    | { kind: "vfx"; id: string; startX: number; startT: number; scale: number }
    | { kind: "event"; id: string };

/**
 * The strip under the scene: screen time left to right, the keys, the
 * projectile's slow motion (log scale, freezes tinted), the events, the
 * screen effects and the shakes. Click or drag to scrub, drag a key to retime
 * the stretch into it (everything after slides along), drag an event, an
 * effect or a shake to move it, double-click to add a key.
 */
export class TimeBar {
    readonly element = document.createElement("div");
    private readonly canvas = document.createElement("canvas");
    private readonly context: CanvasRenderingContext2D;
    private width = 0;
    private drag: Drag | null = null;

    constructor(private readonly host: EditorHost) {
        this.element.className = "cin-timebar";
        this.element.appendChild(this.canvas);
        this.context = this.canvas.getContext("2d")!;
        this.canvas.addEventListener("pointerdown", this.onDown);
        this.canvas.addEventListener("pointermove", this.onMove);
        this.canvas.addEventListener("pointerup", this.onUp);
        this.canvas.addEventListener("pointercancel", this.onUp);
        this.canvas.addEventListener("dblclick", (event) => this.host.addKeyAt(this.timeAt(event.clientX)));
    }

    private get duration(): number {
        return Math.max(0.001, this.host.player.timeline.duration);
    }

    private get scale(): number {
        return (this.width - PAD * 2) / this.duration;
    }

    private x(t: number, scale = this.scale): number {
        return PAD + t * scale;
    }

    private timeAt(clientX: number): number {
        const rect = this.canvas.getBoundingClientRect();
        return MathUtils.clamp(((clientX - rect.left - PAD) / (rect.width - PAD * 2)) * this.duration, 0, this.duration);
    }

    draw(): void {
        const rect = this.element.getBoundingClientRect();
        const ratio = window.devicePixelRatio || 1;
        const width = Math.max(100, Math.floor(rect.width));
        if (this.width !== width || this.canvas.height !== HEIGHT * ratio) {
            this.width = width;
            this.canvas.width = width * ratio;
            this.canvas.height = HEIGHT * ratio;
            this.canvas.style.width = `${width}px`;
            this.canvas.style.height = `${HEIGHT}px`;
        }
        const g = this.context;
        g.setTransform(ratio, 0, 0, ratio, 0, 0);
        g.clearRect(0, 0, width, HEIGHT);

        const { player, config, selection } = this.host;
        const timeline = player.timeline;
        const duration = this.duration;
        const scale = this.scale;

        // Ruler.
        g.fillStyle = "#8892a6";
        g.font = "10px system-ui, sans-serif";
        g.textAlign = "center";
        const tick = duration > 20 ? 2 : duration > 8 ? 1 : 0.5;
        for (let t = 0; t <= duration + 1e-6; t += tick) {
            const x = this.x(t, scale);
            g.fillRect(x, RULER - 5, 1, 5);
            g.fillText(`${+t.toFixed(1)}`, x, RULER - 7);
        }

        // Slow motion: freezes tinted, the rate as a filled log curve.
        g.fillStyle = "#11141a";
        g.fillRect(PAD, GRAPH_TOP, width - PAD * 2, GRAPH_BOTTOM - GRAPH_TOP);
        for (let i = 1; i < config.keys.length; i++) {
            if (config.keys[i - 1].slowmo <= 0 && config.keys[i].slowmo <= 0) {
                const a = this.x(timeline.times[i - 1], scale);
                const b = this.x(timeline.times[i], scale);
                g.fillStyle = "rgba(120, 200, 255, 0.16)";
                g.fillRect(a, GRAPH_TOP, b - a, GRAPH_BOTTOM - GRAPH_TOP);
                g.fillStyle = "#9fd8ff";
                g.textAlign = "center";
                g.fillText("❄ FREEZE", (a + b) / 2, GRAPH_TOP + 11);
            }
        }
        g.beginPath();
        g.moveTo(PAD, GRAPH_BOTTOM);
        const steps = Math.max(2, Math.floor(width - PAD * 2));
        for (let i = 0; i <= steps; i++) {
            const t = (i / steps) * duration;
            g.lineTo(this.x(t, scale), rateY(timeline.rateAt(t)));
        }
        g.lineTo(this.x(duration, scale), GRAPH_BOTTOM);
        g.closePath();
        g.fillStyle = "rgba(255, 122, 217, 0.25)";
        g.fill();
        g.strokeStyle = "#ff7ad9";
        g.lineWidth = 1.5;
        g.stroke();
        g.fillStyle = "#596173";
        g.textAlign = "left";
        g.fillText("×1", 2, GRAPH_TOP + 8);
        g.fillText("0", 4, GRAPH_BOTTOM);

        // Keys: a diamond each, coloured by how the camera arrives.
        const selectedKey = selection?.kind === "key" ? selection.index : -1;
        g.textAlign = "center";
        g.lineWidth = 1;
        for (let index = 0; index < config.keys.length; index++) {
            const key = config.keys[index];
            const x = this.x(timeline.times[index], scale);
            g.strokeStyle = "rgba(255,255,255,0.08)";
            g.beginPath();
            g.moveTo(x + 0.5, KEYS_BOTTOM);
            g.lineTo(x + 0.5, SHAKES_Y + 6);
            g.stroke();
            g.fillStyle = index === selectedKey ? "#ffffff" : hex(MOVE_COLORS[key.move]);
            g.beginPath();
            g.moveTo(x, KEYS_BOTTOM - 14);
            g.lineTo(x + 6, KEYS_BOTTOM - 8);
            g.lineTo(x, KEYS_BOTTOM - 2);
            g.lineTo(x - 6, KEYS_BOTTOM - 8);
            g.closePath();
            g.fill();
            g.fillStyle = index === selectedKey ? "#ffffff" : "#c9d1e0";
            g.fillText(`${key.anchor ? "⚓" : ""}${key.id}`, x, KEYS_TOP + 8);
        }

        // Events: filled for a distance trigger, hollow for a time trigger.
        const selectedEvent = selection?.kind === "event" ? selection.id : "";
        g.textAlign = "left";
        for (const event of config.events) {
            const x = this.x(player.eventTime(event), scale);
            const color = event.id === selectedEvent ? "#ffffff" : event.enabled ? "#ffe066" : "#5a5f6b";
            g.beginPath();
            g.moveTo(x, EVENTS_Y - 6);
            g.lineTo(x + 5, EVENTS_Y + 2);
            g.lineTo(x - 5, EVENTS_Y + 2);
            g.closePath();
            if (event.trigger === EventTrigger.Distance) {
                g.fillStyle = color;
                g.fill();
            } else {
                g.strokeStyle = color;
                g.lineWidth = 1.5;
                g.stroke();
            }
            g.fillStyle = color;
            g.fillText(event.id, x + 7, EVENTS_Y + 2);
        }

        // Screen effects.
        const selectedVfx = selection?.kind === "vfx" ? selection.id : "";
        for (let index = 0; index < config.vfx.length; index++) {
            const vfx = config.vfx[index];
            const start = this.x(player.vfxStart(vfx), scale);
            const end = this.x(player.vfxEnd(vfx), scale);
            g.fillStyle = vfx.id === selectedVfx ? "#ffffff" : vfx.enabled ? "rgba(125, 255, 155, 0.35)" : "rgba(90, 95, 107, 0.5)";
            g.fillRect(start, VFX_TOP + (index % 2) * VFX_LANE, Math.max(2, end - start), VFX_HEIGHT);
        }

        // Camera shakes: a zigzag over the stretch they last.
        const selectedShake = selection?.kind === "shake" ? selection.id : "";
        for (const shake of config.shakes) {
            const start = this.x(player.shakeStart(shake), scale);
            const end = Math.max(start + 2, this.x(player.shakeStart(shake) + shake.duration, scale));
            const selected = shake.id === selectedShake;
            g.strokeStyle = selected ? "#ffffff" : shake.enabled ? "#ffa64d" : "#5a5f6b";
            g.lineWidth = selected ? 2 : 1.5;
            g.beginPath();
            g.moveTo(start, SHAKES_Y);
            for (let x = start, up = true; x < end; x += 3, up = !up) {
                g.lineTo(Math.min(x + 3, end), SHAKES_Y + (up ? -4 : 4));
            }
            g.stroke();
            g.fillStyle = g.strokeStyle;
            g.fillRect(start - 1, SHAKES_Y - 6, 2, 12);
        }

        // Playhead.
        const x = this.x(this.host.time, scale);
        g.fillStyle = "#ffffff";
        g.fillRect(x - 0.5, 0, 1.5, HEIGHT);
    }

    private keyAt(clientX: number, clientY: number): number {
        const rect = this.canvas.getBoundingClientRect();
        const y = clientY - rect.top;
        if (y > KEYS_BOTTOM + 2) return -1;
        const times = this.host.player.timeline.times;
        let best = -1;
        let bestDistance = KEY_HIT_PX;
        for (let i = 0; i < times.length; i++) {
            const distance = Math.abs(rect.left + this.x(times[i]) - clientX);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = i;
            }
        }
        return best;
    }

    private eventAt(clientX: number, clientY: number): string | null {
        const rect = this.canvas.getBoundingClientRect();
        if (Math.abs(clientY - rect.top - EVENTS_Y) > 9) return null;
        for (const event of this.host.config.events) {
            if (Math.abs(rect.left + this.x(this.host.player.eventTime(event)) - clientX) < 7) return event.id;
        }
        return null;
    }

    private vfxAt(clientX: number, clientY: number): string | null {
        const rect = this.canvas.getBoundingClientRect();
        const y = clientY - rect.top;
        const { player, config } = this.host;
        for (let index = 0; index < config.vfx.length; index++) {
            const vfx = config.vfx[index];
            const top = VFX_TOP + (index % 2) * VFX_LANE;
            if (y < top - 1 || y > top + VFX_HEIGHT + 1) continue;
            const start = rect.left + this.x(player.vfxStart(vfx));
            const end = Math.max(start + 2, rect.left + this.x(player.vfxEnd(vfx)));
            if (clientX > start - 3 && clientX < end + 3) return vfx.id;
        }
        return null;
    }

    private shakeAt(clientX: number, clientY: number): string | null {
        const rect = this.canvas.getBoundingClientRect();
        if (Math.abs(clientY - rect.top - SHAKES_Y) > 8) return null;
        const player = this.host.player;
        for (const shake of this.host.config.shakes) {
            const start = rect.left + this.x(player.shakeStart(shake));
            const end = Math.max(start, rect.left + this.x(player.shakeStart(shake) + shake.duration));
            if (clientX > start - 5 && clientX < end + 2) return shake.id;
        }
        return null;
    }

    private readonly onDown = (event: PointerEvent): void => {
        if (event.button !== 0) return;
        this.canvas.setPointerCapture(event.pointerId);
        const host = this.host;
        const key = this.keyAt(event.clientX, event.clientY);
        if (key >= 0) {
            host.select({ kind: "key", index: key });
            const config = host.config.keys[key];
            if (key > 0 && !config.anchor) {
                host.beginEdit();
                this.drag = { kind: "key", index: key, startX: event.clientX, startDuration: config.duration, scale: this.scale };
            }
            return;
        }
        const shakeId = this.shakeAt(event.clientX, event.clientY);
        const shake = shakeId ? host.config.shakes.find((candidate) => candidate.id === shakeId) : undefined;
        if (shake) {
            host.select({ kind: "shake", id: shake.id });
            host.beginEdit();
            this.drag = { kind: "shake", id: shake.id, startX: event.clientX, startT: shake.t, scale: this.scale };
            return;
        }
        const vfxId = this.vfxAt(event.clientX, event.clientY);
        const vfx = vfxId ? host.config.vfx.find((candidate) => candidate.id === vfxId) : undefined;
        if (vfx) {
            host.select({ kind: "vfx", id: vfx.id });
            host.beginEdit();
            this.drag = { kind: "vfx", id: vfx.id, startX: event.clientX, startT: vfx.t, scale: this.scale };
            return;
        }
        const id = this.eventAt(event.clientX, event.clientY);
        if (id) {
            host.select({ kind: "event", id });
            host.beginEdit();
            this.drag = { kind: "event", id };
            return;
        }
        this.drag = { kind: "scrub" };
        host.seek(this.timeAt(event.clientX));
    };

    private readonly onMove = (event: PointerEvent): void => {
        const drag = this.drag;
        if (!drag) return;
        const host = this.host;
        switch (drag.kind) {
            case "scrub":
                host.seek(this.timeAt(event.clientX));
                return;
            case "shake":
            case "vfx": {
                const t = Math.round((drag.startT + (event.clientX - drag.startX) / drag.scale) * 1000) / 1000;
                host.live(() => {
                    const list: readonly { id: string; t: number }[] = drag.kind === "shake" ? host.config.shakes : host.config.vfx;
                    const item = list.find((candidate) => candidate.id === drag.id);
                    if (item) item.t = t;
                });
                return;
            }
            case "event": {
                // A distance event lands where the projectile is at the time under the pointer.
                const t = this.timeAt(event.clientX);
                host.live(() => {
                    const target = host.config.events.find((candidate) => candidate.id === drag.id);
                    if (!target) return;
                    const at = target.trigger === EventTrigger.Distance ? host.player.timeline.distanceAt(t) : t;
                    target.at = Math.round(at * 1000) / 1000;
                });
                return;
            }
            case "key": {
                const duration = Math.max(MIN_SEGMENT, drag.startDuration + (event.clientX - drag.startX) / drag.scale);
                host.live(() => {
                    host.config.keys[drag.index].duration = Math.round(duration * 1000) / 1000;
                });
                return;
            }
        }
    };

    private readonly onUp = (): void => {
        if (this.drag && this.drag.kind !== "scrub") this.host.commitEdit();
        this.drag = null;
    };
}
