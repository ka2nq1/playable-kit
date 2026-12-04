/**
 * A stand-in coffee cup built in code, laid out like the game's Cup.glb so the same break runs on
 * it: a root whose origin is the bottom centre, a whole-cup node `Cup_Full` (lathed body and a
 * handle) and pre-fractured pieces `Crack_*` that are closed solids meeting along shared seams —
 * which is what `prepareCup` looks for to find the cracks the coffee squirts out of.
 *
 * The wall is cut on a jittered grid with jagged edges, finer towards ±X where the default round
 * goes through (the game's model is cut the same way around its holes). The floor is one big
 * piece, so it is the one that stays. Built unprepared: the effect prepares it like any cup.
 */

import {
    BufferAttribute,
    BufferGeometry,
    CylinderGeometry,
    DoubleSide,
    Group,
    LatheGeometry,
    Mesh,
    MeshStandardMaterial,
    TorusGeometry,
    Vector2,
    Vector3,
} from "three";
import { CUP_BODY_NODE, CUP_SHARD_PREFIX } from "./CupBreak";

// Cup units (metres before scale): the game's cup is ~9 cm tall, ~8.7 cm across.
const HEIGHT = 0.091;
const FLOOR = 0.007;
const WALL = 0.0035;
const SECTORS = 14;
const BANDS = 4;
const EDGE_STEPS = 3;

const outerR = (y: number): number => 0.042 + 0.0015 * (y / HEIGHT);
const innerR = (y: number): number => outerR(y) - WALL;

function hash(index: number, salt: number): number {
    const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
    return value - Math.floor(value);
}

// Denser near 0 and π (the ±X sides) than at the sides.
function sectorAngle(s: number): number {
    const u = (s / SECTORS) * Math.PI * 2;
    return u - 0.35 * Math.sin(2 * u);
}

function corner(i: number, j: number, out: Vector2): Vector2 {
    const wrap = Math.floor(i / SECTORS);
    const ii = i - wrap * SECTORS;
    const key = ii * 31 + j;
    const step = sectorAngle(ii + 1) - sectorAngle(ii);
    const a = sectorAngle(ii) + (hash(key, 1) - 0.5) * 0.55 * step + wrap * Math.PI * 2;
    const band = (HEIGHT - FLOOR) / BANDS;
    const jitter = j === 0 || j === BANDS ? 0 : (hash(key, 2) - 0.5) * 0.5 * band;
    return out.set(a, FLOOR + j * band + jitter);
}

// Points of a grid edge between its two corners (end excluded), jagged by a hash of the edge, so
// both pieces that share it build exactly the same points.
function edge(i: number, j: number, horizontal: boolean, out: Vector2[]): void {
    const a = corner(i, j, new Vector2());
    const b = horizontal ? corner(i + 1, j, new Vector2()) : corner(i, j + 1, new Vector2());
    const ii = ((i % SECTORS) + SECTORS) % SECTORS;
    const key = (ii * 31 + j) * 2 + (horizontal ? 0 : 1);
    const flat = horizontal && (j === 0 || j === BANDS);
    out.length = 0;
    out.push(a);
    for (let k = 1; k < EDGE_STEPS; k++) {
        const f = k / EDGE_STEPS;
        const p = new Vector2().lerpVectors(a, b, f);
        if (!flat) {
            const n = hash(key, 10 + k) - 0.5;
            if (horizontal) p.y += n * 0.45 * ((HEIGHT - FLOOR) / BANDS);
            else p.x += n * 0.5 * Math.abs(sectorAngle(ii + 1) - sectorAngle(ii));
        }
        out.push(p);
    }
}

function wallPoint(p: Vector2, inner: boolean, out: Vector3): Vector3 {
    const r = inner ? innerR(p.y) : outerR(p.y);
    return out.set(Math.cos(p.x) * r, p.y, Math.sin(p.x) * r);
}

