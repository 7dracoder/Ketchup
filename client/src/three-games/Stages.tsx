import { useLayoutEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { RoundedBox, Stars } from '@react-three/drei';
import { BackSide, Color, MathUtils, Matrix4, PerspectiveCamera, type Group, type InstancedMesh, type Mesh, type Texture } from 'three';
import { ARENA_LIMIT, type DriftHeat, type OrbHeat } from '../engine/ThreeArcade';
import { useSponsorBoard, useSponsorMark, useSponsorSign } from '../scene/useSponsorBoard';
import { DriftCourse, roadX, roadYaw } from './DriftCourse';
import { useCampaign } from '../account/campaigns';

const RED = '#ff654a';
const BLUE = '#59e8f4';

export function Block({ at, size, color, glow = false }: {
  at: [number, number, number]; size: [number, number, number]; color: string; glow?: boolean;
}) {
  return (
    <mesh position={at}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} emissive={glow ? color : '#000'} emissiveIntensity={glow ? .9 : 0} roughness={.72} />
    </mesh>
  );
}

export function ContactShadow({ width, length }: { width: number; length: number }) {
  return (
    <mesh position={[0, .01, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[width, length, 1]}>
      <circleGeometry args={[1, 32]} />
      <meshBasicMaterial color="#0c0919" transparent opacity={.52} depthWrite={false} />
    </mesh>
  );
}

/** A flat sponsor decal. Unlit, so it reads the same under every light. */
export function Decal({ map, at, size, rotation = [0, 0, 0], opacity = 1 }: {
  map: Texture; at: [number, number, number]; size: [number, number]; rotation?: [number, number, number]; opacity?: number;
}) {
  return <mesh position={at} rotation={rotation}>
    <planeGeometry args={size} />
    <meshBasicMaterial map={map} toneMapped={false} transparent={opacity < 1} opacity={opacity} depthWrite={opacity === 1} />
  </mesh>;
}

function Kart({ color, board, mark }: { color: string; board?: Texture | null; mark?: Texture | null }) {
  return (
    <>
      {/* Sponsor livery: the board across the rear wing, the mark on both flanks. */}
      {board && <Decal map={board} at={[0, 1.09, 1.04]} size={[1.24, .31]} rotation={[-Math.PI / 2, 0, 0]} />}
      {mark && [-1, 1].map(side => <Decal key={side} map={mark} at={[side * .8, .56, .1]} size={[.42, .42]} rotation={[0, side * Math.PI / 2, 0]} />)}
      <ContactShadow width={1.22} length={1.5} />
      <RoundedBox args={[1.68, .32, 2.6]} radius={.14} position={[0, .32, 0]}>
        <meshStandardMaterial color="#19182a" />
      </RoundedBox>
      <RoundedBox args={[1.58, .48, 2.42]} radius={.2} position={[0, .55, 0]}>
        <meshPhysicalMaterial color={color} clearcoat={1} roughness={.24} />
      </RoundedBox>
      <mesh position={[0, .74, -.05]} scale={[.62, .64, .85]}>
        <sphereGeometry args={[1, 32, 20]} />
        <meshPhysicalMaterial color="#211e39" clearcoat={1} roughness={.18} />
      </mesh>
      <Block at={[0, 1.04, 1.04]} size={[1.97, .09, .32]} color={color} />
      <Block at={[0, .55, 1.205]} size={[1.26, .1, .03]} color="#ff5b47" glow />
      {[-1, 1].map(side => (
        <group key={side}>
          <Block at={[side * .51, .83, 1.04]} size={[.09, .4, .15]} color="#19182a" />
          <Block at={[side * .94, 1.06, 1.04]} size={[.08, .22, .4]} color="#19182a" />
          <Block at={[side * .21, .797, -.97]} size={[.12, .02, .31]} color="#fff1ca" />
          <mesh position={[side * .44, .32, 1.3]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[.09, .12, .18, 16]} />
            <meshStandardMaterial color="#625977" metalness={.4} />
          </mesh>
          <mesh position={[side * .44, .32, 1.4]}>
            <circleGeometry args={[.064, 16]} />
            <meshBasicMaterial color="#96faff" />
          </mesh>
          {[-.77, .77].map(z => (
            <group key={z} position={[side * .84, .35, z]} rotation={[0, 0, Math.PI / 2]}>
              <mesh>
                <cylinderGeometry args={[.36, .36, .36, 24]} />
                <meshStandardMaterial color="#15121d" roughness={.84} />
              </mesh>
              <mesh>
                <cylinderGeometry args={[.235, .235, .385, 16]} />
                <meshStandardMaterial color={color} metalness={.32} />
              </mesh>
              <mesh>
                <cylinderGeometry args={[.17, .17, .4, 6]} />
                <meshStandardMaterial color="#302c43" />
              </mesh>
            </group>
          ))}
        </group>
      ))}
    </>
  );
}

// Two draw calls for the whole skyline, including the illuminated floors.
export function Skyline() {
  const buildings = useRef<InstancedMesh>(null);
  const lights = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const matrix = new Matrix4();
    const tint = new Color();
    let tower = 0, strip = 0;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 60; i++) {
        const height = 5 + (i * 17 + side * 4 + 11) % 19;
        const x = side * (18 + (i * 7 % 13));
        const z = 12 - 5 * i;
        buildings.current!.setMatrixAt(tower++, matrix.makeScale(4, height, 4).setPosition(x, height / 2 - 1, z));
        for (let j = 0; j < 5; j++) {
          lights.current!.setMatrixAt(strip, matrix.makeScale(4.05, .14, 4.05).setPosition(x, height - 1.5 - j * .72, z));
          lights.current!.setColorAt(strip++, tint.set(i % 3 ? '#ffb67d' : BLUE));
        }
      }
    }
  }, []);
  return <>
    <instancedMesh ref={buildings} args={[undefined, undefined, 120]}>
      <boxGeometry /><meshStandardMaterial color="#37284d" />
    </instancedMesh>
    <instancedMesh ref={lights} args={[undefined, undefined, 600]}>
      <boxGeometry /><meshBasicMaterial />
    </instancedMesh>
  </>;
}

