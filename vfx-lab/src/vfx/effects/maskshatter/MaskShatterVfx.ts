/**
 * A head mask bursting on a hit.
 *
 * At prepare the mask — skinned or plain — is frozen in its posed shape and cut into chunks around
 * seed triangles; each chunk then flies out as a pure function of the time since the hit, so a
 * cinematic or an editor can scrub across it. Built once per shot, nothing per frame but transforms.
 * The pieces reuse the mask's own material.
 *
 * Without a mask (the lab, an editor tile) it breaks a stand-in face shell of its own.
 *
 * Everything is in `object3d`'s local space, taken to be upright (gravity is local -Y). A game that
 * parents `object3d` to the scene at the origin passes world values straight through:
 *
 *     shatter.setMask(maskSkinnedMesh);
 *     scene.add(shatter.object3d);
 *     shatter.prepare(headCentre, shotDirection, { floor: groundY, avoid: bystanderHead });
 *     shatter.apply(ageSinceHit);          // scrub-safe; or `shatter.shatter(...)` + `update(dt)`
 */

import {
    BufferAttribute,
    BufferGeometry,
    DoubleSide,
    Group,
    Material,
    Matrix3,
    Matrix4,
    Mesh,
    MeshStandardMaterial,
    Quaternion,
    SkinnedMesh,
    SphereGeometry,
    Vector3,
} from "three";
import { resolveColor } from "../../core/colorCache";
import { MAX_PIECES, normalizeMaskShatterConfig, type MaskShatterConfig } from "./config";

export interface MaskShatterOptions {
    /** Ground height, local; defaults to `config.floor`. */
    floor?: number;
    /**
     * A bystander's head, local. Heads in a hostage hold are close and her hands come up to her
     * face after the hit, so no piece may head her way at all.
     */
    avoid?: Vector3 | null;
}

interface Piece {
    readonly mesh: Mesh;
    readonly origin: Vector3;
    readonly velocity: Vector3;
    readonly spinAxis: Vector3;
    readonly spin: number;
    landAge: number;
}

const NORMAL_PROBE = 0.01;
const UP = new Vector3(0, 1, 0);

const posed = new Vector3();
const probe = new Vector3();
const center = new Vector3();
const seedPoint = new Vector3();
const spinQuaternion = new Quaternion();
const away = new Vector3();
const toLocal = new Matrix4();
const normalMatrix = new Matrix3();
const noRaycast = (): void => {};

export class MaskShatterVfx {
    readonly id = "maskshatter";
    readonly object3d: Group;
    readonly config: MaskShatterConfig;

    private readonly pieceRoot = new Group();
    private readonly pieces: Piece[] = [];
    private readonly standIn: Mesh;
    private readonly standInMaterial: MeshStandardMaterial;
    private standInShape = "";
    private mask: Mesh | null = null;

    private readonly lastCenter = new Vector3();
    private readonly lastDirection = new Vector3(0, 0, -1);
    private readonly lastAvoid = new Vector3();
    private lastFloor: number | undefined;
    private hasAvoid = false;
    private prepared = false;

    private age = -1;
    private playing = false;
    private looping = false;

    constructor(rawConfig?: unknown) {
        const { config, issues } = normalizeMaskShatterConfig(rawConfig);
        issues.report("MaskShatterVfx");
        this.config = config;

        this.standInMaterial = new MeshStandardMaterial({ roughness: 0.55, metalness: 0.05, side: DoubleSide });
        this.standIn = new Mesh(new BufferGeometry(), this.standInMaterial);
        this.standIn.name = "MaskShatter:standIn";

        this.pieceRoot.name = "MaskShatter";
        this.pieceRoot.visible = false;

        this.object3d = new Group();
        this.object3d.name = "vfx:maskshatter";
        this.object3d.add(this.standIn, this.pieceRoot);

        this.applyConfig();
    }

    get enabled(): boolean {
        return this.object3d.visible;
    }

    set enabled(v: boolean) {
        this.config.enabled = v;
        this.object3d.visible = v;
    }

    get activeCount(): number {
        return this.pieceRoot.visible ? this.pieces.length : 0;
    }

    /** The mask to break, or null for the stand-in. The mask stays where it is in the scene. */
    setMask(mask: Mesh | null): void {
        if (this.mask && this.mask !== mask) this.mask.visible = true;
        this.mask = mask;
        this.standIn.visible = !mask;
        this.clear();
        this.prepared = false;
    }

