---
name: kit-install-editor
description: Install the playable-kit in-game editor into the current 3D playable from ToolHub — the path editor (V; paths, markers, Tune tab) and/or the VFX lab (B; map VFX placement and tuning), docked or in its own window. Use when the user asks to add/install/set up the editor, the path editor, the in-game VFX lab or the kit in a playable.
---

# Install the in-game editor

Two ToolHub tools share the editor core: `path-editor` (part `editor`, V) and `vfx-lab` (part
`editor`, B; map effects are `map/<id>`). Source: `~/projects/playable-kit/editor/`. The procedure is
its INTEGRATION.md — after install in `.toolhub/docs/<tool>/INTEGRATION.md`; read it first, follow its
steps in order.

The user only wants to make decisions, not do the work. So:

1. Confirm it is a 3D `@hitplay/playable_template` project (package.json, three in deps). 2D → stop and say so.
2. Which tools (path editor, VFX lab, both) — ask if the request does not say. Keys: V and B unless
   the game uses them (grep `"KeyV"`/`"KeyB"`) — then offer `--set <tool>.hotkey=KeyX`.
3. `toolhub add <specs> --dry-run` in the playable, show the summary (a `.kit.json` without a
   `.toolhub.json` → `toolhub adopt` first). Anything *skipped* is a decision → ask with
   AskUserQuestion, offering the options INTEGRATION.md lists for it. Then for real.
4. Steps 2–6 of INTEGRATION.md (skip whatever a previous install of the other tool already did). Find
   the project's own owners of scene, renderer, camera, pause, input and update loop yourself (grep
   `class ThreeC`, `CameraC`, `TimeC`, `setPaused`, `UpdateController`) — read only the files you
   need. Fill every `TODO(kit)` in `dev/editor.config.ts` and remove the marker.
5. A project with its own editor already (step 7): do not touch it in the same pass. Ask whether to
   migrate it now, later, or keep both with different keys.
6. Whenever something in the kit does not fit: keep the project-side workaround minimal and record
   it with the `kit-note` procedure (append to `~/projects/playable-kit/INBOX.md`).

Don't run the dev server, build or typecheck unless the user agrees (one-line ask at the end).

Finish with: what was copied, what was edited in the project (file list), the open decisions if
any, and which keys open what under npm start.
