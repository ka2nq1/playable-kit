#!/usr/bin/env node
/**
 * Regenerates `modules` in vfx-lab/toolhub.json from the folders — run after adding, renaming or
 * removing an effect, its lab entry or its adapter:   node vfx-lab/toolhub/modules.mjs
 *
 * `editor`: the VFX lab inside the running game (B by default, `settings.hotkey`) — the shared
 * in-game editor from editor/files, which the path editor tool ships too.
 * Per effect <id>: `effect/<id>` (the effect), `map/<id>` (a placeable, tunable map effect, from
 * vfx/adapters/<id>; comes along by itself once the editor and the effect are installed) and
 * `lab/<id>` (its entry in the standalone lab page, same rule with `lab`). Everything else in the manifest (version, docs, next…) is kept.
 * Harness files that belong to one effect's preview are listed in HARNESS_OF below.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const LAB = join(dirname(fileURLToPath(import.meta.url)), "..");
const KIT = join(LAB, "..");
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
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
    editor: {
        summary: "The VFX lab in the running game: a grid of effects with live previews, placed on markers and tuned in place; docked by default, ⧉ opens it in its own window",
        group: "Base",
        default: true,
        files: [
            { from: "../editor/files", to: "" },
            { from: "../editor/tools/vfx-lab/files", to: "" },
        ],
        scaffold: [
            { from: "../editor/templates", to: "" },
            { from: "../editor/tools/vfx-lab/scaffold", to: "" },
        ],
    },
    lab: {
        summary: "The standalone lab page: tools/vfx-lab (npm run lab), tunes the game's own src/vfx effects one at a time",
        group: "Base",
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
        const code = walk(adapter).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(f, "utf8")).join("\n");
        const effects = [...new Set([id, ...[...code.matchAll(/vfx\/effects\/(\w+)/g)].map((m) => m[1])])].sort();
        const mod = {
            summary: `${entry.label} on the map: placed on a marker and tuned in the in-game lab`,
            group: "Map effects",
            files: ["src", "dev"].filter((d) => existsSync(join(adapter, d))).map((d) => ({ from: `../vfx/adapters/${id}/${d}`, to: d })),
            requires: ["editor", ...effects.map((e) => `effect/${e}`)],
            auto: ["editor", `effect/${id}`],
        };
        if (existsSync(join(KIT, "vfx/defaults", `${id}.json`))) {
            mod.scaffold = [{ from: `../vfx/defaults/${id}.json`, to: `src/resources/editor/defaults/${id}.json` }];
        }
        modules[`map/${id}`] = mod;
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

// Ukrainian module texts for the hub: i18n/uk.json → modules / groups (the rest of that file is kept).
const UK = JSON.parse(readFileSync(join(LAB, "toolhub/effects.uk.json"), "utf8"));
const GROUPS_UK = { "Map effects": "Ефекти на карті", Base: "Основа", "Lab entries": "Записи в лабі", Ambient: "Атмосфера", "Fire & lava": "Вогонь і лава", Ice: "Лід", Impacts: "Удари", Sky: "Небо", Water: "Вода", Weapons: "Зброя" };
const ukFile = join(LAB, "i18n/uk.json");
const uk = existsSync(ukFile) ? JSON.parse(readFileSync(ukFile, "utf8")) : {};
uk.groups = GROUPS_UK;
uk.modules = {
    core: "Спільна механіка частинок, яку імпортує кожен ефект (пули, рендерери, текстури, криві)",
    editor: "VFX-лаба в запущеній грі: сітка ефектів із живими превʼю, ставиш на маркер і тюниш на місці; вбудована в гру, ⧉ відкриває в окремому вікні",
    lab: "Окрема сторінка лаби: tools/vfx-lab (npm run lab), тюнить власні ефекти гри по одному",
};
for (const name of Object.keys(modules)) {
    const [kind, id] = name.split("/");
    if (!UK[id]) continue;
    if (kind === "effect") uk.modules[name] = UK[id];
    if (kind === "lab") uk.modules[name] = `${UK[id].split(" — ")[0]} на окремій сторінці лаби`;
    if (kind === "map") uk.modules[name] = `${UK[id].split(" — ")[0]} на карті: ставиш на маркер і тюниш у лабі в грі`;
}
mkdirSync(dirname(ukFile), { recursive: true });
writeFileSync(ukFile, `${JSON.stringify(uk, null, 4)}\n`);
