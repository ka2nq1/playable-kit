---
name: port-system
description: Port a working system (camera rig, aim chain, intro, end card, slow-mo, HUD piece…) from a sibling playable into the current one instead of rewriting it. Use when the user says /port-system, "перенеси з <project>", "візьми як у <project>".
---

# Port a system from a sibling playable

1. Find it: the user names the project, or `scout` looks across `~/projects/*/CLAUDE.md` and
   `src/` for the system. Read that project's `CLAUDE.md` section about it first — it usually
   lists the files and how they fit together.
2. Make the file list: the system's files, what they import, the config they read and the
   assets they load. Show it to the user with what will be adapted, before copying.
3. Copy the files to the same relative paths where the layout matches; otherwise to the folder of
   the same role here. Keep names and structure aligned with the source so later fixes can travel.
4. Adapt only the seams: this project's config values, asset names, lifecycle hooks
   (`src/templateConfig/`), the time source and input. No reinterpretation of the system itself.
5. If a ToolHub tool already does this (`toolhub search …`), propose installing it instead.
6. Note in this project's `CLAUDE.md`: "<system> — ported from <project>, keep aligned".
   Report what was copied from where and what was adapted; no self-verification.
