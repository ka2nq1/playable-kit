/**
 * Lab wrapper for {@link GlassShatterVfx}: a pane standing on the pit facing the camera, shots
 * through it (centre, random, or where you click on the glass), a scrub of the newest break and
 * every knob.
 *
 * The defaults are the game's close success shot, which happens in deep slow motion: the effect's
 * own clock runs at `time.timeScale` world seconds per screen second. "Far door" switches the
 * break to the game's bank-door settings, made for a pane seen from ~10 m.
 */

import { Group, Plane, Raycaster, Vector2, Vector3, type Mesh } from "three";
import { createStaticGlass, GlassShatterVfx } from "../../vfx/effects/glassshatter";
import rawConfig from "../../vfx/effects/glassshatter/glassshatter-vfx.json";
import type { LabEffectContext, LabEffectHandle } from "../registry";
import type { ControlPanel } from "../ui/ControlPanel";

// The game's two break tunings: the success cinematic's carried pane, and the bank doors a miss
// flies through (seen from metres away, solid wall right behind).
const BREAKS = {
    "Close-up": { force: 1, hole: 0.25, drag: 70, chip: 1, crumble: 0, spray: 0 },
    "Far door": { force: 0.22, hole: 0.12, drag: 6, chip: 3, crumble: 0.55, spray: 0.85 },
} as const;
type BreakName = keyof typeof BREAKS;
const BREAK_NAMES = Object.keys(BREAKS) as BreakName[];

