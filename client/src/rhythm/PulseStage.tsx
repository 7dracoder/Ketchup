import { pulsePalette, type PulseArena, type PulseObject } from '../engine/PulseDesign';
import { RoundedBox } from '@react-three/drei';
import { useSponsorBoard } from '../scene/useSponsorBoard';

const spacing = 2.05;
export const strikeZ = 3;
export const laneX = (lane: number) => (lane - 1) * spacing;
export const bladeLane = (x: number) => Math.max(0, Math.min(2, Math.round(x / spacing) + 1));

export function PulseStage({ tiles, blade, lit, arena, object = 'tile' }: {
  tiles: { id: number; lane: number; z: number }[]; blade: number; lit: boolean; arena?: PulseArena; object?: PulseObject;
}) {
  const logo = useSponsorBoard();
  const palette = pulsePalette(arena);
  return <>
    <color attach="background" args={[palette.sky]} />
    <fog attach="fog" args={[palette.sky, 16, 45]} />
    <ambientLight intensity={1.2} />
    <directionalLight position={[2, 8, 4]} intensity={2} color="#d6d4ff" />
    <mesh position={[0, -.12, -13]}>
      <boxGeometry args={[6.45, .2, 39]} /><meshStandardMaterial color={palette.road} roughness={.67} />
    </mesh>
    {[-3.25, -1.03, 1.03, 3.25].map(x => <mesh key={x} position={[x, 0, -13]}>
      <boxGeometry args={[.04, .09, 39]} /><meshBasicMaterial color="#9284aa" />
    </mesh>)}
    {Array.from({ length: 12 }, (_, index) => <group key={index} position={[0, 0, 2 - 3 * index]}>
      {[-1, 1].map(side => <mesh key={side} position={[side * 4.35, 1.3, 0]}>
        <boxGeometry args={[.12, 2.6, .12]} /><meshBasicMaterial color={palette.lights[side < 0 ? 0 : 1]} />
      </mesh>)}
    </group>)}
    {logo && [-1, 1].map(side => <mesh key={side} position={[side * 4.1, 1.2, -8]} rotation={[0, -side * .38, 0]}>
      <planeGeometry args={[2.7, .675]} /><meshBasicMaterial map={logo} />
    </mesh>)}
    {[0, 1, 2].map(lane => <mesh key={lane} position={[laneX(lane), .05, strikeZ]}>
      <boxGeometry args={[1.8, .07, .15]} /><meshBasicMaterial color={bladeLane(blade) === lane ? '#fff6d5' : '#786d8d'} />
    </mesh>)}
    {tiles.map(({ id, lane, z }) => {
      const finish = <meshStandardMaterial color={palette.lights[lane]} roughness={.27} metalness={.22} />;
      const position: [number, number, number] = [laneX(lane), .6, z];
      if (object === 'crystal') return <mesh key={id} position={position} scale={[.82, .93, .55]}>
        <octahedronGeometry args={[.82]} />{finish}
      </mesh>;
      if (object === 'ring') return <mesh key={id} position={position}>
        <torusGeometry args={[.53, .14, 10, 28]} />{finish}
      </mesh>;
      return <RoundedBox key={id} args={[1.55, 1.05, .34]} radius={.09} smoothness={3} position={position}>{finish}</RoundedBox>;
    })}
    <group position={[blade, .45, strikeZ + .8]} rotation={[0, 0, lit ? -.85 : -.2]}>
      <mesh position={[0, .08, 0]}><cylinderGeometry args={[.105, .105, .4, 12]} /><meshStandardMaterial color="#39354a" metalness={.7} /></mesh>
      <mesh position={[0, .78, 0]}><capsuleGeometry args={[.057, 1, 4, 8]} /><meshBasicMaterial color={lit ? '#fff6d5' : '#71d8d6'} /></mesh>
      <pointLight color="#71d8d6" intensity={lit ? 4 : 1.4} distance={2.6} position={[0, 1, 0]} />
    </group>
  </>;
}
