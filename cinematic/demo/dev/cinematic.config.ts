/**
 * The demo's half of the cinematic editor — the file every playable writes for itself (see
 * playable-kit/cinematic/README.md). Everything else the editor runs is the kit's own code.
 */

import { defineCinematicEditor } from "./cinematic/config";
import { app } from "../src/game/app";
import type { CinematicConfig } from "../src/kit/cinematic";
import shot from "../src/resources/editor/cinematics/shot.json";

export default defineCinematicEditor({
    title: "Range Shot",
    // Only a static build has no dev server to save through; `npm start` saves into the demo.
    saveDisabled: import.meta.env.PROD
        ? "Public demo: Save shows the flow but writes nothing. In a real playable under npm start it saves into the project."
        : undefined,
    player: () => app.player,
    cinematics: [
        {
            id: "shot",
            label: "Range shot",
            file: "src/resources/editor/cinematics/shot.json",
            data: shot as CinematicConfig,
            base: "src/resources/editor/cinematics/shot.base.json",
        },
    ],
    scene: app.range.scene,
    renderer: app.range.renderer,
    camera: () => app.range.camera,
    onFrame: (callback) => app.onFrame(callback),
    setPaused: (paused) => {
        app.paused = paused;
        if (paused) {
            app.player.stop();
            app.resetShot();
        }
    },
    onEnable: () => {
        app.hud.style.display = "none";
    },
    onDisable: () => {
        app.hud.style.display = "";
    },
    gameplayTime: () => app.clock,
});
