import { vfxEntry } from "../../kit/vfxEntry";
import GlassShatterC from "../../../src/controllers/VFX/GlassShatterC";
import labConfig from "../../../src/vfx/effects/glassshatter/glassshatter-vfx.json";

const unit = { min: 0, max: 1, step: 0.01 };

export default vfxEntry(GlassShatterC, {
    label: "Glass shatter",
    group: "Impacts",
    hint: "pane a round goes through · fired by gameplay",
    defaults: labConfig,
    schema: {
        "pane.width": { min: 0.2, max: 5, step: 0.01 },
        "pane.height": { min: 0.2, max: 5, step: 0.01 },
        "break.force": { min: 0, max: 3, step: 0.01 },
        "break.hole": { min: 0.01, max: 1, step: 0.005 },
        "break.drag": { min: 0.5, max: 200, step: 0.5 },
        "break.chip": { min: 0.1, max: 6, step: 0.05 },
        "break.crumble": unit,
        "break.spray": unit,
        "look.roughness": { min: 0, max: 4, step: 0.05, label: "wear" },
        "look.opacity": { min: 0, max: 0.5, step: 0.005 },
        "look.shardOpacity": { min: 0, max: 0.5, step: 0.005 },
        "look.sun": { hidden: true },
        "time.timeScale": { min: 0, max: 1, step: 0.001, label: "slow motion (world s per screen s)" },
    },
    preview: { camera: { position: [0.9, 0.75, 2.4], target: [0, 0.55, 0] } },
});
