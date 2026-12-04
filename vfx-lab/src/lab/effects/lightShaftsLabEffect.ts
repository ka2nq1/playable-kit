/**
 * Lab wrapper for {@link LightShaftsVfx}: one opening standing behind the pit, light falling
 * towards the camera so the shafts and the ground pool are both in frame.
 *
 * Geometry knobs (angles, opening, count, widths, reach, seed, lift) rebuild the mesh through
 * `applyConfig()`, which skips the rebuild when nothing geometric changed; the rest are uniforms.
 * "Copy JSON" exports the config in the shape of `lightshafts-vfx.json`.
 */

import { LightShaftsVfx } from "../../vfx/effects/lightshafts";
import rawConfig from "../../vfx/effects/lightshafts/lightshafts-vfx.json";
import type { LabEffectContext, LabEffectHandle } from "../registry";
import type { ControlPanel } from "../ui/ControlPanel";

export function createLightShaftsLabEffect(_ctx: LabEffectContext): LabEffectHandle {
    const shafts = new LightShaftsVfx(rawConfig);
    shafts.object3d.position.set(0, 0, -5);

    const cfg = shafts.config;
    const apply = () => shafts.applyConfig();

    return {
        object3d: shafts.object3d,
        debug: { shafts, config: cfg },

        update(dt: number) {
            shafts.update(dt);
        },

        statsLine() {
            return `<span>shafts</span> ${shafts.activeCount} <span>·</span> <span>draw calls</span> 2`;
        },

        dispose() {
            shafts.dispose();
        },

        buildControls(panel: ControlPanel) {
            const l = cfg.light;
            const o = cfg.opening;
            const s = cfg.shafts;
            const p = cfg.pool;

            const main = panel.folder("Light shafts");
            main.toggle("Enabled", () => shafts.enabled, (v) => (shafts.enabled = v));
            main.slider("Elevation°", { min: 3, max: 89, step: 0.5 }, () => l.elevation, (v) => ((l.elevation = v), apply()));
            main.slider("Skew°", { min: -85, max: 85, step: 0.5 }, () => l.skew, (v) => ((l.skew = v), apply()));
            main.color("Light colour", () => l.color, (v) => ((l.color = v), apply()));
            main.slider("Render order", { min: -100, max: 100, step: 1 }, () => cfg.renderOrder, (v) => ((cfg.renderOrder = v), apply()));
            main.note("Line the pool up with a baked light patch with elevation and skew; the shafts follow.");

            const gap = panel.folder("Opening");
            gap.slider("Width, m", { min: 0.2, max: 30, step: 0.1 }, () => o.width, (v) => ((o.width = v), apply()));
            gap.range("Height, m", { min: 0, max: 40, step: 0.1 }, () => o.height, (v) => ((o.height = v), apply()));
            gap.slider("Back length, m", { min: 0, max: 30, step: 0.1 }, () => o.backLength, (v) => ((o.backLength = v), apply()));

            const rays = panel.folder("Shafts");
            rays.toggle("Enabled", () => s.enabled, (v) => ((s.enabled = v), apply()));
            rays.slider("Count", { min: 0, max: 64, step: 1 }, () => s.count, (v) => ((s.count = v), apply()));
            rays.range("Width, m", { min: 0.01, max: 4, step: 0.01 }, () => s.width, (v) => ((s.width = v), apply()));
            rays.slider("Intensity", { min: 0, max: 3, step: 0.01 }, () => s.intensity, (v) => ((s.intensity = v), apply()));
            rays.slider("Softness", { min: 0.2, max: 8, step: 0.05 }, () => s.softness, (v) => ((s.softness = v), apply()));
            rays.slider("Source fade", { min: 0, max: 1, step: 0.01 }, () => s.sourceFade, (v) => ((s.sourceFade = v), apply()));
            rays.slider("End fade", { min: 0, max: 1, step: 0.01 }, () => s.endFade, (v) => ((s.endFade = v), apply()));
            rays.slider("Reach", { min: 0.05, max: 1.5, step: 0.01 }, () => s.reach, (v) => ((s.reach = v), apply()));
            rays.slider("Dust amount", { min: 0, max: 1, step: 0.01 }, () => s.dustAmount, (v) => ((s.dustAmount = v), apply()));
            rays.slider("Dust scale", { min: 0, max: 4, step: 0.01 }, () => s.dustScale, (v) => ((s.dustScale = v), apply()));
            rays.slider("Dust speed", { min: 0, max: 3, step: 0.01 }, () => s.dustSpeed, (v) => ((s.dustSpeed = v), apply()));
            rays.slider("Flicker", { min: 0, max: 1, step: 0.01 }, () => s.flicker, (v) => ((s.flicker = v), apply()));
            rays.slider("Flicker speed", { min: 0, max: 4, step: 0.01 }, () => s.flickerSpeed, (v) => ((s.flickerSpeed = v), apply()));
            rays.range("Near fade, m", { min: 0, max: 30, step: 0.1 }, () => s.nearFade, (v) => ((s.nearFade = v), apply()));
            rays.slider("View fade", { min: 0, max: 1, step: 0.01 }, () => s.viewFade, (v) => ((s.viewFade = v), apply()));
            rays.slider("Min px width", { min: 0, max: 0.01, step: 0.0001 }, () => s.minScreenWidth, (v) => ((s.minScreenWidth = v), apply()));
            rays.slider("Seed", { min: 0, max: 100, step: 1 }, () => s.seed, (v) => ((s.seed = v), apply()));

            const pool = panel.folder("Ground pool", false);
            pool.toggle("Enabled", () => p.enabled, (v) => ((p.enabled = v), apply()));
            pool.slider("Intensity", { min: 0, max: 1, step: 0.01 }, () => p.intensity, (v) => ((p.intensity = v), apply()));
            pool.color("Colour", () => p.color, (v) => ((p.color = v), apply()));
            pool.slider("Edge softness", { min: 0.001, max: 0.5, step: 0.005 }, () => p.edgeSoftness, (v) => ((p.edgeSoftness = v), apply()));
            pool.slider("Stripes", { min: 0, max: 1, step: 0.01 }, () => p.stripes, (v) => ((p.stripes = v), apply()));
            pool.slider("Stripe scale", { min: 0, max: 6, step: 0.05 }, () => p.stripeScale, (v) => ((p.stripeScale = v), apply()));
            pool.slider("Lift, m", { min: 0, max: 0.5, step: 0.005 }, () => p.lift, (v) => ((p.lift = v), apply()));
            pool.note("The pool multiplies what the ground already shows, so on the lab's dark rock it reads faint.");

            const out = panel.folder("Config", false);
            out.buttons({ label: "Copy JSON", onClick: () => copyConfig(cfg), primary: true });
            out.note("Paste over src/vfx/effects/lightshafts/lightshafts-vfx.json to keep a tuning session.");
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
