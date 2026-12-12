import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { RoundedBox, Stars } from '@react-three/drei';
import { MathUtils, type Group, type Texture } from 'three';
import { useCampaign } from '../account/campaigns';
import { useSponsorBoard, useSponsorMark, useSponsorSign } from '../scene/useSponsorBoard';
import type { RunHeat, StackHeat } from '../engine/Skyline';
import { Block, ContactShadow, Decal, Skyline } from './Stages';

function City({ tower = false }: { tower?: boolean }) {
  const setting = useCampaign()?.setting ?? 'sunset';
  const sky = { sunset: '#ffac94', lagoon: '#79d6ee', midnight: '#30285d' }[setting];
  return <>
    <color attach="background" args={[sky]} />
    <fog attach="fog" args={[sky, 14, 80]} />
    <hemisphereLight args={['#fffaf3', '#b79afa', 1.55]} />
    <directionalLight position={[-6, 10, 5]} intensity={2.3} />
    <directionalLight position={[3, 2, -6]} color={sky} intensity={3} />
    {setting === 'midnight' && <Stars radius={65} depth={20} count={1200} factor={3} />}
    {tower ? <>
      <group position={[6, -34, -43]} scale={[1, 1.5, 1]} rotation={[0, Math.PI / 2, 0]}><Skyline /></group>
      <group position={[-11, -35, -3]} scale={[1, 1.4, 1]}><Skyline /></group>
    </> : <group position={[0, -11, 0]} scale={[1, 1.5, 1]}><Skyline /></group>}
    <Block at={[0, tower ? -32 : -11, -100]} size={[400, 1, 400]} color="#30285d" />
  </>;
}

function Sign({ map, width }: { map: Texture; width: number }) {
  return <mesh>
    <planeGeometry args={[width, width / 4]} />
    <meshBasicMaterial map={map} toneMapped={false} />
  </mesh>;
}

function Floor({ width, color, map, mark }: { width: number; color: string; map: Texture | null; mark: Texture | null }) {
  return <>
    <Block at={[0, 0, 0]} size={[width, .72, 3.4]} color="#242543" />
    <Block at={[0, .32, 0]} size={[width + .05, .12, 3.45]} color={color} />
    <Block at={[0, -.32, 0]} size={[width, .06, 3.42]} color={color} glow />
    {[-1, 1].map(side => <group key={side}>
      <Block at={[side * width / 2, 0, 0]} size={[.02, .28, 3]} color="#9df4fb" glow />
      {[-1, 0, 1].map(i => <Block key={i} at={[side * width / 2, 0, i * .8]} size={[.04, .4, .08]} color="#242543" />)}
    </group>)}
    {map ? <group position={[0, -.01, 1.71]}><Sign map={map} width={Math.min(2, width - .12)} /></group>
      : mark && width > .9 ? [-1, 1].map(i => <Decal key={i} map={mark} at={[i * (width / 2 - .3), 0, 1.71]} size={[.4, .4]} />)
      : [-1, 0, 1].map(i => <Block key={i} at={[i * width * .3, 0, 1.71]} size={[width * .24, .3, .025]} color="#ffe2ad" glow />)}
  </>;
}

export function StackStage({ heat }: { heat: StackHeat }) {
  const map = useSponsorBoard();
  const sign = useSponsorSign();
  const mark = useSponsorMark();
  const accent = useCampaign()?.color ?? '#ff684d';
  const moving = useRef<Group>(null);
  const tower = useRef<Group>(null);
  useFrame(({ camera, size }, dt) => {
    const fit = Math.max(1, size.height / size.width * .82);
    camera.position.set(5 * fit, 6 * fit, 12 * fit);
    camera.lookAt(0, 0, 0);
    const group = tower.current!;
    group.position.y = MathUtils.damp(group.position.y, -(heat.floors.length - 1) * .75 - .6, 10, dt);
    group.position.x = MathUtils.damp(group.position.x, -heat.top.x, 10, dt);
    moving.current!.position.set(heat.x, heat.floors.length * .75 + .6, 0);
    moving.current!.scale.y = Math.min(1, .1 + heat.age * 6);
  });
  return <>
    <City tower />
    <mesh position={[-23, -5, -28]}><sphereGeometry args={[5, 48, 32]} /><meshBasicMaterial color="#fff3ca" /></mesh>
    <group ref={tower}>
      <Block at={[0, -17.35, 0]} size={[4, 34, 3.4]} color="#272842" />
      {Array.from({ length: 9 }, (_, i) => <Block key={i} at={[0, -.7 - i * .55, 0]} size={[4.02, .17, 3.42]} color="#6e82bb" />)}
      {heat.floors.map((floor, i) => <group key={i} position={[floor.x, i * .75, 0]}>
        <Floor width={floor.width} color={i % 2 ? accent : '#f6ede4'} map={i % 2 === 0 ? sign : null} mark={mark} />
      </group>)}
      <group ref={moving}><Floor width={heat.top.width} color={accent} map={sign} mark={mark} /></group>
    </group>
    {/* City billboards, off to the sides of the tower. */}
    {map && <>
      <group position={[-8.5, 1.5, -7]} rotation={[0, .45, 0]}><Sign map={map} width={6} /></group>
      <group position={[9, -2.5, -9]} rotation={[0, -.2, 0]}><Sign map={map} width={7} /></group>
    </>}
  </>;
}

