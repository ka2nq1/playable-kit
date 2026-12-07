/**
 * The catalogue of effects the lab can preview.
 *
 * Adding a new effect is two steps: write a handle like `createFirePitLabEffect` that wraps your
 * effect and declares its controls, then add one entry here. Nothing else in the lab needs to
 * know the effect exists — the picker, the panel and the stats line all come from this list.
 *
 * Handles are found by file (`import.meta.glob`) rather than imported: a playable that installs
 * the lab with only some effects (ToolHub) has only those handle files, and an entry whose file is
 * missing drops out of the list instead of breaking the build.
 */

import type { Object3D } from "three";
import type { Environment } from "./Environment";
import type { LabApp } from "./LabApp";
import type { ControlPanel } from "./ui/ControlPanel";

/**
 * What the lab hands an effect at creation.
 *
 * Most effects need nothing from it. The ones that do — a different set dressing, a click-to-emit
 * control — need the host rather than a second copy of it, so they get the real objects and are
 * expected to put back anything they changed in `dispose`.
 */
export interface LabEffectContext {
    readonly app: LabApp;
    readonly environment: Environment;
    /**
     * Rebuilds the whole panel from scratch.
     *
     * Controls are getter/setter bound, so `panel.refresh()` covers a changed *value*. This is for
     * the rarer case of a changed *option list* — saving or deleting a custom preset adds or
     * removes an entry from a `select`, and a select builds its options once. Call it from an
     * event handler, never from `buildControls`.
     */
    rebuildPanel(): void;
}

export interface LabEffectHandle {
    /** Added to the scene by the lab and removed on teardown. */
    readonly object3d: Object3D;
    /** Advanced from the lab's single loop. */
    update(dt: number): void;
    /** Appends this effect's folders to the (already cleared) panel. */
    buildControls(panel: ControlPanel): void;
    /** One short line for the stats overlay, e.g. live particle counts. */
    statsLine(): string;
    /** Whatever is worth poking at from the console via `__vfxLab.effect.debug`. */
    readonly debug?: Record<string, unknown>;
    dispose(): void;
}

export interface LabEffectEntry {
    id: string;
    /** The name shown in the picker. Short — it is what you scan the list for. */
    label: string;
    /** The second line under the label: what the effect actually is. */
    hint: string;
    /**
     * Heading the entry is listed under. Entries sharing a group must stay adjacent here — the
     * picker emits a heading whenever the group changes, so a split group prints twice.
     */
    group: string;
    create(ctx: LabEffectContext): LabEffectHandle;
}

type LabEffectFactory = (ctx: LabEffectContext) => LabEffectHandle;
type LabEffectSlot = Omit<LabEffectEntry, "create"> & { create: LabEffectFactory | undefined };

const handles = import.meta.glob<Record<string, LabEffectFactory>>("./effects/*LabEffect.ts", { eager: true });

function handle(file: string, factory: string): LabEffectFactory | undefined {
    return handles[`./effects/${file}.ts`]?.[factory];
}

