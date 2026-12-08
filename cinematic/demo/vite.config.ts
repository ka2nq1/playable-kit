import { existsSync, statSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
// @ts-expect-error — a plain .mjs plugin, the same file a playable copies into templateLibs/.
import { cinematicEditorPlugin } from "../files/templateLibs/cinematicEditorPlugin.mjs";

/**
 * The cinematic demo is a playable laid out exactly like a real one — `src/kit/cinematic`,
 * `dev/cinematic`, `src/vfx` — except that nothing is copied: the kit-owned parts are read straight
 * from playable-kit's own folders (same idea as `demo/vite.config.ts`). A broken import path here is
 * a broken import path in every playable.
 */

const DEMO = dirname(fileURLToPath(import.meta.url));
const KIT = resolve(DEMO, "../..");

/** Playable path prefix → kit folder. Mirrors what `scripts/kit.mjs` copies where. */
const LAYOUT: Array<[string, string]> = [
    ["src/kit/cinematic/", join(KIT, "cinematic/files/src/kit/cinematic/")],
    ["dev/cinematic/", join(KIT, "cinematic/files/dev/cinematic/")],
    ["src/vfx/", join(KIT, "vfx-lab/src/vfx/")],
];

const EXTENSIONS = ["", ".ts", ".js", "/index.ts", "/index.js"];
const posix = (p: string) => p.split(sep).join("/");

function asFile(path: string): string | null {
    for (const ext of EXTENSIONS) {
        const candidate = path + ext;
        if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
    }
    return null;
}

function toPlayable(real: string): string | null {
    const file = posix(real);
    for (const [prefix, dir] of LAYOUT) {
        const d = posix(dir);
        if (file.startsWith(d)) return prefix + file.slice(d.length);
    }
    const demo = `${posix(DEMO)}/`;
    if (file.startsWith(demo)) return file.slice(demo.length);
    return null;
}

function toReal(path: string): string | null {
    const own = asFile(join(DEMO, path));
    if (own) return own;
    for (const [prefix, dir] of LAYOUT) {
        // `${path}/`: a folder import (`./kit/cinematic`) has no trailing slash but is under the prefix too.
        if (`${path}/`.startsWith(prefix)) return asFile(dir + path.slice(prefix.length));
    }
    return null;
}

function playableLayout(): Plugin {
    return {
        name: "playable-layout",
        enforce: "pre",
        async resolveId(source, importer) {
            if (!importer) return null;
            const [bare, query = ""] = source.split("?");
            // One `three` for everything: the lab's folder has its own node_modules.
            if (bare === "three" || bare.startsWith("three/")) {
                return this.resolve(source, join(DEMO, "src/main.ts"), { skipSelf: true });
            }
            if (!bare.startsWith(".")) return null;
            const from = toPlayable(importer.split("?")[0]);
            if (from === null) return null;
            const real = toReal(posix(join(dirname(from), bare)));
            return real ? real + (query ? `?${query}` : "") : null;
        },
    };
}

export default defineConfig({
    root: join(DEMO, "src"),
    base: process.env.DEMO_BASE ?? "/",
    // The page imports dev/cinematic/boot.ts itself (a static build has no dev server to inject it);
    // under `npm start` the plugin still serves Save/Load into this folder.
    plugins: [playableLayout(), cinematicEditorPlugin({ root: DEMO, inject: false })],
    server: { fs: { allow: [KIT] }, open: true },
    build: { outDir: join(DEMO, "dist"), emptyOutDir: true, chunkSizeWarningLimit: 4000 },
});
