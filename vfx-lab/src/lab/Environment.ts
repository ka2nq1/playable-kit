/**
 * Preview-only set dressing.
 *
 * This exists so the particles are judged in context — against dark basalt, a warm pool and a few
 * silhouetted rocks — rather than floating on a flat background where everything looks good. It
 * is explicitly NOT part of the effect: nothing in `src/vfx` references it, and a game
 * integrating the effect never ships any of this.
 *
 * The volcano is the default backdrop; the others (`BACKDROPS`) swap the sky, the ground, the rocks
 * and the light, so an effect can be checked on a bright day, at night or on a flat studio grey —
 * additive light that sings on black can vanish on white.
 *
 * The ground is a single unlit shader rather than textured geometry so the whole set costs three
 * draw calls and never competes with the particles for frame time while you are tuning them.
 */

import {
    AmbientLight,
    CanvasTexture,
    CircleGeometry,
    Color,
    DirectionalLight,
    Fog,
    GridHelper,
    Group,
    IcosahedronGeometry,
    Mesh,
    MeshStandardMaterial,
    PointLight,
    Scene,
    ShaderMaterial,
    SRGBColorSpace,
} from "three";
import { createRng } from "../vfx/core/random";

const GROUND_VERT = /* glsl */ `
varying vec2 vXZ;
void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vXZ = world.xz;
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const GROUND_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uRock;
uniform vec3 uLavaHot;
uniform vec3 uLavaCool;
uniform float uPoolRadius;
uniform float uGlow;
uniform float uLava;
uniform vec3 uHorizon;

varying vec2 vXZ;

float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
        v += a * noise(p);
        p *= 2.03;
        a *= 0.5;
    }
    return v;
}

void main() {
    float dist = length(vXZ);

    // Ground grain, kept very dark: the particles are the subject and anything the basalt adds
    // to the frame is brightness they have to compete with.
    float grain = fbm(vXZ * 2.6) * 0.5 + 0.5;
    vec3 color = uRock * grain;

    // Cracks are the thin ridge where an fbm field crosses its own mid-level. The threshold has
    // to stay small — widen it and the "crack" becomes a glowing continent.
    float field = fbm(vXZ * 0.42 + vec2(uTime * 0.01, -uTime * 0.007));
    float crack = 1.0 - smoothstep(0.004, 0.038, abs(field - 0.5));
    // Only the crust close to the vent is still hot enough to show through.
    crack *= 1.0 - smoothstep(1.6, 9.0, dist);

    float churn = fbm(vXZ * 1.6 + vec2(uTime * 0.08, uTime * 0.05));
    vec3 lava = mix(uLavaCool, uLavaHot, smoothstep(0.38, 0.72, churn));

    float hot = uGlow * uLava;
    color = mix(color, lava * 0.42, crack * hot);

    // The molten pool itself, with a crusted rim that eats the hard circle edge.
    float pool = 1.0 - smoothstep(uPoolRadius * 0.74, uPoolRadius, dist);
    color = mix(color, lava, pool * hot);

    // A little bounce light on the surrounding rock, gone within a few metres.
    color += uLavaHot * 0.012 * hot * (1.0 - smoothstep(0.0, 4.5, dist));

    // Fade the disc into the horizon colour rather than ending on a visible rim. uHorizon is a
    // Color, so already linear: an sRGB-looking literal here would read as a bright band along
    // the horizon once the output transform lifts it.
    color = mix(color, uHorizon, smoothstep(14.0, 34.0, dist));

    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
}
`;

/** A look for the whole set: sky gradient, ground, rocks and light. Colours are sRGB hex. */
interface Backdrop {
    /** Sky at the top of the frame and at the horizon (also the fog and the ground's far edge). */
    sky: [number, number];
    ground: number;
    rock: number;
    /** The molten pool, the cracks and the vent light (0..1). */
    lava: number;
    ambient: [number, number];
    /** Key light: colour, intensity, direction it comes from. */
    key: [number, number, [number, number, number]];
}

