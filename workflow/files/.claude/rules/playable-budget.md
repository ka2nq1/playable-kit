# Size and devices

- The exported HTML (`npm run export`) ships at **≤ 4.6 MB**, hard limit 5 MB. Every new asset,
  effect or library is a size question first: say its expected cost when adding it.
- GLB: compress textures (webp), drop unused animations/morphs, reduce rotation keys. Audio: mono,
  low bitrate, only what is played. Fonts: only the weights and scripts actually used.
- Playables run in old WebKit / WKWebView. Unsupported features fail silently (e.g. `ctx.filter` is
  a no-op), so the bug only shows after export. Pixel work: `getImageData`/`putImageData`,
  `drawImage`, `source-over`. Anything fancier: feature-detect with a full fallback.
- Both orientations: when `orientation_lock` rotates the DOM, native `vw`/`vh`/`vmin` measure the
  wrong axis. HUD sizes come from the template's logical viewport (`--lvw`/`--lvh`), e.g. through
  project units like `--vmin-unit` / `--text-unit`, never raw viewport units.
- Never touch `node_modules`, `dist`, `build` or zip outputs; never commit secrets.
