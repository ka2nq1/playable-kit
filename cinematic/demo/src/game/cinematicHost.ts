import {
    BoxGeometry,
    CircleGeometry,
    CylinderGeometry,
    DynamicDrawUsage,
    Group,
    InstancedMesh,
    LatheGeometry,
    Matrix4,
    Mesh,
    MeshStandardMaterial,
    Object3D,
    Quaternion,
    Scene,
    TetrahedronGeometry,
    Vector2,
    Vector3,
} from "three";
import type { CinematicEventType, CinematicHost, CinematicObjectKind, CinematicObjectView } from "../kit/cinematic";
import { hash01 } from "../kit/cinematic";
import { BulletTrailVfx } from "../vfx/effects/bullettrail";
import trailConfig from "../vfx/effects/bullettrail/bullettrail-vfx.json";

/**
 * The demo's half of the cinematic: what can be in the shot (a bottle, a target, crates) and what
 * an event does to it. This is the file a real playable writes for itself — its characters, cars
 * and props as object kinds, its hits and breaks as event types.
 */

const SHARDS = 24;
const GROUND_Y = 0;

/** A view with a child that tips over about the object's base. */
interface TippingView extends CinematicObjectView {
    readonly pivot: Object3D;
}

/** The bottle and the shards it becomes; the shards live in world space. */
interface BottleView extends CinematicObjectView {
    readonly body: Mesh;
    readonly shards: InstancedMesh;
}

const glassMaterials: Record<string, MeshStandardMaterial> = {
    green: new MeshStandardMaterial({ color: 0x2f7a3a, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.85 }),
    brown: new MeshStandardMaterial({ color: 0x6a3a12, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.85 }),
    clear: new MeshStandardMaterial({ color: 0xcfe6ee, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.45 }),
};

function bottleGeometry(): LatheGeometry {
    const profile = [[0, 0], [0.035, 0], [0.037, 0.01], [0.037, 0.15], [0.03, 0.18], [0.013, 0.2], [0.012, 0.25], [0.014, 0.255], [0, 0.255]];
    return new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), 16);
}

