# Cinematic — projectile shot cinematics and their editor (C)

A slow-motion shot cinematic for 3D playables (three.js): a projectile flies a curve at its real
speed, keys decide the slow motion, the camera and what it looks at, and the game's own objects and
events play along. One JSON file drives the game and the editor, so the editor never shows something
the game would play differently. Taken from Hostage Shot Window's bullet cinematic and made
game-independent.

**See it:** `npm run cinematic:demo` from the kit root — Range Shot: FIRE plays the shot, C opens the
editor on the same file (`cinematic/demo/`, a playable built from these exact files).

Independent of the kit editor (V): a playable can have either or both.

## The model

- **Two clocks.** `t` — timeline (screen) seconds; `τ` — world seconds. Each key has a `slowmo` (world
  seconds per screen second), the stretch into it a bezier from the previous rate. The projectile flies
  at `projectile.speed` in world time; slow motion is only the `t → τ` mapping (`ShotTimeline`), so
  anything the game predicts from the flight agrees with what the cinematic shows.
- **Keys.** Camera and look point in the projectile's frame (x right, y up, z along the flight), FOV,
  roll; the stretch into a key has a duration (or is *anchored* to a distance event, then the duration
  is solved so the projectile is there), a hold, and a camera move: `path` (world curve through the
  key cameras), `follow` (rides with the projectile) or `orbit` (swings around it).
- **Objects.** The cast: `kind` + `model` from the game's host, placed by the kit — position/yaw/tilt/
  scale, transform keys over `t`, a drive along the facing over `τ`, or held by another object's node.
  `params` carry kind-specific values.
- **Events.** `type` from the game's host, triggered at a time or at a flown distance, with a target,
  a secondary object and numeric `params`. The host's `apply` runs every frame as a pure function of
  the event's age, so scrubbing works both ways.
- **VFX keys** (bursts — smoke, liquid, glass, sparks, dust — speed lines, vignette, flash) and
  **shakes**, timed relative to keys so a retimed key carries them along.

## What lands where

| Kit path | Path in the playable | Ships? | What |
| --- | --- | --- | --- |
| `files/src/kit/cinematic/` | `src/kit/cinematic/` | yes | runtime: `CinematicPlayer`, `ShotTimeline`, `ProjectilePath`, cast, bursts, overlay, types |
| `files/dev/cinematic/` | `dev/cinematic/` | no | the editor (C) |
| `files/templateLibs/cinematicEditorPlugin.mjs` | `templateLibs/` | no | dev-server injection + save/load of `src/resources/editor/**.json` |
| — | `dev/cinematic.config.ts` | no | this game's half of the editor (playable-owned) |
| — | `src/resources/editor/cinematics/*.json` | yes | the cinematics (`.base.json` = starting version for Revert) |

`src/kit/cinematic/` imports only `three`. `dev/cinematic/` imports `three`, `src/kit/cinematic/` and
`../cinematic.config`.

## Installing into a playable

```
KIT=~/projects/playable-kit
node $KIT/scripts/kit.mjs copy <playable> cinematic/files/src/kit/cinematic src/kit/cinematic
node $KIT/scripts/kit.mjs copy <playable> cinematic/files/dev/cinematic dev/cinematic
node $KIT/scripts/kit.mjs copy <playable> cinematic/files/templateLibs/cinematicEditorPlugin.mjs templateLibs/cinematicEditorPlugin.mjs
```

1. **vite.config.js:** `plugins: [...template.plugins, cinematicEditorPlugin()]`
   (`import { cinematicEditorPlugin } from "./templateLibs/cinematicEditorPlugin.mjs"`). tsconfig
   `include` must cover `dev/**/*`, `resolveJsonModule` on (same as the kit editor).
2. **The host** (`src/…/cinematicHost.ts`, game code): a `CinematicHost` — `scene`, `overlayParent`,
   `createProjectile()` (model along +Z), `objectKinds` (each `create(object)` returns a view: `root`,
   optional `update(object, t, tau)` for clips, `focus`, `node`), `eventTypes` (`apply(context)` with
   `fired`, `worldAge`, `screenAge`, `point`, `direction`, `target`), optional `trail()` — the kit's
   `bullettrail` lab effect fits as it is. `cinematic/demo/src/game/cinematicHost.ts` is the example.
3. **The game:** `new CinematicPlayer(host, json)`; on the shot `player.play({ onEvent, onComplete })`
   and `player.tick(unscaledDt, camera)` every frame while `player.isPlaying` (the game's camera
   controller must not write the camera meanwhile); outside it `player.showGameplay(worldTime)`.
4. **`dev/cinematic.config.ts`:** `defineCinematicEditor({ title, player, cinematics, scene, renderer,
   camera, onFrame, setPaused, onEnable?, onDisable?, gameplayTime? })` —
   `cinematic/demo/dev/cinematic.config.ts` is the example. `setPaused(true)` must stop gameplay *and*
   whatever writes the camera every frame; `onFrame` must keep firing while paused.
5. `npm start`, press C.

## Rules

- Nothing under `files/` names a game. Need something from the game? Add a field to `CinematicHost`
  or `CinematicEditorConfig` — that is a kit change (CHANGELOG, this file).
- Event and object `apply`/`update` are functions of time, never of the previous frame: the editor
  scrubs backwards.
- The cinematic's world-time effects (bursts, events) age in `τ`; screen-space ones (speed lines,
  shakes) in `t`.
