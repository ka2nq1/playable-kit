# Playable workflow — integrating into a playable

1. The files are already in place: `.claude/rules/`, `.claude/agents/`, `.claude/skills/<name>/`.
   Claude Code loads rules and agents by itself; skills appear as `/push`, `/daily-report`,
   `/size-budget`, `/port-system`, `/playable-claude-md`.
2. Trim the project's `CLAUDE.md` (the `/playable-claude-md` skill does it): remove what the rules
   now cover — comments, scope, verification, performance, animation, DRY, size, WebKit. Keep the
   game's own facts. Where the project is stricter than a rule, keep that one line; it wins.
3. A reference to `~/projects/playable-kit/rules/playable.md` in `CLAUDE.md` can stay for the kit
   editor and VFX parts; its general parts are the same as these rules.
4. Same-named agents or skills already in the project (`.claude/agents/scout.md`…): compare; keep
   the project's version if it was adapted on purpose (`toolhub diverge <file> "<why>"`).
