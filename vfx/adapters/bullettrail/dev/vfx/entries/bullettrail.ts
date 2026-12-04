import { vfxEntry } from "../../kit/vfxEntry";
import BulletTrailC from "../../../src/controllers/VFX/BulletTrailC";
import { applyBulletTrailPreset, BULLET_TRAIL_PRESET_IDS, bulletTrailPresetLabel } from "../../../src/vfx/effects/bullettrail";
import labConfig from "../../../src/vfx/effects/bullettrail/bullettrail-vfx.json";
import { mountBulletTrailPreview } from "../panels/bulletTrailPreview";

export default vfxEntry(BulletTrailC, {
    label: "Bullet trail",
    group: "Weapons",
    hint: "hot streak, sparks, air wake · driven by the shot",
    defaults: labConfig,
    preview: { camera: { position: [0.9, 0.35, 1.6], target: [0, 0, 0] }, warmup: 0.55 },
    header: (panel, instance) => {
        const vfx = instance.vfx;
        mountBulletTrailPreview(panel.folder("Preview").dom, vfx.config);
        const presets = panel.folder("Presets");
        let chosen = "";
        // A preset overwrites the look in place, so the Settings below stay bound and only need a refresh.
        presets.select("Preset", BULLET_TRAIL_PRESET_IDS.map(bulletTrailPresetLabel), () => chosen, (label) => {
            chosen = label;
            const id = BULLET_TRAIL_PRESET_IDS.find((candidate) => bulletTrailPresetLabel(candidate) === label);
            if (!id) return;
            applyBulletTrailPreset(vfx.config, id);
            panel.refresh();
        });
        presets.note("Picking a preset replaces every look setting below; tweak from there — the preview above follows every change. Save point keeps it.");
    },
    schema: {
        "trail.length": { min: 0.5, max: 200, step: 0.5 },
        "trail.gap": { min: 0, max: 0.5, step: 0.005 },
        "trail.width": { min: 0.002, max: 0.3, step: 0.001 },
        "trail.coreWidth": { min: 0.02, max: 1, step: 0.01 },
        "trail.taper": { min: 0, max: 10, step: 0.05 },
        "trail.intensity": { min: 0, max: 6, step: 0.01 },
        "trail.glow": { min: 0, max: 3, step: 0.01 },
        "trail.fade": { min: 0.2, max: 6, step: 0.05 },
        "trail.headSoft": { min: 0, max: 1, step: 0.005 },
        "trail.breakup": { min: 0, max: 1, step: 0.01 },
        "trail.breakupScale": { min: 0, max: 8, step: 0.05 },
        "trail.shimmer": { min: 0, max: 12, step: 0.1 },
        "trail.wobble": { min: 0, max: 0.5, step: 0.005 },
        "trail.nearFade": { min: 0.001, max: 10, step: 0.01 },
        "trail.minScreenSize": { min: 0, max: 0.01, step: 0.0001 },
        "trail.segments": { min: 8, max: 160, step: 1 },
        "sparks.density": { min: 0, max: 30, step: 0.1 },
        "sparks.max": { min: 0, max: 512, step: 1 },
        "sparks.size": { min: 0.0005, max: 0.05, step: 0.0005 },
        "sparks.life": { min: 0.002, max: 0.5, step: 0.002 },
        "sparks.speed": { min: 0, max: 20, step: 0.1 },
        "sparks.spread": { min: 0, max: 0.1, step: 0.001 },
        "sparks.gravity": { min: -10, max: 20, step: 0.1 },
        "sparks.intensity": { min: 0, max: 6, step: 0.01 },
        "sparks.minScreenSize": { min: 0, max: 0.01, step: 0.0001 },
        "wake.length": { min: 0.02, max: 3, step: 0.01 },
        "wake.radius": { min: 0, max: 0.3, step: 0.001 },
        "wake.streaks": { min: 1, max: 24, step: 1 },
        "wake.twist": { min: -4, max: 4, step: 0.05 },
        "wake.sharpness": { min: 0.2, max: 10, step: 0.1 },
        "wake.intensity": { min: 0, max: 3, step: 0.01 },
        "demo.distance": { min: 2, max: 120, step: 1 },
        "demo.speed": { min: 10, max: 1200, step: 10 },
        "demo.timeScale": { min: 0.001, max: 1, step: 0.001 },
        "demo.pause": { min: 0, max: 5, step: 0.05 },
    },
});
