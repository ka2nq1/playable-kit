import { LightShaftsVfx } from "../../vfx/effects/lightshafts";
import { defineMapVfx } from "../../kit/defineMapVfx";

/**
 * Light shafts from vfx-lab: one instance per opening (alley mouth). The marker stands on the
 * ground in the opening, its yaw turns local +Z towards where the light goes; `fitSize` takes the
 * opening's width from the anchor mesh.
 */
export default defineMapVfx({
    id: "lightshafts",
    create: (raw) => new LightShaftsVfx(raw),
    anchor: { offset: [0, 0, 0] },
    fitSize: (vfx, size) => {
        vfx.config.opening.width = size;
    },
});