function DriftCamera({ heat }: { heat: DriftHeat }) {
  useFrame(({ camera, size }, dt) => {
    const fit = Math.max(1, Math.min(1.45, size.height / size.width));
    camera.position.set(roadX(heat.distance - 7) + heat.x * .62, 3.65 * fit, -heat.distance + 6.5 * fit);
    camera.lookAt(roadX(heat.distance + 14) + heat.x * .34, .66, -heat.distance - 14);
    if (camera instanceof PerspectiveCamera) {
      const target = heat.effect === 'boost' ? 67 : 59;
      if (Math.abs(target - camera.fov) > .02) {
        camera.fov = MathUtils.damp(camera.fov, target, 5, dt);
        camera.updateProjectionMatrix();
      }
    }
  });
  return null;
}

export function DriftStage({ heat }: { heat: DriftHeat }) {
  const board = useSponsorBoard();
  const sign = useSponsorSign();
  const mark = useSponsorMark();
  const brand = useCampaign();
  const accent = brand?.color ?? RED;
  const sky = brand?.setting === 'midnight' ? '#31295e' : brand?.setting === 'lagoon' ? '#69cee0' : '#ec917f';
  const player = useRef<Group>(null);
  const rival = useRef<Group>(null);
  const skyDome = useRef<Mesh>(null);
  useFrame(({ clock }, dt) => {
    if (player.current) {
      player.current.position.set(roadX(heat.distance) + heat.x, .04 + Math.sin(clock.elapsedTime * 17) * .015, -heat.distance);
      const slip = -heat.lateralSpeed * .028;
      player.current.rotation.y = MathUtils.damp(player.current.rotation.y, roadYaw(heat.distance) + slip, 11, dt);
      player.current.rotation.z = slip * .16;
    }
    if (rival.current) {
      rival.current.position.set(roadX(heat.rivalDistance) + heat.rivalX, .04, -heat.rivalDistance);
      rival.current.rotation.y = roadYaw(heat.rivalDistance);
    }
    if (skyDome.current) skyDome.current.position.z = -heat.distance;
  });
  return (
    <>
      <color attach="background" args={[sky]} />
      <fog attach="fog" args={[sky, 38, 150]} />
      <hemisphereLight args={['#fff4dc', '#8e779d', 1.12]} />
      <directionalLight position={[-8, 9, 5]} intensity={2} color="#ffd2a5" />
      <directionalLight position={[4, 3, -7]} intensity={1.3} color="#ffa688" />
      <DriftCamera heat={heat} />
      <mesh ref={skyDome}>
        <sphereGeometry args={[540, 32, 20]} />
        <shaderMaterial side={BackSide} uniforms={{ horizon: { value: new Color(sky).convertLinearToSRGB() } }}
          vertexShader={`varying vec3 ray;
            void main(){ ray = (modelMatrix * vec4(position, 1.)).xyz - cameraPosition;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`}
          fragmentShader={`varying vec3 ray; uniform vec3 horizon;
            void main(){ vec3 dir = normalize(ray);
              float sun = distance(dir, normalize(vec3(.09, .112, -1.)));
              vec3 sky = mix(horizon, vec3(.28,.19,.56), smoothstep(.0,.32,dir.y));
              sky += vec3(.25,.18,.08) * exp(-sun*10.);
              gl_FragColor = vec4(mix(sky, vec3(1.,.96,.78), 1.-smoothstep(.054,.057,sun)),1.); }`} />
      </mesh>
      <DriftCourse markers={heat.markers} accent={accent} board={board} mark={mark} />
      <group ref={player}><Kart color={accent} board={sign} mark={mark} /></group>
      <group ref={rival}><Kart color={BLUE} mark={mark} /></group>
    </>
  );
}