    /** Loops the demo burst: the shot along `config.demo.direction` at the mask's centre. */
    start(): void {
        this.looping = true;
        if (!this.playing) this.shatter();
    }

    stop(): void {
        this.looping = false;
    }

    /** Event hook for map controllers: `position` (local) is the burst centre. */
    burst(position?: Vector3 | null): void {
        this.shatter(position ?? undefined);
    }

    /**
     * Prepares with the mask as it is posed now and plays from the hit on `update`. `point` is the
     * burst centre (the middle of the head, not the hit point), `direction` the shot; both local.
     */
    shatter(point?: Vector3, direction?: Vector3, options?: MaskShatterOptions): void {
        if (!this.config.enabled) return;
        this.prepare(point, direction, options);
        this.playing = true;
        this.age = 0;
        this.apply(0);
    }

    /** Cuts the mask as it is posed now. Call with the rig posed at the moment of the hit. */
    prepare(point?: Vector3, direction?: Vector3, options?: MaskShatterOptions): void {
        const source = this.mask ?? this.standIn;
        this.object3d.updateWorldMatrix(true, false);
        source.updateWorldMatrix(true, false);
        toLocal.copy(this.object3d.matrixWorld).invert().multiply(source.matrixWorld);

        const positions = freezePositions(source);
        if (point) this.lastCenter.copy(point);
        else if (source === this.standIn) this.lastCenter.copy(this.standIn.position);
        else boundsCenter(positions, this.lastCenter);
        if (direction && direction.lengthSq() > 1e-12) this.lastDirection.copy(direction).normalize();
        else if (!direction) this.lastDirection.fromArray(this.config.demo.direction).normalize();
        this.lastFloor = options?.floor;
        this.hasAvoid = !!options?.avoid;
        if (options?.avoid) this.lastAvoid.copy(options.avoid);

        this.build(source, positions);
        this.prepared = true;
    }

    /** Poses every piece `age` seconds after the hit; below zero the intact mask shows. Pure. */
    apply(age: number): void {
        const shown = age >= 0 && this.pieces.length > 0;
        this.pieceRoot.visible = shown;
        (this.mask ?? this.standIn).visible = !shown;
        if (!shown) return;
        const gravity = this.config.gravity;
        for (const piece of this.pieces) {
            const t = Math.min(age, piece.landAge);
            piece.mesh.position.copy(piece.origin).addScaledVector(piece.velocity, t);
            piece.mesh.position.y -= 0.5 * gravity * t * t;
            piece.mesh.quaternion.copy(spinQuaternion.setFromAxisAngle(piece.spinAxis, piece.spin * t));
        }
    }

    update(dt: number): void {
        if (!this.playing || !this.object3d.visible || dt <= 0) return;
        this.age += Math.min(dt, 0.1);
        const { duration, pause } = this.config.demo;
        if (this.looping && this.age >= duration + pause) {
            this.age = 0;
        }
        this.apply(this.looping && this.age >= duration ? -1 : this.age);
    }

    reset(): void {
        this.playing = false;
        this.age = -1;
        this.apply(-1);
    }

    applyConfig(): void {
        const c = this.config;
        const s = c.standIn;
        const color = resolveColor(s.color);
        this.standInMaterial.color.copy(color);
        this.standInMaterial.emissive.copy(color).multiplyScalar(s.selfLight);
        this.object3d.visible = c.enabled;

        const shape = JSON.stringify([s.size, s.segmentsAround, s.segmentsDown]);
        if (shape !== this.standInShape) {
            this.standInShape = shape;
            this.standIn.geometry.dispose();
            this.standIn.geometry = createFaceShell(s.size, s.segmentsAround, s.segmentsDown);
        }
        // Burst settings only take effect at prepare; redo the last one so a tweak shows at once.
        if (this.prepared) {
            this.build(this.mask ?? this.standIn, null);
            if (this.playing) this.apply(this.looping && this.age >= c.demo.duration ? -1 : this.age);
        }
    }

    dispose(): void {
        this.clear();
        if (this.mask) this.mask.visible = true;
        this.mask = null;
        this.object3d.removeFromParent();
        this.object3d.clear();
        this.standIn.geometry.dispose();
        this.standInMaterial.dispose();
    }

