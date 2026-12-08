---
name: kit-pull
description: Update the current playable's kit tools (editor, vfx-lab effects, path editor, cinematic) to their latest versions in ToolHub, keeping local and deliberate differences. Use when the user says /kit-pull, "онови кіт", or before starting new work in an older playable.
---

# ToolHub → playable

Kit tools reach playables through ToolHub (`toolhub`, see `~/projects/tool-hub/README.md`); a version
exists there once someone ran `toolhub publish` in the kit.

1. No `.toolhub.json` but a `.kit.json` → `toolhub adopt` first (matches every kit file to its tool,
   keeps local changes visible). Show its summary.
2. `toolhub status` → which tools have newer versions, which files are changed here.
3. `toolhub update --dry-run`, show it; then `toolhub update`. Files new in a version arrive too.
4. `conflict` files: show both sides' change briefly (upstream:
   `~/.toolhub/cache/<id>/<version>/files/<path>`), propose a merge, ask per file (keep mine / take
   the tool's / merged). After writing the merge: `toolhub resolve <file>`.
   `changed here` files are kept — offer `/kit-push` for them at the end.
5. Read the tool's CHANGELOG in `.toolhub/docs/<id>/` for entries newer than the old version — steps
   that need project changes (a new config field, a renamed hook) go into `dev/editor.config.ts` /
   the kit host call.

Finish with: updated tools (old → new), merged conflicts, project-side changes. No builds unless asked.
