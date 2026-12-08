#!/usr/bin/env node
/**
 * Regenerates `modules` in editor/toolhub.json — run after adding, renaming or removing an adapter
 * in vfx/adapters/ or an effect in vfx-lab:   node editor/toolhub/modules.mjs
 *
 * The kit editor is self-contained (ToolHub tools never depend on each other), so each
 * `adapter/<id>` carries the effect it places (`src/vfx/effects/<id>`) and `vfx-core` the shared
 * particle code — the same files vfx-lab ships; in a playable they belong to whichever tool came first.
 * Everything else in the manifest (version, docs, next…) is kept.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const EDITOR = join(dirname(fileURLToPath(import.meta.url)), "..");
const KIT = join(EDITOR, "..");
const ADAPTERS = join(KIT, "vfx/adapters");
const EFFECTS = join(KIT, "vfx-lab/src/vfx/effects");

const registry = readFileSync(join(KIT, "vfx-lab/src/lab/registry.ts"), "utf8");
const labels = Object.fromEntries([...registry.matchAll(/id: "(\w+)",\s*label: "([^"]+)",\s*hint: "([^"]+)"/g)].map((m) => [m[1], { label: m[2], hint: m[3] }]));

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

const modules = {
    "vfx-core": {
        summary: "Shared particle code the map effects import (the same src/vfx/core vfx-lab ships)",
        group: "Map effects",
        files: [{ from: "../vfx-lab/src/vfx/core", to: "src/vfx/core" }],
    },
};

for (const id of readdirSync(ADAPTERS).filter((n) => !n.startsWith(".")).sort()) {
    const dir = join(ADAPTERS, id);
    const code = walk(dir).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(f, "utf8")).join("\n");
    const effects = [...new Set([...code.matchAll(/vfx\/effects\/(\w+)/g)].map((m) => m[1]))].sort();
    for (const e of effects) if (!existsSync(join(EFFECTS, e))) throw new Error(`adapter ${id} imports effect ${e}, which vfx-lab does not have`);
    const info = labels[id] ?? { label: id, hint: "" };
    const mod = {
        summary: `${info.label} — a placeable, tunable map effect${info.hint ? ` (${info.hint})` : ""}`,
        group: "Map effects",
        files: [
            ...["src", "dev"].filter((d) => existsSync(join(dir, d))).map((d) => ({ from: `../vfx/adapters/${id}/${d}`, to: d })),
            ...effects.map((e) => ({ from: `../vfx-lab/src/vfx/effects/${e}`, to: `src/vfx/effects/${e}` })),
        ],
        requires: ["vfx-core"],
    };
    if (existsSync(join(KIT, "vfx/defaults", `${id}.json`))) {
        mod.scaffold = [{ from: `../vfx/defaults/${id}.json`, to: `src/resources/editor/defaults/${id}.json` }];
    }
    modules[`adapter/${id}`] = mod;
}

// An effect folder may be needed by two adapters (bullettrail's preview): a file belongs to one module only.
const owner = new Map();
for (const [name, mod] of Object.entries(modules)) {
    mod.files = mod.files.filter((f) => {
        if (!f.to.startsWith("src/vfx/effects/")) return true;
        if (!owner.has(f.to)) { owner.set(f.to, name); return true; }
        (mod.requires ??= []).includes(owner.get(f.to)) || mod.requires.push(owner.get(f.to));
        return false;
    });
}

const file = join(EDITOR, "toolhub.json");
const manifest = JSON.parse(readFileSync(file, "utf8"));
manifest.modules = modules;
writeFileSync(file, `${JSON.stringify(manifest, null, 4)}\n`);
console.log(`editor/toolhub.json: ${Object.keys(modules).length} modules`);

// Ukrainian module texts for the hub: i18n/uk.json → modules / groups (the rest of that file is kept).
const UK = JSON.parse(readFileSync(join(KIT, "vfx-lab/toolhub/effects.uk.json"), "utf8"));
const ukFile = join(EDITOR, "i18n/uk.json");
const uk = existsSync(ukFile) ? JSON.parse(readFileSync(ukFile, "utf8")) : {};
uk.groups = { "Map effects": "Ефекти на карті" };
uk.modules = { "vfx-core": "Спільний код частинок, який імпортують ефекти на карті (той самий src/vfx/core, що й у vfx-lab)" };
for (const name of Object.keys(modules)) {
    const id = name.split("/")[1];
    if (name.startsWith("adapter/") && UK[id]) {
        const [label, hint] = UK[id].split(" — ");
        uk.modules[name] = `${label} — ефект на карті, який можна ставити й тюнити${hint ? ` (${hint})` : ""}`;
    }
}
mkdirSync(dirname(ukFile), { recursive: true });
writeFileSync(ukFile, `${JSON.stringify(uk, null, 4)}\n`);