    /** `positions` null re-freezes the source (a config tweak after the hit). */
    private build(source: Mesh, frozen: Float32Array | null): void {
        this.clear();
        const c = this.config;
        const b = c.burst;
        if (!frozen) {
            this.object3d.updateWorldMatrix(true, false);
            source.updateWorldMatrix(true, false);
            toLocal.copy(this.object3d.matrixWorld).invert().multiply(source.matrixWorld);
        }
        const positions = frozen ?? freezePositions(source);
        const geometry = source.geometry;
        const index = geometry.index;
        const vertexCount = geometry.attributes.position.count;
        const triangleCount = Math.floor((index ? index.count : vertexCount) / 3);
        if (triangleCount === 0) return;
        const vertexAt = (corner: number): number => (index ? index.getX(corner) : corner);
        const normals = geometry.attributes.normal ? freezeNormals(source, positions, vertexCount) : null;
        const uvs = geometry.attributes.uv;

        const centroids = new Float32Array(triangleCount * 3);
        for (let t = 0; t < triangleCount; t++) {
            center.set(0, 0, 0);
            for (let k = 0; k < 3; k++) {
                const v = vertexAt(t * 3 + k) * 3;
                center.x += positions[v];
                center.y += positions[v + 1];
                center.z += positions[v + 2];
            }
            center.multiplyScalar(1 / 3).toArray(centroids, t * 3);
        }

        const pieceCount = Math.min(c.pieces, MAX_PIECES, triangleCount);
        const seeds: Vector3[] = [];
        for (let p = 0; p < pieceCount; p++) {
            const t = Math.floor(((p + 0.5) / pieceCount) * triangleCount);
            seeds.push(new Vector3().fromArray(centroids, t * 3));
        }
        const owner = new Uint8Array(triangleCount);
        const sizes = new Array<number>(pieceCount).fill(0);
        for (let t = 0; t < triangleCount; t++) {
            seedPoint.fromArray(centroids, t * 3);
            let best = 0;
            let bestDistance = Infinity;
            for (let p = 0; p < pieceCount; p++) {
                const distance = seeds[p].distanceToSquared(seedPoint);
                if (distance < bestDistance) {
                    bestDistance = distance;
                    best = p;
                }
            }
            owner[t] = best;
            sizes[best]++;
        }

        const material = source.material as Material | Material[];
        let random = c.seed >>> 0;
        const next = (): number => {
            random = (random * 1664525 + 1013904223) >>> 0;
            return random / 0x100000000;
        };
        const headCenter = this.lastCenter;
        const direction = this.lastDirection;
        const restY = (this.lastFloor ?? c.floor) + c.restLift;

        for (let p = 0; p < pieceCount; p++) {
            if (sizes[p] === 0) continue;
            const corners = sizes[p] * 3;
            const piecePositions = new Float32Array(corners * 3);
            const pieceNormals = normals ? new Float32Array(corners * 3) : null;
            const pieceUvs = uvs ? new Float32Array(corners * 2) : null;
            const origin = new Vector3();
            let write = 0;
            for (let t = 0; t < triangleCount; t++) {
                if (owner[t] !== p) continue;
                for (let k = 0; k < 3; k++) {
                    const v = vertexAt(t * 3 + k);
                    for (let a = 0; a < 3; a++) {
                        piecePositions[write * 3 + a] = positions[v * 3 + a];
                        if (pieceNormals && normals) pieceNormals[write * 3 + a] = normals[v * 3 + a];
                    }
                    if (pieceUvs && uvs) {
                        pieceUvs[write * 2] = uvs.getX(v);
                        pieceUvs[write * 2 + 1] = uvs.getY(v);
                    }
                    origin.x += positions[v * 3];
                    origin.y += positions[v * 3 + 1];
                    origin.z += positions[v * 3 + 2];
                    write++;
                }
            }
            origin.multiplyScalar(1 / corners);
            for (let i = 0; i < corners; i++) {
                piecePositions[i * 3] -= origin.x;
                piecePositions[i * 3 + 1] -= origin.y;
                piecePositions[i * 3 + 2] -= origin.z;
            }

            const pieceGeometry = new BufferGeometry();
            pieceGeometry.setAttribute("position", new BufferAttribute(piecePositions, 3));
            if (pieceNormals) pieceGeometry.setAttribute("normal", new BufferAttribute(pieceNormals, 3));
            if (pieceUvs) pieceGeometry.setAttribute("uv", new BufferAttribute(pieceUvs, 2));
            pieceGeometry.computeBoundingSphere();
            const mesh = new Mesh(pieceGeometry, material);
            mesh.frustumCulled = false;
            mesh.raycast = noRaycast;
            this.pieceRoot.add(mesh);

            const velocity = new Vector3().subVectors(origin, headCenter);
            if (velocity.lengthSq() < 1e-8) velocity.copy(direction);
            // Pieces on the shooter's side would otherwise fly back at the camera: the spread is
            // kept mostly across the shot and the push carries all of them on.
            velocity.addScaledVector(direction, -velocity.dot(direction) * (1 - b.alongShare));
            if (velocity.lengthSq() < 1e-8) velocity.copy(UP);
            velocity
                .normalize()
                .multiplyScalar(b.speed * (1 + b.jitter * (next() * 2 - 1)))
                .addScaledVector(direction, b.push * (0.6 + 0.8 * next()))
                .addScaledVector(UP, b.lift * (0.5 + next()));
            const spinAxis = new Vector3(next() * 2 - 1, next() * 2 - 1, next() * 2 - 1);
            if (spinAxis.lengthSq() < 1e-6) spinAxis.set(1, 0, 0);
            spinAxis.normalize();

            const drop = Math.max(0, origin.y - restY);
            const landAge = (velocity.y + Math.sqrt(velocity.y * velocity.y + 2 * c.gravity * drop)) / c.gravity;
            if (this.hasAvoid) steerAway(velocity, headCenter, this.lastAvoid, c.avoidAwaySpeed);
            this.pieces.push({
                mesh,
                origin,
                velocity,
                spinAxis,
                spin: b.spin[0] + (b.spin[1] - b.spin[0]) * next(),
                landAge,
            });
        }
    }

