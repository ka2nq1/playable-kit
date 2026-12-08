import { CinematicPlayer } from "./kit/cinematic";
import type { CinematicConfig } from "./kit/cinematic";
import { app } from "./game/app";
import { createCinematicHost } from "./game/cinematicHost";
import { Range } from "./game/Range";
import shot from "./resources/editor/cinematics/shot.json";

/**
 * Range Shot — the cinematic module's demo. A lane, a bottle on a post, a target at 70 m: FIRE
 * plays the shot as a slow-motion cinematic, and C opens the editor on the same file. The game is
 * written the way a template playable is: a host describing the cast, a player, a loop.
 */

const container = document.getElementById("game")!;
const range = new Range(container);
const host = createCinematicHost(range.scene, container);
const player = new CinematicPlayer(host, shot as CinematicConfig);

const frameCallbacks: Array<(dt: number) => void> = [];
Object.assign(app, {
    range,
    player,
    paused: false,
    clock: 0,
    onFrame: (callback: (dt: number) => void) => frameCallbacks.push(callback),
});

// ---- HUD: one button ---------------------------------------------------------------------------
const hud = document.createElement("div");
hud.style.cssText = "position:fixed;left:0;right:0;bottom:6vh;display:flex;flex-direction:column;align-items:center;gap:10px;font:600 14px system-ui;color:#fff;z-index:10";
const hint = document.createElement("div");
hint.textContent = "Clear line. Take the shot — press C for the cinematic editor";
hint.style.textShadow = "0 1px 3px #000";
const fire = document.createElement("button");
fire.textContent = "FIRE";
fire.style.cssText = "padding:14px 46px;border-radius:40px;border:2px solid #fff;background:#d83a2a;color:#fff;font:800 20px system-ui;letter-spacing:2px;cursor:pointer";
hud.append(hint, fire);
document.body.appendChild(hud);
app.hud = hud;

let afterShot = 0;
app.resetShot = () => {
    afterShot = 0;
    hud.style.visibility = "";
};
fire.addEventListener("click", () => {
    if (app.paused || player.isPlaying) return;
    hud.style.visibility = "hidden";
    player.play({ onComplete: () => (afterShot = 1.2) });
});

// ---- Loop ----------------------------------------------------------------------------------------
player.showGameplay(0);
let last = performance.now();
function frame(now: number): void {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!app.paused) {
        app.clock += dt;
        if (player.isPlaying) {
            player.tick(dt, range.camera);
        } else if (afterShot > 0) {
            // Hold the last frame of the shot a moment, then back to the scope.
            afterShot -= dt;
            if (afterShot <= 0) {
                player.stop();
                player.showGameplay(app.clock);
                hud.style.visibility = "";
            }
        } else {
            range.aim(app.clock);
        }
    }
    for (const callback of frameCallbacks) callback(dt);
    range.render();
    requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---- The editor ----------------------------------------------------------------------------------
// In a real playable the dev server injects `dev/cinematic/boot.ts` (cinematicEditorPlugin) and a
// build never contains it. The demo is *about* the editor, so it loads the same file itself.
import("../dev/cinematic/boot");
