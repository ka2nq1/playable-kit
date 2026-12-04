/**
 * Undo/redo over whole-config snapshots. The config is a few KB of JSON, so a
 * snapshot per step is simpler and safer than inverse commands, and it covers
 * every kind of edit.
 */
export class History {
    private readonly undoStack: string[] = [];
    private readonly redoStack: string[] = [];
    private pending: string | null = null;

    constructor(private readonly limit = 200) {}

    /** Call before an edit (or at drag start); `commit` closes the step. */
    begin(snapshot: string): void {
        if (this.pending === null) {
            this.pending = snapshot;
        }
    }

    commit(current: string): void {
        const before = this.pending;
        this.pending = null;
        if (before === null || before === current) {
            return;
        }
        this.undoStack.push(before);
        if (this.undoStack.length > this.limit) {
            this.undoStack.shift();
        }
        this.redoStack.length = 0;
    }

    undo(current: string): string | null {
        const previous = this.undoStack.pop();
        if (previous === undefined) {
            return null;
        }
        this.redoStack.push(current);
        return previous;
    }

    redo(current: string): string | null {
        const next = this.redoStack.pop();
        if (next === undefined) {
            return null;
        }
        this.undoStack.push(current);
        return next;
    }
}
