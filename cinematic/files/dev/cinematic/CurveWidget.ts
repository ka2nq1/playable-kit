import { MathUtils } from "three";
import { sampleBezier } from "../../src/kit/cinematic/easing";
import type { Bezier } from "../../src/kit/cinematic/types";

export interface CurvePreset {
    readonly name: string;
    readonly curve: Bezier;
}

export const SLOWMO_PRESETS: readonly CurvePreset[] = [
    { name: "Smooth", curve: [0.42, 0, 0.58, 1] },
    { name: "Linear", curve: [0, 0, 1, 1] },
    { name: "Sharp start", curve: [0.05, 0.85, 0.25, 1] },
    { name: "Sharp end", curve: [0.75, 0, 0.95, 0.15] },
];

export const MOVE_PRESETS: readonly CurvePreset[] = [
    { name: "Smooth", curve: [0.42, 0, 0.58, 1] },
    { name: "Linear", curve: [0, 0, 1, 1] },
    { name: "Ease in", curve: [0.55, 0, 1, 0.45] },
    { name: "Ease out", curve: [0, 0.55, 0.45, 1] },
];

export interface CurveBinding {
    get(): Bezier;
    begin(): void;
    live(curve: Bezier): void;
    commit(): void;
    // The values at both ends, drawn on a log scale (slow motion); null draws
    // plain 0..1 progress.
    ends?(): [number, number] | null;
}

const WIDTH = 264;
const HEIGHT = 120;
const PAD = 12;
const HANDLE_RADIUS = 6;
const Y_MIN = -0.5;
const Y_MAX = 1.5;

function rateY(rate: number): number {
    // 0 sits on the floor, 0.001..1 spread over a log scale.
    if (rate <= 0) {
        return 0;
    }
    return MathUtils.clamp((Math.log10(rate) + 3) / 3, 0.04, 1);
}

function rateLabel(rate: number): string {
    return rate <= 0 ? "freeze" : `×${+rate.toFixed(4)}`;
}

/**
 * A cubic-bezier editor: two handles shape the change between the values at
 * the ends of a stretch. For slow motion the graph is the real rate curve on
 * a log scale, so a freeze and how fast it lets go read directly.
 */
export class CurveWidget {
    readonly element = document.createElement("div");
    private readonly canvas = document.createElement("canvas");
    private readonly context: CanvasRenderingContext2D;
    private dragging = -1;

    constructor(private readonly binding: CurveBinding, presets: readonly CurvePreset[]) {
        this.element.className = "cin-curve";
        const ratio = window.devicePixelRatio || 1;
        this.canvas.width = WIDTH * ratio;
        this.canvas.height = HEIGHT * ratio;
        this.canvas.style.width = `${WIDTH}px`;
        this.canvas.style.height = `${HEIGHT}px`;
        this.context = this.canvas.getContext("2d")!;
        this.context.scale(ratio, ratio);
        this.element.appendChild(this.canvas);

        const row = document.createElement("div");
        row.className = "cin-presets";
        for (const preset of presets) {
            const button = document.createElement("button");
            button.textContent = preset.name;
            button.addEventListener("click", () => {
                binding.begin();
                binding.live([...preset.curve] as Bezier);
                binding.commit();
            });
            row.appendChild(button);
        }
        this.element.appendChild(row);

        this.canvas.addEventListener("pointerdown", this.onDown);
        this.canvas.addEventListener("pointermove", this.onMove);
        this.canvas.addEventListener("pointerup", this.onUp);
        this.canvas.addEventListener("pointercancel", this.onUp);
        this.draw();
    }

