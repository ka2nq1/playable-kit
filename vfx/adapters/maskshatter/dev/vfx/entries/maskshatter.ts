import { vfxEntry } from "../../kit/vfxEntry";
import MaskShatterC from "../../../src/controllers/VFX/MaskShatterC";
import labConfig from "../../../src/vfx/effects/maskshatter/maskshatter-vfx.json";

export default vfxEntry(MaskShatterC, {
    label: "Mask shatter",
    group: "Impacts",
    hint: "head mask bursting into chunks · fired by gameplay",
    defaults: labConfig,
    preview: { camera: { position: [0.9, 0.25, 1.4], target: [0, -0.15, 0] } },
    schema: {
        pieces: { min: 1, max: 32, step: 1 },
        seed: { hidden: true },
        "burst.speed": { min: 0, max: 10, step: 0.05 },
        "burst.alongShare": { min: 0, max: 1, step: 0.01 },
        "burst.push": { min: -5, max: 15, step: 0.05 },
        "burst.lift": { min: -5, max: 6, step: 0.05 },
        "burst.jitter": { min: 0, max: 1, step: 0.01 },
        "burst.spin": { min: 0, max: 40, step: 0.5 },
        gravity: { min: 0.1, max: 30, step: 0.1 },
        floor: { min: -5, max: 0, step: 0.01 },
        restLift: { min: 0, max: 0.2, step: 0.005 },
        avoidAwaySpeed: { min: 0, max: 5, step: 0.05 },
        "standIn.size": { min: 0.02, max: 0.5, step: 0.005 },
        "standIn.segmentsAround": { min: 3, max: 64, step: 1 },
        "standIn.segmentsDown": { min: 2, max: 48, step: 1 },
        "standIn.selfLight": { min: 0, max: 1, step: 0.01 },
        "demo.direction": { min: -1, max: 1, step: 0.01 },
        "demo.duration": { min: 0.1, max: 5, step: 0.05 },
        "demo.pause": { min: 0, max: 3, step: 0.05 },
    },
});
