import { MaskShatterVfx } from "../../vfx/effects/maskshatter";
import { defineMapVfx } from "../../kit/defineMapVfx";

/**
 * Mask shatter from vfx-lab: the marker carries the look and stands on the ground under the head.
 * The game hands it the real mask (`MaskShatterC.all[0]?.vfx.setMask(mesh)`) and fires it with
 * `vfx.shatter(headCentre, shotDirection, { floor, avoid })` or scrubs it with `prepare` + `apply(age)`;
 * points are local to the effect object. Without a mask (the editor tile) it breaks a stand-in shell.
 */
export default defineMapVfx({
    id: "maskshatter",
    create: (raw) => new MaskShatterVfx(raw),
    anchor: { offset: [0, 1.6, 0] },
    event: true,
});
