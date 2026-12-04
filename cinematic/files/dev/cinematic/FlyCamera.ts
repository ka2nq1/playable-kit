import { Euler, MathUtils, Object3D, Vector3 } from "three";

const LOOK_SPEED = 0.0035;
const BASE_SPEED = 8;
const FAST_MULTIPLIER = 4;
const SLOW_MULTIPLIER = 0.2;
const move = new Vector3();
const euler = new Euler(0, 0, 0, "YXZ");

/**
 * Free camera: hold the right button to look, WASD/QE to fly (Shift faster,
 * Alt slower), the wheel dollies (with the right button held it sets the fly
 * speed), middle-drag pans. Drives an eye object the editor copies onto the
 * render camera, so the view is the game's own renderer.
 */
export class FlyCamera {
    enabled = false;
    speed = BASE_SPEED;
    private yaw = 0;
    private pitch = 0;
    private looking = false;
    private panning = false;
    private readonly keys = new Set<string>();

    constructor(private readonly target: () => Object3D | null, private readonly element: HTMLElement) {
        element.addEventListener("pointerdown", this.onPointerDown);
        window.addEventListener("pointerup", this.onPointerUp);
        window.addEventListener("pointermove", this.onPointerMove);
        element.addEventListener("wheel", this.onWheel, { passive: false });
        element.addEventListener("contextmenu", (event) => this.enabled && event.preventDefault());
        window.addEventListener("keydown", this.onKeyDown);
        window.addEventListener("keyup", (event) => this.keys.delete(event.code));
        window.addEventListener("blur", () => this.keys.clear());
    }

    get isDragging(): boolean {
        return this.looking || this.panning;
    }

    syncFromTarget(): void {
        const object = this.target();
        if (!object) {
            return;
        }
        euler.setFromQuaternion(object.quaternion, "YXZ");
        this.yaw = euler.y;
        this.pitch = euler.x;
    }

    lookAt(position: Vector3, focus: Vector3): void {
        const object = this.target();
        if (!object) {
            return;
        }
        object.position.copy(position);
        move.copy(focus).sub(position);
        this.yaw = Math.atan2(-move.x, -move.z);
        this.pitch = Math.atan2(move.y, Math.hypot(move.x, move.z));
        this.apply();
    }

    update(dt: number): void {
        const object = this.target();
        if (!this.enabled || !object) {
            return;
        }
        move.set(
            Number(this.keys.has("KeyD")) - Number(this.keys.has("KeyA")),
            Number(this.keys.has("KeyE")) - Number(this.keys.has("KeyQ")),
            Number(this.keys.has("KeyS")) - Number(this.keys.has("KeyW")),
        );
        if (move.lengthSq() > 0 && this.looking) {
            const fast = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") ? FAST_MULTIPLIER : 1;
            const slow = this.keys.has("AltLeft") || this.keys.has("AltRight") ? SLOW_MULTIPLIER : 1;
            move.normalize().multiplyScalar(this.speed * fast * slow * dt).applyQuaternion(object.quaternion);
            object.position.add(move);
        }
        this.apply();
    }

    private apply(): void {
        const object = this.target();
        if (!object) {
            return;
        }
        euler.set(this.pitch, this.yaw, 0, "YXZ");
        object.quaternion.setFromEuler(euler);
        object.updateMatrixWorld(true);
    }

    private readonly onPointerDown = (event: PointerEvent): void => {
        if (!this.enabled) {
            return;
        }
        if (event.button === 2) {
            this.looking = true;
            this.syncFromTarget();
        } else if (event.button === 1) {
            this.panning = true;
            event.preventDefault();
        }
    };

    private readonly onPointerUp = (event: PointerEvent): void => {
        if (event.button === 2) {
            this.looking = false;
        } else if (event.button === 1) {
            this.panning = false;
        }
    };

    private readonly onPointerMove = (event: PointerEvent): void => {
        const object = this.target();
        if (!this.enabled || !object) {
            return;
        }
        if (this.looking) {
            this.yaw -= event.movementX * LOOK_SPEED;
            this.pitch = MathUtils.clamp(this.pitch - event.movementY * LOOK_SPEED, -1.55, 1.55);
            this.apply();
        } else if (this.panning) {
            const scale = this.speed * 0.001;
            move.set(-event.movementX * scale, event.movementY * scale, 0).applyQuaternion(object.quaternion);
            object.position.add(move);
        }
    };

    private readonly onWheel = (event: WheelEvent): void => {
        const object = this.target();
        if (!this.enabled || !object) {
            return;
        }
        event.preventDefault();
        if (this.looking) {
            this.speed = MathUtils.clamp(this.speed * (event.deltaY > 0 ? 0.85 : 1.18), 0.1, 200);
            return;
        }
        move.set(0, 0, Math.sign(event.deltaY) * Math.max(0.05, this.speed * 0.12)).applyQuaternion(object.quaternion);
        object.position.add(move);
    };

    private readonly onKeyDown = (event: KeyboardEvent): void => {
        const tag = (event.target as Element | null)?.tagName;
        if (!this.enabled || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
            return;
        }
        this.keys.add(event.code);
    };
}
