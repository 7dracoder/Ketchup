import { Canvas, useFrame } from '@react-three/fiber';
import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { Client } from '../../../agents/sdk/js/client.js';
import driftSetup from '../../../agents/examples/neon-drift/setup.json';
import orbSetup from '../../../agents/examples/orb-rush/setup.json';
import { agentSocketUrl, ensureGuest, withSession } from '../account/WhopAccount';
import { DriftHeat, OrbHeat, ORB_SECONDS, ORB_TARGET, TRACK_LENGTH, zone, type Controls, type Pace, type Route, type Zone } from '../engine/ThreeArcade';
import { TopBar } from '../ui/TopBar';
import { difficultyFactor, type CustomGame } from '../engine/CustomGame';
import { DriftStage, OrbStage } from './Stages';

const definitions = {
  'neon-drift': {
    setup: driftSetup, title: 'Neon Drift', category: '3D Racing', decision: 'pace',
    instructions: 'Steer around red barriers and ride the green boost pads. The kart accelerates on its own.',
    controls: '← → or A D to steer · ↓ or S to brake',
  },
  'orb-rush': {
    setup: orbSetup, title: 'Orb Rush', category: '3D Action', decision: 'route',
    instructions: 'Fly into the glowing crystals. First to five wins, or grab the most before time runs out.',
    controls: 'Arrow keys or WASD to move',
  },
} as const;

export type ThreeGame = keyof typeof definitions;
type Heat = DriftHeat | OrbHeat;
type Phase = 'ready' | 'playing' | 'result';
type Connection = 'Connecting' | 'Connected' | 'Local play';
const emptyControls = (): Controls => ({ left: false, right: false, up: false, down: false });
const keys: Record<string, keyof Controls> = {
  ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right',
  ArrowUp: 'up', w: 'up', ArrowDown: 'down', s: 'down',
};

class GraphicsBoundary extends Component<{ children: ReactNode }, { unavailable: boolean }> {
  state = { unavailable: false };
  static getDerivedStateFromError() { return { unavailable: true }; }
  render() {
    return this.state.unavailable ? <p className="graphics-help" role="status">3D graphics are unavailable in this browser.</p> : this.props.children;
  }
}

function FrameClock({ step }: { step: (delta: number) => void }) {
  useFrame((_, delta) => step(Math.min(delta, 1 / 30)));
  return null;
}

function createHeat(game: ThreeGame, round: number, custom?: CustomGame, approach?: string): Heat {
  const factor = custom ? difficultyFactor[custom.difficulty] : 1;
  return game === 'neon-drift'
    ? new DriftHeat(round, (approach ?? 'balanced') as Pace, factor)
    : new OrbHeat(round, (approach ?? 'nearest') as Route, factor);
}

function hud(heat: Heat) {
  if (heat.kind === 'neon-drift') {
    return {
      player: `${Math.min(100, Math.floor(heat.distance / TRACK_LENGTH * 100))}%`,
      rival: `${Math.min(100, Math.floor(heat.rivalDistance / TRACK_LENGTH * 100))}%`,
      middle: `${Math.round(heat.speed * 6.4)} km/h`,
      detail: heat.effect === 'boost' ? 'BOOST' : heat.effect === 'hit' ? 'BARRIER HIT' : '',
    };
  }
  return { player: `${heat.playerScore} / ${ORB_TARGET}`, rival: `${heat.rivalScore} / ${ORB_TARGET}`,
    middle: `${Math.max(0, Math.ceil(ORB_SECONDS - heat.seconds))}s`, detail: '' };
}

