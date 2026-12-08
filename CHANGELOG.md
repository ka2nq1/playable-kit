# Changelog

## Unreleased

- vfx-lab 0.7.0: the bullet trail's demo holds the round still (the sniper playables' own bullet,
  `bullettrail/round.ts`) with the air and the trail streaming past — `start()` is the hover,
  `burst()` one fly-by; the editor preview follows. Lab backdrops (volcano, studio dark/grey,
  daylight, night, white) with their own light, remembered across effects. Switching effects puts
  the lab's set, sky, fog and camera back (the sky no longer leaves its colour in the background).
  Inside ToolHub (`?hub=1&lang&theme`) the panel docks beside the view in ToolHub's look, in
  Ukrainian (`src/lab/ui/uk.json`) when the hub is.
- Cinematic demo: FIRE is back after leaving the editor, also when it was opened mid-shot (cinematic 0.2.1).
- In-game VFX lab (B): **team presets** from ToolHub on every placed effect — a list to apply one
  (look only, not placement; Save point keeps it) and "Save as team preset". Goes through the dev
  server (`/__kit/presets` in `kitEditorPlugin.mjs`) and the `toolhub` CLI's login; off in the demo.
- vfx-lab: the online lab gets a picture of the view with each saved preset (`snapshot`).
- vfx-lab: the standalone lab answers ToolHub's online VFX lab (`src/lab/hub.ts`, postMessage) —
  presets are loaded over the effect's JSON and the current config is read back; `?effect=<id>`
  opens an effect directly.
- **Breaking — kit-editor is gone.** Its editor is now part `editor` of two independent tools:
  `path-editor` (V: routes, markers, Tune, project sections) and `vfx-lab` (B: the VFX grid; map
  effects are `map/<id>`, which replace `kit-editor=adapter/<id>`). The key is the playable's own
  `dev/hotkeys/<tool>.ts`, picked on the ToolHub page before install (`--set <tool>.hotkey=…`).
  `dev/boot.ts` → `dev/boot/<tool>.ts`. The editor opens docked by default; ⧉ still pops it out.
  `dev/vfx/registry.ts` (template) globs `./entries/*.ts`. Existing playables: `toolhub add
  path-editor vfx-lab=editor`, then delete `dev/boot.ts`.
- Cinematic → "Cinematic editor"; its key is `dev/hotkeys/cinematic.ts` (C by default, ToolHub setting).
- ToolHub: every kit tool has a short `description` and Ukrainian texts in `i18n/uk.json` (effect and
  part names come from `vfx-lab/toolhub/effects.uk.json` through the modules generators).
- New tool `playable-workflow` (`workflow/`): shared Claude Code rules, agents and skills for playables.

- ToolHub: tools are independent. kit-editor 0.4.0 no longer requires path-editor (the vendored copy
  is inside) and owns the map-effect adapters: `toolhub add kit-editor=adapter/<id>` brings the
  effect and `src/vfx/core` along. vfx-lab 0.4.0 has no adapters and requires nothing.

- Installing and updating go through ToolHub: INTEGRATION.md, ADAPTER.md and the cinematic README use `toolhub add`; skills `/kit-pull`, `/kit-push`, `/kit-install-editor`, `/vfx-new` use `toolhub` (`adopt` for playables with a `.kit.json`). `scripts/kit.mjs` stays for old playables. Published: kit-editor 0.3.2, vfx-lab 0.3.2, cinematic 0.1.2.
- Path editor demo loads its default paths relative to the page, so the built demo (ToolHub, path-editor 0.5.2) shows them from any folder.
- **ToolHub**: every tool folder has a `toolhub.json`; published to ToolHub (vfx-lab 0.3.1, kit-editor 0.3.1, path-editor 0.5.1, cinematic 0.1.1) with demos and catalog previews (`preview/`). The lab registry finds effect handles by file, so a lab with only some effects builds. Cinematic demo: folder imports (`./kit/cinematic`) resolve in the build.
- **Cinematic module** (`cinematic/`): projectile shot cinematics from Hostage Shot Window, made game-independent — runtime `src/kit/cinematic/` (`CinematicPlayer`, `ShotTimeline`, slow motion as a screen→world time mapping, key cameras path/follow/orbit, cast, events, bursts, shakes, overlay), the C editor `dev/cinematic/` with `dev/cinematic.config.ts`, `cinematicEditorPlugin.mjs`, and a demo playable (`npm run cinematic:demo`, Range Shot). The game supplies object kinds and event types through `CinematicHost`.
- New lab effects from Hostage Shot Window, each with an adapter and a demo tile: `glassshatter`, `cupbreak`, `candle`, `maskshatter`, `dustmotes`, `lightshafts`.

- Sky: cinematic controls — sun rays (`sun.rays*`), sunset underlighting, silver lining on edges, stretched decks and a gap round the sun (`clouds.glow*`, `rim*`, `stretch`, `sunGap*`); all default off, existing presets unchanged. 10 `cine-*` presets. The editor's Sky panel gets a preset list (`vfxEntry` option `header`: extra folders above the generated Settings).
- **Editor redesign** (breaking for anything built on 0.1): its own window by default (dock as fallback), a menu bar of sections — Scene, VFX, Tune, project tabs — and a status line. VFX is a grid of tiles with live previews rendered from the effects themselves; a tile opens the effect's editor (points as chips, actions, controls in columns). `placeTab`/`tabSelect`/`embed.css` removed; `VfxDevEntry` gains `group`, `hint`, `preview`, `burst`, `defaultConfig`.
- `defineMapVfx()` (runtime) + `vfxEntry()` (editor): a map effect in two small files, with controls generated from the effect's config. Adapters for all 16 lab effects in `vfx/adapters/`.
- `EditorConfig.saveDisabled` — Save becomes a no-op with a note beside every Save button (the public demo).
- `defaults.ts` globs root-relative (`/resources/editor/defaults/`): the playable's Vite root must be `src/`.
- `demo/`: Campfire Night, a playable built straight from the kit's files, deployed to GitHub Pages on every push.

- **One repository.** three-js-path-editor is now `path-editor/` and vfx-lab is `vfx-lab/` (merged with history). `kit.mjs copy` takes a kit path (`vfx-lab/src/vfx/effects/<id>`) instead of `vfx-lab:<path>`; `.kit.json` records `kit.commit` and kit-relative `from`. Root `package.json`: `setup`, `lab`, `path-editor:*`, `vendor`. Skills updated.

- Skill `daily-report` moved into the kit (was a local skill on one machine).

## 0.1.0 — 2026-10-28

- Editor merged from Basketball Stars 1v1 (V mode: marker = effect, per-instance settings, Place tab, panel tabs as a dropdown, dev/ outside the Vite root, serve-only plugin) and Pure Sniper Choice-Driven (named waypoints kept on delete, camera FOV / camera-children helpers, project tabs), on three-path-editor 0.5.0 (isolateUi, pivotUnderPointer, yaw gizmo, Visuals tab, camera rigs).
- Game-specific parts moved behind `dev/editor.config.ts` (`EditorConfig`) and `setKitHost`.
- New: pop-out panel window; Tune tab (auto-built controls for live JSON configs); saves no longer reload the page; `src/kit/routes.ts` with live route editing.
- `scripts/kit.mjs` — tracked copying between kit / vfx-lab and playables.
- Skills: kit-install-editor, vfx-new, kit-note, kit-push, kit-pull, kit-review. Agents: scout, coder.
