import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

/**
 * The lab as ToolHub installs it into a playable: `tools/vfx-lab/` holds only the harness, and the
 * effects stay where the game imports them from (`src/vfx/`), so what is tuned here is what ships.
 * The harness reaches the effects with relative `../vfx/` / `../../vfx/` imports written for the
 * kit's layout; the alias points those at the playable's `src/vfx/`.
 *
 *   npx vite --config tools/vfx-lab/vite.config.ts
 */
const here = fileURLToPath(new URL(".", import.meta.url));
const playableRoot = fileURLToPath(new URL("../../", import.meta.url));

export default defineConfig({
    root: here,
    base: "./",
    resolve: { alias: [{ find: /^(?:\.\.\/)+vfx\//, replacement: `${playableRoot}src/vfx/` }] },
    server: { port: 5188, open: false, fs: { allow: [playableRoot] } },
    build: { target: "es2020", outDir: "dist" },
});
