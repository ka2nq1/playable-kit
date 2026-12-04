/**
 * Everything the cinematic editor (C) needs to know about one playable.
 *
 * The playable writes this once, in `dev/cinematic.config.ts`. The editor itself — `dev/cinematic/`
 * — is copied from playable-kit unchanged, so anything specific to a game belongs here or in the
 * `CinematicHost` the game already gives its `CinematicPlayer`.
 */

import type { PerspectiveCamera, Scene, Vector3, WebGLRenderer } from "three";
import type { CinematicPlayer } from "../../src/kit/cinematic/CinematicPlayer";
import type { CinematicConfig } from "../../src/kit/cinematic/types";

/** One cinematic file the editor can open. */
export interface CinematicFile {
    id: string;
    /** Shown in the editor's picker. */
    label: string;
    /** Project-relative JSON it saves to, e.g. `src/resources/editor/cinematics/success.json`. */
    file: string;
    /** The same file, imported by the game — what the editor opens with. */
    data: CinematicConfig;
    /** Project-relative starting version for "Revert to base", e.g. `…/success.base.json`. */
    base?: string;
}

export interface CinematicEditorConfig {
    /** Window title, e.g. "Hostage Shot · cinematics". */
    title: string;
    /**
     * Turns every Save into a no-op and shows this text beside Save. Only for the public demo — a
     * real playable saves through the dev server.
     */
    saveDisabled?: string;
    /** The game's player: the editor loads the open cinematic into it, so what it shows is the game. */
    player(): CinematicPlayer;
    cinematics: readonly CinematicFile[];
    scene: Scene;
    renderer: WebGLRenderer;
    /** The camera being rendered; the editor drives it while open and gives it back on close. */
    camera(): PerspectiveCamera;
    /**
     * Subscribes a callback to every rendered frame, *including while the game is paused*, with the
     * real (unscaled) delta in seconds — the template's `UpdateController`, not a gameplay clock.
     */
    onFrame(callback: (dt: number) => void): void;
    /**
     * Freezes and releases gameplay, and must stop the game from writing the camera — a game camera
     * controller that snaps the camera every frame fights the editor otherwise.
     */
    setPaused(paused: boolean): void;
    /** Extra work on open/close: hide the HUD, mute, suspend input. */
    onEnable?(): void;
    onDisable?(): void;
    /** Where the free camera starts looking from on the first open; default: behind the flight's start. */
    viewFrom?(): { position: Vector3; target: Vector3 };
    /** The world clock gameplay resumes on, for `player.showGameplay` on close. Default 0. */
    gameplayTime?(): number;
}

export function defineCinematicEditor(config: CinematicEditorConfig): CinematicEditorConfig {
    return config;
}