export function createGlassShatterLabEffect(ctx: LabEffectContext): LabEffectHandle {
    const vfx = new GlassShatterVfx(rawConfig);
    const group = new Group();
    group.name = "lab:glassshatter";
    group.add(vfx.object3d);

    const cfg = vfx.config;
    const apply = () => vfx.applyConfig();

    let staticGlass: Mesh | null = null;
    const setStatic = (on: boolean) => {
        if (on && !staticGlass) {
            // Two never-breaking panes flanking the breakable one, sharing its look.
            const { width, height } = cfg.pane;
            const gap = 0.15;
            staticGlass = createStaticGlass(
                [
                    [-(width + gap), 0, width, height, 0],
                    [width + gap, 0, width, height, 0],
                ],
                vfx.pane.look,
            );
            group.add(staticGlass);
        } else if (!on && staticGlass) {
            staticGlass.removeFromParent();
            staticGlass.geometry.dispose();
            (staticGlass.material as { dispose(): void }).dispose();
            staticGlass = null;
        }
    };

    const centre = new Vector3();
    const shootCentre = () => vfx.burst(centre.set(0, cfg.pane.height / 2, 0));

    // ---- Click the glass to shoot there ---------------------------------------------------------
    // A pointer-up that did not travel is a click; anything further was an orbit drag.
    const canvas = ctx.app.renderer.domElement;
    const raycaster = new Raycaster();
    const panePlane = new Plane(new Vector3(0, 0, 1), 0);
    const ndc = new Vector2();
    const hit = new Vector3();
    const local = new Vector3();
    let downX = 0;
    let downY = 0;
    const onPointerDown = (ev: PointerEvent) => {
        downX = ev.clientX;
        downY = ev.clientY;
    };
    const onPointerUp = (ev: PointerEvent) => {
        if (ev.button !== 0) return;
        if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 6) return;
        const rect = canvas.getBoundingClientRect();
        ndc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
        ndc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(ndc, ctx.app.camera);
        if (!raycaster.ray.intersectPlane(panePlane, hit)) return;
        vfx.object3d.updateWorldMatrix(true, false);
        if (vfx.pane.contains(vfx.pane.toLocal(hit, local))) vfx.burst(local);
    };
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointerup", onPointerUp);

    const { camera, controls } = ctx.app;
    const restore = { pos: camera.position.clone(), target: controls.target.clone() };
    const closeView = () => {
        camera.position.set(0.9, cfg.pane.height * 0.6, 2.2);
        controls.target.set(0, cfg.pane.height * 0.5, 0);
        controls.update();
    };

    // Lab-side on purpose: scheduling shots is the game's job.
    let autoEnabled = false;
    let autoPeriod = 1.5;
    let autoTimer = 0;
    let frozen = false;
    let breakName: BreakName = "Close-up";

    return {
        object3d: group,
        debug: { vfx, config: cfg, shootCentre },

        update(dt: number) {
            if (autoEnabled && dt > 0) {
                autoTimer -= Math.min(dt, 0.1);
                if (autoTimer <= 0) {
                    autoTimer = autoPeriod;
                    if (vfx.activeCount >= 6) vfx.reset();
                    vfx.burst(null);
                }
            }
            vfx.update(frozen ? 0 : dt);
        },

        statsLine() {
            const holes = vfx.activeCount;
            return `<span>holes</span> ${holes} <span>·</span> <span>draw calls</span> ${(holes || 1) + (staticGlass ? 1 : 0)}`;
        },

        dispose() {
            canvas.removeEventListener("pointerdown", onPointerDown);
            canvas.removeEventListener("pointerup", onPointerUp);
            camera.position.copy(restore.pos);
            controls.target.copy(restore.target);
            controls.update();
            setStatic(false);
            vfx.dispose();
            group.removeFromParent();
            group.clear();
        },

        buildControls(panel: ControlPanel) {
            const main = panel.folder("Glass shatter");
            main.toggle("Enabled", () => cfg.enabled, (v) => (cfg.enabled = v));
            main.buttons(
                { label: "Shoot centre", onClick: shootCentre, primary: true },
                { label: "Shoot random", onClick: () => vfx.burst(null) },
                { label: "Reset", onClick: () => vfx.reset() },
            );
            main.buttons({ label: "Close view", onClick: closeView });
            main.toggle("Auto shoot", () => autoEnabled, (v) => (autoEnabled = v));
            main.slider("Auto every s", { min: 0.3, max: 8, step: 0.1 }, () => autoPeriod, (v) => (autoPeriod = v));
            main.toggle("Static panes", () => staticGlass !== null, (v) => setStatic(v));
            main.note("Click the glass to shoot there. Rounds fly away from the camera (the pane's -z). Up to six holes; a seventh reuses the oldest.");

            const scrub = panel.folder("Scrub");
            scrub.toggle("Freeze", () => frozen, (v) => (frozen = v));
            scrub.slider("Newest break, ms", { min: 0, max: 400, step: 0.5 }, () => Math.max(0, vfx.latestAge) * 1000, (v) => {
                frozen = true;
                vfx.setAge(v / 1000);
            });
            scrub.readout("Age", () => (vfx.latestAge < 0 ? "whole" : `${(vfx.latestAge * 1000).toFixed(1)} ms world`));
            scrub.note("Every shard is a function of its age: dragging back and forth lands on the same frame.");

            const brk = panel.folder("Break");
            brk.select("Preset", BREAK_NAMES, () => breakName, (name) => {
                breakName = name;
                Object.assign(cfg.break, BREAKS[name]);
                apply();
                panel.refresh();
            });
            brk.slider("Force", { min: 0, max: 3, step: 0.01 }, () => cfg.break.force, (v) => { cfg.break.force = v; apply(); });
            brk.slider("Hole, m", { min: 0.01, max: 1, step: 0.005 }, () => cfg.break.hole, (v) => { cfg.break.hole = v; apply(); });
            brk.slider("Drag, 1/s", { min: 0.5, max: 200, step: 0.5 }, () => cfg.break.drag, (v) => { cfg.break.drag = v; apply(); });
            brk.slider("Chip size", { min: 0.1, max: 6, step: 0.05 }, () => cfg.break.chip, (v) => { cfg.break.chip = v; apply(); });
            brk.slider("Crumble", { min: 0, max: 1, step: 0.01 }, () => cfg.break.crumble, (v) => { cfg.break.crumble = v; apply(); });
            brk.slider("Spray back", { min: 0, max: 1, step: 0.01 }, () => cfg.break.spray, (v) => { cfg.break.spray = v; apply(); });
            brk.note("Changes re-fracture the holes already in the pane.");

            const pane = panel.folder("Pane", false);
            pane.slider("Width, m", { min: 0.2, max: 5, step: 0.01 }, () => cfg.pane.width, (v) => { cfg.pane.width = v; apply(); });
            pane.slider("Height, m", { min: 0.2, max: 5, step: 0.01 }, () => cfg.pane.height, (v) => { cfg.pane.height = v; apply(); });

            const look = panel.folder("Look", false);
            look.color("Tint", () => cfg.look.tint, (v) => { cfg.look.tint = v; apply(); });
            look.slider("Wear", { min: 0, max: 4, step: 0.05 }, () => cfg.look.roughness, (v) => { cfg.look.roughness = v; apply(); });
            look.slider("Opacity", { min: 0, max: 0.5, step: 0.005 }, () => cfg.look.opacity, (v) => { cfg.look.opacity = v; apply(); });
            look.slider("Shard opacity", { min: 0, max: 0.5, step: 0.005 }, () => cfg.look.shardOpacity, (v) => { cfg.look.shardOpacity = v; apply(); });
            look.slider("Sun X", { min: -20, max: 20, step: 0.1 }, () => cfg.look.sun[0], (v) => { cfg.look.sun[0] = v; apply(); });
            look.slider("Sun Y", { min: -20, max: 20, step: 0.1 }, () => cfg.look.sun[1], (v) => { cfg.look.sun[1] = v; apply(); });
            look.slider("Sun Z", { min: -20, max: 20, step: 0.1 }, () => cfg.look.sun[2], (v) => { cfg.look.sun[2] = v; apply(); });

            const time = panel.folder("Time", false);
            time.slider("Slow motion", { min: 0, max: 1, step: 0.001 }, () => cfg.time.timeScale, (v) => (cfg.time.timeScale = v));
            time.note("World seconds per screen second; 1 is real time. The shard speeds are real (hundreds of m/s).");

            const out = panel.folder("Config", false);
            out.buttons({ label: "Copy JSON", onClick: () => copyConfig(cfg), primary: true });
            out.note("Paste over src/vfx/effects/glassshatter/glassshatter-vfx.json to keep a tuning session.");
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
