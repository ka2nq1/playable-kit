/**
 * Lab wrapper for {@link CandleVfx}: the stand-in candle on the pit floor, looping burn → shot →
 * smoke → relight, with the camera pulled in close — the candle is a few centimetres tall and the
 * lab's presets frame a fire pit metres across.
 *
 * Flame and blow-out sliders land on the next frame (they are read every pose); smoke and candle
 * sliders re-bake through `applyConfig()`. "Copy JSON" exports the config in the shape of
 * `candle-vfx.json`.
 */

import { CandleVfx } from "../../vfx/effects/candle";
import type { CandleSmokeConfig } from "../../vfx/effects/candle/config";
import rawConfig from "../../vfx/effects/candle/candle-vfx.json";
import type { LabEffectContext, LabEffectHandle } from "../registry";
import type { ControlPanel } from "../ui/ControlPanel";

type SmokeNumber = { [K in keyof CandleSmokeConfig]: CandleSmokeConfig[K] extends number ? K : never }[keyof CandleSmokeConfig];

const CAMERA = { position: [0.17, 0.1, 0.24], target: [0, 0.055, 0] } as const;

export function createCandleLabEffect(ctx: LabEffectContext): LabEffectHandle {
    const candle = new CandleVfx(rawConfig);
    candle.start();
    const cfg = candle.config;

    // The pit's glow would light the whole frame orange and drown a candle flame; it comes back in dispose.
    const restoreGlow = ctx.environment.glow;
    ctx.environment.glow = 0.06;

    const frame = () => {
        ctx.app.camera.position.set(CAMERA.position[0], CAMERA.position[1], CAMERA.position[2]);
        ctx.app.controls.target.set(CAMERA.target[0], CAMERA.target[1], CAMERA.target[2]);
        ctx.app.controls.update();
    };
    frame();

    const apply = () => candle.applyConfig();

    return {
        object3d: candle.object3d,
        debug: { candle, config: cfg },

        update(dt: number) {
            candle.update(dt);
        },

        statsLine() {
            return `<span>flame</span> ${candle.blown ? "out" : "lit"} <span>·</span> <span>live (flame + smoke)</span> ${candle.activeCount} <span>·</span> <span>draw calls</span> 5`;
        },

        dispose() {
            ctx.environment.glow = restoreGlow;
            candle.dispose();
        },

        buildControls(panel: ControlPanel) {
            const b = cfg.blowout;
            const f = cfg.flame;
            const s = cfg.smoke;
            const c = cfg.candle;
            const d = cfg.demo;

            const main = panel.folder("Candle");
            main.toggle("Enabled", () => candle.enabled, (v) => (candle.enabled = v));
            main.buttons(
                { label: "Blow out", onClick: () => candle.blowOut(), primary: true },
                { label: "Relight", onClick: () => candle.reset() },
            );
            main.buttons(
                { label: "Loop", onClick: () => candle.start() },
                { label: "Stop loop", onClick: () => candle.stop() },
                { label: "Frame", onClick: frame },
            );
            main.readout("Flame", () => (candle.blown ? "out" : "lit"));

            const blow = panel.folder("Blow-out");
            blow.slider("Bullet yaw, deg", { min: -180, max: 180, step: 1 }, () => b.yaw, (v) => (b.yaw = v));
            blow.slider("Candle bend, deg", { min: 0, max: 120, step: 1 }, () => b.candleBendAngle, (v) => (b.candleBendAngle = v));
            blow.slider("Candle arc", { min: 0, max: 1, step: 0.01 }, () => b.candleBendArc, (v) => (b.candleBendArc = v));
            blow.slider("Candle return, s", { min: 0, max: 3, step: 0.01 }, () => b.candleReturnTime, (v) => (b.candleReturnTime = v));
            blow.slider("Flame bend, deg", { min: 0, max: 120, step: 1 }, () => b.bendAngle, (v) => (b.bendAngle = v));
            blow.slider("Flame arc", { min: 0, max: 1, step: 0.01 }, () => b.bendArc, (v) => (b.bendArc = v));
            blow.slider("Bend time, s", { min: 0, max: 1, step: 0.001 }, () => b.bendTime, (v) => (b.bendTime = v));
            blow.slider("Stretch", { min: 0, max: 2, step: 0.01 }, () => b.bendStretch, (v) => (b.bendStretch = v));
            blow.slider("Fade start, s", { min: 0, max: 1, step: 0.005 }, () => b.fadeStart, (v) => (b.fadeStart = v));
            blow.slider("Fade time, s", { min: 0, max: 1, step: 0.005 }, () => b.fadeTime, (v) => (b.fadeTime = v));
            blow.slider("Smoke / screen s", { min: 0, max: 2, step: 0.01 }, () => b.smokeScreenRate, (v) => (b.smokeScreenRate = v));
            blow.note("Times are on the smoke clock: world seconds plus this rate × screen seconds since the bullet passed.");

            const flame = panel.folder("Flame", false);
            flame.slider("Width, m", { min: 0.004, max: 0.1, step: 0.001 }, () => f.width, (v) => (f.width = v));
            flame.slider("Height, m", { min: 0.005, max: 0.1, step: 0.001 }, () => f.height, (v) => (f.height = v));
            flame.slider("Sink, m", { min: 0, max: 0.03, step: 0.0005 }, () => f.sink, (v) => (f.sink = v));
            flame.slider("Halo size, m", { min: 0, max: 0.3, step: 0.005 }, () => f.haloSize, (v) => (f.haloSize = v));
            flame.slider("Halo lift, m", { min: -0.05, max: 0.05, step: 0.001 }, () => f.haloLift, (v) => (f.haloLift = v));

            const smoke = panel.folder("Smoke", false);
            const smokeSlider = (label: string, opts: { min: number; max: number; step: number }, key: SmokeNumber) =>
                smoke.slider(label, opts, () => s[key], (v) => {
                    s[key] = v;
                    apply();
                });
            smokeSlider("Intensity", { min: 0, max: 4, step: 0.05 }, "intensity");
            smokeSlider("Count", { min: 8, max: 1024, step: 1 }, "count");
            smokeSlider("Jet share", { min: 0, max: 1, step: 0.01 }, "jetShare");
            smokeSlider("Jet emit, s", { min: 0, max: 0.5, step: 0.005 }, "jetEmit");
            smoke.range("Jet speed, m/s", { min: 0, max: 40, step: 0.1 }, () => s.jetSpeed, (v) => {
                s.jetSpeed = v;
                apply();
            });
            smokeSlider("Wake fade, s", { min: 0.005, max: 1, step: 0.005 }, "wakeFade");
            smokeSlider("Wisp duration, s", { min: 0, max: 8, step: 0.05 }, "wispDuration");
            smokeSlider("Drag", { min: 0.1, max: 30, step: 0.1 }, "drag");
            smokeSlider("Rise, m/s", { min: 0, max: 0.5, step: 0.005 }, "rise");
            smokeSlider("Buoyancy", { min: -1, max: 3, step: 0.01 }, "buoyancy");
            smokeSlider("Curl, m", { min: 0, max: 0.1, step: 0.001 }, "curl");
            smokeSlider("Curl growth", { min: 0, max: 0.3, step: 0.002 }, "curlGrowth");
            smokeSlider("Spread, m", { min: 0, max: 0.1, step: 0.001 }, "spread");
            smoke.range("Size, m", { min: 0.0005, max: 0.05, step: 0.0005 }, () => s.size, (v) => {
                s.size = v;
                apply();
            });
            smokeSlider("Growth, m/s", { min: 0, max: 0.2, step: 0.001 }, "growth");
            smoke.range("Life, s", { min: 0.1, max: 8, step: 0.05 }, () => s.life, (v) => {
                s.life = v;
                apply();
            });
            smokeSlider("Opacity", { min: 0, max: 1, step: 0.01 }, "opacity");

            const body = panel.folder("Stand-in candle", false);
            const bodySlider = (label: string, opts: { min: number; max: number; step: number }, key: "height" | "radius" | "wickHeight" | "wickRadius") =>
                body.slider(label, opts, () => c[key], (v) => {
                    c[key] = v;
                    apply();
                });
            bodySlider("Height, m", { min: 0.01, max: 0.3, step: 0.001 }, "height");
            bodySlider("Radius, m", { min: 0.001, max: 0.014, step: 0.0005 }, "radius");
            bodySlider("Wick height, m", { min: 0.001, max: 0.02, step: 0.0005 }, "wickHeight");
            bodySlider("Wick radius, m", { min: 0.0002, max: 0.003, step: 0.0001 }, "wickRadius");
            body.color("Wax", () => c.color, (v) => {
                c.color = v;
                apply();
            });
            body.color("Wick", () => c.wickColor, (v) => {
                c.wickColor = v;
                apply();
            });
            body.note("Only the stand-in: a real candle goes in with candle.attach(root). Wider than 1.5 cm and the base search stops at its own wall.");

            const demo = panel.folder("Demo loop", false);
            demo.slider("Burn before shot, s", { min: 0, max: 10, step: 0.1 }, () => d.wait, (v) => (d.wait = v));
            demo.slider("Bullet time", { min: 0, max: 1, step: 0.0001 }, () => d.bulletTime, (v) => (d.bulletTime = v));
            demo.slider("Relight after, s", { min: 0.5, max: 30, step: 0.1 }, () => d.replay, (v) => (d.replay = v));
            demo.note("Bullet time is world seconds per screen second after the shot; 0.0012 is the game's cinematic.");

            const out = panel.folder("Config", false);
            out.buttons({ label: "Copy JSON", onClick: () => copyConfig(cfg), primary: true });
            out.note("Paste over src/vfx/effects/candle/candle-vfx.json to keep a tuning session.");
        },
    };
}

async function copyConfig(cfg: unknown): Promise<void> {
    const text = JSON.stringify(cfg, null, 4);
    try {
        await navigator.clipboard.writeText(text);
        console.info("[vfx-lab] config copied to clipboard");
    } catch {
        console.log(text);
    }
}
