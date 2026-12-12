import { Canvas, useFrame } from '@react-three/fiber';
import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { Client } from '../../../agents/sdk/js/client.js';
import driftSetup from '../../../agents/examples/neon-drift/setup.json';
import orbSetup from '../../../agents/examples/orb-rush/setup.json';
import stackSetup from '../../../agents/examples/sky-stack/setup.json';
import runSetup from '../../../agents/examples/dash-run/setup.json';
import { activeCampaign, isPreview, useCampaign } from '../account/campaigns';
import { HEAT_SECONDS, RunHeat, StackHeat } from '../engine/Skyline';
import { RunStage, StackStage } from './SkylineStages';
import { ensureGuest, fetchRivalLine, gameSocketUrl, httpRounds, recordRound, withSession } from '../account/WhopAccount';
import { DriftHeat, OrbHeat, ORB_SECONDS, ORB_TARGET, SECTOR_LENGTH, TRACK_LENGTH, zone, type Controls, type Pace, type Route, type Zone } from '../engine/ThreeArcade';
import { MatchLayout } from '../ui/MatchLayout';
import { MaterialReflections } from '../scene/MaterialReflections';
import { GameHud } from '../ui/GameHud';
import { confirmBonus, SponsorBurst, SponsorLink, SponsorStrip, sponsorMoment } from '../ui/Sponsor';
import { difficultyFactor, type CustomGame } from '../engine/CustomGame';
import { DriftStage, OrbStage } from './Stages';

const definitions = {
  'sky-stack': {
    setup: stackSetup, title: 'Sky Stack', decision: 'pace', moment: 'Floor',
    instructions: 'Time each floor to land on the tower. Perfect drops score double. Beat the rival in 20 seconds.',
    controls: 'Tap the tower or press Space to drop',
  },
  'dash-run': {
    setup: runSetup, title: 'Dash Run', decision: 'pace', moment: 'Token',
    instructions: 'Collect the most tokens in 20 seconds. Jump over the red hurdles.',
    controls: '← → or A D to switch lanes · Space or ↑ to jump',
  },
  'neon-drift': {
    setup: driftSetup, title: 'Neon Drift', moment: 'Boost', decision: 'pace',
    instructions: 'Race through the city, across the viaduct and into the hills. Steer around barriers and line up the green boost pads.',
    controls: '← → or A D to steer · ↓ or S to brake',
  },
  'orb-rush': {
    setup: orbSetup, title: 'Orb Rush', moment: 'Crystal collected', decision: 'route',
    instructions: 'Fly into the glowing crystals. First to five wins, or grab the most before time runs out.',
    controls: 'Arrow keys or WASD to move',
  },
} as const;

export type ThreeGame = keyof typeof definitions;
type Heat = DriftHeat | OrbHeat | StackHeat | RunHeat;
type Phase = 'ready' | 'playing' | 'paused' | 'result';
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
  useFrame((_, delta) => step(delta));
  return null;
}

function createHeat(game: ThreeGame, round: number, custom?: CustomGame, approach?: string): Heat {
  const factor = difficultyFactor[custom?.difficulty ?? activeCampaign()?.difficulty ?? 'standard'];
  const pace = (approach ?? 'balanced') as Pace;
  if (game === 'sky-stack') return new StackHeat(round, pace, factor);
  if (game === 'dash-run') return new RunHeat(round, pace, factor);
  return game === 'neon-drift'
    ? new DriftHeat(round, pace, factor)
    : new OrbHeat(round, (approach ?? 'nearest') as Route, factor);
}

function hud(heat: Heat) {
  if (heat.kind === 'sky-stack' || heat.kind === 'dash-run') {
    return { player: String(heat.playerScore), rival: String(heat.rivalScore),
      middle: `${Math.ceil(HEAT_SECONDS - heat.seconds)}s`, detail: heat.effect };
  }
  if (heat.kind === 'neon-drift') {
    return {
      player: `${Math.min(100, Math.floor(heat.distance / TRACK_LENGTH * 100))}%`,
      rival: `${Math.min(100, Math.floor(heat.rivalDistance / TRACK_LENGTH * 100))}%`,
      middle: `${Math.round(heat.speed * 3.6)} km/h`,
      detail: heat.effect === 'boost' ? 'BOOST' : heat.effect === 'hit' ? 'BARRIER HIT' : '',
    };
  }
  return { player: `${heat.playerScore} / ${ORB_TARGET}`, rival: `${heat.rivalScore} / ${ORB_TARGET}`,
    middle: `${Math.max(0, Math.ceil(ORB_SECONDS - heat.seconds))}s`, detail: '' };
}

