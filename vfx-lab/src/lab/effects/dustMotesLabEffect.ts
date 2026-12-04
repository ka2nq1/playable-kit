/**
 * Lab wrapper for {@link DustMotesVfx}: the dust wraps whatever camera renders it, so it needs no
 * placement here. The scope layer only takes over at high magnification, so the panel can narrow
 * the lab camera's FOV to look at it; the lab gets its FOV back on dispose.
 *
 * "Copy JSON" exports the config in the shape of `dustmotes-vfx.json`.
 */

import { DustMotesVfx } from "../../vfx/effects/dustmotes";
import rawConfig from "../../vfx/effects/dustmotes/dustmotes-vfx.json";
import type { LabEffectContext, LabEffectHandle } from "../registry";
import type { ControlPanel } from "../ui/ControlPanel";

export function createDustMotesLabEffect(ctx: LabEffectContext): LabEffectHandle {
    const dust = new DustMotesVfx(rawConfig);
    const cfg = dust.config;
    const apply = () => dust.applyConfig();

    const camera = ctx.app.camera;
    const labFov = camera.fov;
    const setFov = (fov: number) => {
        camera.fov = fov;
        camera.updateProjectionMatrix();
    };

    return {
        object3d: dust.object3d,
        debug: { dust, config: cfg },

        update(dt: number) {
            dust.update(dt);
        },

        statsLine() {
            return `<span>motes</span> ${dust.activeCount} <span>·</span> <span>scope layer</span> ${Math.round(dust.scopeShare * 100)}% <span>·</span> <span>draw calls</span> 2`;
        },

        dispose() {
            setFov(labFov);
            dust.dispose();
        },

        buildControls(panel: ControlPanel) {
            const w = cfg.wide;
            const s = cfg.scope;

            const main = panel.folder("Dust motes");
            main.toggle("Enabled", () => dust.enabled, (v) => (dust.enabled = v));
            main.color("Colour", () => cfg.color, (v) => ((cfg.color = v), apply()));
            main.slider("Alpha", { min: 0, max: 1, step: 0.01 }, () => cfg.alpha, (v) => (cfg.alpha = v));
            main.slider("Twinkle", { min: 0, max: 1, step: 0.01 }, () => cfg.twinkle, (v) => ((cfg.twinkle = v), apply()));
            main.slider("Max px", { min: 0.5, max: 32, step: 0.5 }, () => cfg.maxPixels, (v) => ((cfg.maxPixels = v), apply()));
            main.slider("Render order", { min: -100, max: 200, step: 1 }, () => cfg.renderOrder, (v) => ((cfg.renderOrder = v), apply()));
            main.slider("Seed", { min: 0, max: 100, step: 1 }, () => cfg.seed, (v) => ((cfg.seed = v), apply()));

            const view = panel.folder("Lab camera");
            view.slider("FOV°", { min: 1, max: 90, step: 0.5 }, () => camera.fov, setFov);
            view.buttons(
                { label: "Lab FOV", onClick: () => (setFov(labFov), panel.refresh()) },
                { label: "Scope 5°", onClick: () => (setFov(5), panel.refresh()) },
            );
            view.note("The scope layer takes over between the crossfade magnifications (from ~22° down to ~6.6° against the 60° reference by default).");

            const wide = panel.folder("Wide layer");
            wide.slider("Count", { min: 0, max: 4000, step: 10 }, () => w.count, (v) => ((w.count = v), apply()));
            wide.slider("Box, m", { min: 2, max: 60, step: 0.5 }, () => w.box, (v) => ((w.box = v), apply()));
            wide.range("Near fade, m", { min: 0, max: 10, step: 0.1 }, () => w.nearFade, (v) => ((w.nearFade = v), apply()));
            wide.range("Far fade, m", { min: 0, max: 30, step: 0.1 }, () => w.farFade, (v) => ((w.farFade = v), apply()));
            wide.range("Size, m", { min: 0.001, max: 0.2, step: 0.001 }, () => w.size, (v) => ((w.size = v), apply()));

            const scope = panel.folder("Scope layer", false);
            scope.slider("Count", { min: 0, max: 4000, step: 10 }, () => s.count, (v) => ((s.count = v), apply()));
            scope.slider("Windows / turn", { min: 4, max: 90, step: 1 }, () => s.windowsPerTurn, (v) => ((s.windowsPerTurn = v), apply()));
            scope.range("Distance", { min: 0.1, max: 30, step: 0.1 }, () => s.distance, (v) => ((s.distance = v), apply()));
            scope.slider("Scope FOV°", { min: 1, max: 30, step: 0.5 }, () => s.fov, (v) => ((s.fov = v), apply()));
            scope.slider("Reference FOV°", { min: 20, max: 120, step: 1 }, () => cfg.referenceFov, (v) => ((cfg.referenceFov = v), apply()));
            scope.range("Crossfade, ×", { min: 1, max: 40, step: 0.1 }, () => cfg.crossfade, (v) => ((cfg.crossfade = v), apply()));

            const out = panel.folder("Config", false);
            out.buttons({ label: "Copy JSON", onClick: () => copyConfig(cfg), primary: true });
            out.note("Paste over src/vfx/effects/dustmotes/dustmotes-vfx.json to keep a tuning session.");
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
