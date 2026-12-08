# Code in a playable

Applies to every playable on `@hitplay/playable_template` + three.js. The project's `CLAUDE.md`
adds only what is specific to that game, or where it is stricter.

1. **Reuse before building.** Check the project, sibling playables in `~/projects/` and ToolHub
   (`toolhub search …`) first. Port and adapt rather than rewrite; say what was taken from where.
2. **No duplication.** Extract shared code instead of copying logic.
3. **No magic values in logic.** Timings, speeds, colours, zoom and copy go into named config
   (designer-tunable ones into `src/configUIParams/` or a JSON); other constants get names.
4. **Events over per-frame polling.** A state change, a reached waypoint, a finished sequence is an
   event, not a condition checked every tick.
5. **Sequence by completion.** Animation helpers return a Promise that resolves when they finish;
   chain off it. `wait(ms)` only for real design holds and staggers, never `wait(duration * ratio)`.
6. **Animations.** One-shot A→B = a tween with a single owner per property. Looping motion
   (breathing, pulse, spin) is a deterministic function of time with one writer, on its own node —
   never `.yoyo().repeat(Infinity)` (shares the tween clock, accumulates state, jumps on frame spikes).
7. **One loop.** Per-frame work subscribes to the template's `UpdateController` (or the game's time
   controller on top of it). Never a `requestAnimationFrame` of your own.
8. **Per-frame paths allocate nothing.** Scratch `Vector3`/`Quaternion`/intent objects as fields; no
   scene traversal per frame; nothing ticks that is not active; no duplicate calculations. Watch
   raycasts, animation mixers, route followers, camera follow, VFX and tweens.
9. **Match the convention of what you replace.** Swapping a mesh or texture onto something with a
   manual flip (`scale.y = -1`, `flipY`, `rotateX(π)`): reuse its transform verbatim. Canvas textures
   need the opposite `flipY` of a loaded one and `SRGBColorSpace`. A model's forward axis is checked,
   not assumed.
10. **Modular features.** A sequence, effect or UI piece can be switched off by config with minimal
    dependencies. Patterns (state machine, sequence objects) only where they earn their place.
11. **Root cause.** A fix explains why the bug happened; no patching over symptoms.
12. **Almost no comments.** Names carry the meaning. Comment only a trade-off, a workaround, an
    ordering requirement or a performance decision — one short line. No banners, no JSDoc on the obvious.
13. **The template's way.** Lifecycle lives in `src/templateConfig/` (one callback per file); game
    init ends with `Template.disableLoader()`. Don't invent another bootstrap or bypass the template.
    Dependencies `@hitplay/*` update through `npm run update`, not by hand.
