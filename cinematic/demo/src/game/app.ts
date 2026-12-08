import type { CinematicPlayer } from "../kit/cinematic";
import type { Range } from "./Range";

/**
 * The running game, for the editor's config to reach — the demo's equivalent of a template
 * project's `ThreeC` / `CameraC` singletons. Filled by `main.ts`.
 */
export const app = {} as {
    range: Range;
    player: CinematicPlayer;
    /** Gameplay stops (no aim sway, no shot playback) while the editor is open. */
    paused: boolean;
    /** World clock of gameplay. */
    clock: number;
    onFrame(callback: (dt: number) => void): void;
    hud: HTMLElement;
    /** Drops a shot cut short (the editor opened mid-play): FIRE is back, the scope view resumes. */
    resetShot(): void;
};