/** Keyed by the name the lab's picker shows. */
export const BACKDROPS = {
    "Volcano": { sky: [0x08060a, 0x08060a], ground: 0x0d0a0a, rock: 0x241b19, lava: 1, ambient: [0x191210, 1], key: [0xffffff, 0, [1, 2, 1]] },
    "Studio dark": { sky: [0x1a1d24, 0x2a2e37], ground: 0x1e2026, rock: 0x3a3d45, lava: 0, ambient: [0x8890a0, 0.9], key: [0xffffff, 1.6, [2, 3, 2]] },
    "Studio grey": { sky: [0x5d626c, 0x878b93], ground: 0x5a5d63, rock: 0x6c6f76, lava: 0, ambient: [0xc8ccd4, 1.2], key: [0xffffff, 2, [2, 3, 2]] },
    "Daylight": { sky: [0x3f7fd0, 0xbfd8ee], ground: 0x6b6450, rock: 0x7a7160, lava: 0, ambient: [0xbfd4ff, 1.4], key: [0xfff1dc, 3.2, [3, 4, 1.5]] },
    "Night": { sky: [0x02040c, 0x0e1830], ground: 0x0b0e16, rock: 0x1a2030, lava: 0, ambient: [0x30406a, 0.7], key: [0x9db4ff, 0.8, [-2, 3, -1]] },
    "White": { sky: [0xffffff, 0xeef0f3], ground: 0xdfe1e5, rock: 0xc9ccd2, lava: 0, ambient: [0xffffff, 1.6], key: [0xffffff, 1.8, [2, 3, 2]] },
} satisfies Record<string, Backdrop>;

export type BackdropName = keyof typeof BACKDROPS;
export const BACKDROP_NAMES = Object.keys(BACKDROPS) as BackdropName[];

/** A two-stop vertical gradient, drawn as the screen-space background. */
function gradientTexture(top: number, bottom: number): CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 2;
    canvas.height = 256;
    const g = canvas.getContext("2d")!;
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, `#${top.toString(16).padStart(6, "0")}`);
    grad.addColorStop(1, `#${bottom.toString(16).padStart(6, "0")}`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 2, 256);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
}

export interface EnvironmentOptions {
    poolRadius?: number;
    seed?: number;
}

export class Environment {
    readonly group = new Group();

    /** Ground disc and rocks only — the lights and the grid stay out, so hiding the set keeps its light. */
    private readonly terrain = new Group();
    private readonly groundMaterial: ShaderMaterial;
    private readonly groundGeometry: CircleGeometry;
    private readonly rockGeometry: IcosahedronGeometry;
    private readonly rockMaterial: MeshStandardMaterial;
    private readonly grid: GridHelper;
    private readonly ventLight: PointLight;
    private readonly ambient: AmbientLight;
    private readonly key: DirectionalLight;
    private readonly scene: Scene;
    private readonly fog = new Fog(0x0a0809, 11, 44);
    private background: CanvasTexture | null = null;
    private backdropName: BackdropName = "Volcano";
    private glowValue = 1;

    private elapsed = 0;

    constructor(scene: Scene, options: EnvironmentOptions = {}) {
        const poolRadius = options.poolRadius ?? 1.45;
        this.scene = scene;

        this.groundGeometry = new CircleGeometry(46, 96);
        this.groundMaterial = new ShaderMaterial({
            vertexShader: GROUND_VERT,
            fragmentShader: GROUND_FRAG,
            uniforms: {
                uTime: { value: 0 },
                uRock: { value: new Color(0x0d0a0a) },
                uLavaHot: { value: new Color(0xff7a1e) },
                uLavaCool: { value: new Color(0x8d1c05) },
                uPoolRadius: { value: poolRadius },
                uGlow: { value: 1 },
                uLava: { value: 1 },
                uHorizon: { value: new Color(0x08060a) },
            },
            fog: false,
        });
        const ground = new Mesh(this.groundGeometry, this.groundMaterial);
        ground.rotation.x = -Math.PI / 2;
        ground.renderOrder = -10;
        this.terrain.add(ground);

        // A handful of chunky silhouettes so particles have something to pass in front of and
        // behind — depth is impossible to judge against an empty plane.
        this.rockGeometry = new IcosahedronGeometry(1, 0);
        this.rockMaterial = new MeshStandardMaterial({ color: 0x241b19, roughness: 0.95, metalness: 0, flatShading: true });
        const rng = createRng(options.seed ?? 4242);
        for (let i = 0; i < 9; i++) {
            const rock = new Mesh(this.rockGeometry, this.rockMaterial);
            const angle = (i / 9) * Math.PI * 2 + rng() * 0.5;
            const radius = 2.6 + rng() * 3.4;
            const scale = 0.3 + rng() * 0.75;
            rock.position.set(Math.cos(angle) * radius, scale * (0.1 + rng() * 0.35), Math.sin(angle) * radius);
            rock.scale.set(scale, scale * (0.55 + rng() * 0.5), scale);
            rock.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
            this.terrain.add(rock);
        }

        this.group.add(this.terrain);

        this.ambient = new AmbientLight(0x191210, 1.0);
        this.ventLight = new PointLight(0xff6a22, 14, 16, 2);
        this.ventLight.position.set(0, 0.7, 0);
        this.key = new DirectionalLight(0xffffff, 0);
        this.group.add(this.ambient, this.ventLight, this.key);

        this.grid = new GridHelper(40, 40, 0x443a36, 0x241e1c);
        this.grid.position.y = 0.002;
        this.grid.visible = false;
        this.group.add(this.grid);

        scene.add(this.group);
        this.backdrop = "Volcano";
    }