export function RunStage({ heat }: { heat: RunHeat }) {
  const map = useSponsorBoard();
  const sign = useSponsorSign();
  const mark = useSponsorMark();
  const accent = useCampaign()?.color ?? '#59e8f4';
  const body = useRef<Group>(null);
  const legs = useRef<Group>(null);
  const arms = useRef<Group>(null);
  const shadow = useRef<Group>(null);
  useFrame(({ camera, size }) => {
    const fit = Math.max(1, Math.min(1.65, size.height / size.width));
    camera.position.set(heat.x * .32, 4 * fit, 6 * fit - heat.distance);
    camera.lookAt(heat.x * .2, .65, -heat.distance - 8);
    const stride = Math.sin(heat.seconds * 17);
    body.current!.position.set(heat.x, heat.jump + Math.abs(stride) * .09, -heat.distance);
    body.current!.rotation.z = (heat.x - heat.lane * 3) * .08;
    legs.current!.children.forEach((leg, i) => { leg.rotation.x = (i ? 1 : -1) * stride * .72; });
    arms.current!.children.forEach((arm, i) => { arm.rotation.x = (i ? -1 : 1) * stride * .6; });
    shadow.current!.position.set(heat.x, .012, -heat.distance);
    shadow.current!.scale.setScalar(1 - heat.jump * .13);
  });
  return <>
    <City />
    <Block at={[0, -1, -120]} size={[10, 2, 275]} color="#292842" />
    {[-1, 1].map(side => <group key={side}>
      <Block at={[side * 1.5, .01, -120]} size={[.045, .02, 275]} color="#b8aaff" glow />
      <Block at={[side * 4.95, .1, -120]} size={[.12, .2, 275]} color={accent} glow />
      {Array.from({ length: 12 }, (_, i) => <group key={i} position={[side * 7, 1.5, -i * 22]} rotation={[0, -side * .6, 0]}>
        <Block at={[0, -6, 0]} size={[4, 14, 1]} color="#453264" />
        <Block at={[0, 1, 0]} size={[4.2, .1, 1.1]} color={accent} glow />
        {map && <group position={[0, .35, .52]}><Sign map={map} width={4} /></group>}
      </group>)}
      {/* Track paint between the outer lane and the kerb. */}
      {sign && Array.from({ length: 12 }, (_, i) => <Decal key={`paint${i}`} map={sign} at={[side * 4.25, .012, -11 - i * 22]}
        size={[3.2, .8]} rotation={[-Math.PI / 2, 0, side * Math.PI / 2]} opacity={.7} />)}
    </group>)}
    {heat.gates.slice(heat.passed).map(gate => <group key={gate.distance} position={[0, 0, -gate.distance]}>
      {gate.hurdle && <>
        <Block at={[0, .4, 0]} size={[9.8, .8, .35]} color="#ea424a" />
        <Block at={[0, .69, .19]} size={[9.8, .12, .05]} color="#fff1ca" glow />
        {sign && [-1, 1].map(side => <Decal key={side} map={sign} at={[side * 3, .36, .18]} size={[2, .5]} />)}
        {mark && <Decal map={mark} at={[0, .36, .18]} size={[.5, .5]} />}
      </>}
      <group position={[gate.x, gate.hurdle ? 2.3 : 1, 0]}>
        <mesh><torusGeometry args={[.55, .075, 8, 32]} /><meshStandardMaterial color="#ffe193" emissive="#ffb52b" /></mesh>
        <mesh><octahedronGeometry args={[.41]} /><meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={.45} /></mesh>
      </group>
    </group>)}
    <group ref={shadow}><ContactShadow width={.72} length={.55} /></group>
    <group ref={body}>
      <RoundedBox args={[.78, .85, .55]} radius={.17} position={[0, 1.04, 0]}>
        <meshStandardMaterial color={accent} />
      </RoundedBox>
      <mesh position={[0, 1.72, 0]}><sphereGeometry args={[.49, 32, 20]} /><meshStandardMaterial color="#f5f0ff" /></mesh>
      <Block at={[0, 1.7, .44]} size={[.54, .1, .08]} color={accent} glow />
      <Block at={[0, 1.08, .3]} size={[.6, .5, .18]} color="#25233a" />
      {sign && <group position={[0, 1.08, .4]}><Sign map={sign} width={.57} /></group>}
      <group ref={legs}>
        {[-1, 1].map(side => <group key={side} position={[side * .21, .74, 0]}>
          <Block at={[0, -.31, 0]} size={[.26, .55, .3]} color="#17192f" />
          <Block at={[0, -.58, -.06]} size={[.32, .2, .5]} color={accent} />
        </group>)}
      </group>
      <group ref={arms}>
        {[-1, 1].map(side => <group key={side} position={[side * .49, 1.36, 0]}>
          <Block at={[0, -.17, 0]} size={[.22, .33, .24]} color="#f5f0ff" />
          <Block at={[0, -.33, -.12]} size={[.2, .18, .43]} color={accent} />
        </group>)}
      </group>
    </group>
  </>;
}
