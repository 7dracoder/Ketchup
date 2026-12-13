import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Client } from '../../../agents/sdk/js/client.js';
import { ensureGuest, fetchRivalLine, httpRounds, recordRound, rivalSocket, withSession } from '../account/WhopAccount';
import { useCampaign } from '../account/campaigns';
import { MatchLayout } from '../ui/MatchLayout';
import { GameHud } from '../ui/GameHud';
import { confirmBonus, SponsorLayer, SponsorLink, SponsorMarquee, sponsorMoment } from '../ui/Sponsor';
import {
  GROUND, HEIGHT, MadeRound, PACES, RISKS, SHAPES, THEMES, WIDTH,
  type Controls, type MadeGame, type Outcome, type Pace, type Risk, type ShapeName,
} from '../engine/MadeGame';

const paths = new Map<string, Path2D>();
const path = (shape: ShapeName) => {
  let found = paths.get(shape);
  if (!found) { found = new Path2D(SHAPES[shape]); paths.set(shape, found); }
  return found;
};

function drawShape(ctx: CanvasRenderingContext2D, shape: ShapeName, color: string, x: number, y: number, size: number, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(size / 24, size / 24);
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.fillStyle = color;
  ctx.fill(path(shape));
  ctx.restore();
}

/** Paints one frame of the round. World units are WIDTH x HEIGHT; the canvas scales them. */
function paint(ctx: CanvasRenderingContext2D, game: MadeRound, scale: number) {
  const { spec } = game;
  const theme = THEMES[spec.theme] ?? THEMES.dusk;
  const [you, them, accent] = theme.colors;
  const w = WIDTH * scale, h = HEIGHT * scale, s = scale;
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, theme.sky[0]);
  sky.addColorStop(1, theme.sky[1]);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = theme.line;
  ctx.lineWidth = 1;
  const drift = spec.mode === 'runner' ? (game.distance * 3) % 10 : spec.mode === 'dodge' ? (game.time * 12) % 10 : 0;
  for (let x = -drift; x < WIDTH + 10; x += 10) { ctx.beginPath(); ctx.moveTo(x * s, 0); ctx.lineTo(x * s, h); ctx.globalAlpha = .25; ctx.stroke(); }
  for (let y = spec.mode === 'dodge' ? drift : 0; y < HEIGHT; y += 10) { ctx.beginPath(); ctx.moveTo(0, y * s); ctx.lineTo(w, y * s); ctx.stroke(); }
  ctx.globalAlpha = 1;
  // Hazards always wear the rival's colour; pickups never do, so the two read apart at a glance.
  const color = (role: string, index: number) => role === 'hazard' ? them : [accent, you][index % 2];

  if (spec.mode === 'timing') {
    const order = game.order;
    const barY = HEIGHT * .72, x0 = 10, bw = WIDTH - 20;
    ctx.fillStyle = theme.floor;
    ctx.fillRect(x0 * s, (barY - 3) * s, bw * s, 6 * s);
    if (order) {
      if (order.burn) { ctx.fillStyle = them; ctx.globalAlpha = .55; ctx.fillRect((x0 + order.burn[0] * bw) * s, (barY - 3) * s, .1 * bw * s, 6 * s); ctx.globalAlpha = 1; }
      ctx.fillStyle = accent;
      ctx.fillRect((x0 + (order.centre - order.width) * bw) * s, (barY - 3) * s, order.width * 2 * bw * s, 6 * s);
      ctx.fillStyle = you;
      ctx.fillRect((x0 + (order.centre - order.width * .35) * bw) * s, (barY - 3) * s, order.width * .7 * bw * s, 6 * s);
      const index = spec.entities.indexOf(order.kind);
      drawShape(ctx, order.kind.shape, color('pickup', index), WIDTH / 2 * s, HEIGHT * .36 * s, 22 * s);
      ctx.fillStyle = '#faf8f6';
      ctx.font = `700 ${3 * s}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(order.kind.name, WIDTH / 2 * s, HEIGHT * .58 * s);
      ctx.fillRect((WIDTH / 2 - order.left * 4) * s, HEIGHT * .62 * s, order.left * 8 * s, .6 * s);
    }
    ctx.fillStyle = '#faf8f6';
    ctx.fillRect((x0 + game.needle * bw - .6) * s, (barY - 6) * s, 1.2 * s, 12 * s);
    drawShape(ctx, spec.player.shape, you, 12 * s, 18 * s, 12 * s);
    drawShape(ctx, spec.rival.shape, them, (WIDTH - 12) * s, 18 * s, 12 * s, .8);
  } else {
    if (spec.mode === 'runner') {
      ctx.fillStyle = theme.floor;
      ctx.fillRect(0, GROUND * s, w, h - GROUND * s);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, GROUND * s); ctx.lineTo(w, GROUND * s); ctx.stroke();
      if (spec.goal.kind === 'distance') {
        const bar = (value: number, y: number, c: string) => {
          ctx.fillStyle = theme.floor; ctx.fillRect(25 * s, y * s, 50 * s, 1.2 * s);
          ctx.fillStyle = c; ctx.fillRect(25 * s, y * s, 50 * s * Math.min(1, value / game.trackLength), 1.2 * s);
        };
        bar(game.distance, HEIGHT - 6, you);
        bar(game.rivalDistance, HEIGHT - 4, them);
      }
      const rivalX = Math.max(4, Math.min(WIDTH - 4, game.player.x + (game.rivalDistance - game.distance) * .6));
      drawShape(ctx, spec.rival.shape, them, rivalX * s, (GROUND - 9) * s, 7 * s, .55);
    }
    for (const thing of game.things) {
      drawShape(ctx, thing.kind.shape, color(thing.kind.role, spec.entities.indexOf(thing.kind)), thing.x * s, thing.y * s, thing.r * 2.2 * s);
    }
    ctx.fillStyle = accent;
    for (const shot of game.shots) ctx.fillRect((shot.x - .3) * s, (shot.y - 1.5) * s, .6 * s, 3 * s);
    if (spec.mode === 'arena') drawShape(ctx, spec.rival.shape, them, game.rival.x * s, game.rival.y * s, 7 * s);
    const p = game.player;
    const blink = p.hurt > 0 && Math.floor(game.time * 12) % 2 === 0;
    const py = spec.mode === 'runner' ? p.y - 3.5 : p.y;
    drawShape(ctx, spec.player.shape, you, p.x * s, py * s, (spec.mode === 'runner' ? 8 : 7) * s, blink ? .35 : 1);
    if (p.dash > 0) { ctx.strokeStyle = accent; ctx.globalAlpha = .6; ctx.beginPath(); ctx.arc(p.x * s, py * s, 5 * s, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1; }
  }
  const flash = game.flash;
  if (flash && game.time - flash.at < .8) {
    ctx.globalAlpha = 1 - (game.time - flash.at) / .8;
    ctx.fillStyle = flash.good ? accent : them;
    ctx.font = `800 ${4 * s}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(flash.text, WIDTH / 2 * s, 14 * s);
    ctx.globalAlpha = 1;
  }
}

