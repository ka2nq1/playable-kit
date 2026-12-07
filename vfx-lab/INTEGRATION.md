# VFX Lab — integrating into a playable

Read by Claude Code when the tool is installed (ToolHub copies it to `.toolhub/docs/vfx-lab/`).

## What lands where

| Module | Path in the playable | Ships? |
| --- | --- | --- |
| `core` | `src/vfx/core/` | yes |
| `effect/<id>` | `src/vfx/effects/<id>/` (code + its JSON config) | yes |
| `adapter/<id>` | `src/controllers/VFX/<Name>C.ts`, `dev/vfx/entries/<id>.ts`, `dev/vfx/panels/*` | controller yes |
| `lab` + `lab/<id>` | `tools/vfx-lab/` | no |

`src/vfx/` imports only `three`. The package index (`src/vfx/index.ts`) is not installed: it names
every effect. Import an effect from its folder: `import { FirePitVfx } from "../vfx/effects/firepit"`.

## An effect without the kit editor

One `Object3D`, one `update(dt)`, `dispose()` — see "Using it in a game" in the effect's section of
the lab README. Add `effect.object3d` to the scene, call `update(dt)` from the game loop, feed the
config from `<id>-vfx.json` (or the preset the person exported from the lab).

## An effect as a map effect (kit editor, V)

Needs `kit-editor`. Install `adapter/<id>`, then two lines in the playable: import the entry into
`VFX_ENTRIES` in `dev/vfx/registry.ts`, and `<Name>C.init()` after `setKitHost`. Event effects
(`event: true` — splash, impact, ripples) are fired by gameplay with `<Name>C.burstAt(position)`.
Details: `ADAPTER.md` next to this file.

## The lab inside the playable

`lab` installs the harness into `tools/vfx-lab/`; each installed effect brings its lab entry
(`lab/<id>`) automatically. Add `"lab": "vite --config tools/vfx-lab/vite.config.ts"` to
`package.json` scripts; `npm run lab` opens it on :5188. It tunes the playable's own
`src/vfx/effects/*`, so a value saved there is the value the game plays. Never imported by the game.
