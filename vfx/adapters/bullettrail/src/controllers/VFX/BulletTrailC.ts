import { BulletTrailVfx } from "../../vfx/effects/bullettrail";
import { defineMapVfx } from "../../kit/defineMapVfx";

/**
 * Bullet trail from vfx-lab: the marker only carries the look. The trail is drawn in world space
 * along the round's real flight, so the game drives it with `BulletTrailC.all[0]?.vfx.pose(...)`;
 * where the marker stands does not matter (it is the origin of the editor's demo flight).
 */
export default defineMapVfx({
    id: "bullettrail",
    create: (raw) => new BulletTrailVfx(raw),
    anchor: { offset: [0, 1.2, 0] },
    singleton: true,
    event: true,
});
