/**
 * Lab wrapper for {@link CupBreakVfx}: the procedural stand-in cup on the ground at the origin, a
 * repeatable break, a scrub slider that poses the break at any moment (the effect is a function of
 * age, so dragging back and forth shows the same frames), hand-placed leaks and every knob.
 *
 * The cup is ~17 cm tall, so the lab lets the camera in close and puts it back on dispose. Most
 * knobs act live on the break in progress; aim knobs act on the next break.
 */

import { Vector3 } from "three";
import { CupBreakVfx, defaultLeak, LEAK_SHAPES, MAX_LEAKS, snapToCupWall } from "../../vfx/effects/cupbreak";
import type { CupBreakShardGroupConfig } from "../../vfx/effects/cupbreak/config";
import rawConfig from "../../vfx/effects/cupbreak/cupbreak-vfx.json";
import type { LabEffectContext, LabEffectHandle } from "../registry";
import type { ControlPanel, Folder } from "../ui/ControlPanel";

export function createCupBreakLabEffect(ctx: LabEffectContext): LabEffectHandle {
    const vfx = new CupBreakVfx(rawConfig);
    const cfg = vfx.config;

    const { camera, controls } = ctx.app;
    const restore = {
        pos: camera.position.clone(),
        target: controls.target.clone(),
        minDistance: controls.minDistance,
        near: camera.near,
    };
    controls.minDistance = 0.08;
    camera.near = 0.01;
    camera.updateProjectionMatrix();
    const view = (side: boolean) => {
        if (side) camera.position.set(0, 0.12, 0.42);
        else camera.position.set(0.22, 0.2, 0.32);
        controls.target.set(0, 0.08, 0);
        controls.update();
    };
    view(true);

    let looping = false;
    let scrubbing = false;
    let scrub = 0;
    const pose = () => vfx.pose(scrub * cfg.timing.timeScale, scrub);
    const fire = () => {
        scrubbing = false;
        vfx.break(null, null);
    };

    const leakPoint = new Vector3();
    const addLeak = () => {
        if (cfg.leaks.length >= MAX_LEAKS) return;
        const angle = Math.random() * Math.PI * 2;
        const shape = vfx.cup.userData.cup as { floor: number; height: number } | undefined;
        const floor = shape?.floor ?? 0.007;
        const top = floor + cfg.coffee.level * ((shape?.height ?? 0.091) - floor);
        leakPoint.set(Math.cos(angle), floor + Math.random() * (top - floor) * 0.9, Math.sin(angle));
        snapToCupWall(vfx.cup, leakPoint);
        const round = (v: number) => Math.round(v * 1e4) / 1e4;
        cfg.leaks.push(defaultLeak(`leak${cfg.leaks.length + 1}`, [round(leakPoint.x), round(leakPoint.y), round(leakPoint.z)]));
        ctx.rebuildPanel();
    };

    return {
        object3d: vfx.object3d,
        debug: { vfx, config: cfg },

        update(dt: number) {
            if (scrubbing) pose();
            else vfx.update(dt);
        },

        statsLine() {
            return `<span>drops + threads</span> ${vfx.activeCount} <span>·</span> <span>broken</span> ${vfx.broken ? "yes" : "no"}`;
        },

        dispose() {
            camera.position.copy(restore.pos);
            controls.target.copy(restore.target);
            controls.minDistance = restore.minDistance;
            camera.near = restore.near;
            camera.updateProjectionMatrix();
            controls.update();
            vfx.dispose();
        },

        buildControls(panel: ControlPanel) {
            const t = cfg.timing;

            const main = panel.folder("Cup break");
            main.toggle("Enabled", () => vfx.enabled, (v) => (vfx.enabled = v));
            main.buttons(
                { label: "Break", onClick: fire, primary: true },
                { label: "Reset", onClick: () => { scrubbing = false; vfx.reset(); } },
            );
            main.buttons(
                { label: "Side view", onClick: () => view(true) },
                { label: "Three-quarter", onClick: () => view(false) },
            );
            main.toggle("Auto replay", () => looping, (v) => {
                looping = v;
                scrubbing = false;
                if (v) vfx.start();
                else vfx.stop();
            });
            main.slider("Slow motion (world s / s)", { min: 0.001, max: 1, step: 0.001 }, () => t.timeScale, (v) => (t.timeScale = v));
            main.slider("Replay after, s", { min: 0.5, max: 20, step: 0.1 }, () => t.replayAfter, (v) => (t.replayAfter = v));
            main.slider("Stage, world s", { min: 0, max: 0.2, step: 0.001 }, () => t.stage, (v) => (t.stage = v));
            main.slider("Screen rate", { min: 0, max: 0.5, step: 0.001 }, () => t.screenRate, (v) => (t.screenRate = v));
            main.slider("Bullet radius, m", { min: 0, max: 0.05, step: 0.0005 }, () => t.bulletRadius, (v) => (t.bulletRadius = v));
            main.toggle("Scrub", () => scrubbing, (v) => {
                scrubbing = v;
                if (v && !vfx.broken) vfx.break(null, null);
            });
            main.slider("Scrub, screen s", { min: 0, max: 8, step: 0.01 }, () => scrub, (v) => {
                scrub = v;
                if (!scrubbing) {
                    scrubbing = true;
                    if (!vfx.broken) vfx.break(null, null);
                }
            });
            main.note("Break age = stage + world age + screen age × screen rate. Scrub poses it at a screen time on the slow-motion clock above — the same frame every time.");

            const aim = panel.folder("Aim", false);
            aim.slider("Height, cup units", { min: 0, max: 0.1, step: 0.001 }, () => cfg.aim.height, (v) => (cfg.aim.height = v));
            aim.slider("Side, cup units", { min: -0.05, max: 0.05, step: 0.001 }, () => cfg.aim.side, (v) => (cfg.aim.side = v));
            aim.slider("Yaw°", { min: -180, max: 180, step: 1 }, () => cfg.aim.yaw, (v) => (cfg.aim.yaw = v));
            aim.slider("Pitch°", { min: -60, max: 60, step: 1 }, () => cfg.aim.pitch, (v) => (cfg.aim.pitch = v));
            aim.note("The round's line when nothing gives one; acts on the next break.");

            const s = cfg.shards;
            const pieces = shardFolder(panel, "Pieces", s, 20);
            pieces.slider("Hold, world s", { min: 0, max: 0.5, step: 0.001 }, () => s.hold, (v) => (s.hold = v));

            const x = cfg.exitShards;
            const exit = shardFolder(panel, "Exit pieces", x, 30);
            exit.slider("Reach, cup units", { min: 0, max: 0.1, step: 0.001 }, () => x.reach, (v) => (x.reach = v));
            exit.slider("Hold, screen s", { min: 0, max: 5, step: 0.01 }, () => x.hold, (v) => (x.hold = v));
            exit.slider("Time scale", { min: 0, max: 0.5, step: 0.001 }, () => x.timeScale, (v) => (x.timeScale = v));
            exit.note("Pieces around the exit hole, on their own screen clock.");

            const c = cfg.coffee;
            const coffee = panel.folder("Coffee", false);
            coffee.slider("Level", { min: 0, max: 1, step: 0.01 }, () => c.level, (v) => (c.level = v));
            coffee.slider("Fill radius", { min: 0.05, max: 2, step: 0.001 }, () => c.fillRadius, (v) => (c.fillRadius = v));
            coffee.slider("Drop size", { min: 0, max: 3, step: 0.01 }, () => c.dropSize, (v) => (c.dropSize = v));

            const sp = cfg.splash;
            const splash = panel.folder("Splash", false);
            splash.slider("Time, world s", { min: 0.001, max: 0.5, step: 0.001 }, () => sp.time, (v) => (sp.time = v));
            splash.slider("Entry delay", { min: 0, max: 0.2, step: 0.001 }, () => sp.entryDelay, (v) => (sp.entryDelay = v));
            splash.slider("Exit delay", { min: 0, max: 0.2, step: 0.001 }, () => sp.exitDelay, (v) => (sp.exitDelay = v));
            splash.slider("Force", { min: 0, max: 5, step: 0.01 }, () => sp.force, (v) => (sp.force = v));
            splash.slider("Crown", { min: 0, max: 5, step: 0.01 }, () => sp.crown, (v) => (sp.crown = v));
            splash.slider("Crown radius", { min: 0.05, max: 1.5, step: 0.01 }, () => sp.crownRadius, (v) => (sp.crownRadius = v));
            splash.slider("Crown drops", { min: 0, max: 3, step: 0.01 }, () => sp.crownDrops, (v) => (sp.crownDrops = v));
            splash.slider("Corona", { min: 0, max: 5, step: 0.01 }, () => sp.corona, (v) => (sp.corona = v));
            splash.slider("Jet", { min: 0, max: 6, step: 0.01 }, () => sp.jet, (v) => (sp.jet = v));
            splash.slider("Spray", { min: 0, max: 5, step: 0.01 }, () => sp.spray, (v) => (sp.spray = v));
            splash.slider("Drips", { min: 0, max: 5, step: 0.01 }, () => sp.drips, (v) => (sp.drips = v));
            splash.slider("Hole flow", { min: 0, max: 5, step: 0.01 }, () => sp.holeFlow, (v) => (sp.holeFlow = v));

            const k = cfg.cracks;
            const cracks = panel.folder("Cracks", false);
            cracks.slider("Leaking share", { min: 0, max: 5, step: 0.01 }, () => k.count, (v) => (k.count = v));
            cracks.slider("Force", { min: 0, max: 6, step: 0.01 }, () => k.force, (v) => (k.force = v));
            cracks.slider("Delay, world s", { min: 0, max: 0.2, step: 0.001 }, () => k.delay, (v) => (k.delay = v));
            cracks.slider("Seam reach", { min: 0, max: 0.2, step: 0.001 }, () => k.seamReach, (v) => (k.seamReach = v));
            cracks.slider("Seam leak", { min: 0, max: 5, step: 0.01 }, () => k.seamLeak, (v) => (k.seamLeak = v));

            const e = cfg.entry;
            const entry = panel.folder("Entry hole", false);
            entry.slider("Offset", { min: -0.01, max: 0.01, step: 0.0001 }, () => e.offset, (v) => (e.offset = v));
            entry.slider("Plug along", { min: -0.05, max: 0.05, step: 0.0001 }, () => e.plugAlong, (v) => (e.plugAlong = v));
            entry.slider("Plug side", { min: -0.05, max: 0.05, step: 0.0001 }, () => e.plugSide, (v) => (e.plugSide = v));
            entry.slider("Plug up", { min: -0.05, max: 0.05, step: 0.0001 }, () => e.plugUp, (v) => (e.plugUp = v));
            entry.slider("Plug", { min: 0, max: 3, step: 0.01 }, () => e.plug, (v) => (e.plug = v));
            entry.slider("Depth", { min: 0, max: 0.05, step: 0.0005 }, () => e.depth, (v) => (e.depth = v));
            entry.slider("Corona", { min: 0, max: 3, step: 0.01 }, () => e.corona, (v) => (e.corona = v));
            entry.slider("Angle°", { min: 0, max: 85, step: 1 }, () => e.angle, (v) => (e.angle = v));
            entry.slider("Yaw°", { min: -90, max: 90, step: 1 }, () => e.yaw, (v) => (e.yaw = v));
            entry.slider("Pitch°", { min: -90, max: 90, step: 1 }, () => e.pitch, (v) => (e.pitch = v));

            const leaks = panel.folder(`Leaks (${cfg.leaks.length})`, cfg.leaks.length > 0);
            leaks.buttons(
                { label: "Add leak", onClick: addLeak },
                { label: "Remove last", onClick: () => { cfg.leaks.pop(); ctx.rebuildPanel(); } },
            );
            leaks.note("Placed at a random spot on the wall below the coffee; position is in the cup's own frame.");
            cfg.leaks.forEach((leak, i) => {
                const f = panel.folder(`Leak ${i + 1}`, i === cfg.leaks.length - 1);
                f.select("Shape", LEAK_SHAPES, () => leak.shape, (v) => (leak.shape = v));
                f.slider("Delay, world s", { min: 0, max: 0.3, step: 0.001 }, () => leak.delay, (v) => (leak.delay = v));
                f.slider("Size", { min: 0, max: 5, step: 0.01 }, () => leak.size, (v) => (leak.size = v));
                f.slider("Force", { min: 0, max: 5, step: 0.01 }, () => leak.force, (v) => (leak.force = v));
                f.slider("Reach (seam)", { min: 0, max: 0.1, step: 0.001 }, () => leak.reach, (v) => (leak.reach = v));
                f.slider("Yaw° (jet/fan)", { min: -180, max: 180, step: 1 }, () => leak.dirYaw, (v) => (leak.dirYaw = v));
                f.slider("Pitch° (jet/fan)", { min: -90, max: 90, step: 1 }, () => leak.dirPitch, (v) => (leak.dirPitch = v));
                f.slider("Spread° (fan)", { min: 0, max: 90, step: 1 }, () => leak.spread, (v) => (leak.spread = v));
                f.slider("Threads (fan)", { min: 1, max: 12, step: 1 }, () => leak.count, (v) => (leak.count = v));
            });

            const preview = panel.folder("Preview cup", false);
            preview.slider("Scale", { min: 0.2, max: 5, step: 0.01 }, () => cfg.preview.scale, (v) => { cfg.preview.scale = v; vfx.applyConfig(); });
            preview.note("Only the stand-in cup; in a game the effect breaks the real cup (attach).");

            const out = panel.folder("Config", false);
            out.buttons({ label: "Copy JSON", onClick: () => copyConfig(cfg), primary: true });
            out.note("Paste over src/vfx/effects/cupbreak/cupbreak-vfx.json to keep a tuning session.");
        },
    };
}

