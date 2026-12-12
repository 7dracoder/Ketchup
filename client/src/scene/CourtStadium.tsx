import { useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { useSponsorBoard, useSponsorMark } from './useSponsorBoard';
import { COURT } from '@shared/contracts';

const DRACO_DECODER_PATH = '/models/draco/';
useGLTF.setDecoderPath(DRACO_DECODER_PATH);

/** The name on the stadium's walls, net and umpire chair. */
const BRAND = (((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_ARENA_BRAND) || 'BILT').toUpperCase();

/** The stadium asset’s sign surfaces. */
const SPONSOR_SIGN = /SponsorSign/;

/** Draws `text` as a transparent texture, letter-spaced and centred, sized for a plane of w x h metres. */
function lettering(text: string, w: number, h: number): THREE.CanvasTexture {
  const height = 256;
  const width = Math.max(64, Math.min(4096, Math.round((height * w) / h)));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  let size = height * 0.86;
  const spacing = () => size * 0.14;
  const font = () => `800 ${size}px Inter, "Helvetica Neue", Arial, sans-serif`;
  ctx.font = font();
  const measure = () => [...text].reduce((sum, ch) => sum + ctx.measureText(ch).width, 0) + spacing() * (text.length - 1);
  while (measure() > width * 0.92 && size > 8) {
    size *= 0.94;
    ctx.font = font();
  }
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  let x = (width - measure()) / 2;
  for (const ch of text) {
    ctx.fillText(ch, x, height / 2 + size * 0.04);
    x += ctx.measureText(ch).width + spacing();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/**
 * Replaces one piece of the old lettering with the new name, in the same place and facing.
 * The lettering was exported from Blender text: it reads along local +X, its up is local -Z and
 * it faces local +Y.
 */
function rebrand(mesh: THREE.Mesh, board: THREE.CanvasTexture | null): void {
  mesh.visible = false;
  const geometry = mesh.geometry;
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box) return;
  const w = box.max.x - box.min.x;
  const h = box.max.z - box.min.z;
  if (w <= 0 || h <= 0) return;
  const old = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
  const texture = board ?? lettering(BRAND, w, h);
  const material = board ? new THREE.MeshBasicMaterial({ map: board, toneMapped: false }) : new THREE.MeshStandardMaterial({
    map: texture,
    color: old?.color ? old.color.clone() : new THREE.Color('#ffffff'),
    emissive: old?.emissive ? old.emissive.clone() : new THREE.Color('#000000'),
    emissiveMap: texture,
    emissiveIntensity: old?.emissiveIntensity ?? 1,
    roughness: old?.roughness ?? 0.5,
    metalness: old?.metalness ?? 0,
    transparent: true,
    alphaTest: 0.35,
    side: THREE.FrontSide,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  plane.name = `${mesh.name}_Lettering`;
  plane.position.set((box.min.x + box.max.x) / 2, box.max.y + 0.0015, (box.min.z + box.max.z) / 2);
  plane.rotation.x = -Math.PI / 2; // plane X -> local X (reading), plane Y -> local -Z (up), plane normal -> local +Y (front)
  plane.castShadow = false;
  plane.receiveShadow = true;
  mesh.parent?.add(plane);
  mesh.updateMatrix();
  plane.position.applyMatrix4(mesh.matrix);
  plane.quaternion.premultiply(mesh.quaternion);
  plane.scale.multiply(mesh.scale);
}

/**
 * Loads the Blender-generated pro tennis stadium & court (`court_stadium.glb`).
 * Configured with broadcast shadows and clean PBR roughness, and the model's old lettering
 * replaced with BRAND (default "BILT", or VITE_ARENA_BRAND).
 */
export function CourtStadium() {
  const { scene } = useGLTF('/models/court_stadium.glb', DRACO_DECODER_PATH);
  const board = useSponsorBoard();
  const mark = useSponsorMark();

  const cloned = useMemo(() => {
    const copy = scene.clone(true);
    const oldLettering: THREE.Mesh[] = [];
    copy.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const n = mesh.name.toLowerCase();
        if (SPONSOR_SIGN.test(mesh.name)) {
          oldLettering.push(mesh);
          return;
        }
        if (n.includes('apron') || n.includes('innercourt') || n.includes('line_') || n.includes('mark_')) {
          mesh.receiveShadow = true;
          mesh.castShadow = false;
        } else {
          mesh.castShadow = !n.includes('netbody');
          mesh.receiveShadow = true;
        }
      }
    });
    oldLettering.forEach(mesh => rebrand(mesh, board)); // after the walk, so new planes aren't walked
    return copy;
  }, [scene, board]);

  return (
    <group name="CourtStadium">
      <primitive object={cloned} />
      {/* Sponsor logos painted on the apron beside the doubles lines, clear of the court. */}
      {mark && [-1, 1].flatMap(side => [-8, -3, 3, 8].map(z => <mesh key={`${side},${z}`}
        position={[side * (COURT.DOUBLES_HALF_W + 1.3), .006, z]} rotation={[-Math.PI / 2, 0, side * Math.PI / 2]}>
        <planeGeometry args={[1.4, 1.4]} />
        <meshBasicMaterial map={mark} toneMapped={false} transparent opacity={.6} depthWrite={false} />
      </mesh>))}
    </group>
  );
}

useGLTF.preload('/models/court_stadium.glb', DRACO_DECODER_PATH);
