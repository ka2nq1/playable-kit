#!/usr/bin/env node
/**
 * Regenerates `modules` in vfx-lab/toolhub.json from the folders — run after adding, renaming or
 * removing an effect, its lab entry or its adapter:   node vfx-lab/toolhub/modules.mjs
 *
 * Per effect <id>: `effect/<id>` (the effect) and `lab/<id>` (its lab entry; comes along by itself
 * once both the lab and the effect are installed). Kit editor adapters are not here: they belong to
 * kit-editor (editor/toolhub/modules.mjs) — tools never depend on each other. Everything else in the manifest (version, docs, next…) is kept.
 * Harness files that belong to one effect's preview are listed in HARNESS_OF below.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const LAB = join(dirname(fileURLToPath(import.meta.url)), "..");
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

// Ukrainian module texts for the hub: i18n/uk.json → modules / groups (the rest of that file is kept).
const UK = JSON.parse(readFileSync(join(LAB, "toolhub/effects.uk.json"), "utf8"));
const GROUPS_UK = { Base: "Основа", "Lab entries": "Записи в лабі", Ambient: "Атмосфера", "Fire & lava": "Вогонь і лава", Ice: "Лід", Impacts: "Удари", Sky: "Небо", Water: "Вода", Weapons: "Зброя" };
const ukFile = join(LAB, "i18n/uk.json");
const uk = existsSync(ukFile) ? JSON.parse(readFileSync(ukFile, "utf8")) : {};
uk.groups = GROUPS_UK;
uk.modules = {
    core: "Спільна механіка частинок, яку імпортує кожен ефект (пули, рендерери, текстури, криві)",
    lab: "Сама лаба всередині плеєбла: tools/vfx-lab, тюнить власні ефекти гри з src/vfx",
};
for (const name of Object.keys(modules)) {
    const [kind, id] = name.split("/");
    if (!UK[id]) continue;
    if (kind === "effect") uk.modules[name] = UK[id];
    if (kind === "lab") uk.modules[name] = `${UK[id].split(" — ")[0]} у встановленій лабі`;
}
mkdirSync(dirname(ukFile), { recursive: true });
writeFileSync(ukFile, `${JSON.stringify(uk, null, 4)}\n`);
