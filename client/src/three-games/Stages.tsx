import { useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Group, Mesh } from 'three';
import { ARENA_LIMIT, TRACK_LENGTH, type DriftHeat, type OrbHeat } from '../engine/ThreeArcade';

const RED = '#ff654a';
const BLUE = '#59e8f4';

function Block({ at, size, color, glow = false }: {
  at: [number, number, number]; size: [number, number, number]; color: string; glow?: boolean;
}) {
  return (
    <mesh position={at}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} emissive={glow ? color : '#000'} emissiveIntensity={glow ? .9 : 0} roughness={.72} />
    </mesh>
  );
}

function Kart({ color }: { color: string }) {
  return (
    <>
      <Block at={[0, .44, 0]} size={[1.65, .43, 2.35]} color={color} />
      <Block at={[0, .72, -.21]} size={[.91, .34, .99]} color="#201528" />
      <Block at={[0, .75, .84]} size={[1.8, .1, .28]} color={color} />
      <Block at={[-.53, .45, 1.22]} size={[.27, .12, .08]} color="#ff5b47" glow />
      <Block at={[.53, .45, 1.22]} size={[.27, .12, .08]} color="#ff5b47" glow />
      {[-.87, .87].flatMap((x) => [-.72, .73].map((z) => (
        <mesh key={`${x},${z}`} position={[x, .26, z]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[.3, .3, .27, 10]} />
          <meshStandardMaterial color="#15121d" />
        </mesh>
      )))}
    </>
  );
}

function DriftCamera({ heat }: { heat: DriftHeat }) {
  useFrame(({ camera }) => {
    camera.position.set(heat.x * .7, 5.6, -heat.distance + 11);
    camera.lookAt(heat.x * .45, .6, -heat.distance - 14);
  });
  return null;
}

export function DriftStage({ heat }: { heat: DriftHeat }) {
  const player = useRef<Group>(null);
  const rival = useRef<Group>(null);
  const lastX = useRef(0);
  useFrame(({ clock }) => {
    if (player.current) {
      player.current.position.set(heat.x, .04 + Math.sin(clock.elapsedTime * 17) * .015, -heat.distance);
      player.current.rotation.y += (-(heat.x - lastX.current) * 3 - player.current.rotation.y) * .25;
      lastX.current = heat.x;
    }
    rival.current?.position.set(heat.rivalX, .04, -heat.rivalDistance - 1.5);
  });
  const road: ReactNode[] = [];
  for (let i = -1; i < 22; i++) {
    const z = -i * 12;
    road.push(
      <group key={z}>
        <Block at={[-1.99, .013, z]} size={[.09, .025, 6.4]} color="#a995a0" />
        <Block at={[1.99, .013, z]} size={[.09, .025, 6.4]} color="#a995a0" />
        {[-1, 1].map((side) => (
          <group key={side}>
            <Block at={[side * 6.15, .12, z]} size={[.24, .26, 11.9]} color={i % 2 ? '#f17873' : '#34334e'} glow={i % 2 === 1} />
            <Block at={[side * 8, .08, z]} size={[3.4, .18, 11.9]} color="#40304f" />
            <mesh position={[side * (13 + i % 3 * 1.7), 0, z - 5]} rotation={[0, i * 1.65, .13 * side]}>
              <coneGeometry args={[5 + i % 3, 6 + (i * 7 % 11), 5]} />
              <meshStandardMaterial color={side === 1 ? '#503052' : '#443959'} flatShading />
            </mesh>
          </group>
        ))}
      </group>,
    );
  }
  return (
    <>
      <color attach="background" args={['#4d355e']} />
      <fog attach="fog" args={['#5c3c65', 24, 104]} />
      <ambientLight intensity={1.6} />
      <directionalLight position={[-8, 9, 5]} intensity={2.25} color="#ffd2a5" />
      <DriftCamera heat={heat} />
      <mesh position={[18, 22, -275]}>
        <sphereGeometry args={[11, 24, 20]} />
        <meshBasicMaterial color="#ffad83" fog={false} />
      </mesh>
      <Block at={[0, -.37, -111]} size={[12.05, .72, 278]} color="#272638" />
      <Block at={[0, -.87, -95]} size={[190, 1, 290]} color="#3c2b49" />
      {road}
      {heat.markers.map((marker) => (
        <group key={marker.distance}>
          <Block at={[marker.barrier, .43, -marker.distance]} size={[2.15, .86, .43]} color="#e65556" />
          <Block at={[marker.barrier, .48, -marker.distance + .24]} size={[1.6, .16, .055]} color="#fff1ca" glow />
          <Block at={[marker.boost, .03, -marker.distance]} size={[2.25, .07, 2.45]} color="#aaff66" glow />
          <Block at={[marker.boost, .08, -marker.distance]} size={[.2, .025, 1.55]} color="#eeffd9" glow />
        </group>
      ))}
      <Block at={[-5.9, 2.3, -TRACK_LENGTH]} size={[.32, 4.6, .53]} color="#ff635c" glow />
      <Block at={[5.9, 2.3, -TRACK_LENGTH]} size={[.32, 4.6, .53]} color="#ff635c" glow />
      <Block at={[0, 4.65, -TRACK_LENGTH]} size={[12, .55, .54]} color="#ffa67d" glow />
      {Array.from({ length: 12 }, (_, i) => <Block key={i} at={[i - 5.5, .02, -TRACK_LENGTH]} size={[1, .05, .8]} color={i % 2 ? '#151320' : '#fff1db'} />)}
      <group ref={player}><Kart color={RED} /></group>
      <group ref={rival}><Kart color={BLUE} /></group>
    </>
  );
}

