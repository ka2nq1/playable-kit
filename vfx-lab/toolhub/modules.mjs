#!/usr/bin/env node
/**
 * Regenerates `modules` in vfx-lab/toolhub.json from the folders — run after adding, renaming or
 * removing an effect, its lab entry or its adapter:   node vfx-lab/toolhub/modules.mjs
 *
 * Per effect <id>: `effect/<id>` (the effect), `adapter/<id>` (kit editor map effect, if
 * vfx/adapters/<id> exists), `lab/<id>` (its lab entry; comes along by itself once both the lab and
 * the effect are installed). Everything else in the manifest (version, docs, next…) is kept.
 * Harness files that belong to one effect's preview are listed in HARNESS_OF below.
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const LAB = join(dirname(fileURLToPath(import.meta.url)), "..");
const KIT = join(LAB, "..");
const HARNESS_OF = { sky: ["SkyPreviewRig.ts", "skyPresetStore.ts"], snowstorm: ["SnowstormPreviewRig.ts"], icesurface: ["UnderIceScene.ts"] };

const registry = readFileSync(join(LAB, "src/lab/registry.ts"), "utf8");
const entries = [...registry.matchAll(/id: "(\w+)",\s*label: "([^"]+)",\s*hint: "([^"]+)",\s*group: "([^"]+)",\s*create: handle\("(\w+)"/g)]
    .map((m) => ({ id: m[1], label: m[2], hint: m[3], group: m[4], wrapper: m[5] }));

const modules = {
    core: {
        summary: "Shared particle machinery every effect imports (pooling, renderers, textures, curves)",
        group: "Base",
        files: [{ from: "src/vfx/core", to: "src/vfx/core" }],
    },
    lab: {
        summary: "The lab itself, inside the playable: tools/vfx-lab, tunes the game's own src/vfx effects",
        group: "Base",
        default: true,
        files: [
            { from: "index.html", to: "tools/vfx-lab/index.html" },
            { from: "src/main.ts", to: "tools/vfx-lab/src/main.ts" },
            { from: "src/lab", to: "tools/vfx-lab/src/lab", exclude: ["effects", ...Object.values(HARNESS_OF).flat()] },
            { from: "toolhub/lab.vite.config.ts", to: "tools/vfx-lab/vite.config.ts" },
        ],
        requires: ["core"],
    },
};

for (const id of readdirSync(join(LAB, "src/vfx/effects")).filter((n) => !n.startsWith(".")).sort()) {
    const entry = entries.find((e) => e.id === id);
    if (!entry) throw new Error(`effect ${id} has no entry in src/lab/registry.ts`);
    const wrapper = readFileSync(join(LAB, "src/lab/effects", `${entry.wrapper}.ts`), "utf8");
    const uses = [...new Set([...wrapper.matchAll(/vfx\/effects\/(\w+)/g)].map((m) => m[1]))];

    modules[`effect/${id}`] = {
        summary: `${entry.label} — ${entry.hint}`,
        group: entry.group,
        default: true,
        files: [{ from: `src/vfx/effects/${id}`, to: `src/vfx/effects/${id}` }],
        requires: ["core"],
    };
    const adapter = join(KIT, "vfx/adapters", id);
    if (existsSync(adapter)) {
        const mod = {
            summary: `${entry.label} as a placeable, tunable map effect in the kit editor (V)`,
            group: "Editor adapters",
            files: ["src", "dev"].filter((d) => existsSync(join(adapter, d))).map((d) => ({ from: `../vfx/adapters/${id}/${d}`, to: d })),
            requires: [`effect/${id}`, "tool:kit-editor"],
        };
        if (existsSync(join(KIT, "vfx/defaults", `${id}.json`))) {
            mod.scaffold = [{ from: `../vfx/defaults/${id}.json`, to: `src/resources/editor/defaults/${id}.json` }];
        }
        modules[`adapter/${id}`] = mod;
    }
    modules[`lab/${id}`] = {
        summary: `${entry.label} in the installed lab`,
        group: "Lab entries",
        files: [
            { from: `src/lab/effects/${entry.wrapper}.ts`, to: `tools/vfx-lab/src/lab/effects/${entry.wrapper}.ts` },
            ...(HARNESS_OF[id] ?? []).map((f) => ({ from: `src/lab/${f}`, to: `tools/vfx-lab/src/lab/${f}` })),
        ],
        requires: ["lab", ...uses.map((u) => `effect/${u}`)],
        auto: ["lab", `effect/${id}`],
    };
}

const file = join(LAB, "toolhub.json");
const manifest = JSON.parse(readFileSync(file, "utf8"));
manifest.modules = modules;
writeFileSync(file, `${JSON.stringify(manifest, null, 4)}\n`);
console.log(`vfx-lab/toolhub.json: ${Object.keys(modules).length} modules`);
