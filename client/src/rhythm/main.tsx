import { Canvas } from '@react-three/fiber';
import { createRoot } from 'react-dom/client';
import { useEffect, useRef, useState } from 'react';
import { readCustomGame } from '../engine/CustomGame';
import { MatchLayout } from '../ui/MatchLayout';
import { GameHud } from '../ui/GameHud';
import { confirmBonus, SponsorLayer, SponsorLink, sponsorMoment } from '../ui/Sponsor';
import { launchGame, useCampaign } from '../account/campaigns';
import { recordRound } from '../account/WhopAccount';
import { bladeLane, laneX, PulseStage, strikeZ } from './PulseStage';
import '../ui/theme.css';
import './rhythm.css';

const game = readCustomGame(location.search, 'pulse-tiles');
const title = game?.title ?? 'Pulse Tiles';
const rounds = game?.rounds ?? 1;
const beat = game?.difficulty === 'expert' ? .36 : game?.difficulty === 'relaxed' ? .62 : .48;
const pattern = [0, 2, 1, 0, 1, 2, 2, 0, 1, 2, 0, 1, 0, 2, 1, 1, 2, 0];
const count = 32;
const arrival = (index: number) => 1.8 + index * beat;

function Rhythm() {
  const [round, setRound] = useState(1);
  const [running, setRunning] = useState(false);
  const [time, setTime] = useState(0);
  const [hits, setHits] = useState(0);
  const [blade, setBlade] = useState(0);
  const [lit, setLit] = useState(false);
  const cameraAim = useRef<number | null>(null);
  const flashUntil = useRef(0);
  const matchId = useRef('');
  const campaign = useCampaign();
  const [feedback, setFeedback] = useState('');
  const [camera, setCamera] = useState('');
  const [cameraOn, setCameraOn] = useState(false);
  const [hand, setHand] = useState<'left' | 'right'>('right');
  const clock = useRef({ start: 0, resolved: new Set<number>() });
  const sound = useRef<AudioContext>();
  const tracker = useRef<import('../hardware/WebcamArmTracker').WebcamArmTracker>();
  const mounted = useRef(true);
  const video = useRef<HTMLVideoElement>(null);
  const swing = useRef<(lane: number, move?: boolean) => void>(() => {});
  const ended = !running && time > 0;
  const laneFor = (index: number) => (pattern[index % pattern.length] + round - 1) % 3;

  function strike(lane: number, move = true) {
    if (move) setBlade(laneX(lane));
    if (!running) return;
    const elapsed = (performance.now() - clock.current.start) / 1000;
    const index = Math.round((elapsed - arrival(0)) / beat);
    if (index < 0 || index >= count || clock.current.resolved.has(index)) return;
    if (laneFor(index) !== lane || Math.abs(elapsed - arrival(index)) > .19) return;
    clock.current.resolved.add(index);
    flashUntil.current = performance.now() + 160;
    setLit(true);
    setHits(clock.current.resolved.size);
    setFeedback('Hit!');
  }
  swing.current = strike;

  useEffect(() => {
    if (!running) return;
    const keys: Record<string, number> = { a: 0, s: 1, d: 2, ArrowLeft: 0, ArrowDown: 1, ArrowRight: 2 };
    const press = (event: KeyboardEvent) => {
      const lane = keys[event.key] ?? keys[event.key.toLowerCase()];
      if (lane === undefined || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
      event.preventDefault();
      swing.current(lane);
    };
    let frame: number;
    let previousBeat = -1;
    const tick = () => {
      const elapsed = (performance.now() - clock.current.start) / 1000;
      setTime(elapsed);
      const currentBeat = Math.floor((elapsed - arrival(0)) / beat);
      if (currentBeat >= 0 && currentBeat < count && currentBeat !== previousBeat) {
        previousBeat = currentBeat;
        const audio = sound.current;
        if (audio?.state === 'running') {
          const tone = audio.createOscillator();
          const volume = audio.createGain();
          tone.frequency.value = currentBeat % 4 === 0 ? 330 : 220;
          volume.gain.setValueAtTime(.06, audio.currentTime);
          volume.gain.exponentialRampToValueAtTime(.001, audio.currentTime + .1);
          tone.connect(volume).connect(audio.destination);
          tone.start();
          tone.stop(audio.currentTime + .11);
        }
      }
      const aim = cameraAim.current;
      if (aim !== null) {
        setBlade(aim);
        swing.current(bladeLane(aim), false);
      }
      if (performance.now() >= flashUntil.current) setLit(false);
      if (elapsed > arrival(count - 1) + .35) {
        setRunning(false);
        sponsorMoment(`${clock.current.resolved.size} hits`);
        if (!game) {
          void recordRound(matchId.current, 'pulse-tiles', round, clock.current.resolved.size >= 24 ? 'player' : 'none')
            .then(points => { if (points > 0) confirmBonus(points); });
        }
      }
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    window.addEventListener('keydown', press);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('keydown', press); };
  }, [round, running]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; tracker.current?.stop(); void sound.current?.close(); };
  }, []);

  // The shared tracker's subscription reports camera status. Pose frames are sampled separately.
  useEffect(() => {
    if (!cameraOn) return;
    let frame = 0;
    const followHand = () => {
      const sample = tracker.current?.getSnapshot();
      if (sample?.status === 'running' && !sample.error) {
        const points = sample.landmarks;
        const wrist = points?.[hand === 'left' ? 15 : 16];
        const left = points?.[11];
        const right = points?.[12];
        const shoulderWidth = left && right ? Math.abs(left.x - right.x) : 0;
        if (wrist && left && right && shoulderWidth > .035 && (wrist.visibility ?? 1) >= .25) {
          const center = (left.x + right.x) / 2;
          const offset = (center - wrist.x) / (shoulderWidth * .8);
          cameraAim.current = Math.max(-1, Math.min(1, offset)) * laneX(2);
          if (!running) setBlade(cameraAim.current);
          setCamera('Hand tracked');
        } else {
          cameraAim.current = null;
          setCamera('Show your shoulders and tracking hand');
        }
      }
      frame = requestAnimationFrame(followHand);
    };
    frame = requestAnimationFrame(followHand);
    return () => cancelAnimationFrame(frame);
  }, [cameraOn, hand, running]);

  async function toggleCamera() {
    if (tracker.current) { tracker.current.stop(); tracker.current = undefined; cameraAim.current = null; setCameraOn(false); setCamera(''); return; }
    setCamera('Starting camera…');
    try {
      const { WebcamArmTracker } = await import('../hardware/WebcamArmTracker');
      if (!mounted.current) return;
      const input = new WebcamArmTracker();
      tracker.current = input;
      input.setHandedness(hand);
      input.subscribe(snapshot => {
        if (tracker.current !== input) return;
        if (snapshot.error) {
          cameraAim.current = null;
          if (snapshot.status === 'error') {
            tracker.current = undefined;
            setCameraOn(false);
          }
          setCamera(snapshot.error);
        } else if (snapshot.status === 'running') {
          setCameraOn(true);
          setCamera('Loading hand tracking…');
        }
      });
      await input.start(video.current ?? undefined, 'CPU');
    } catch { setCamera('Camera unavailable. Use keys or tap.'); }
  }

  function start() {
    if (typeof AudioContext !== 'undefined') {
      sound.current ??= new AudioContext();
      void sound.current.resume().catch(() => {});
    }
    if (ended) setRound(round < rounds ? round + 1 : 1);
    if (!ended || round === rounds) matchId.current = 'pulse-' + crypto.randomUUID();
    clock.current = { start: performance.now(), resolved: new Set() };
    setHits(0); setTime(0); setFeedback('');
    setRunning(true);
  }

  const tiles = running ? Array.from({ length: count }, (_, id) => ({
    id, lane: laneFor(id), z: strikeZ + (time - arrival(id)) * 18,
  })).filter(tile => tile.z > -32 && tile.z < 6 && !clock.current.resolved.has(tile.id)) : [];
  return <MatchLayout game="pulse-tiles" matchId="" connection="Rhythm challenge"
    line={ended ? `You hit ${hits} of ${count} tiles.` : 'Move the blade to meet the tiles at the strike line.'}>
    <main className="three-viewport pulse-stage" aria-label={`${title} 3D playfield`}>
      <Canvas camera={{ position: [0, 5.4, 10.5], fov: 58 }} dpr={[1, 1.5]}
        onCreated={({ camera }) => camera.lookAt(0, .5, -8)}
        fallback={<p>3D graphics are unavailable in this browser.</p>}>
        <PulseStage tiles={tiles} blade={blade} lit={lit} arena={game?.arena} object={game?.object} />
      </Canvas>
      <GameHud player={hits} rival={count} playerLabel="Hits" rivalLabel="Tiles" detail={`Round ${round} / ${rounds}`} />
      {!running && <div className="three-shade">
        <section className="three-interlude" aria-label={ended ? 'Round result' : 'Start track'}>
          {ended ? <h2>Round complete</h2> : <h1>{campaign?.gameTitle || title}</h1>}
          <p>{ended ? `You hit ${hits} of ${count} tiles.` : 'Guide the blade with your hand. Use A / S / D or tap the lanes to play without a camera.'}</p>
          {!ended && game?.input === 'camera' && !cameraOn && <button className="btn btn-primary btn-lg"
            type="button" disabled={camera === 'Starting camera…'} onClick={() => void toggleCamera()}>Enable camera</button>}
          <button type="button" className={game?.input === 'camera' && !cameraOn ? 'btn btn-lg' : 'btn btn-primary btn-lg'} onClick={start}>{ended ? round < rounds ? 'Next round' : 'Play again' : 'Start track'}</button>
          {ended && <SponsorLink />}
        </section>
      </div>}
      <div className="pulse-camera">
        <button type="button" className="btn btn-sm" disabled={camera === 'Starting camera…'}
          onClick={() => void toggleCamera()}>{cameraOn ? 'Turn camera off' : 'Use webcam'}</button>
        {cameraOn && <button type="button" className="btn btn-sm" onClick={() => {
          const next = hand === 'right' ? 'left' : 'right';
          cameraAim.current = null;
          tracker.current?.setHandedness(next);
          setHand(next);
        }} aria-label={`Tracking ${hand} hand. Switch hands`}>{hand === 'right' ? 'Right hand' : 'Left hand'}</button>}
        <video ref={video} muted playsInline hidden={!cameraOn || camera === 'Starting camera…'} />
        {camera && <span role="status">{camera}</span>}
        {!cameraOn && camera && window.top !== window.self && <a className="btn btn-sm"
          href={location.href} target="_blank" rel="noopener noreferrer">Open in a new tab</a>}
      </div>
      {running && <div className="pulse-keys" aria-label="Lane controls">
        {['A', 'S', 'D'].map((key, lane) => <button className="btn" key={key}
          aria-label={`Hit ${['left', 'center', 'right'][lane]} lane`}
          aria-pressed={bladeLane(blade) === lane} onClick={() => strike(lane)}>{key}</button>)}
      </div>}
      {feedback && lit && <span className="three-effect">{feedback}</span>}
      <SponsorLayer />
    </main>
  </MatchLayout>;
}

document.title = `${title} | Ketchup`;
void launchGame('pulse-tiles', () => createRoot(document.getElementById('root')!).render(<Rhythm />));
