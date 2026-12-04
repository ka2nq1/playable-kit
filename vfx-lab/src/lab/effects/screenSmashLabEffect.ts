/**
 * Lab wrapper for {@link ScreenSmashVfx}: a stadium-size stand-in screen to break, a repeatable
 * trigger and every knob.
 *
 * The defaults are tuned for a 20 m screen seen from the far end of a cricket ground (~90 m), so
 * the lab raises the panel to big-screen height and opens on that view; "Close" is for judging
 * the damage itself. Shape knobs re-shape the holes already on the panel, so the loop is "smash a
 * few, then drag".
 */

import { Group } from "three";
import { ScreenSmashVfx } from "../../vfx/effects/screensmash";
import rawConfig from "../../vfx/effects/screensmash/screensmash-vfx.json";
import type { LabEffectContext, LabEffectHandle } from "../registry";
import type { ControlPanel } from "../ui/ControlPanel";

/** Centre height of the stand-in screen — the stadium's display sits 10.8–22.4 m up. */
const SCREEN_Y = 16.6;

export function createScreenSmashLabEffect(ctx: LabEffectContext): LabEffectHandle {
    const vfx = new ScreenSmashVfx(rawConfig);
    vfx.object3d.position.y = SCREEN_Y;
    const group = new Group();
    group.name = "lab:screensmash";
    group.add(vfx.object3d);

    const cfg = vfx.config;
    const apply = () => vfx.applyConfig();

    const { camera, controls } = ctx.app;
    const restore = {
        pos: camera.position.clone(),
        target: controls.target.clone(),
        maxDistance: controls.maxDistance,
        far: camera.far,
    };
    controls.maxDistance = 220;
    camera.far = Math.max(camera.far, 600);
    camera.updateProjectionMatrix();

    const view = (far: boolean) => {
        if (far) camera.position.set(0, 2, 90);
        else camera.position.set(0, SCREEN_Y - 2, 26);
        controls.target.set(0, SCREEN_Y, 0);
        controls.update();
    };
    view(true);

    let autoEnabled = false;
    let autoPeriod = 2.5;
    let autoTimer = 0;

    return {
        object3d: group,
        debug: { vfx, config: cfg },

        update(dt: number) {
            if (autoEnabled && dt > 0) {
                autoTimer -= Math.min(dt, 0.1);
                if (autoTimer <= 0) {
                    autoTimer = autoPeriod;
                    vfx.burst(null);
                }
            }
            vfx.update(dt);
        },

        statsLine() {
            return `<span>holes</span> ${vfx.hits.length} <span>·</span> <span>particles</span> ${vfx.activeCount} <span>·</span> <span>draw calls</span> 4`;
        },

        dispose() {
            camera.position.copy(restore.pos);
            controls.target.copy(restore.target);
            controls.maxDistance = restore.maxDistance;
            camera.far = restore.far;
            camera.updateProjectionMatrix();
            controls.update();
            vfx.dispose();
            group.removeFromParent();
            group.clear();
        },

        buildControls(panel: ControlPanel) {
            const main = panel.folder("Smash");
            main.buttons(
                { label: "Smash", onClick: () => vfx.burst(null), primary: true },
                { label: "Reset", onClick: () => vfx.reset() },
            );
            main.buttons(
                { label: "Stadium view", onClick: () => view(true) },
                { label: "Close", onClick: () => view(false) },
            );
            main.toggle("Auto smash", () => autoEnabled, (v) => (autoEnabled = v));
            main.slider("Auto every s", { min: 0.3, max: 8, step: 0.1 }, () => autoPeriod, (v) => (autoPeriod = v));
            main.slider("Damage scale", { min: 0.2, max: 3, step: 0.05 }, () => cfg.damageScale, (v) => { cfg.damageScale = v; apply(); });
            main.note("Damage scale sizes everything on the screen at once. Shape knobs re-shape the holes already made; spark and impact knobs act on the next emission.");

            const aim = panel.folder("Aim", false);
            aim.range("U (across)", { min: 0, max: 1, step: 0.01 }, () => cfg.aim.u, (v) => (cfg.aim.u = v));
            aim.range("V (up)", { min: 0, max: 1, step: 0.01 }, () => cfg.aim.v, (v) => (cfg.aim.v = v));
            aim.slider("Tries", { min: 1, max: 60, step: 1 }, () => cfg.aim.candidates, (v) => (cfg.aim.candidates = v));
            aim.note("Each hit lands at the best of N random spots — the one farthest from earlier holes.");

            const hole = panel.folder("Hole", false);
            hole.range("Radius px", { min: 4, max: 80, step: 1 }, () => cfg.hole.radius, (v) => { cfg.hole.radius = v; apply(); });
            hole.slider("Jagged", { min: 0, max: 1, step: 0.01 }, () => cfg.hole.jag, (v) => { cfg.hole.jag = v; apply(); });
            hole.slider("Heat s", { min: 0, max: 10, step: 0.1 }, () => cfg.hole.heatSeconds, (v) => (cfg.hole.heatSeconds = v));
            hole.color("Heat colour", () => cfg.hole.heatColor, (v) => (cfg.hole.heatColor = v));
            hole.slider("Ember", { min: 0, max: 1, step: 0.01 }, () => cfg.hole.ember, (v) => (cfg.hole.ember = v));

            const ink = panel.folder("Dead ink", false);
            ink.slider("Blobs", { min: 0, max: 20, step: 1 }, () => cfg.ink.blobs, (v) => { cfg.ink.blobs = v; apply(); });
            ink.range("Size × radius", { min: 0, max: 6, step: 0.05 }, () => cfg.ink.size, (v) => { cfg.ink.size = v; apply(); });
            ink.slider("Opacity", { min: 0, max: 1, step: 0.01 }, () => cfg.ink.opacity, (v) => (cfg.ink.opacity = v));

            const cracks = panel.folder("Cracks", false);
            cracks.range("Count", { min: 0, max: 30, step: 1 }, () => cfg.cracks.count, (v) => { cfg.cracks.count = v; apply(); });
            cracks.range("Length × radius", { min: 0, max: 15, step: 0.1 }, () => cfg.cracks.length, (v) => { cfg.cracks.length = v; apply(); });
            cracks.slider("Width px", { min: 0, max: 8, step: 0.1 }, () => cfg.cracks.width, (v) => (cfg.cracks.width = v));
            cracks.slider("Glint width px", { min: 0, max: 4, step: 0.1 }, () => cfg.cracks.glintWidth, (v) => (cfg.cracks.glintWidth = v));
            cracks.slider("Glint opacity", { min: 0, max: 1, step: 0.01 }, () => cfg.cracks.glintOpacity, (v) => (cfg.cracks.glintOpacity = v));
            cracks.slider("Ring crack", { min: 0, max: 1, step: 0.01 }, () => cfg.cracks.ringChance, (v) => { cfg.cracks.ringChance = v; apply(); });

            const pixels = panel.folder("Stuck pixels", false);
            pixels.slider("Count", { min: 0, max: 200, step: 1 }, () => cfg.pixels.count, (v) => { cfg.pixels.count = v; apply(); });
            pixels.range("Size px", { min: 1, max: 10, step: 1 }, () => cfg.pixels.size, (v) => { cfg.pixels.size = v; apply(); });
            pixels.slider("Opacity", { min: 0, max: 1, step: 0.01 }, () => cfg.pixels.opacity, (v) => (cfg.pixels.opacity = v));
            pixels.slider("Spread × radius", { min: 0, max: 10, step: 0.1 }, () => cfg.pixels.spread, (v) => { cfg.pixels.spread = v; apply(); });

            const lines = panel.folder("Dead lines", false);
            lines.range("Count", { min: 0, max: 15, step: 1 }, () => cfg.lines.count, (v) => { cfg.lines.count = v; apply(); });
            lines.range("Width px", { min: 1, max: 8, step: 1 }, () => cfg.lines.width, (v) => { cfg.lines.width = v; apply(); });
            lines.slider("Full length", { min: 0, max: 1, step: 0.01 }, () => cfg.lines.fullChance, (v) => { cfg.lines.fullChance = v; apply(); });
            lines.slider("Black share", { min: 0, max: 1, step: 0.01 }, () => cfg.lines.blackChance, (v) => { cfg.lines.blackChance = v; apply(); });
            lines.slider("Blink", { min: 0, max: 1, step: 0.01 }, () => cfg.lines.flicker, (v) => (cfg.lines.flicker = v));

            const wires = panel.folder("Wires", false);
            wires.slider("Count", { min: 1, max: 8, step: 1 }, () => cfg.wires.count, (v) => { cfg.wires.count = v; apply(); });
            wires.slider("Width px", { min: 0, max: 6, step: 0.1 }, () => cfg.wires.width, (v) => (cfg.wires.width = v));

            const tear = panel.folder("Tearing & signal loss", false);
            tear.range("Tear every s", { min: 0.1, max: 15, step: 0.1 }, () => cfg.tearing.every, (v) => (cfg.tearing.every = v));
            tear.range("Tear length s", { min: 0, max: 1, step: 0.01 }, () => cfg.tearing.seconds, (v) => (cfg.tearing.seconds = v));
            tear.slider("Tear shift px", { min: 0, max: 80, step: 1 }, () => cfg.tearing.shift, (v) => (cfg.tearing.shift = v));
            tear.slider("Signal loss s", { min: 0, max: 2, step: 0.01 }, () => cfg.shock.seconds, (v) => (cfg.shock.seconds = v));
            tear.slider("Noise", { min: 0, max: 1, step: 0.01 }, () => cfg.shock.noise, (v) => (cfg.shock.noise = v));
            tear.slider("Band shift px", { min: 0, max: 150, step: 1 }, () => cfg.shock.shift, (v) => (cfg.shock.shift = v));

            const sparks = panel.folder("Wire sparks", false);
            sparks.range("Every s", { min: 0.05, max: 6, step: 0.05 }, () => cfg.sparks.every, (v) => (cfg.sparks.every = v));
            sparks.range("Count", { min: 0, max: 60, step: 1 }, () => cfg.sparks.count, (v) => (cfg.sparks.count = v));
            sparks.slider("Big shower chance", { min: 0, max: 1, step: 0.01 }, () => cfg.sparks.bigChance, (v) => (cfg.sparks.bigChance = v));
            sparks.slider("Big shower count", { min: 0, max: 120, step: 1 }, () => cfg.sparks.bigCount, (v) => (cfg.sparks.bigCount = v));
            sparks.range("Size m", { min: 0.02, max: 3, step: 0.01 }, () => cfg.sparks.size, (v) => (cfg.sparks.size = v));
            sparks.range("Speed m/s", { min: 0, max: 30, step: 0.1 }, () => cfg.sparks.speed, (v) => (cfg.sparks.speed = v));
            sparks.slider("Side spread m/s", { min: 0, max: 20, step: 0.1 }, () => cfg.sparks.side, (v) => (cfg.sparks.side = v));
            sparks.range("Life s", { min: 0.05, max: 4, step: 0.05 }, () => cfg.sparks.life, (v) => (cfg.sparks.life = v));
            sparks.slider("Gravity", { min: -5, max: 30, step: 0.1 }, () => cfg.sparks.gravity, (v) => (cfg.sparks.gravity = v));
            sparks.slider("Arc flash m", { min: 0, max: 20, step: 0.1 }, () => cfg.sparks.flashSize, (v) => (cfg.sparks.flashSize = v));
            sparks.color("Hot", () => cfg.sparks.hotColor, (v) => (cfg.sparks.hotColor = v));
            sparks.color("Cool", () => cfg.sparks.coolColor, (v) => (cfg.sparks.coolColor = v));
            sparks.color("Arc", () => cfg.sparks.arcColor, (v) => (cfg.sparks.arcColor = v));

            const impact = panel.folder("Impact", false);
            impact.slider("Sparks", { min: 0, max: 400, step: 1 }, () => cfg.impact.sparks, (v) => (cfg.impact.sparks = v));
            impact.range("Spark speed", { min: 0, max: 60, step: 0.5 }, () => cfg.impact.sparkSpeed, (v) => (cfg.impact.sparkSpeed = v));
            impact.range("Spark size m", { min: 0.02, max: 3, step: 0.01 }, () => cfg.impact.sparkSize, (v) => (cfg.impact.sparkSize = v));
            impact.range("Spark life s", { min: 0.05, max: 4, step: 0.05 }, () => cfg.impact.sparkLife, (v) => (cfg.impact.sparkLife = v));
            impact.slider("Flash m", { min: 0, max: 40, step: 0.5 }, () => cfg.impact.flashSize, (v) => (cfg.impact.flashSize = v));
            impact.color("Flash colour", () => cfg.impact.flashColor, (v) => (cfg.impact.flashColor = v));
            impact.slider("Debris", { min: 0, max: 200, step: 1 }, () => cfg.impact.debris, (v) => (cfg.impact.debris = v));
            impact.range("Debris speed", { min: 0, max: 30, step: 0.5 }, () => cfg.impact.debrisSpeed, (v) => (cfg.impact.debrisSpeed = v));
            impact.range("Debris size m", { min: 0.02, max: 3, step: 0.01 }, () => cfg.impact.debrisSize, (v) => (cfg.impact.debrisSize = v));
            impact.range("Debris life s", { min: 0.1, max: 5, step: 0.05 }, () => cfg.impact.debrisLife, (v) => (cfg.impact.debrisLife = v));
            impact.color("Debris colour", () => cfg.impact.debrisColor, (v) => (cfg.impact.debrisColor = v));

            const preview = panel.folder("Preview screen", false);
            preview.slider("Width m", { min: 1, max: 40, step: 0.1 }, () => cfg.preview.width, (v) => { cfg.preview.width = v; apply(); });
            preview.slider("Height m", { min: 1, max: 20, step: 0.1 }, () => cfg.preview.height, (v) => { cfg.preview.height = v; apply(); });
            preview.note("Only the stand-in panel; in a game the effect is attached to the real screen.");

            const out = panel.folder("Config", false);
            out.buttons({ label: "Copy JSON", onClick: () => copyConfig(cfg), primary: true });
            out.note("Paste over src/vfx/effects/screensmash/screensmash-vfx.json to keep a tuning session.");
        },
    };
}

async function copyConfig(cfg: unknown): Promise<void> {
    const text = JSON.stringify(cfg, null, 4);
    try {
        await navigator.clipboard.writeText(text);
        console.info("[vfx-lab] config copied to clipboard");
    } catch {
        console.info(text);
    }
}