export function ThreeMatch({ game, custom }: { game: ThreeGame; custom?: CustomGame }) {
  const details = definitions[game];
  const campaign = useCampaign();
  const title = custom?.title || campaign?.gameTitle || details.title;
  const item = campaign?.item || details.moment;
  const total = custom?.rounds ?? details.setup.plan.rounds;
  const race = game === 'neon-drift';
  const options = details.decision === 'pace' ? Object.keys(driftSetup.npcs.rival.decisions.pace.options) : Object.keys(orbSetup.npcs.rival.decisions.route.options);
  const input = useRef(emptyControls());
  const lastZone = useRef<Zone | 'none'>('none');
  const agent = useRef<Client | null>(null);
  const localMatch = useRef('');
  const [match, setMatch] = useState(0);
  const [matchId, setMatchId] = useState('');
  const [heat, setHeat] = useState<Heat>(() => createHeat(game, 1, custom));
  const [phase, setPhase] = useState<Phase>('ready');
  const offline = Boolean(custom || isPreview());
  const [connection, setConnection] = useState<Connection>(offline ? 'Local play' : 'Connecting');
  const [score, setScore] = useState({ player: 0, rival: 0 });
  const [live, setLive] = useState(() => hud(heat));
  const [rivalNote, setRivalNote] = useState('');
  const nextPaint = useRef(0);
  const resultSent = useRef(false);
  const boosted = useRef(false);
  const lastRound = heat.round >= total;
  const timed = heat instanceof RunHeat || heat instanceof StackHeat;
  const showHeat = timed && (phase === 'playing' || phase === 'paused');

  useEffect(() => {
    const id = `${game}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    localMatch.current = offline ? '' : id;
    if (offline || !gameSocketUrl()) { setConnection('Local play'); return; }
    let active = true;
    const session = new Client({ ...details.setup, match_id: id }, {
      bufferBeforeConnect: true,
      onMessage: (message) => {
        if (active && message.type === 'campaign_reward') confirmBonus(message.points);
        if (active && message.type === 'ready') {
          setConnection('Connected');
          setMatchId(id);
        }
      },
    });
    agent.current = session;
    void (async () => {
      const url = gameSocketUrl();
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
  }, [offline, details.setup, game, match]);

  useEffect(() => {
    if (phase !== 'playing') return;
    const keydown = (event: KeyboardEvent) => {
      const key = event.code === 'Space' && (heat instanceof RunHeat || heat instanceof StackHeat)
        ? 'up' : keys[event.key] ?? keys[event.key.toLowerCase()];
      if (!key || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      if (heat instanceof StackHeat) {
        if (!event.repeat && key === 'up') heat.drop();
      } else if (heat instanceof RunHeat) {
        if (!event.repeat) heat.move(key);
      } else input.current[key] = true;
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
  }, [phase, heat]);

  const start = (round: number) => {
    const session = connection === 'Connected' ? agent.current : null;
    session?.startRound();
    const opening = round === 1;
    const chasing = heat.outcome === 'player';
    const localPlan = game === 'orb-rush'
      ? opening ? 'nearest' : chasing ? 'contest' : 'wide'
      : opening ? 'balanced' : chasing ? 'fast_start' : 'late_charge';
    const [approach, byRule] = session?.pick('rival', details.decision, options, { last_zone: lastZone.current }) ?? [localPlan, false];
    session?.event('rival_plan', { round, by: 'rival', data: { [details.decision]: approach },
      picked: { [details.decision]: approach }, byRule: byRule ? [details.decision] : [] });
    const note = session?.update?.plan?.[0];
    const calls: Record<string, string> = {
      balanced: 'I’ll keep a steady pace.', fast_start: 'I’m pushing early this round.', late_charge: 'I’m saving my push for the finish.',
      nearest: 'I’m heading for the closest crystal.', contest: 'I’m going after the crystals near you.', wide: 'I’ll sweep the outer crystals.',
    };
    setRivalNote(typeof note === 'string' ? note : `Round ${round}. ${calls[approach] || 'Let’s go.'}`);
    const nextHeat = createHeat(game, round, custom, approach);
    nextPaint.current = 0;
    resultSent.current = false;
    setHeat(nextHeat);
    setLive(hud(nextHeat));
    setPhase('playing');
  };

  const step = (delta: number) => {
    if (phase !== 'playing' || resultSent.current) return;
    // Keep collision checks small while letting lower frame rates cover the same course.
    const elapsed = Math.min(delta, .12);
    const steps = Math.max(1, Math.ceil(elapsed * 60));
    let hadEvent = false;
    for (let index = 0; index < steps && heat.outcome === null; index++) {
      const event = heat.step(elapsed / steps, input.current);
      if (event) {
        hadEvent = true;
        lastZone.current = heat.kind === 'orb-rush' ? zone(heat.player.x) : zone(heat.x);
        agent.current?.event(event.name, { round: heat.round, by: 'player', data: event.data });
        const moment = event.data.result === 'perfect' ? 'Perfect' : event.name === 'pickup' ? 'Crystal'
          : event.data.result === 'collected' ? 'Token' : '';
        if (moment) sponsorMoment(moment); // rate-limited inside the burst
      }
      const boosting = heat.kind === 'neon-drift' && heat.effect === 'boost';
      if (boosting && !boosted.current) sponsorMoment('Boost');
      boosted.current = boosting;
    }
    if (hadEvent || heat.seconds >= nextPaint.current || heat.outcome !== null) {
      nextPaint.current = heat.seconds + .1;
      setLive(hud(heat));
    }
    if (heat.outcome !== null) {
      resultSent.current = true;
      const next = { player: score.player + Number(heat.outcome === 'player'), rival: score.rival + Number(heat.outcome === 'rival') };
      agent.current?.roundEnd({ round: heat.round, winner: heat.outcome, score: next,
        how: heat.outcome === 'none' ? 'draw' : race ? 'finish_line' : game === 'orb-rush' ? 'orb_score' : 'time_up', brk: false });
      if (!agent.current) void recordRound(localMatch.current, game, heat.round, heat.outcome).then((points) => { if (points) confirmBonus(points); });
      if (heat.outcome === 'player') sponsorMoment(race ? 'Finish line' : 'Round won');
      if (!agent.current) void fetchRivalLine(game, heat.round, heat.outcome, next.player, next.rival).then((line) => { if (line) setRivalNote(line); });
      const result = heat.outcome === 'player' ? 'You took it.' : heat.outcome === 'none' ? 'We tied.' : 'That one’s mine.';
      const detail = heat.kind === 'neon-drift' ? `You hit ${heat.boosts} boost pads.`
        : `You scored ${heat.playerScore} to my ${heat.rivalScore}.`;
      setRivalNote(`Round ${heat.round}. ${result} ${detail}`);
      setScore(next);
      setPhase('result');
    }
  };

  const reset = () => {
    const nextHeat = createHeat(game, 1, custom);
    lastZone.current = 'none';
    setMatch((value) => value + 1);
    setMatchId('');
    setHeat(nextHeat);
    setLive(hud(nextHeat));
    setScore({ player: 0, rival: 0 });
    setConnection(offline ? 'Local play' : 'Connecting');
    setRivalNote('');
    setPhase('ready');
  };

  const roundResult = heat.outcome === 'none' ? 'Round tied' : heat.outcome === 'player' ? 'You won the round' : 'Rival won the round';
  const matchResult = score.player === score.rival ? 'Match tied' : score.player > score.rival ? 'You won the match' : 'Rival won the match';
  return (
    <MatchLayout line={rivalNote || `Ready for ${title}? Start the match when you’re ready.`} game={game} matchId={matchId} connection={`Rival · ${connection}`}
      sponsor={<SponsorStrip connected={connection === 'Connected' || httpRounds()} />}>
      <main className="three-viewport" aria-label={`${title} 3D playfield`}>
        <SponsorBurst />
          <GraphicsBoundary>
            <Canvas camera={{ position: race ? [0, 5.6, 11] : [0, 22, 17], fov: race ? 58 : 52 }} dpr={[1, 1.5]}
              onPointerDown={() => { if (phase === 'playing' && heat instanceof StackHeat) heat.drop(); }}
              fallback={<p className="graphics-help">3D graphics are unavailable in this browser.</p>}>
              <MaterialReflections />
              <FrameClock step={step} />
              {heat.kind === 'neon-drift' ? <DriftStage key={heat.round} heat={heat} />
                : heat.kind === 'sky-stack' ? <StackStage key={heat.round} heat={heat} />
                : heat.kind === 'dash-run' ? <RunStage key={heat.round} heat={heat} />
                : <OrbStage key={heat.round} heat={heat} />}
            </Canvas>
          </GraphicsBoundary>
          <GameHud {...(showHeat ? { player: heat.playerScore, rival: heat.rivalScore } : score)}
            detail={<span>Round {heat.round} / {total}{heat.kind === 'neon-drift' && ` · Sector ${Math.min(3, Math.floor(heat.distance / SECTOR_LENGTH) + 1)} / 3`}{showHeat ? ` · ${live.middle}` : ''}</span>}
            pause={phase === 'playing' ? () => setPhase('paused') : undefined} />
          {phase === 'playing' && (race || game === 'orb-rush') && <div className="three-hud">
            <span className="hud-you"><strong>{live.player}</strong></span>
            <span>{live.middle}</span>
            <span className="hud-rival"><strong>{live.rival}</strong></span>
          </div>}
          {live.detail && phase === 'playing' ? <span className="three-effect">
            {campaign && (live.detail.includes('+') || live.detail === 'BOOST') ? `${item} · ${campaign.callout}` : live.detail}
          </span> : null}
          {phase === 'paused' ? <div className="game-menu">
            <strong>Paused</strong>
            <span>{details.controls}</span>
            <button className="btn btn-primary" onClick={() => setPhase('playing')}>Resume</button>
            <button className="btn" onClick={reset}>Restart</button>
            <a className="btn" href={custom ? '/create' : '/'}>{custom ? 'Game studio' : 'All games'}</a>
          </div> : phase !== 'playing' ? (
            <div className="three-shade">
              <div className="three-interlude" role="region" aria-label={phase === 'ready' ? 'Start match' : 'Round result'}>
                {phase === 'ready' ? <h1>{title}</h1> : <h2>{lastRound ? matchResult : roundResult}</h2>}
                {campaign && <p>Sponsored by {campaign.brand} · {campaign.message}</p>}
                {phase === 'result' && (heat instanceof StackHeat || heat instanceof RunHeat) &&
                  <strong>{item} score · {heat.playerScore} – {heat.rivalScore}</strong>}
                <p>{phase === 'ready' ? `${details.instructions} ${details.controls}` : ''}</p>
                <button className="btn btn-primary btn-lg" type="button" onClick={
                  phase === 'ready' ? () => start(1) : lastRound ? reset : () => start(heat.round + 1)
                }>{phase === 'ready' ? 'Start match' : lastRound ? 'Play again' : 'Next round'}</button>
                {phase === 'result' && <SponsorLink />}
              </div>
            </div>
          ) : null}
        {phase === 'playing' && !(heat instanceof StackHeat) ? (
          <div className="touch-controls" aria-label="Touch controls">
            {(['left', 'up', 'down', 'right'] as const).filter((key) => heat instanceof RunHeat ? key !== 'down' : !race || key !== 'up').map((key) => (
              <button type="button" key={key} className="btn" aria-label={race && key === 'down' ? 'Brake' : key}
                onPointerDown={(event) => {
                  event.preventDefault();
                  if (heat instanceof RunHeat) { heat.move(key); return; }
                  event.currentTarget.setPointerCapture(event.pointerId);
                  input.current[key] = true;
                }}
                onLostPointerCapture={() => { input.current[key] = false; }}>
                {{ left: '←', right: '→', up: '↑', down: race ? 'BRAKE' : '↓' }[key]}
              </button>
            ))}
          </div>
        ) : null}
      </main>
    </MatchLayout>
  );
}
