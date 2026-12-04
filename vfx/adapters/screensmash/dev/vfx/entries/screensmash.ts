import { vfxEntry } from "../../kit/vfxEntry";
import ScreenSmashC from "../../../src/controllers/VFX/ScreenSmashC";
import labConfig from "../../../src/vfx/effects/screensmash/screensmash-vfx.json";

const unit = { min: 0, max: 1, step: 0.01 };

export default vfxEntry(ScreenSmashC, {
    label: "Screen smash",
    group: "Impacts",
    hint: "ball through a big LED screen · fired by gameplay",
    defaults: labConfig,
    schema: {
        damageScale: { min: 0.2, max: 3, step: 0.05, label: "damage scale (all on-screen sizes)" },
        "aim.u": unit,
        "aim.v": unit,
        "aim.candidates": { min: 1, max: 60, step: 1 },
        "hole.radius": { min: 4, max: 80, step: 1 },
        "hole.jag": unit,
        "hole.ember": unit,
        "ink.opacity": unit,
        "cracks.glintOpacity": unit,
        "cracks.ringChance": unit,
        "pixels.count": { min: 0, max: 200, step: 1 },
        "pixels.size": { min: 1, max: 10, step: 1 },
        "pixels.opacity": unit,
        "lines.width": { min: 1, max: 8, step: 1 },
        "lines.fullChance": unit,
        "lines.blackChance": unit,
        "lines.flicker": unit,
        "wires.count": { min: 1, max: 8, step: 1 },
        "shock.noise": unit,
        "sparks.bigChance": unit,
    },
    preview: { camera: { position: [0, -1, 30], target: [0, 0, 0] } },
});