export function createCinematicHost(scene: Scene, overlayParent: HTMLElement): CinematicHost {
    const bottle = bottleGeometry();
    const shardGeometry = new TetrahedronGeometry(1, 0);
    const trail = new BulletTrailVfx(trailConfig);
    trail.hide();
    scene.add(trail.object3d);

    const objectKinds: CinematicObjectKind[] = [
        {
            kind: "bottle",
            label: "Bottle",
            models: Object.keys(glassMaterials),
            create(object): BottleView {
                const material = glassMaterials[object.model] ?? glassMaterials.green;
                const root = new Group();
                const body = new Mesh(bottle, material);
                root.add(body);
                const shards = new InstancedMesh(shardGeometry, material, SHARDS);
                shards.instanceMatrix.setUsage(DynamicDrawUsage);
                shards.frustumCulled = false;
                shards.visible = false;
                scene.add(shards);
                return { root, body, shards, focus: (out) => root.localToWorld(out.set(0, 0.13, 0)), dispose: () => shards.removeFromParent() };
            },
        },
        {
            kind: "target",
            label: "Target board",
            create(): TippingView {
                const root = new Group();
                const pivot = new Group();
                root.add(pivot);
                const wood = new MeshStandardMaterial({ color: 0x7a5a3a, roughness: 0.9 });
                const legs = new Mesh(new BoxGeometry(0.06, 1.1, 0.06), wood);
                legs.position.y = 0.55;
                pivot.add(legs);
                const rings = [0xf4efe4, 0x1c1c1c, 0x2a6ad8, 0xd83a2a, 0xf2c230];
                rings.forEach((color, i) => {
                    const ring = new Mesh(new CircleGeometry(0.4 - i * 0.075, 32), new MeshStandardMaterial({ color, roughness: 0.8 }));
                    ring.position.set(0, 1.45, 0.031 + i * 0.001);
                    pivot.add(ring);
                });
                const back = new Mesh(new CylinderGeometry(0.41, 0.41, 0.06, 32), wood);
                back.rotation.x = Math.PI / 2;
                back.position.y = 1.45;
                pivot.add(back);
                return { root, pivot, focus: (out) => root.localToWorld(out.set(0, 1.45, 0)) };
            },
        },
        {
            kind: "crate",
            label: "Crate",
            models: ["wood", "metal"],
            params: [{ key: "size", label: "Size, m", default: 0.6, min: 0.2, max: 2, step: 0.05 }],
            create(object): TippingView {
                const root = new Group();
                const pivot = new Group();
                root.add(pivot);
                const color = object.model === "metal" ? 0x5b6670 : 0x8a6a42;
                const box = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color, roughness: 0.85, metalness: object.model === "metal" ? 0.6 : 0 }));
                pivot.add(box);
                return {
                    root,
                    pivot,
                    update(config) {
                        const size = Number(config.params?.size ?? 0.6);
                        box.scale.setScalar(size);
                        box.position.y = size / 2;
                    },
                };
            },
        },
    ];

    const shardMatrix = new Matrix4();
    const shardPosition = new Vector3();
    const shardScale = new Vector3();
    const shardRotation = new Quaternion();
    const shardAxis = new Vector3();
    const shardDirection = new Vector3();
    const origin = new Vector3();

    const eventTypes: CinematicEventType[] = [
        {
            type: "shatter",
            label: "Shatter",
            description: "The bottle bursts into shards thrown along the flight. A pure function of the age, so it scrubs both ways.",
            target: ["bottle"],
            params: [
                { key: "force", label: "Force, m/s", default: 2.5, min: 0, max: 10, step: 0.1 },
                { key: "forward", label: "Along the flight", default: 0.7, min: 0, max: 2, step: 0.05 },
                { key: "size", label: "Shard size, m", default: 0.018, min: 0.004, max: 0.06, step: 0.001 },
                { key: "gravity", label: "Gravity", default: 9.8, min: 0, max: 30, step: 0.1 },
            ],
            apply(context) {
                const view = context.target as BottleView | null;
                if (!view) return;
                const broken = context.fired && context.worldAge >= 0;
                view.body.visible = !broken;
                view.shards.visible = broken && view.root.visible;
                if (!view.shards.visible) return;
                const { force, forward, size, gravity } = context.event.params;
                const age = context.worldAge;
                view.root.localToWorld(origin.set(0, 0.12, 0));
                for (let i = 0; i < SHARDS; i++) {
                    shardDirection.set(hash01(i * 3 + 1) * 2 - 1, hash01(i * 3 + 2) * 1.6 - 0.4, hash01(i * 3 + 3) * 2 - 1)
                        .normalize()
                        .addScaledVector(context.direction, forward);
                    const speed = force * (0.4 + hash01(i * 7 + 5) * 0.8);
                    shardPosition.copy(origin).addScaledVector(shardDirection, speed * age);
                    shardPosition.y = Math.max(GROUND_Y + size, shardPosition.y - 0.5 * gravity * age * age);
                    shardAxis.set(hash01(i + 11) - 0.5, hash01(i + 13) - 0.5, hash01(i + 17) - 0.5).normalize();
                    shardRotation.setFromAxisAngle(shardAxis, age * (6 + hash01(i + 19) * 20));
                    shardScale.set(size, size * (0.3 + hash01(i + 23)), size * 0.4);
                    view.shards.setMatrixAt(i, shardMatrix.compose(shardPosition, shardRotation, shardScale));
                }
                view.shards.instanceMatrix.needsUpdate = true;
            },
        },
        {
            type: "knockdown",
            label: "Knock down",
            description: "The target tips over backwards about its base and settles with a small bounce.",
            target: ["target", "crate"],
            params: [
                { key: "speed", label: "Fall speed", default: 7, min: 0.5, max: 40, step: 0.1 },
                { key: "bounce", label: "Bounce, rad", default: 0.12, min: 0, max: 0.6, step: 0.01 },
            ],
            apply(context) {
                const view = context.target as TippingView | null;
                if (!view?.pivot) return;
                const age = context.fired ? Math.max(0, context.worldAge) : 0;
                const { speed, bounce } = context.event.params;
                const flat = Math.PI / 2;
                const landed = Math.sqrt(flat / Math.max(0.01, speed));
                const angle = age < landed
                    ? speed * age * age
                    : flat - bounce * Math.abs(Math.sin((age - landed) * 9)) * Math.exp(-(age - landed) * 5);
                view.pivot.rotation.x = -Math.min(flat, angle);
            },
        },
    ];

    return {
        scene,
        overlayParent,
        createProjectile() {
            const round = new Group();
            const brass = new MeshStandardMaterial({ color: 0xc8913f, metalness: 0.85, roughness: 0.3 });
            const body = new Mesh(new CylinderGeometry(0.0045, 0.0045, 0.022, 12), brass);
            body.rotation.x = Math.PI / 2;
            const tip = new Mesh(new CylinderGeometry(0.0005, 0.0045, 0.012, 12), brass);
            tip.rotation.x = Math.PI / 2;
            tip.position.z = 0.017;
            round.add(body, tip);
            return round;
        },
        objectKinds,
        eventTypes,
        trail: () => trail,
    };
}
