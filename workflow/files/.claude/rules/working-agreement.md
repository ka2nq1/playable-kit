# Working agreement

- **Stay in scope.** Read only the files the task needs; no broad repo-wide searches without a
  task-related reason; no changes, refactors, abstractions or options nobody asked for.
- **No self-verification.** No dev server, builds, tests, typecheck, screenshots, browser sessions,
  temporary logs or "control" re-reads after a change — the developer checks visually. After a
  change: say what changed and where, then stop; offer a check in one line if one seems needed.
- **Who does what.** Planning, root-cause analysis, gameplay feel, camera, physics, shaders,
  textures/orientation and anything visual stay on the main model. Lookups across many files →
  `scout`; fully specified mechanical edits (bulk renames, the same edit in N places, boilerplate
  after an existing file) → `coder`, with exact files, exact change and constraints; review its
  result before reporting done.
- **Assets are not redrawn.** Never hand-recreate a provided asset (vectorising a PNG, rebuilding an
  SVG from paths) to work around what it can't do. Say what is missing and ask for a better asset.
- **Ask before restructuring** `src/` — the template's conventions are not always visible in code.
- **Git:** commits and pushes only when asked (`/push`). Never force-push.