const ALL: readonly LabEffectSlot[] = [
    {
        id: "firepit",
        label: "Fire pit",
        hint: "sparks / embers / smoke",
        group: "Fire & lava",
        create: handle("firePitLabEffect", "createFirePitLabEffect"),
    },
    {
        id: "lavasurface",
        label: "Lava surface",
        hint: "animated shader",
        group: "Fire & lava",
        create: handle("lavaSurfaceLabEffect", "createLavaSurfaceLabEffect"),
    },
    {
        id: "lavaimpact",
        label: "Lava impact",
        hint: "molten burst",
        group: "Fire & lava",
        create: handle("lavaImpactLabEffect", "createLavaImpactLabEffect"),
    },
    {
        id: "heatdistortion",
        label: "Heat distortion",
        hint: "refracting hot air",
        group: "Fire & lava",
        create: handle("heatDistortionLabEffect", "createHeatDistortionLabEffect"),
    },
    {
        id: "glowingcracks",
        label: "Glowing cracks",
        hint: "procedural fracture shader",
        group: "Fire & lava",
        create: handle("glowingCracksLabEffect", "createGlowingCracksLabEffect"),
    },
    {
        id: "water",
        label: "Water ripples",
        hint: "expanding rings on the surface",
        group: "Water",
        create: handle("waterLabEffect", "createWaterLabEffect"),
    },
    {
        id: "watersurface",
        label: "Water surface",
        hint: "animated shader",
        group: "Water",
        create: handle("waterSurfaceLabEffect", "createWaterSurfaceLabEffect"),
    },
    {
        id: "watersplash",
        label: "Water splash",
        hint: "impact burst",
        group: "Water",
        create: handle("waterSplashLabEffect", "createWaterSplashLabEffect"),
    },
    {
        id: "waterfog",
        label: "Water fog",
        hint: "drifting surface mist",
        group: "Water",
        create: handle("waterFogLabEffect", "createWaterFogLabEffect"),
    },
    {
        id: "swampbubbles",
        label: "Swamp bubbles",
        hint: "surface gas",
        group: "Water",
        create: handle("swampBubblesLabEffect", "createSwampBubblesLabEffect"),
    },
    {
        id: "icesurface",
        label: "Ice surface",
        hint: "transparency, refraction, frost",
        group: "Ice",
        create: handle("iceSurfaceLabEffect", "createIceSurfaceLabEffect"),
    },
    {
        id: "snowstorm",
        label: "Snowstorm",
        hint: "localized drifting blizzard",
        group: "Ice",
        create: handle("snowstormLabEffect", "createSnowstormLabEffect"),
    },
    {
        id: "risingembers",
        label: "Rising embers",
        hint: "ambient heat column",
        group: "Ambient",
        create: handle("risingEmbersLabEffect", "createRisingEmbersLabEffect"),
    },
    {
        id: "smokewisps",
        label: "Smoke wisps",
        hint: "rising strands",
        group: "Ambient",
        create: handle("smokeWispsLabEffect", "createSmokeWispsLabEffect"),
    },
    {
        id: "fireflies",
        label: "Fireflies",
        hint: "ambient drifting lights",
        group: "Ambient",
        create: handle("firefliesLabEffect", "createFirefliesLabEffect"),
    },
    {
        id: "dustmotes",
        label: "Dust motes",
        hint: "dust hanging in the air, scope-aware",
        group: "Ambient",
        create: handle("dustMotesLabEffect", "createDustMotesLabEffect"),
    },
    {
        id: "lightshafts",
        label: "Light shafts",
        hint: "sun shafts out of an alley + ground pool",
        group: "Ambient",
        create: handle("lightShaftsLabEffect", "createLightShaftsLabEffect"),
    },
    {
        id: "screensmash",
        label: "Screen smash",
        hint: "ball through a big LED screen",
        group: "Impacts",
        create: handle("screenSmashLabEffect", "createScreenSmashLabEffect"),
    },
    {
        id: "glassshatter",
        label: "Glass shatter",
        hint: "pane a round goes through",
        group: "Impacts",
        create: handle("glassShatterLabEffect", "createGlassShatterLabEffect"),
    },
    {
        id: "cupbreak",
        label: "Cup break",
        hint: "round through a coffee cup",
        group: "Impacts",
        create: handle("cupBreakLabEffect", "createCupBreakLabEffect"),
    },
    {
        id: "maskshatter",
        label: "Mask shatter",
        hint: "head mask bursting into chunks",
        group: "Impacts",
        create: handle("maskShatterLabEffect", "createMaskShatterLabEffect"),
    },
    {
        id: "bullettrail",
        label: "Bullet trail",
        hint: "hot streak, sparks, air wake",
        group: "Weapons",
        create: handle("bulletTrailLabEffect", "createBulletTrailLabEffect"),
    },
    {
        id: "candle",
        label: "Candle",
        hint: "flame blown out by a bullet, smoke",
        group: "Weapons",
        create: handle("candleLabEffect", "createCandleLabEffect"),
    },
    {
        id: "sky",
        label: "Sky & atmosphere",
        hint: "procedural sky, weather, day/night",
        group: "Sky",
        create: handle("skyLabEffect", "createSkyLabEffect"),
    },
];

export const EFFECTS: readonly LabEffectEntry[] = ALL.filter((e): e is LabEffectEntry => e.create !== undefined);
