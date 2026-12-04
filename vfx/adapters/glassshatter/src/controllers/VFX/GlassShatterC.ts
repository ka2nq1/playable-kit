import { GlassShatterVfx } from "../../vfx/effects/glassshatter";
import { defineMapVfx } from "../../kit/defineMapVfx";

/**
 * Glass shatter from vfx-lab: one breakable pane per marker, standing on it (origin at the pane's
 * bottom centre, glass facing the marker's +z). Gameplay fires it with
 * `GlassShatterC.burstAt(worldPoint)` (a round along the pane's -z) or, for a real flight,
 * `instance.vfx.impact(worldPoint, worldDirection)`; `instance.vfx.reset()` makes it whole again.
 * A host scrubbing a cinematic drives `instance.vfx.pane.fracture/apply` itself.
 */
export default defineMapVfx({
    id: "glassshatter",
    create: (raw) => new GlassShatterVfx(raw),
    anchor: { offset: [0, 0, 0] },
    event: true,
    // The footprint is the pane's width; the height keeps the pane's proportions.
    fitSize: (vfx, size) => {
        const pane = vfx.config.pane;
        pane.height *= size / pane.width;
        pane.width = size;
    },
});
