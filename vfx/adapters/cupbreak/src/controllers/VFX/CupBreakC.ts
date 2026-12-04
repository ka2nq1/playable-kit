import { CupBreakVfx } from "../../vfx/effects/cupbreak";
import { defineMapVfx } from "../../kit/defineMapVfx";

/**
 * Coffee cup break from vfx-lab: one instance per marker, settings in the marker. On its own the
 * marker shows a stand-in cup standing on it, and `CupBreakC.burstAt(position)` breaks it.
 * With a real cup the game calls `vfx.attach(cupRoot)` (any root laid out like the sniper
 * playable's Cup.glb; `createCupRoot(model)` prepares a loaded one), then
 * `vfx.break(worldPoint, worldDirection)` when the round passes — or `vfx.pose(worldAge, screenAge)`
 * each frame to drive it from a scrubbed cinematic clock.
 */
export default defineMapVfx({
    id: "cupbreak",
    create: (raw) => new CupBreakVfx(raw),
    anchor: { offset: [0, 0, 0] },
    event: true,
});