const HOW: Record<MadeGame['spec']['mode'], string> = {
  runner: 'Press Space or tap to jump. Grab pickups, hop the hazards.',
  dodge: 'Move with ← → (or A/D). Press Space to use your action.',
  arena: 'Move with the arrow keys or WASD. Press Space to dash. Grab pickups before the rival.',
  timing: 'Press Space or tap when the needle is in the bright zone.',
};
const KEYS: Record<string, keyof Controls> = {
  ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right', ArrowUp: 'up', w: 'up', ArrowDown: 'down', s: 'down', ' ': 'action', Enter: 'action',
};

export function MadeMatch({ game }: { game: MadeGame }) {
  const { spec } = game;
  const canvas = useRef<HTMLCanvasElement>(null);
  const controls = useRef<Controls>({ left: false, right: false, up: false, down: false, action: false });
  const roundRef = useRef<MadeRound | null>(null);
  const preview = useRef<MadeRound | null>(null);
  const finished = useRef<MadeRound | null>(null);
  const agent = useRef<Client | null>(null);
  const matchId = useRef('');
  const [match, setMatch] = useState(0);
  const [round, setRound] = useState(1);
  const [phase, setPhase] = useState<'ready' | 'playing' | 'result'>('ready');
  const [live, setLive] = useState({ player: 0, rival: 0, left: spec.seconds });
  const [score, setScore] = useState({ player: 0, rival: 0 });
  const [result, setResult] = useState<Outcome | null>(null);
  const [line, setLine] = useState(`${spec.rival.name} is ready. ${spec.tagline}`);
  const [connection, setConnection] = useState<'connecting' | 'connected' | 'local'>('connecting');
  const [paused, setPaused] = useState(false);
  const campaign = useCampaign();
  const theme = THEMES[spec.theme] ?? THEMES.dusk;

  // The rival's adapter, over the socket or HTTP. The game never waits on it: `pick` works with no reply.
  useEffect(() => {
    matchId.current = `${game.id}-${crypto.randomUUID()}`;
    const transport = rivalSocket();
    if (!transport) { setConnection('local'); return; }
    let active = true;
    const setup = { ...game.setup, match_id: matchId.current };
    const client = new Client(setup, {
      bufferBeforeConnect: true, WebSocket: transport.WebSocket,
      onMessage: (message) => {
        if (!active) return;
        if (message.type === 'campaign_reward') confirmBonus(message.points);
        if (message.type === 'ready') setConnection('connected');
      },
    });
    agent.current = client;
    void (async () => {
      await ensureGuest();
      if (!active) return;
      const ok = await client.connect(5500, withSession(transport.url));
      if (!ok && active) setConnection(status => status === 'connected' ? status : 'local');
    })().catch(() => { if (active) setConnection('local'); });
    return () => { active = false; client.close(); agent.current = null; };
  }, [game, match]);

  useEffect(() => {
    const set = (down: boolean) => (event: KeyboardEvent) => {
      const key = KEYS[event.key] ?? KEYS[event.key.toLowerCase()];
      if (!key || event.metaKey || event.ctrlKey || event.altKey) return;
      if (phase === 'playing') event.preventDefault();
      controls.current[key] = down;
    };
    const down = set(true), up = set(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, [phase]);

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext('2d');
    if (!element || !ctx) return;
    let frame = 0, last = performance.now(), shown = 0;
    const tick = (now: number) => {
      const dt = Math.min(.05, (now - last) / 1000);
      last = now;
      const width = element.clientWidth * devicePixelRatio;
      if (element.width !== Math.round(width)) { element.width = Math.round(width); element.height = Math.round(width * HEIGHT / WIDTH); }
      const current = roundRef.current;
      if (current) {
        if (phase === 'playing' && !paused) {
          for (const event of current.step(dt, controls.current)) {
            agent.current?.event(event.name, { round, by: 'player', data: event.data });
          }
          if (now - shown > 120) {
            shown = now;
            setLive({ player: current.player.score, rival: current.rival.score, left: Math.ceil(current.left) });
          }
          if (current.outcome && finished.current !== current) { finished.current = current; finish(current); }
        }
        paint(ctx, current, element.width / WIDTH);
      } else {
        preview.current ??= new MadeRound(spec, 1);
        paint(ctx, preview.current, element.width / WIDTH);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  });

  function start() {
    if (result !== null && round >= spec.rounds) {   // a new match
      setMatch(n => n + 1);
      setRound(1);
      setScore({ player: 0, rival: 0 });
    } else if (result !== null) setRound(round + 1);
    const number = result !== null ? (round >= spec.rounds ? 1 : round + 1) : round;
    const client = connection === 'connected' ? agent.current : null;
    const lead = score.player > score.rival ? 'ahead' : score.player < score.rival ? 'behind' : 'level';
    const [pace, paceRule] = client?.pick('rival', 'pace', [...PACES], { lead }) ?? [PACES[Math.floor(Math.random() * 3)], false];
    const [risk, riskRule] = client?.pick('rival', 'risk', [...RISKS], { lead }) ?? [spec.difficulty === 'expert' ? 'greedy' : 'safe', false];
    client?.event('move', { round: number, by: 'rival', data: { zone: 'middle' }, picked: { pace, risk },
      byRule: [...(paceRule ? ['pace'] : []), ...(riskRule ? ['risk'] : [])] });
    const plan = client?.update?.plan?.[0];
    setLine(typeof plan === 'string' ? plan : pace === 'fast_start' ? `${spec.rival.name} comes out fast.`
      : pace === 'late_push' ? `${spec.rival.name} is saving something for the end.` : `${spec.rival.name} settles into a steady rhythm.`);
    roundRef.current = new MadeRound(spec, number, pace as Pace, risk as Risk, Math.floor(Math.random() * 1e9));
    controls.current = { left: false, right: false, up: false, down: false, action: false };
    setResult(null);
    setLive({ player: 0, rival: 0, left: spec.seconds });
    setPhase('playing');
  }

  function finish(current: MadeRound) {
    const winner = current.outcome!;
    const next = { player: score.player + Number(winner === 'player'), rival: score.rival + Number(winner === 'rival') };
    setScore(next);
    setResult(winner);
    setPhase('result');
    setLive({ player: current.player.score, rival: current.rival.score, left: 0 });
    agent.current?.roundEnd({ round, winner: winner === 'rival' ? 'rival' : winner, how: winner === 'none' ? 'draw' : 'win', score: next, brk: false });
    if (!agent.current || httpRounds()) {
      void recordRound(matchId.current, game.id, round, winner).then(points => { if (points) confirmBonus(points); });
      void fetchRivalLine(game.id, round, winner, current.player.score, current.rival.score).then(text => { if (text) setLine(text); });
    }
    if (winner === 'player') sponsorMoment('Round won');
    if (!agent.current) setLine(winner === 'player' ? `Nice. ${spec.rival.name} wants a rematch.` : winner === 'rival' ? `${spec.rival.name} takes this one.` : 'Dead even.');
  }

  const hold = (key: keyof Controls) => ({
    onPointerDown: (event: React.PointerEvent) => { event.preventDefault(); controls.current[key] = true; },
    onPointerUp: () => { controls.current[key] = false; },
    onPointerLeave: () => { controls.current[key] = false; },
  });
  const pads: (keyof Controls)[] = spec.mode === 'arena' ? ['left', 'up', 'down', 'right'] : spec.mode === 'dodge' ? ['left', 'right'] : [];
  const arrows: Record<string, string> = { left: '←', right: '→', up: '↑', down: '↓' };
  const complete = result !== null && round >= spec.rounds;
  const distance = spec.mode === 'runner' && spec.goal.kind === 'distance';

  return (
    <MatchLayout game="create" matchId="" line={line}
      connection={connection === 'connected' ? 'Rival connected' : connection === 'local' ? 'Local play' : 'Connecting rival…'}>
      <main className="three-viewport made-stage" data-phase={phase} data-round={round} data-mode={spec.mode}
        data-score={`${live.player}-${live.rival}`} aria-label={`${spec.title} playfield`}
        style={{ '--sponsor': campaign?.color, background: theme.sky[0] } as CSSProperties}>
        <canvas ref={canvas} className="made-canvas" aria-label={`${spec.title}: ${HOW[spec.mode]}`}
          onPointerDown={() => { if (phase === 'playing' && !pads.length) controls.current.action = true; }}
          onPointerUp={() => { controls.current.action = false; }} />
        <GameHud player={score.player} rival={score.rival} playerLabel={spec.player.name} rivalLabel={spec.rival.name}
          pause={phase === 'playing' ? () => setPaused(!paused) : undefined} paused={paused}
          detail={phase === 'playing' ? (distance ? `Round ${round} of ${spec.rounds} · ${live.left}s` : `Round ${round} of ${spec.rounds} · ${live.player} – ${live.rival} · ${live.left}s`)
            : `Round ${round} of ${spec.rounds}`} />
        {phase === 'playing' && (pads.length > 0 || spec.mode !== 'runner') && <div className="made-pads" aria-label="Touch controls">
          {pads.map(key => <button type="button" className="btn" key={key} aria-label={key} {...hold(key)}>{arrows[key]}</button>)}
          <button type="button" className="btn btn-primary" {...hold('action')}>{spec.action.label}</button>
        </div>}
        {paused && <div className="game-menu"><strong>Paused</strong><span>{HOW[spec.mode]}</span>
          <button className="btn btn-primary" onClick={() => setPaused(false)}>Resume play</button>
          <a href="/create" className="btn">Game Studio</a></div>}
        {phase !== 'playing' && <div className="three-shade">
          <section className="three-interlude" aria-label={phase === 'ready' ? 'Start' : 'Round result'}>
            <SponsorMarquee />
            {phase === 'ready' ? <h1>{spec.title}</h1> : <h2>{result === 'player' ? 'You won the round!' : result === 'rival' ? `${spec.rival.name} won the round.` : 'Draw.'}</h2>}
            <p>{phase === 'ready' ? `${spec.tagline} ${HOW[spec.mode]}` : distance ? `Round ${round} of ${spec.rounds}.`
              : `${spec.goal.label}: you ${live.player}, ${spec.rival.name} ${live.rival}.`}</p>
            {complete && <strong>{score.player === score.rival ? 'Match drawn.' : score.player > score.rival ? 'You won the match!' : `${spec.rival.name} won the match.`}</strong>}
            <button type="button" className="btn btn-primary btn-lg" onClick={start}>
              {phase === 'ready' ? 'Start' : complete ? 'Play again' : 'Next round'}
            </button>
            {phase === 'result' && <SponsorLink />}
            <a className="btn btn-sm" href="/create">Game Studio</a>
          </section>
        </div>}
        <SponsorLayer />
      </main>
    </MatchLayout>
  );
}