    get backdrop(): BackdropName {
        return this.backdropName;
    }

    set backdrop(name: BackdropName) {
        const b: Backdrop = BACKDROPS[name] ?? BACKDROPS.Volcano;
        this.backdropName = BACKDROPS[name] ? name : "Volcano";
        this.background?.dispose();
        this.background = gradientTexture(b.sky[0], b.sky[1]);
        this.fog.color.setHex(b.sky[1]);
        const u = this.groundMaterial.uniforms;
        (u.uRock.value as Color).setHex(b.ground);
        (u.uHorizon.value as Color).setHex(b.sky[1]);
        u.uLava.value = b.lava;
        this.rockMaterial.color.setHex(b.rock);
        this.ambient.color.setHex(b.ambient[0]);
        this.key.color.setHex(b.key[0]);
        this.key.intensity = b.key[1];
        this.key.position.set(...b.key[2]);
        this.glow = this.glowValue;
        this.applyToScene();
    }

    /**
     * Puts the backdrop's sky and fog back on the scene. An effect may swap them for its own (the
     * sky does) — the lab calls this after every effect, so nothing an effect left behind stays.
     */
    applyToScene(): void {
        this.scene.background = this.background;
        this.scene.fog = this.fog;
    }

    /**
     * Hides the ground disc and the rocks. A surface that displaces its own vertices dips below
     * y=0, and no offset fixes that — the basalt shows through the troughs of every wave.
     */
    get terrainVisible(): boolean {
        return this.terrain.visible;
    }

    set terrainVisible(v: boolean) {
        this.terrain.visible = v;
    }

    get gridVisible(): boolean {
        return this.grid.visible;
    }

    set gridVisible(v: boolean) {
        this.grid.visible = v;
    }

    /** Dims the whole set, so you can check that particles stay readable on their own. */
    get glow(): number {
        return this.glowValue;
    }

    /** On the volcano also the ambient light; the other backdrops keep theirs. */
    set glow(v: number) {
        this.glowValue = v;
        const b: Backdrop = BACKDROPS[this.backdropName];
        this.groundMaterial.uniforms.uGlow.value = v;
        this.ventLight.intensity = 14 * v * b.lava;
        this.ambient.intensity = b.ambient[1] * (b.lava > 0 ? Math.max(0.25, v) : 1);
    }

    update(dt: number): void {
        this.elapsed += dt;
        this.groundMaterial.uniforms.uTime.value = this.elapsed;
    }

    dispose(): void {
        this.group.removeFromParent();
        if (this.scene.background === this.background) this.scene.background = null;
        if (this.scene.fog === this.fog) this.scene.fog = null;
        this.background?.dispose();
        this.groundGeometry.dispose();
        this.groundMaterial.dispose();
        this.rockGeometry.dispose();
        this.rockMaterial.dispose();
        this.grid.geometry.dispose();
        const gridMat = this.grid.material;
        if (Array.isArray(gridMat)) gridMat.forEach((m) => m.dispose());
        else gridMat.dispose();
        this.terrain.clear();
        this.group.clear();
    }
}
