/**
 * Lab wrapper for {@link MaskShatterVfx}: breaks the stand-in face shell at head height, shot from
 * the camera's side (local -Z). The lab has no assets, so the external-mask path (`setMask`) is
 * only reachable from the console through `__vfxLab.effect.debug.mask`.
 *
 * Burst settings apply at prepare; the effect re-prepares on every change, so sliders land on the
 * running loop. The "Age" slider scrubs a single burst the way a cinematic drives it.
 */

import { MaskShatterVfx } from "../../vfx/effects/maskshatter";
import rawConfig from "../../vfx/effects/maskshatter/maskshatter-vfx.json";
import type { LabEffectContext, LabEffectHandle } from "../registry";
import type { ControlPanel } from "../ui/ControlPanel";

export function createMaskShatterLabEffect(_ctx: LabEffectContext): LabEffectHandle {
    const mask = new MaskShatterVfx(rawConfig);
    mask.object3d.position.set(0, 1.6, 0);
    mask.start();

    const cfg = mask.config;
    const apply = () => mask.applyConfig();
    let scrub = 0;

    return {
        object3d: mask.object3d,
        debug: { mask, config: cfg },

        update(dt: number) {
            mask.update(dt);
        },

        statsLine() {
            return `<span>pieces</span> ${mask.activeCount} <span>·</span> <span>draw calls</span> ${Math.max(1, mask.activeCount)}`;
        },

        dispose() {
            mask.dispose();
        },

        buildControls(panel: ControlPanel) {
            const b = cfg.burst;
            const s = cfg.standIn;
            const d = cfg.demo;

            const main = panel.folder("Mask shatter");
            main.toggle("Enabled", () => mask.enabled, (v) => (mask.enabled = v));
            main.buttons(
                { label: "Shatter", onClick: () => (mask.stop(), mask.shatter()) },
                { label: "Loop", onClick: () => mask.start() },
                { label: "Reset", onClick: () => (mask.stop(), mask.reset()) },
            );
            main.slider("Age, s", { min: -0.1, max: 2, step: 0.005 }, () => scrub, (v) => {
                scrub = v;
                mask.stop();
                mask.reset();
                mask.prepare();
                mask.apply(v);
            });
            main.slider("Pieces", { min: 1, max: 32, step: 1 }, () => cfg.pieces, (v) => ((cfg.pieces = v), apply()));
            main.slider("Seed", { min: 0, max: 99999999, step: 1 }, () => cfg.seed, (v) => ((cfg.seed = v), apply()));

            const burst = panel.folder("Burst");
            burst.slider("Speed, m/s", { min: 0, max: 10, step: 0.05 }, () => b.speed, (v) => ((b.speed = v), apply()));
            burst.slider("Along-shot share", { min: 0, max: 1, step: 0.01 }, () => b.alongShare, (v) => ((b.alongShare = v), apply()));
            burst.slider("Push, m/s", { min: -5, max: 15, step: 0.05 }, () => b.push, (v) => ((b.push = v), apply()));
            burst.slider("Lift, m/s", { min: -5, max: 6, step: 0.05 }, () => b.lift, (v) => ((b.lift = v), apply()));
            burst.slider("Jitter", { min: 0, max: 1, step: 0.01 }, () => b.jitter, (v) => ((b.jitter = v), apply()));
            burst.range("Spin, rad/s", { min: 0, max: 40, step: 0.5 }, () => b.spin, (v) => ((b.spin = v), apply()));
            burst.slider("Gravity", { min: 0.1, max: 30, step: 0.1 }, () => cfg.gravity, (v) => ((cfg.gravity = v), apply()));
            burst.slider("Floor, m", { min: -5, max: 0, step: 0.01 }, () => cfg.floor, (v) => ((cfg.floor = v), apply()));
            burst.slider("Rest lift, m", { min: 0, max: 0.2, step: 0.005 }, () => cfg.restLift, (v) => ((cfg.restLift = v), apply()));
            burst.slider("Avoid speed", { min: 0, max: 5, step: 0.05 }, () => cfg.avoidAwaySpeed, (v) => ((cfg.avoidAwaySpeed = v), apply()));
            burst.note("Avoid speed only acts when a bystander's head is passed to shatter/prepare.");

            const shell = panel.folder("Stand-in mask", false);
            shell.slider("Width, m", { min: 0.02, max: 0.5, step: 0.005 }, () => s.size[0], (v) => ((s.size[0] = v), apply()));
            shell.slider("Height, m", { min: 0.02, max: 0.5, step: 0.005 }, () => s.size[1], (v) => ((s.size[1] = v), apply()));
            shell.slider("Depth, m", { min: 0.02, max: 0.5, step: 0.005 }, () => s.size[2], (v) => ((s.size[2] = v), apply()));
            shell.slider("Segments around", { min: 3, max: 64, step: 1 }, () => s.segmentsAround, (v) => ((s.segmentsAround = v), apply()));
            shell.slider("Segments down", { min: 3, max: 48, step: 1 }, () => s.segmentsDown, (v) => ((s.segmentsDown = v), apply()));
            shell.color("Colour", () => s.color, (v) => ((s.color = v), apply()));
            shell.slider("Self light", { min: 0, max: 1, step: 0.01 }, () => s.selfLight, (v) => ((s.selfLight = v), apply()));

            const demo = panel.folder("Demo loop", false);
            demo.slider("Duration, s", { min: 0.1, max: 5, step: 0.05 }, () => d.duration, (v) => (d.duration = v));
            demo.slider("Pause, s", { min: 0, max: 3, step: 0.05 }, () => d.pause, (v) => (d.pause = v));
            demo.slider("Shot yaw°", { min: -180, max: 180, step: 1 }, () => shotYaw(d.direction), (v) => {
                const r = (v * Math.PI) / 180;
                d.direction[0] = -Math.sin(r);
                d.direction[2] = -Math.cos(r);
                mask.stop();
                mask.shatter();
                mask.start();
            });

            const out = panel.folder("Config", false);
            out.buttons({ label: "Copy JSON", onClick: () => copyConfig(cfg), primary: true });
            out.note("Paste over src/vfx/effects/maskshatter/maskshatter-vfx.json to keep a tuning session.");
        },
    };
}

/** Yaw of the shot from local -Z, degrees. */
function shotYaw(direction: [number, number, number]): number {
    return (Math.atan2(-direction[0], -direction[2]) * 180) / Math.PI;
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