function HoverBot({ color }: { color: string }) {
  return (
    <>
      <mesh position={[0, .38, 0]} scale={[.73, .38, .81]}>
        <sphereGeometry args={[1, 32, 18]} />
        <meshPhysicalMaterial color={color} clearcoat={1} roughness={.2} />
      </mesh>
      <mesh position={[0, .58, -.06]}>
        <sphereGeometry args={[.49, 24, 16]} />
        <meshPhysicalMaterial color="#17182d" clearcoat={1} roughness={.15} />
      </mesh>
      <Block at={[0, .84, -.44]} size={[.46, .11, .11]} color={color} glow />
      {[-1, 1].map(side => (
        <group key={side} position={[side * .7, .43, .12]} rotation={[0, 0, side * .25]}>
          <mesh>
            <cylinderGeometry args={[.285, .22, .43, 24]} />
            <meshStandardMaterial color="#302c43" />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, .22, 0]}>
            <torusGeometry args={[.225, .054, 8, 24]} />
            <meshBasicMaterial color={color} />
          </mesh>
          <mesh position={[0, -.32, 0]}>
            <cylinderGeometry args={[.17, .06, .25, 16]} />
            <meshBasicMaterial color={color} transparent opacity={.8} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, .1, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[.63, .72, 28]} />
        <meshBasicMaterial color={color} />
      </mesh>
    </>
  );
}

