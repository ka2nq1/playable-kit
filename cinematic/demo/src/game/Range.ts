import {
    BoxGeometry,
    Color,
    CylinderGeometry,
    DirectionalLight,
    Fog,
    HemisphereLight,
    Mesh,
    MeshStandardMaterial,
    PerspectiveCamera,
    PlaneGeometry,
    Scene,
    SRGBColorSpace,
    Vector3,
    WebGLRenderer,
} from "three";

/** Where the shooter's eye is and what the scope rests on in gameplay. */
export const SHOOTER = new Vector3(0, 1.55, 0.3);
export const AIM = new Vector3(0, 1.45, -70);
/** The post the bottle stands on: the cast places the bottle on its top. */
export const POST = { x: 0.05, z: -35, height: 1.38 } as const;

/**
 * The demo's world: a dusk shooting lane with fences and the post the bottle stands on. Everything
 * the cinematic moves (bottle, target, crates) is the cast's, built by `cinematicHost.ts`.
 */
export class Range {
    readonly scene = new Scene();
    readonly camera = new PerspectiveCamera(30, 1, 0.01, 400);
    readonly renderer: WebGLRenderer;

    constructor(container: HTMLElement) {
        this.renderer = new WebGLRenderer({ antialias: true });
        this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
        this.renderer.outputColorSpace = SRGBColorSpace;
        container.style.position = "relative";
        container.appendChild(this.renderer.domElement);

        const sky = new Color(0x2a2f45);
        this.scene.background = sky;
        this.scene.fog = new Fog(sky, 40, 160);
        this.scene.add(new HemisphereLight(0x9fb4ff, 0x2a2018, 1.1));
        const sun = new DirectionalLight(0xffc89a, 2.2);
        sun.position.set(-20, 18, -40);
        this.scene.add(sun);

        const ground = new Mesh(new PlaneGeometry(40, 180), new MeshStandardMaterial({ color: 0x3b3a33, roughness: 1 }));
        ground.rotation.x = -Math.PI / 2;
        ground.position.z = -60;
        this.scene.add(ground);

        const wood = new MeshStandardMaterial({ color: 0x6b5038, roughness: 0.9 });
        const rail = new BoxGeometry(0.06, 0.08, 4);
        const picket = new BoxGeometry(0.1, 1, 0.1);
        for (const x of [-4, 4]) {
            for (let z = -2; z > -110; z -= 4) {
                const post = new Mesh(picket, wood);
                post.position.set(x, 0.5, z);
                this.scene.add(post);
                const bar = new Mesh(rail, wood);
                bar.position.set(x, 0.8, z - 2);
                this.scene.add(bar);
            }
        }
        const stand = new Mesh(new CylinderGeometry(0.06, 0.08, POST.height, 10), wood);
        stand.position.set(POST.x, POST.height / 2, POST.z);
        this.scene.add(stand);

        this.resize();
        window.addEventListener("resize", () => this.resize());
    }

    /** The gameplay view: resting on the target with a little breathing. */
    aim(clock: number): void {
        this.camera.position.copy(SHOOTER);
        this.camera.lookAt(AIM.x + Math.sin(clock * 0.9) * 0.05, AIM.y + Math.sin(clock * 1.3) * 0.03, AIM.z);
        if (this.camera.fov !== 30) {
            this.camera.fov = 30;
            this.camera.updateProjectionMatrix();
        }
    }

    render(): void {
        this.renderer.render(this.scene, this.camera);
    }

    private resize(): void {
        const width = window.innerWidth;
        const height = window.innerHeight;
        this.renderer.setSize(width, height);
        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
    }
}
