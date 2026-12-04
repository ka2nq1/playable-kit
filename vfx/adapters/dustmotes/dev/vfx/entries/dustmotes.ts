import { vfxEntry } from "../../kit/vfxEntry";
import DustMotesC from "../../../src/controllers/VFX/DustMotesC";
import labConfig from "../../../src/vfx/effects/dustmotes/dustmotes-vfx.json";

export default vfxEntry(DustMotesC, {
    label: "Dust motes",
    group: "Weather & air",
    hint: "dust hanging in the air around the camera, scope-aware",
    defaults: labConfig,
    preview: { camera: { position: [0, 1.6, 4], target: [0, 1.5, 0] } },
    schema: {
        alpha: { min: 0, max: 1, step: 0.01 },
        twinkle: { min: 0, max: 1, step: 0.01 },
        maxPixels: { min: 0.5, max: 32, step: 0.5 },
        renderOrder: { min: -100, max: 200, step: 1 },
        seed: { hidden: true },
        "wide.count": { min: 0, max: 4000, step: 10 },
        "wide.box": { min: 2, max: 60, step: 0.5 },
        "wide.nearFade": { min: 0, max: 10, step: 0.1 },
        "wide.farFade": { min: 0, max: 30, step: 0.1 },
        "wide.size": { min: 0.001, max: 0.2, step: 0.001 },
        "scope.count": { min: 0, max: 4000, step: 10 },
        "scope.windowsPerTurn": { min: 4, max: 90, step: 1 },
        "scope.distance": { min: 0.1, max: 30, step: 0.1 },
        "scope.fov": { min: 1, max: 30, step: 0.5 },
        referenceFov: { min: 20, max: 120, step: 1 },
        crossfade: { min: 1, max: 40, step: 0.1 },
    },
});