function Crystal({ orb, phase, mark }: { orb: OrbHeat['orbs'][number]; phase: number; mark: Texture | null }) {
  const mesh = useRef<Mesh>(null);
  const pad = useRef<Mesh>(null);
  useFrame(({ clock }) => {
    if (!mesh.current) return;
    mesh.current.visible = !orb.collected;
    if (pad.current) pad.current.visible = !orb.collected;
    const t = clock.elapsedTime + phase;
    mesh.current.position.y = .65 + Math.sin(t * 3) * .14;
    mesh.current.rotation.set(.3 + t * .17, t * 1.5, .18);
  });
  return (
    <group position={[orb.x, 0, orb.z]}>
      <mesh ref={mesh} visible={!orb.collected}>
        <octahedronGeometry args={[.5]} />
        <meshStandardMaterial color="#e1a1fc" emissive="#b649ff" emissiveIntensity={.55} flatShading roughness={.18} />
        <mesh scale={1.008}>
          <octahedronGeometry args={[.5]} />
          <meshBasicMaterial color="#fff1ff" wireframe />
        </mesh>
      </mesh>
      {mark && <mesh ref={pad} position={[0, .02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[.8, .8]} />
        <meshBasicMaterial map={mark} toneMapped={false} transparent opacity={.85} depthWrite={false} />
      </mesh>}
    </group>
  );
}

export function OrbStage({ heat }: { heat: OrbHeat }) {
  const board = useSponsorBoard();
  const mark = useSponsorMark();
  const player = useRef<Group>(null);
  const rival = useRef<Group>(null);
  const playerBody = useRef<Group>(null);
  const rivalBody = useRef<Group>(null);
  useFrame(({ camera, clock, size }) => {
    const fit = Math.max(1, size.height * 1.14 / Math.max(1, size.width));
    camera.position.set(0, 19.5 * fit, 14 * fit);
    camera.lookAt(0, 0, 0);
    const bob = .17 + Math.sin(clock.elapsedTime * 10) * .07;
    player.current?.position.set(heat.player.x, 0, heat.player.z);
    rival.current?.position.set(heat.rival.x, 0, heat.rival.z);
    if (player.current && rival.current) {
      player.current.rotation.y = heat.heading;
      rival.current.rotation.y = heat.rivalHeading;
      playerBody.current!.position.y = bob;
      rivalBody.current!.position.y = .34 - bob;
    }
  });
  return (
    <>
      <color attach="background" args={['#1a102b']} />
      <Stars radius={36} depth={32} count={2200} factor={3} fade />
      <hemisphereLight args={['#dbeaff', '#a58bff', 1.6]} />
      <directionalLight position={[6, 4, -6]} color="#59e8f4" intensity={2.6} />
      <directionalLight position={[-6, 10, 5]} color="#e4caff" intensity={2.2} />
      <Block at={[0, -.95, 0]} size={[17.8, 1.3, 17.8]} color="#231a3c" />
      <Block at={[0, -.42, 0]} size={[ARENA_LIMIT * 2 + .65, .75, ARENA_LIMIT * 2 + .65]} color="#35375b" />
      <gridHelper args={[18, 12, '#9a69b0', '#535274']} position={[0, .006, 0]} />
      {[2.2, 2.38, 6.55].map(radius => (
        <mesh key={radius} rotation={[-Math.PI / 2, 0, 0]} position={[0, .012, 0]}>
          <ringGeometry args={[radius, radius + .055, 96]} />
          <meshBasicMaterial color="#9a69b0" />
        </mesh>
      ))}
      {[-1, 1].map((side) => (
        <group key={side}>
          {[0, 1, 2].map(tier => (
            <group key={tier} position={[side * (11 + tier * 1.6), -.55 + tier * .7, 0]}>
              <Block at={[0, 0, 0]} size={[1.55, 1.3, 19]} color="#372c5c" />
              <Block at={[-side * .72, .66, 0]} size={[.08, .09, 19]} color={side < 0 ? RED : BLUE} glow />
              {[-7, -3.5, 0, 3.5, 7].map(z => (
                <Block key={z} at={[0, .68, z]} size={[.7, .08, 2.3]} color="#604892" />
              ))}
            </group>
          ))}
          <Block at={[side * 9.15, .11, 0]} size={[.22, .23, 18.6]} color="#9c64ed" glow />
          <Block at={[0, .11, side * 9.15]} size={[18.6, .23, .22]} color="#9c64ed" glow />
          {board && <>
            <Decal map={board} at={[side * 4.5, 1.05, -10]} size={[8, 2]} rotation={[-.72, 0, 0]} />
            {/* Boards along both flanks and the near edge, facing up to the camera. */}
            {[-4.5, 4.5].map(z => <Decal key={z} map={board} at={[side * 9.75, .25, z]} size={[4, 1]} rotation={[-Math.PI / 2, 0, side * Math.PI / 2]} />)}
            <Decal map={board} at={[side * 4.5, .3, 10.3]} size={[6, 1.5]} rotation={[-1.35, 0, 0]} />
          </>}
          {/* Faint logos on the arena floor, in the four quarters, never at the centre. */}
          {mark && [-1, 1].map(end => <Decal key={end} map={mark} at={[side * 5.6, .014, end * 5.6]} size={[2.2, 2.2]}
            rotation={[-Math.PI / 2, 0, 0]} opacity={.32} />)}
        </group>
      ))}
      {[-1, 1].flatMap((side) => [-1, 1].map((end) => (
        <group key={`${side},${end}`}>
          <Block at={[side * 9.65, .27, end * 9.65]} size={[.8, .8, .8]} color="#624a9a" />
          <Block at={[side * 9.65, .7, end * 9.65]} size={[.53, .08, .53]} color="#cf8aff" glow />
        </group>
      )))}
      {heat.orbs.map((orb, index) => <Crystal key={index} orb={orb} phase={index} mark={mark} />)}
      <group ref={player}><ContactShadow width={1.04} length={.89} /><group ref={playerBody}><HoverBot color={RED} /></group></group>
      <group ref={rival}><ContactShadow width={1.04} length={.89} /><group ref={rivalBody}><HoverBot color={BLUE} /></group></group>
    </>
  );
}