    draw(): void {
        const g = this.context;
        const curve = this.binding.get();
        const ends = this.binding.ends?.() ?? null;
        g.clearRect(0, 0, WIDTH, HEIGHT);
        g.fillStyle = "#15181f";
        g.fillRect(0, 0, WIDTH, HEIGHT);

        g.strokeStyle = "#2a303c";
        g.lineWidth = 1;
        g.strokeRect(PAD + 0.5, this.y(1) + 0.5, WIDTH - PAD * 2, this.y(0) - this.y(1));

        // The value (rate) curve itself.
        g.beginPath();
        for (let i = 0; i <= 64; i++) {
            const x = i / 64;
            const eased = sampleBezier(x, curve);
            const y = ends ? rateY(Math.max(0, ends[0] + (ends[1] - ends[0]) * eased)) : eased;
            if (i === 0) g.moveTo(this.x(x), this.y(y)); else g.lineTo(this.x(x), this.y(y));
        }
        if (ends) {
            g.lineTo(this.x(1), this.y(0));
            g.lineTo(this.x(0), this.y(0));
            g.closePath();
            g.fillStyle = "rgba(255, 122, 217, 0.18)";
            g.fill();
        }
        g.strokeStyle = "#ff7ad9";
        g.lineWidth = 2;
        g.stroke();

        // Handles, drawn in bezier space.
        g.strokeStyle = "#8892a6";
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(this.x(0), this.y(0));
        g.lineTo(this.x(curve[0]), this.y(curve[1]));
        g.moveTo(this.x(1), this.y(1));
        g.lineTo(this.x(curve[2]), this.y(curve[3]));
        g.stroke();
        for (const [hx, hy] of [[curve[0], curve[1]], [curve[2], curve[3]]]) {
            g.beginPath();
            g.arc(this.x(hx), this.y(hy), HANDLE_RADIUS, 0, Math.PI * 2);
            g.fillStyle = "#ffffff";
            g.fill();
        }

        if (ends) {
            g.fillStyle = "#c9d1e0";
            g.font = "11px system-ui, sans-serif";
            g.textAlign = "left";
            g.fillText(rateLabel(ends[0]), 4, HEIGHT - 2);
            g.textAlign = "right";
            g.fillText(rateLabel(ends[1]), WIDTH - 4, 11);
        }
    }

    private x(value: number): number {
        return PAD + value * (WIDTH - PAD * 2);
    }

    private y(value: number): number {
        const span = HEIGHT - PAD * 2;
        // The box shows 0..1; handles may leave it, clamped to the canvas.
        return MathUtils.clamp(PAD + (1 - value) * span * 0.8 + span * 0.1, 2, HEIGHT - 2);
    }

    private fromScreen(clientX: number, clientY: number): [number, number] {
        const rect = this.canvas.getBoundingClientRect();
        const span = HEIGHT - PAD * 2;
        const x = (clientX - rect.left - PAD) / (WIDTH - PAD * 2);
        const y = 1 - (clientY - rect.top - PAD - span * 0.1) / (span * 0.8);
        return [MathUtils.clamp(x, 0, 1), MathUtils.clamp(y, Y_MIN, Y_MAX)];
    }

    private readonly onDown = (event: PointerEvent): void => {
        const curve = this.binding.get();
        const rect = this.canvas.getBoundingClientRect();
        const px = event.clientX - rect.left;
        const py = event.clientY - rect.top;
        const d1 = Math.hypot(px - this.x(curve[0]), py - this.y(curve[1]));
        const d2 = Math.hypot(px - this.x(curve[2]), py - this.y(curve[3]));
        this.dragging = d1 <= d2 ? 0 : 1;
        this.canvas.setPointerCapture(event.pointerId);
        this.binding.begin();
        this.onMove(event);
    };

    private readonly onMove = (event: PointerEvent): void => {
        if (this.dragging < 0) {
            return;
        }
        const [x, y] = this.fromScreen(event.clientX, event.clientY);
        const curve = [...this.binding.get()] as Bezier;
        curve[this.dragging * 2] = Math.round(x * 1000) / 1000;
        curve[this.dragging * 2 + 1] = Math.round(y * 1000) / 1000;
        this.binding.live(curve);
    };

    private readonly onUp = (): void => {
        if (this.dragging < 0) {
            return;
        }
        this.dragging = -1;
        this.binding.commit();
    };
}
