import { DustMotesVfx } from "../../vfx/effects/dustmotes";
import { defineMapVfx } from "../../kit/defineMapVfx";

/**
 * Dust motes from vfx-lab: one per scene, settings in the marker. The dust wraps whichever camera
 * renders it, so the marker's place does not matter. Feed `tick` world time (the game's slowed
 * delta) and the dust slows with a cinematic's slow motion.
 */
export default defineMapVfx({
    id: "dustmotes",
    create: (raw) => new DustMotesVfx(raw),
    anchor: { offset: [0, 0, 0] },
    singleton: true,
});