export function ThreeMatch({ game, custom }: { game: ThreeGame; custom?: CustomGame }) {
  const details = definitions[game];
  const title = custom?.title ?? details.title;
  const total = custom?.rounds ?? details.setup.plan.rounds;
  const race = game === 'neon-drift';
  const options = race ? Object.keys(driftSetup.npcs.rival.decisions.pace.options) : Object.keys(orbSetup.npcs.rival.decisions.route.options);
  const input = useRef(emptyControls());
  const lastZone = useRef<Zone | 'none'>('none');
  const agent = useRef<Client | null>(null);
  const [match, setMatch] = useState(0);
  const [heat, setHeat] = useState<Heat>(() => createHeat(game, 1, custom));
  const [phase, setPhase] = useState<Phase>('ready');
  const [connection, setConnection] = useState<Connection>(custom ? 'Local play' : 'Connecting');
  const [score, setScore] = useState({ player: 0, rival: 0 });
  const [live, setLive] = useState(() => hud(heat));
  const [rivalNote, setRivalNote] = useState('');
  const nextPaint = useRef(0);
  const resultSent = useRef(false);
  const lastRound = heat.round >= total;

  useEffect(() => {
    if (custom) return;
    let active = true;
    const session = new Client({ ...details.setup, match_id: `${game}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }, {
      bufferBeforeConnect: true,
      onMessage: (message) => { if (active && message.type === 'ready') setConnection('Connected'); },
    });
    agent.current = session;
    void (async () => {
      const url = agentSocketUrl();
      if (!url) { setConnection('Local play'); return; }
      await ensureGuest();
      if (!active) return;
      const ready = await session.connect(5000, withSession(url));
      if (active && !ready) setConnection((current) => current === 'Connected' ? current : 'Local play');
    })().catch(() => { if (active) setConnection('Local play'); });
    return () => {
      active = false;
      session.close();
      agent.current = null;
    };
  }, [custom, details.setup, game, match]);

  useEffect(() => {
    if (phase !== 'playing') return;
    const keydown = (event: KeyboardEvent) => {
      const key = keys[event.key] ?? keys[event.key.toLowerCase()];
      if (!key || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      input.current[key] = true;
    };
    const keyup = (event: KeyboardEvent) => {
      const key = keys[event.key] ?? keys[event.key.toLowerCase()];
      if (key) input.current[key] = false;
    };
    const clear = () => { input.current = emptyControls(); };
    window.addEventListener('keydown', keydown);
    window.addEventListener('keyup', keyup);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', clear);
      clear();
    };
  }, [phase]);

  const start = (round: number) => {
    const session = agent.current;
    session?.startRound();
    const [approach, byRule] = session?.pick('rival', details.decision, options, { last_zone: lastZone.current }) ?? [options[0], false];
    session?.event('rival_plan', { round, by: 'rival', data: { [details.decision]: approach },
      picked: { [details.decision]: approach }, byRule: byRule ? [details.decision] : [] });
    const note = session?.update?.plan?.[0];
    if (typeof note === 'string') setRivalNote(note);
    const nextHeat = createHeat(game, round, custom, approach);
    nextPaint.current = 0;
    resultSent.current = false;
    setHeat(nextHeat);
    setLive(hud(nextHeat));
    setPhase('playing');
  };

  const step = (delta: number) => {
    if (phase !== 'playing' || resultSent.current) return;
    const event = heat.step(delta, input.current);
    if (event) {
      lastZone.current = heat.kind === 'neon-drift' ? zone(heat.x) : zone(heat.player.x);
      agent.current?.event(event.name, { round: heat.round, by: 'player', data: event.data });
    }
    if (heat.seconds >= nextPaint.current || heat.outcome !== null) {
      nextPaint.current = heat.seconds + .1;
      setLive(hud(heat));
    }
    if (heat.outcome !== null) {
      resultSent.current = true;
      const next = { player: score.player + Number(heat.outcome === 'player'), rival: score.rival + Number(heat.outcome === 'rival') };
      agent.current?.roundEnd({ round: heat.round, winner: heat.outcome, score: next,
        how: heat.outcome === 'none' ? 'draw' : race ? 'finish_line' : 'orb_score', brk: false });
      setScore(next);
      setPhase('result');
    }
  };

  const reset = () => {
    const nextHeat = createHeat(game, 1, custom);
    lastZone.current = 'none';
    setMatch((value) => value + 1);
    setHeat(nextHeat);
    setLive(hud(nextHeat));
    setScore({ player: 0, rival: 0 });
    setConnection(custom ? 'Local play' : 'Connecting');
    setRivalNote('');
    setPhase('ready');
  };

  const roundResult = heat.outcome === 'none' ? 'Round tied' : heat.outcome === 'player' ? 'You won the round' : 'Rival won the round';
  const matchResult = score.player === score.rival ? 'Match tied' : score.player > score.rival ? 'You won the match' : 'Rival won the match';
  return (
    <>
      <TopBar section={game} />
      <main className="three-match">
        <div className="three-heading">
          <div><span className="eyebrow">{custom ? `Custom game · ${custom.difficulty}` : details.category}</span><h1>{title}</h1></div>
          <div className="row three-meta"><span className="chip">Round {heat.round} / {total}</span><span className="chip">Rival · {connection}</span></div>
        </div>
        <div className="three-viewport" aria-label={`${title} 3D playfield`}>
          <GraphicsBoundary>
            <Canvas camera={{ position: race ? [0, 5.6, 11] : [0, 22, 17], fov: race ? 58 : 52 }} dpr={[1, 1.5]}
              fallback={<p className="graphics-help">3D graphics are unavailable in this browser.</p>}>
              <FrameClock step={step} />
              {heat.kind === 'neon-drift' ? <DriftStage key={heat.round} heat={heat} /> : <OrbStage key={heat.round} heat={heat} />}
            </Canvas>
          </GraphicsBoundary>
          <div className="three-hud">
            <span className="hud-you">You <strong>{live.player}</strong></span>
            <span>{live.middle}</span>
            <span className="hud-rival">Rival <strong>{live.rival}</strong></span>
          </div>
          {live.detail && phase === 'playing' ? <span className="three-effect">{live.detail}</span> : null}
          {phase !== 'playing' ? (
            <div className="three-shade">
              <div className="three-interlude" role="region" aria-label={phase === 'ready' ? 'Start match' : 'Round result'}>
                <h2>{phase === 'ready' ? `Ready to ${race ? 'race' : 'fly'}?` : lastRound ? matchResult : roundResult}</h2>
                <p>{phase === 'ready' ? details.instructions : `Match score · You ${score.player} – ${score.rival} Rival`}</p>
                <button className="btn btn-primary btn-lg" type="button" onClick={
                  phase === 'ready' ? () => start(1) : lastRound ? reset : () => start(heat.round + 1)
                }>{phase === 'ready' ? 'Start match' : lastRound ? 'Play again' : 'Next round'}</button>
              </div>
            </div>
          ) : null}
        </div>
        <div className="three-footer">
          <a className="btn" href={custom ? "/create" : "/"}>{custom ? "Game studio" : "All games"}</a>
          <span className="muted">{details.controls}</span>
          <span className="mono">MATCH {score.player} : {score.rival}</span>
        </div>
        {phase === 'playing' ? (
          <div className="touch-controls" aria-label="Touch controls">
            {(['left', 'up', 'down', 'right'] as const).filter((key) => !race || key !== 'up').map((key) => (
              <button type="button" key={key} className="btn" aria-label={race && key === 'down' ? 'Brake' : key}
                onPointerDown={(event) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); input.current[key] = true; }}
                onLostPointerCapture={() => { input.current[key] = false; }}>
                {{ left: '←', right: '→', up: '↑', down: race ? 'BRAKE' : '↓' }[key]}
              </button>
            ))}
          </div>
        ) : null}
        {rivalNote ? <p className="muted">Rival strategy · {rivalNote}</p> : null}
      </main>
    </>
  );
}
