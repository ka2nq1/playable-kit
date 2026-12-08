# Playable workflow — Claude Code rules & skills

The way of working shared by every playable, as files Claude Code picks up by itself. Not tied to
any tool: install it into any playable on `@hitplay/playable_template`.

| Part | Lands at | What |
| --- | --- | --- |
| `rules` | `.claude/rules/playable-code.md`, `playable-budget.md`, `working-agreement.md` | how code is written in a playable; the 4.6 MB budget and old WebKit; scope, no self-verification, who does what |
| `agents` | `.claude/agents/scout.md`, `coder.md` | cheap read-only lookups (Haiku); fully specified mechanical edits (Sonnet) |
| `skill/push` | `.claude/skills/push/` | `/push` — commit everything, push with retries |
| `skill/daily-report` | `.claude/skills/daily-report/` | `/daily-report` — the day's work as a short list |
| `skill/size-budget` | `.claude/skills/size-budget/` | `/size-budget` — what is heavy in the export and what to do |
| `skill/port-system` | `.claude/skills/port-system/` | `/port-system` — take a system from a sibling playable, keep it aligned |
| `skill/playable-claude-md` | `.claude/skills/playable-claude-md/` | `/playable-claude-md` — CLAUDE.md only about the game |

Rules files load in every session, like `CLAUDE.md`. Grown from the CLAUDE.md files of the Pure
Sniper, War Sniper, Basketball Stars, Football and Cricket playables — what they all repeated.

Improve a rule in a playable? `toolhub push .claude/rules/<file>` takes it back here, then publish.
