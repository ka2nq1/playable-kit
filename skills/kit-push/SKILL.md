---
name: kit-push
description: Take fixes and improvements made in the current playable's kit-tool files (editor, vfx-lab effects, adapters, cinematic) back into playable-kit and publish them to ToolHub. Use when the user says /kit-push, "перенеси в кіт", or at the end of a playable when its copies have local changes.
---

# Playable → playable-kit → ToolHub

1. `toolhub status` (no `.toolhub.json` but a `.kit.json` → `toolhub adopt` first).
2. For every `local` file: a short diff against the tool's version
   (`~/.toolhub/cache/<id>/<version>/files/<path>`), and classify it yourself — **generic** (a fix or
   feature every playable wants) or **project** (only this game). Present the list with your
   recommendation; ask once (AskUserQuestion, multiSelect) which to push.
3. Generic → `toolhub push <files...>` (writes into `~/projects/playable-kit`; `--source <dir>` if
   the kit is elsewhere). Half generic, half project: edit the kit file by hand with only the generic
   half; the playable's file then stays `local` on purpose.
4. Project-only → `toolhub diverge <file> <reason>` so it stops showing up.
5. Also worth taking back even though they are not tracked: a VFX controller + panel that turned out
   generic → `KIT/vfx/adapters/<id>/` (layout as `waterfog`), then `node KIT/vfx-lab/toolhub/modules.mjs`.
6. In the kit, per touched tool: a line in `CHANGELOG.md → ## Unreleased`, bump `version` in its
   `toolhub.json` (patch for fixes, minor for features, breaking → see kit CLAUDE.md), solved INBOX
   entries → `## Done` with the date. Ask once, then: commit, `git push`, and
   `toolhub publish <tool folder>` for each bumped tool. Then `toolhub update` here — the pushed files
   become clean.

`conflict` files are never pushed: merge with the user per hunk, then `toolhub resolve`.