    private clear(): void {
        for (const piece of this.pieces) {
            piece.mesh.geometry.dispose();
            this.pieceRoot.remove(piece.mesh);
        }
        this.pieces.length = 0;
        this.pieceRoot.visible = false;
    }
}

/** Posed vertex positions in the effect's local space; `toLocal` must be current. */
function freezePositions(source: Mesh): Float32Array {
    if ((source as SkinnedMesh).isSkinnedMesh) (source as SkinnedMesh).skeleton.update();
    const count = source.geometry.attributes.position.count;
    const out = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
        source.getVertexPosition(i, posed).applyMatrix4(toLocal);
        posed.toArray(out, i * 3);
    }
    return out;
}

/**
 * Skinning moves the stored bind-pose normals too; the posed one is read as the skinned offset of
 * a point a little along it. A plain mesh just takes the normal matrix.
 */
function freezeNormals(source: Mesh, positions: Float32Array, count: number): Float32Array {
    const normal = source.geometry.attributes.normal;
    const out = new Float32Array(count * 3);
    if (!(source as SkinnedMesh).isSkinnedMesh) {
        normalMatrix.getNormalMatrix(toLocal);
        for (let i = 0; i < count; i++) {
            posed.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize().toArray(out, i * 3);
        }
        return out;
    }
    const skinned = source as SkinnedMesh;
    const position = source.geometry.attributes.position;
    for (let i = 0; i < count; i++) {
        probe.fromBufferAttribute(position, i);
        posed.fromBufferAttribute(normal, i);
        probe.addScaledVector(posed, NORMAL_PROBE);
        skinned.applyBoneTransform(i, probe).applyMatrix4(toLocal);
        posed.fromArray(positions, i * 3);
        probe.sub(posed).normalize().toArray(out, i * 3);
    }
    return out;
}

function boundsCenter(positions: Float32Array, out: Vector3): Vector3 {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < positions.length; i += 3) {
        minX = Math.min(minX, positions[i]);
        maxX = Math.max(maxX, positions[i]);
        minY = Math.min(minY, positions[i + 1]);
        maxY = Math.max(maxY, positions[i + 1]);
        minZ = Math.min(minZ, positions[i + 2]);
        maxZ = Math.max(maxZ, positions[i + 2]);
    }
    return positions.length ? out.set((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2) : out.set(0, 0, 0);
}

// Only the horizontal velocity changes, so the landing time stays valid.
function steerAway(velocity: Vector3, from: Vector3, avoid: Vector3, minSpeed: number): void {
    away.set(from.x - avoid.x, 0, from.z - avoid.z);
    if (away.lengthSq() < 1e-8) return;
    away.normalize();
    const along = velocity.x * away.x + velocity.z * away.z;
    if (along < minSpeed) velocity.addScaledVector(away, minSpeed - along);
}

/** The front half of an ellipsoid, facing local +Z, open at the back. */
function createFaceShell(size: [number, number, number], around: number, down: number): BufferGeometry {
    const geometry = new SphereGeometry(1, Math.max(3, Math.round(around)), Math.max(2, Math.round(down)), 0, Math.PI);
    geometry.scale(size[0], size[1], size[2]);
    return geometry;
}
