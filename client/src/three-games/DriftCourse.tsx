import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, Matrix4, RepeatWrapping, SRGBColorSpace, type InstancedMesh, type Texture } from 'three';
import { SECTOR_LENGTH, TRACK_LENGTH, type RoadMarker } from '../engine/ThreeArcade';

export function roadX(d: number) {
  return 12 * Math.sin(d / 62) + 5 * Math.sin(d / 29);
}

export function roadYaw(d: number) {
  return -Math.atan(12 / 62 * Math.cos(d / 62) + 5 / 29 * Math.cos(d / 29));
}

type Batch = { transforms: Matrix4[]; colors: Color[] };

function Structures({ batch, unlit = false }: { batch: Batch; unlit?: boolean }) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current!;
    batch.transforms.forEach((matrix, i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, batch.colors[i]);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [batch]);
  return <instancedMesh ref={ref} args={[undefined, undefined, batch.transforms.length]}>
    <boxGeometry />
    {unlit ? <meshBasicMaterial /> : <meshStandardMaterial roughness={.58} metalness={.2} />}
  </instancedMesh>;
}

function randomSequence() {
  let seed = 173;
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function makeAsphalt() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(canvas.width, canvas.height);
  const random = randomSequence();
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const u = x / 512;
      const lane = ((u - .5) * 16 + 6) / 4;
      const wear = Math.abs(Math.cos(lane * Math.PI * 2));
      const value = 36 + 9 * random() + 8 * wear;
      const n = (y * canvas.width + x) * 4;
      image.data[n] = value;
      image.data[n + 1] = value + 1;
      image.data[n + 2] = value + 9;
      image.data[n + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  for (const x of [62, 448]) {
    ctx.fillStyle = '#ddd5cb';
    ctx.fillRect(x, 0, 2, 384);
  }
  for (const x of [192, 320]) {
    ctx.fillStyle = '#b9b5ab';
    ctx.fillRect(x - 1, 95, 2, 105);
  }
  for (const x of [47, 452]) {
    ctx.fillStyle = '#ee765b';
    ctx.fillRect(x, 0, 12, 384);
    ctx.fillStyle = '#e6ded0';
    ctx.fillRect(x, 0, 12, 96);
    ctx.fillRect(x, 192, 12, 96);
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function makeRoad() {
  const vertices: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (let d = -24; d < TRACK_LENGTH + 140; d += 4) {
    const i = vertices.length / 3;
    vertices.push(roadX(d) - 8, 0, -d, roadX(d) + 8, 0, -d);
    uvs.push(0, d / 12, 1, d / 12);
    if (i) indices.push(i - 2, i - 1, i, i - 1, i + 1, i);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

const SPONSOR_ARCHES = [60, 155, 400, 465, 700, 850];
const SIDE_BOARDS = [40, 75, 120, 235, 290, 389, 440, 520, 584, 660, 727, 800, 877, 905];

function makeScenery(markers: RoadMarker[], accent: string) {
  const solid: Batch = { transforms: [], colors: [] };
  const lamps: Batch = { transforms: [], colors: [] };
  const random = randomSequence();
  function box(x: number, y: number, d: number, w: number, h: number, l: number, color: string, lit = false, yaw = 0) {
    const matrix = new Matrix4().makeRotationY(yaw);
    matrix.elements[0] *= w;
    matrix.elements[2] *= w;
    matrix.elements[5] *= h;
    matrix.elements[8] *= l;
    matrix.elements[10] *= l;
    matrix.setPosition(roadX(d) + x, y, -d);
    const batch = lit ? lamps : solid;
    batch.transforms.push(matrix);
    batch.colors.push(new Color(color));
  }
  for (let d = -18; d < TRACK_LENGTH + 124; d += 6) {
    for (const side of [-1, 1]) {
      const yaw = roadYaw(d);
      const span = 6 / Math.cos(yaw) + .1;
      box(side * 7.15, .62, d, .16, .27, span, '#a4acbd', false, yaw);
      box(side * 7.15, .28, d, .15, .58, .17, '#454a5a');
      if (d % 12) box(side * 7.04, .64, d, .04, .075, .4, '#ffe8a5', true);
      if (d % 36 === 0) {
        box(side * 8.3, 3.36, d, .13, 6.72, .13, '#555362');
        box(side * 7.62, 6.66, d, 1.5, .13, .24, '#555362');
        box(side * 7.19, 6.57, d, .78, .06, .22, '#fff1ba', true);
      }
      if (d < SECTOR_LENGTH + 70 && d % 12 === 0) {
        const h = 8 + random() * 30, w = 4 + random() * 6;
        const x = side * (21 + random() * 18);
        box(x, h / 2 - 2, d, w, h, 6, '#3a3548');
        box(x, h - 2, d, w + .2, .35, 6.15, '#666075');
        for (let floor = 1; floor < h - 3; floor += 2) {
          box(x, floor, d, w + .05, .44, 6.05, random() > .75 ? '#efcaa2' : '#6a6477', true);
        }
      }
      if (d >= SECTOR_LENGTH && d < SECTOR_LENGTH * 2 && d % 18 === 0) {
        box(side * 7.8, 4.9, d, .6, 10, .74, '#95594c');
        box(side * 7.8, .8, d, 1.1, 1.6, 1.2, '#6b5659');
        if (side === 1) box(0, 9.8, d, 16.2, .42, .74, '#895953');
      }
    }
  }
  for (const m of markers) {
    box(m.barrier, .42, m.distance, 2.2, .84, .64, '#ec6255');
    for (const side of [-1, 1]) {
      box(m.barrier + side * .55, .52, m.distance - .33, .5, .16, .04, '#fff2c9', true);
      box(m.barrier + side * .78, .06, m.distance, .42, .12, .88, '#333443');
    }
    box(m.boost, .032, m.distance, 2.3, .05, 2.9, '#78de86', true);
    for (const dz of [-.67, .12, .9]) {
      for (const side of [-1, 1]) {
        box(m.boost + side * .41, .073, m.distance + dz, .98, .02, .16, '#244a4a', false, side * .52);
      }
    }
  }
  // Sponsor arches over the road: two posts and a beam; the board faces the driver.
  for (const d of SPONSOR_ARCHES) {
    for (const side of [-1, 1]) box(side * 7.4, 3, d, .5, 6, .5, '#2f2d3d');
    box(0, 6.1, d, 15.3, 1.3, .5, '#2f2d3d');
    box(0, 6.82, d, 15.3, .1, .54, accent, true);
  }
  for (let i = 1; i <= 3; i++) {
    const distance = i * SECTOR_LENGTH;
    for (const side of [-1, 1]) box(side * 6.93, 2.8, distance, .46, 5.6, .7, '#363746');
    box(0, 5.5, distance, 14.3, .8, .7, '#343748');
    box(0, 5.93, distance, 14.3, .08, .72, accent, true);
    for (let j = 0; j < 24; j++) {
      for (let k = 0; k < 2; k++) {
        box((j - 11.5) * .5, .03, distance + k * .5, .5, .03, .51, (j + k) % 2 ? '#ebe7d7' : '#313440');
      }
    }
  }
  return { solid, lamps };
}

function Hills() {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current!, matrix = new Matrix4(), random = randomSequence();
    for (let i = 0; i < mesh.count; i++) {
      const side = i % 2 ? -1 : 1;
      const d = 470 + i * 6, height = 8 + random() * 27, width = 12 + random() * 16;
      matrix.makeScale(width, height, width * 1.6);
      matrix.setPosition(roadX(d) + side * (width + 13 + random() * 12), height / 2 - 5, -d);
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, new Color(i % 3 ? '#60495e' : '#836268'));
    }
    mesh.computeBoundingSphere();
  }, []);
  return <instancedMesh ref={ref} args={[undefined, undefined, 104]}>
    <coneGeometry args={[1, 1, 7]} /><meshStandardMaterial flatShading roughness={1} />
  </instancedMesh>;
}

export function DriftCourse({ markers, accent, board, mark }: {
  markers: RoadMarker[]; accent: string; board: Texture | null; mark: Texture | null;
}) {
  const road = useMemo(makeRoad, []);
  const asphalt = useMemo(makeAsphalt, []);
  const scenery = useMemo(() => makeScenery(markers, accent), [markers, accent]);
  useEffect(() => () => { road.dispose(); asphalt.dispose(); }, [road, asphalt]);
  return <>
    <mesh geometry={road}><meshStandardMaterial map={asphalt} roughness={.73} metalness={.12} /></mesh>
    <mesh position={[0, -2.5, -TRACK_LENGTH / 2]}><boxGeometry args={[500, 1, TRACK_LENGTH + 320]} /><meshStandardMaterial color="#474059" /></mesh>
    <Structures batch={scenery.solid} />
    <Structures batch={scenery.lamps} unlit />
    <Hills />
    {board && SIDE_BOARDS.map((d, i) => <mesh key={d}
      position={[roadX(d) + (i % 2 ? -9.2 : 9.2), 2.4, -d]} rotation={[0, i % 2 ? .8 : -.8, 0]}>
      <planeGeometry args={[6, 1.5]} /><meshBasicMaterial map={board} toneMapped={false} />
    </mesh>)}
    {board && [...SPONSOR_ARCHES, SECTOR_LENGTH, SECTOR_LENGTH * 2].map(d => <mesh key={`arch${d}`}
      position={[roadX(d), SPONSOR_ARCHES.includes(d) ? 6.1 : 5.5, -d + .27]}>
      <planeGeometry args={[SPONSOR_ARCHES.includes(d) ? 5 : 3.2, SPONSOR_ARCHES.includes(d) ? 1.25 : .8]} />
      <meshBasicMaterial map={board} toneMapped={false} />
    </mesh>)}
    {mark && SPONSOR_ARCHES.flatMap(d => [-1, 1].map(side => <mesh key={`mark${d}${side}`}
      position={[roadX(d) + side * 5.6, 6.1, -d + .27]}>
      <planeGeometry args={[1.1, 1.1]} /><meshBasicMaterial map={mark} toneMapped={false} />
    </mesh>))}
  </>;
}
