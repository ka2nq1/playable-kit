---
name: playable-claude-md
description: Write or trim a playable's CLAUDE.md so it holds only what is specific to this game, with the shared rules coming from .claude/rules (installed by the ToolHub tool playable-workflow). Use when the user says /playable-claude-md, "онови CLAUDE.md", or when starting a new playable.
---

# A playable's CLAUDE.md

The shared rules live in `.claude/rules/` (code, size and devices, working agreement) and load by
themselves. `CLAUDE.md` is only about this game.

1. Read the current `CLAUDE.md` (if any) and the three rule files.
2. Drop from `CLAUDE.md` everything the rules already say (comments, scope, verification,
   performance, animation, DRY…). Where the project is stricter than a rule, keep one line that says
   so ("no comments at all, stricter than the shared rule").
3. Keep or write, short:
   - **Project** — what the game is, the core loop, in 3–6 lines.
   - **Where things live** — a table: concern → file, for the systems someone will touch.
   - **How the key system fits together** — numbered steps (e.g. input → camera → character → weapon).
   - **Traps** — this project's non-obvious facts (two GLBs that must stay in sync, a flipped mesh,
     a font setup, a sibling project a system must stay aligned with).
   - **Commands** — only if they differ from the template's.
4. Show the diff summary (what was removed as covered by rules, what was added) and write it.
