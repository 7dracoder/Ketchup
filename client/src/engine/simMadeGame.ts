// Headless check of the made-game engine: a simple scripted player against the rival in each mode.
// Run: npx tsx src/engine/simMadeGame.ts
import { MadeRound, PACES, RISKS, type Controls, type MadeSpec } from './MadeGame';

const base = { version: 2, tagline: 't', theme: 'dusk', rounds: 3, seconds: 30, difficulty: 'standard',
  player: { name: 'You', shape: 'runner' }, rival: { name: 'R', shape: 'runner' }, goal: { kind: 'score', label: 'Points' } } as const;
const entities = [
  { id: 'coin', name: 'Coin', role: 'pickup', shape: 'coin', points: 2, rate: 1.2, speed: 1, size: 1 },
  { id: 'rock', name: 'Rock', role: 'hazard', shape: 'rock', points: -1, rate: 1, speed: 1, size: 1 },
] as const;
const specs: MadeSpec[] = [
  { ...base, title: 'Run', mode: 'runner', action: { kind: 'jump', label: 'Jump' }, entities: [...entities] } as unknown as MadeSpec,
  { ...base, title: 'Run race', mode: 'runner', goal: { kind: 'distance', label: 'Finish' }, action: { kind: 'jump', label: 'Jump' }, entities: [...entities] } as unknown as MadeSpec,
  { ...base, title: 'Dodge', mode: 'dodge', action: { kind: 'shoot', label: 'Fire' }, entities: [...entities] } as unknown as MadeSpec,
  { ...base, title: 'Arena', mode: 'arena', action: { kind: 'dash', label: 'Dash' }, entities: [...entities] } as unknown as MadeSpec,
  { ...base, title: 'Cook', mode: 'timing', action: { kind: 'tap', label: 'Tap' }, entities: [...entities] } as unknown as MadeSpec,
];

/** A fair, not perfect, player: reacts to what is near with a small delay. */
function bot(game: MadeRound, t: number): Controls {
  const c: Controls = { left: false, right: false, up: false, down: false, action: false };
  const p = game.player;
  if (game.spec.mode === 'runner') {
    const next = game.things.filter(x => x.x > p.x).sort((a, b) => a.x - b.x)[0];
    c.action = !!next && (next.kind.role === 'hazard' ? next.x - p.x < 9 : next.y < 40 && next.x - p.x < 6) && Math.floor(t * 10) % 2 === 0;
  } else if (game.spec.mode === 'timing') {
    const o = game.order!;
    c.action = Math.abs(game.needle - o.centre) < o.width * .8 && Math.floor(t * 10) % 2 === 0;
  } else {
    const target = game.things.filter(x => x.kind.role === 'pickup').sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    if (target) { c.left = target.x < p.x - 1; c.right = target.x > p.x + 1; if (game.spec.mode === 'arena') { c.up = target.y < p.y - 1; c.down = target.y > p.y + 1; } }
    c.action = Math.floor(t * 4) % 2 === 0;
  }
  return c;
}

for (const spec of specs) {
  const tally = { player: 0, rival: 0, none: 0 };
  const scores: string[] = [];
  for (let n = 0; n < 40; n++) {
    const game = new MadeRound(spec, 1 + n % 3, PACES[n % 3], RISKS[n % 2], 1000 + n * 77);
    let t = 0;
    while (!game.outcome && t < 200) { game.step(1 / 60, bot(game, t)); t += 1 / 60; }
    tally[game.outcome ?? 'none']++;
    if (n < 4) scores.push(spec.goal.kind === 'distance' ? `${game.distance.toFixed(0)}/${game.rivalDistance.toFixed(0)}` : `${game.player.score}-${game.rival.score}`);
  }
  console.log(spec.title.padEnd(9), JSON.stringify(tally), scores.join(' '));
}
