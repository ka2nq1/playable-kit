/**
 * The map effects this playable's editor can place and tune — one tile each in the VFX grid.
 * Every file in `./entries/` is picked up by itself: ToolHub installs one per map effect
 * (`vfx-lab` part `map/<id>`), /vfx-new writes new ones. See playable-kit/vfx/ADAPTER.md.
 */

import type { VfxDevEntry } from "../kit/registry";

const modules = import.meta.glob<{ default: VfxDevEntry }>("./entries/*.ts", { eager: true });

export const VFX_ENTRIES: VfxDevEntry[] = Object.keys(modules)
    .sort()
    .map((path) => modules[path].default);