function shardFolder(panel: ControlPanel, title: string, g: CupBreakShardGroupConfig, maxForce: number): Folder {
    const f = panel.folder(title, false);
    f.slider("Force", { min: 0, max: maxForce, step: 0.01 }, () => g.force, (v) => (g.force = v));
    f.slider("Force variation", { min: 0, max: 1, step: 0.01 }, () => g.forceVariation, (v) => (g.forceVariation = v));
    f.slider("Spread°", { min: 0, max: 180, step: 1 }, () => g.spread, (v) => (g.spread = v));
    f.slider("Radial", { min: 0, max: 1, step: 0.01 }, () => g.radial, (v) => (g.radial = v));
    f.slider("Yaw° off the round", { min: -180, max: 180, step: 1 }, () => g.dirYaw, (v) => (g.dirYaw = v));
    f.slider("Pitch° off the round", { min: -90, max: 90, step: 1 }, () => g.dirPitch, (v) => (g.dirPitch = v));
    f.slider("Spin", { min: 0, max: 100, step: 0.1 }, () => g.spin, (v) => (g.spin = v));
    f.slider("Gravity", { min: -10, max: 40, step: 0.1 }, () => g.gravity, (v) => (g.gravity = v));
    f.slider("Drag", { min: 0, max: 10, step: 0.01 }, () => g.drag, (v) => (g.drag = v));
    return f;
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
