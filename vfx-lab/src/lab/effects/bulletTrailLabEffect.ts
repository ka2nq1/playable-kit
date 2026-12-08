/**
 * Lab wrapper for {@link BulletTrailVfx}: the round hovers at eye height over the pit with the
 * trail playing on behind it, framed close; "Fly-by" sends one shot across instead.
 *
 * Every slider writes the config the effect reads on its next pose, so changes land mid-flight.
 * "Copy JSON" exports the config in the shape of `bullettrail-vfx.json`.
 */

import {
    applyBulletTrailPreset,
    BULLET_TRAIL_PRESET_IDS,
    BulletTrailVfx,
    bulletTrailPresetLabel,
    type BulletTrailPresetId,
} from "../../vfx/effects/bullettrail";
import rawConfig from "../../vfx/effects/bullettrail/bullettrail-vfx.json";
import type { LabEffectContext, LabEffectHandle } from "../registry";
import type { ControlPanel } from "../ui/ControlPanel";

/** Beside and a little ahead of the round, so it and the first metres of trail fill the frame. */
const CAMERA = { position: [0.42, 1.3, 0.62] as const, target: [-0.12, 1.2, 0] as const };

export function createBulletTrailLabEffect(ctx: LabEffectContext): LabEffectHandle {
    const trail = new BulletTrailVfx(rawConfig);
    trail.object3d.position.set(0, 1.2, 0);
    trail.start();

    // The host puts its camera back when the effect changes.
    ctx.app.camera.position.set(...CAMERA.position);
    ctx.app.controls.target.set(...CAMERA.target);
    ctx.app.controls.update();

    const cfg = trail.config;
    let preset: BulletTrailPresetId = "copper";

    return {
        object3d: trail.object3d,
        debug: { trail, config: cfg },

        update(dt: number) {
            trail.update(dt);
        },

        statsLine() {
            return `<span>sparks</span> ${Math.max(0, trail.activeCount - 1)} <span>·</span> <span>draw calls</span> 3`;
        },

        dispose() {
            trail.dispose();
        },

        buildControls(panel: ControlPanel) {
            const t = cfg.trail;
            const s = cfg.sparks;
            const w = cfg.wake;
            const d = cfg.demo;

            const main = panel.folder("Bullet trail");
            main.toggle("Enabled", () => trail.enabled, (v) => (trail.enabled = v));
            main.select("Preset", BULLET_TRAIL_PRESET_IDS, () => preset, (id) => {
                preset = id;
                applyBulletTrailPreset(cfg, id);
                panel.refresh();
            });
            main.readout("Look", () => bulletTrailPresetLabel(preset));
            main.buttons(
                { label: "Hover", onClick: () => trail.start() },
                { label: "Fly-by", onClick: () => trail.burst() },
                { label: "Stop", onClick: () => trail.stop() },
            );
            main.note("A preset replaces every look setting below; tweak from there.");

            const ribbon = panel.folder("Trail");
            ribbon.slider("Length, m", { min: 0.5, max: 200, step: 0.5 }, () => t.length, (v) => (t.length = v));
            ribbon.slider("Gap behind round", { min: 0, max: 0.5, step: 0.005 }, () => t.gap, (v) => (t.gap = v));
            ribbon.slider("Width, m", { min: 0.002, max: 0.3, step: 0.001 }, () => t.width, (v) => (t.width = v));
            ribbon.slider("Core share", { min: 0.02, max: 1, step: 0.01 }, () => t.coreWidth, (v) => (t.coreWidth = v));
            ribbon.slider("Taper at tail", { min: 0, max: 10, step: 0.05 }, () => t.taper, (v) => (t.taper = v));
            ribbon.color("Core", () => t.coreColor, (v) => (t.coreColor = v));
            ribbon.color("Glow", () => t.glowColor, (v) => (t.glowColor = v));
            ribbon.slider("Intensity", { min: 0, max: 6, step: 0.01 }, () => t.intensity, (v) => (t.intensity = v));
            ribbon.slider("Glow strength", { min: 0, max: 3, step: 0.01 }, () => t.glow, (v) => (t.glow = v));
            ribbon.slider("Fade power", { min: 0.2, max: 6, step: 0.05 }, () => t.fade, (v) => (t.fade = v));
            ribbon.slider("Head soft, m", { min: 0, max: 1, step: 0.005 }, () => t.headSoft, (v) => (t.headSoft = v));
            ribbon.slider("Breakup", { min: 0, max: 1, step: 0.01 }, () => t.breakup, (v) => (t.breakup = v));
            ribbon.slider("Breakup / m", { min: 0, max: 8, step: 0.05 }, () => t.breakupScale, (v) => (t.breakupScale = v));
            ribbon.slider("Shimmer", { min: 0, max: 12, step: 0.1 }, () => t.shimmer, (v) => (t.shimmer = v));
            ribbon.slider("Wobble, m", { min: 0, max: 0.5, step: 0.005 }, () => t.wobble, (v) => (t.wobble = v));
            ribbon.slider("Near fade, m", { min: 0.001, max: 10, step: 0.01 }, () => t.nearFade, (v) => (t.nearFade = v));
            ribbon.slider("Min px size", { min: 0, max: 0.01, step: 0.0001 }, () => t.minScreenSize, (v) => (t.minScreenSize = v));

            const sparks = panel.folder("Sparks", false);
            sparks.toggle("Enabled", () => s.enabled, (v) => (s.enabled = v));
            sparks.slider("Per metre", { min: 0, max: 30, step: 0.1 }, () => s.density, (v) => (s.density = v));
            sparks.slider("Max", { min: 0, max: 512, step: 1 }, () => s.max, (v) => (s.max = v));
            sparks.range("Size, m", { min: 0.0005, max: 0.05, step: 0.0005 }, () => s.size, (v) => (s.size = v));
            sparks.range("Life, world s", { min: 0.002, max: 0.5, step: 0.002 }, () => s.life, (v) => (s.life = v));
            sparks.range("Drift, m/s", { min: 0, max: 20, step: 0.1 }, () => s.speed, (v) => (s.speed = v));
            sparks.slider("Spread, m", { min: 0, max: 0.1, step: 0.001 }, () => s.spread, (v) => (s.spread = v));
            sparks.slider("Gravity", { min: -10, max: 20, step: 0.1 }, () => s.gravity, (v) => (s.gravity = v));
            sparks.color("Colour", () => s.color, (v) => (s.color = v));
            sparks.slider("Intensity", { min: 0, max: 6, step: 0.01 }, () => s.intensity, (v) => (s.intensity = v));

            const wake = panel.folder("Air wake", false);
            wake.toggle("Enabled", () => w.enabled, (v) => (w.enabled = v));
            wake.slider("Length, m", { min: 0.02, max: 3, step: 0.01 }, () => w.length, (v) => (w.length = v));
            wake.range("Radius, m", { min: 0, max: 0.3, step: 0.001 }, () => w.radius, (v) => (w.radius = v));
            wake.slider("Streaks", { min: 1, max: 24, step: 1 }, () => w.streaks, (v) => (w.streaks = v));
            wake.slider("Twist", { min: -4, max: 4, step: 0.05 }, () => w.twist, (v) => (w.twist = v));
            wake.slider("Edge sharpness", { min: 0.2, max: 10, step: 0.1 }, () => w.sharpness, (v) => (w.sharpness = v));
            wake.slider("Intensity", { min: 0, max: 3, step: 0.01 }, () => w.intensity, (v) => (w.intensity = v));
            wake.color("Colour", () => w.color, (v) => (w.color = v));

            const demo = panel.folder("Demo flight", false);
            demo.slider("Speed, m/s", { min: 10, max: 1200, step: 10 }, () => d.speed, (v) => (d.speed = v));
            demo.slider("Slow motion", { min: 0.001, max: 1, step: 0.001 }, () => d.timeScale, (v) => (d.timeScale = v));
            demo.slider("Fly-by distance, m", { min: 2, max: 120, step: 1 }, () => d.distance, (v) => (d.distance = v));
            demo.slider("Hover again after, s", { min: 0, max: 5, step: 0.05 }, () => d.pause, (v) => (d.pause = v));
            demo.toggle("Show round", () => d.round, (v) => (d.round = v));

            const out = panel.folder("Config", false);
            out.buttons({ label: "Copy JSON", onClick: () => copyConfig(cfg), primary: true });
            out.note("Paste over src/vfx/effects/bullettrail/bullettrail-vfx.json to keep a tuning session.");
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
