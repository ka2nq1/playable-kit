import { ScreenSmashVfx } from "../../vfx/effects/screensmash";
import { defineMapVfx } from "../../kit/defineMapVfx";

/**
 * Screen smash from vfx-lab: one per scene, settings in the marker. The marker's place does not
 * matter — the game attaches the effect to its real screen (`vfx.attach(surface)`), shows
 * `vfx.texture` on that screen and calls `vfx.smash(u, v)` on a hit. Unattached (the editor tile)
 * it breaks a stand-in panel.
 */
export default defineMapVfx({
    id: "screensmash",
    create: (raw) => new ScreenSmashVfx(raw),
    anchor: { offset: [0, 0, 0] },
    singleton: true,
    event: true,
});
