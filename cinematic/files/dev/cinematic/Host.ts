import type { CinematicPlayer } from "../../src/kit/cinematic/CinematicPlayer";
import type { CinematicConfig, CinematicObject } from "../../src/kit/cinematic/types";

export type ObjectGizmo = "move" | "rotate" | "scale";

export type Selection =
    | { kind: "key"; index: number }
    | { kind: "event"; id: string }
    | { kind: "point"; index: number }
    | { kind: "shake"; id: string }
    | { kind: "vfx"; id: string }
    | { kind: "object"; id: string }
    | null;

/** What the panels may ask of the editor. */
export interface EditorHost {
    readonly player: CinematicPlayer;
    readonly config: CinematicConfig;
    readonly time: number;
    readonly selection: Selection;
    readonly pilotIndex: number;
    select(selection: Selection): void;
    seek(t: number): void;
    // History: begin, any number of live mutations, commit. `edit` is all three.
    beginEdit(): void;
    live(mutate: () => void): void;
    commitEdit(): void;
    edit(mutate: () => void): void;
    addKeyAt(t: number): void;
    deleteKey(index: number): void;
    togglePilot(index: number): void;
    addObject(kind: string): void;
    deleteObject(id: string): void;
    // Re-parents an object (or frees it with parentId "") without moving it on screen.
    attachObject(object: CinematicObject, parentId: string, node: string): void;
    addEvent(type: string): void;
    deleteEvent(id: string): void;
    readonly objectGizmo: ObjectGizmo;
    objectGizmoFor(object: CinematicObject): ObjectGizmo;
    setObjectGizmo(mode: ObjectGizmo): void;
    flash(text: string, error?: boolean): void;
}
