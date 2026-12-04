/**
 * The cinematic editor (C) in the dev server, and nothing in a build
 * (`apply: "serve"`). Independent of the kit editor (V); both can be installed.
 *
 * 1. Injects `dev/cinematic/boot.ts` into the served page.
 * 2. `POST /__cinematic/save` `{ file, json }` overwrites a JSON file under
 *    `src/resources/editor/` - parsed before it is written, nothing else.
 * 3. `GET /__cinematic/load?file=...` returns that file from disk, so "Load"
 *    reads what is really saved rather than the module the page booted with.
 * 4. Swallows the hot update of its own writes: the page already holds what
 *    was written, a reload would only throw the editor session away.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const SAVE_ENDPOINT = "/__cinematic/save";
export const LOAD_ENDPOINT = "/__cinematic/load";

const ALLOW = "src/resources/editor";
const MAX_BYTES = 4 * 1024 * 1024;
const OWN_WRITE_WINDOW_MS = 3000;

function readBody(req) {
    return new Promise((done, fail) => {
        let size = 0;
        const chunks = [];
        req.on("data", (chunk) => {
            size += chunk.length;
            if (size > MAX_BYTES) {
                fail(new Error("payload too large"));
                return;
            }
            chunks.push(chunk);
        });
        req.on("end", () => done(Buffer.concat(chunks).toString("utf8")));
        req.on("error", fail);
    });
}

/**
 * @param {{ root?: string, inject?: boolean }} [options]
 *   `root` — the playable's root (default: this file's folder's parent, right for a playable);
 *   `inject` — false when the page imports `dev/cinematic/boot.ts` itself (the kit's demo).
 */
export function cinematicEditorPlugin(options = {}) {
    const projectRoot = options.root ?? resolve(dirname(fileURLToPath(import.meta.url)), "..");
    const bootEntry = resolve(projectRoot, "dev/cinematic/boot.ts");
    const inject = options.inject !== false;
    const ownWrites = new Map();

    const resolveAllowed = (file) => {
        if (typeof file !== "string") return null;
        const target = resolve(projectRoot, file);
        const rel = relative(projectRoot, target).split(sep).join("/");
        if (rel.startsWith("..") || !rel.endsWith(".json") || !rel.startsWith(`${ALLOW}/`)) return null;
        return target;
    };

    return {
        name: "kit-cinematic-editor",
        apply: "serve",

        transformIndexHtml() {
            if (!inject) return;
            return [{ tag: "script", attrs: { type: "module", src: `/@fs${bootEntry}` }, injectTo: "body" }];
        },

        handleHotUpdate(ctx) {
            const at = ownWrites.get(resolve(ctx.file));
            if (at === undefined) return;
            ownWrites.delete(resolve(ctx.file));
            if (Date.now() - at <= OWN_WRITE_WINDOW_MS) return [];
        },

        configureServer(server) {
            const reply = (res, code, message, type = "text/plain") => {
                res.statusCode = code;
                res.setHeader("Content-Type", type);
                res.end(message);
            };

            server.middlewares.use(LOAD_ENDPOINT, (req, res, next) => {
                if (req.method !== "GET") {
                    next();
                    return;
                }
                const file = new URL(req.url ?? "", "http://local").searchParams.get("file");
                const target = resolveAllowed(file);
                if (!target) {
                    reply(res, 403, `only JSON under ${ALLOW}`);
                    return;
                }
                readFile(target, "utf8")
                    .then((text) => reply(res, 200, text, "application/json"))
                    .catch((err) => reply(res, 404, String(err?.message ?? err)));
            });

            server.middlewares.use(SAVE_ENDPOINT, (req, res, next) => {
                if (req.method !== "POST") {
                    next();
                    return;
                }
                readBody(req)
                    .then(async (body) => {
                        const { file, json } = JSON.parse(body);
                        const target = resolveAllowed(file);
                        if (!target || typeof json !== "string") {
                            reply(res, 403, `only JSON under ${ALLOW}`);
                            return;
                        }
                        JSON.parse(json);
                        await mkdir(dirname(target), { recursive: true });
                        ownWrites.set(target, Date.now());
                        await writeFile(target, json.endsWith("\n") ? json : `${json}\n`, "utf8");
                        console.log(`[cinematic-editor] wrote ${file}`);
                        reply(res, 200, "ok");
                    })
                    .catch((err) => reply(res, 400, String(err?.message ?? err)));
            });
        },
    };
}