function HoverBot({ color }: { color: string }) {
  return (
    <>
      <mesh position={[0, .32, 0]}>
        <cylinderGeometry args={[.56, .75, .42, 8]} />
        <meshStandardMaterial color={color} metalness={.32} roughness={.26} />
      </mesh>
      <mesh position={[0, .58, -.06]}>
        <sphereGeometry args={[.39, 16, 12]} />
        <meshStandardMaterial color="#17182d" metalness={.55} roughness={.24} />
      </mesh>
      <Block at={[0, .61, -.4]} size={[.43, .095, .15]} color={color} glow />
      <mesh position={[0, .1, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[.63, .72, 28]} />
        <meshBasicMaterial color={color} />
      </mesh>
    </>
  );
}

function Crystal({ orb, phase }: { orb: OrbHeat['orbs'][number]; phase: number }) {
  const mesh = useRef<Mesh>(null);
  useFrame(({ clock }) => {
    if (!mesh.current) return;
    mesh.current.visible = !orb.collected;
    const t = clock.elapsedTime + phase;
    mesh.current.position.y = .65 + Math.sin(t * 3) * .14;
    mesh.current.rotation.set(.3 + t * .17, t * 1.5, .18);
  });
  return (
    <group position={[orb.x, 0, orb.z]}>
      <mesh ref={mesh} visible={!orb.collected}>
        <octahedronGeometry args={[.43]} />
        <meshStandardMaterial color="#e1a1fc" emissive="#b649ff" emissiveIntensity={1.27} metalness={.3} roughness={.24} />
      </mesh>
    </group>
  );
}

export function OrbStage({ heat }: { heat: OrbHeat }) {
  const player = useRef<Group>(null);
  const rival = useRef<Group>(null);
  useFrame(({ camera, clock, size }) => {
    const fit = Math.max(1, size.height * 1.1 / Math.max(1, size.width));
    camera.position.set(0, 18.5 * fit, 14 * fit);
    camera.lookAt(0, 0, 0);
    const bob = .17 + Math.sin(clock.elapsedTime * 10) * .07;
    player.current?.position.set(heat.player.x, bob, heat.player.z);
    rival.current?.position.set(heat.rival.x, .34 - bob, heat.rival.z);
    if (player.current) player.current.rotation.y = heat.heading;
    if (rival.current) rival.current.rotation.y = heat.rivalHeading;
  });
  return (
    <>
      <color attach="background" args={['#1a102b']} />
      <fog attach="fog" args={['#1a102b', 27, 48]} />
      <ambientLight intensity={1.35} />
      <directionalLight position={[-6, 10, 5]} color="#e4caff" intensity={2.2} />
      <Block at={[0, -.95, 0]} size={[17.8, 1.3, 17.8]} color="#231a3c" />
      <Block at={[0, -.42, 0]} size={[ARENA_LIMIT * 2 + .65, .75, ARENA_LIMIT * 2 + .65]} color="#35375b" />
      <gridHelper args={[18, 12, '#9a69b0', '#535274']} position={[0, .006, 0]} />
      {[-1, 1].map((side) => (
        <group key={side}>
          <Block at={[side * 9.15, .11, 0]} size={[.22, .23, 18.6]} color="#9c64ed" glow />
          <Block at={[0, .11, side * 9.15]} size={[18.6, .23, .22]} color="#9c64ed" glow />
        </group>
      ))}
      {[-1, 1].flatMap((side) => [-1, 1].map((end) => (
        <group key={`${side},${end}`}>
          <Block at={[side * 9.65, .27, end * 9.65]} size={[.8, .8, .8]} color="#624a9a" />
          <Block at={[side * 9.65, .7, end * 9.65]} size={[.53, .08, .53]} color="#cf8aff" glow />
        </group>
      )))}
      {heat.orbs.map((orb, index) => <Crystal key={index} orb={orb} phase={index} />)}
      <group ref={player}><HoverBot color={RED} /></group>
      <group ref={rival}><HoverBot color={BLUE} /></group>
    </>
  );
}