// One wall piece: outer and inner faces fanned from the centre, joined by side faces along the
// jagged outline. A closed solid, as the crack finder expects.
function wallPiece(i: number, j: number): BufferGeometry {
    const outline: Vector2[] = [];
    const part: Vector2[] = [];
    edge(i, j, true, part);
    outline.push(...part);
    edge(i + 1, j, false, part);
    outline.push(...part);
    edge(i, j + 1, true, part);
    outline.push(corner(i + 1, j + 1, new Vector2()), ...part.slice(1).reverse());
    edge(i, j, false, part);
    outline.push(corner(i, j + 1, new Vector2()), ...part.slice(1).reverse());

    const center = new Vector2();
    for (const c of [corner(i, j, new Vector2()), corner(i + 1, j, new Vector2()), corner(i + 1, j + 1, new Vector2()), corner(i, j + 1, new Vector2())]) {
        center.add(c);
    }
    center.multiplyScalar(0.25);

    const positions: number[] = [];
    const normals: number[] = [];
    const index: number[] = [];
    const v = new Vector3();
    const n = outline.length;

    for (const inner of [false, true]) {
        const first = positions.length / 3;
        for (const p of [center, ...outline]) {
            wallPoint(p, inner, v);
            positions.push(v.x, v.y, v.z);
            const s = inner ? -1 : 1;
            normals.push(Math.cos(p.x) * s, 0, Math.sin(p.x) * s);
        }
        for (let k = 0; k < n; k++) {
            const a = first + 1 + k;
            const b = first + 1 + ((k + 1) % n);
            if (inner) index.push(first, a, b);
            else index.push(first, b, a);
        }
    }

    const mid = wallPoint(center, false, new Vector3()).add(wallPoint(center, true, new Vector3())).multiplyScalar(0.5);
    const oa = new Vector3();
    const ob = new Vector3();
    const ia = new Vector3();
    const ib = new Vector3();
    const normal = new Vector3();
    const edgeMid = new Vector3();
    for (let k = 0; k < n; k++) {
        const pa = outline[k];
        const pb = outline[(k + 1) % n];
        wallPoint(pa, false, oa);
        wallPoint(pb, false, ob);
        wallPoint(pa, true, ia);
        wallPoint(pb, true, ib);
        normal.subVectors(ob, oa).cross(v.subVectors(ia, oa)).normalize();
        edgeMid.copy(oa).add(ob).multiplyScalar(0.5);
        if (normal.dot(edgeMid.sub(mid)) < 0) normal.negate();
        const first = positions.length / 3;
        for (const q of [oa, ob, ib, ia]) {
            positions.push(q.x, q.y, q.z);
            normals.push(normal.x, normal.y, normal.z);
        }
        index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
    geometry.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
    geometry.setIndex(index);
    return geometry;
}

function handleGeometry(): TorusGeometry {
    const y = 0.047;
    const geometry = new TorusGeometry(0.021, 0.0045, 10, 20, Math.PI);
    geometry.rotateZ(-Math.PI / 2);
    geometry.rotateY(Math.PI / 2);
    geometry.translate(0, y, -(outerR(y) - 0.004));
    return geometry;
}

/** A cup ready for `prepareCup`: `Cup_Full` whole, the `Crack_*` pieces hidden until it breaks. */
export function createProceduralCup(): Group {
    const material = new MeshStandardMaterial({ color: 0xf1ede4, roughness: 0.32, metalness: 0, side: DoubleSide });
    const root = new Group();
    root.name = "cupbreak:standIn";

    const body = new Group();
    body.name = CUP_BODY_NODE;
    const profile = [
        new Vector2(0, 0),
        new Vector2(outerR(0) - 0.003, 0),
        new Vector2(outerR(0), 0.003),
        new Vector2(outerR(HEIGHT), HEIGHT),
        new Vector2(innerR(HEIGHT), HEIGHT),
        new Vector2(innerR(FLOOR), FLOOR),
        new Vector2(0, FLOOR),
    ];
    body.add(new Mesh(new LatheGeometry(profile, 64), material), new Mesh(handleGeometry(), material));
    root.add(body);

    // The pieces sit in their own group, like the game's pieces inside the model under its root.
    const pieces = new Group();
    pieces.name = "cupbreak:pieces";
    let count = 0;
    const add = (geometry: BufferGeometry) => {
        const mesh = new Mesh(geometry, material);
        mesh.name = `${CUP_SHARD_PREFIX}${String(++count).padStart(3, "0")}`;
        pieces.add(mesh);
    };
    add(new CylinderGeometry(outerR(FLOOR), outerR(0), FLOOR, 48).translate(0, FLOOR / 2, 0));
    for (let j = 0; j < BANDS; j++) {
        for (let i = 0; i < SECTORS; i++) add(wallPiece(i, j));
    }
    add(handleGeometry());
    root.add(pieces);
    return root;
}

/** Frees what `createProceduralCup` and `prepareCup` made for this cup (not the shared liquid materials). */
export function disposeProceduralCup(root: Group): void {
    const materials = new Set<MeshStandardMaterial>();
    root.traverse((node) => {
        if (!(node instanceof Mesh)) return;
        node.geometry.dispose();
        if (node.name === "CoffeeBody") return;
        const material = node.material as MeshStandardMaterial;
        materials.add(material);
    });
    for (const material of materials) {
        // The crema canvas comes from prepareCup; the environment map is shared.
        if (material.map) material.map.dispose();
        material.dispose();
    }
}
