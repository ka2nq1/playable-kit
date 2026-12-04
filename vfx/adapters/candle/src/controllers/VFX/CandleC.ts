import { CandleVfx } from "../../vfx/effects/candle";
import { defineMapVfx } from "../../kit/defineMapVfx";

/**
 * Candle from vfx-lab: a stand-in candle with a flickering flame standing on the marker. Gameplay
 * blows it out with `CandleC.burstAt(worldPosition)` (or `vfx.blowOut(localDirection)` for a known
 * bullet direction) and relights it with `vfx.reset()`. A real candle in the map takes the flame
 * with `vfx.attach(candleRoot)`.
 */
export default defineMapVfx({
    id: "candle",
    create: (raw) => new CandleVfx(raw),
    anchor: { offset: [0, 0, 0] },
    event: true,
});
