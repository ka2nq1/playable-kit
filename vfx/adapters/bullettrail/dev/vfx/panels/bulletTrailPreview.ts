import {
    Color,
    DirectionalLight,
    GridHelper,
    HemisphereLight,
    PerspectiveCamera,
    Scene,
    SRGBColorSpace,
    Vector3,
    WebGLRenderer,
} from "three";
import { BulletTrailVfx, type BulletTrailConfig } from "../../../src/vfx/effects/bullettrail";

/**
 * A close-up of the round with the trail being tuned, inside the panel itself: the placed point
 * can be anywhere (behind a wall, off screen), and the real shot is a whole cinematic away.
 *
 * It is its own copy of the effect on its own small renderer, reading the edited config every
 * frame, so every slider shows at once. The round hovers in place (the effect's `start()`) with
 * the air and the trail streaming past it, framed from beside it the way the bullet cam is. It
 * stops and frees the GPU when the panel is rebuilt or closed (the canvas leaves the document).
 */

const WIDTH = 360;
const HEIGHT = 200;
// The hover's air speed: slow enough to read the round and the trail breaking up behind it.
const FLIGHT = { distance: 14, speed: 600, timeScale: 0.004, pause: 0.3, round: true };
const CAMERA_OFFSET = new Vector3(-0.42, 0.07, 0.2);
const LOOK_AHEAD = new Vector3(-0.08, 0, 0);

export function mountBulletTrailPreview(parent: HTMLElement, source: BulletTrailConfig): void {
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "display:block;width:100%;aspect-ratio:360/200;border-radius:6px;margin:4px 0 8px";
    parent.appendChild(canvas);

    const renderer = new WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(WIDTH, HEIGHT, false);
    renderer.outputColorSpace = SRGBColorSpace;

    const scene = new Scene();
    scene.background = new Color(0x2b2724);
    scene.add(new HemisphereLight(0xfff1e0, 0x2a221c, 1.6));
    const sun = new DirectionalLight(0xffffff, 2);
    sun.position.set(1, 2, 1.5);
    scene.add(sun);
    const grid = new GridHelper(40, 80, 0x5a5048, 0x3d3631);
    grid.position.y = -0.35;
    scene.add(grid);

    const trail = new BulletTrailVfx(source);
    trail.config.demo = { ...FLIGHT };
    scene.add(trail.object3d);
    trail.start();

    const camera = new PerspectiveCamera(40, WIDTH / HEIGHT, 0.01, 200);
    const look = new Vector3();
    let last = performance.now();

    const frame = (now: number) => {
        if (!canvas.isConnected) {
            trail.dispose();
            grid.geometry.dispose();
            renderer.dispose();
            return;
        }
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        trail.config.enabled = source.enabled;
        Object.assign(trail.config.trail, source.trail);
        Object.assign(trail.config.sparks, source.sparks);
        Object.assign(trail.config.wake, source.wake);
        trail.update(dt);
        if (trail.flying) {
            camera.position.copy(trail.roundPosition).add(CAMERA_OFFSET);
            camera.lookAt(look.copy(trail.roundPosition).add(LOOK_AHEAD));
        }
        renderer.render(scene, camera);
        requestAnimationFrame(frame);
    };
    camera.position.copy(CAMERA_OFFSET);
    camera.lookAt(look.copy(LOOK_AHEAD));
    requestAnimationFrame(frame);
}
