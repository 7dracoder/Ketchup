// Game Studio's generic engine: runs any made game from its spec, with no UI, so it stays testable.
// The server repairs every spec (agents/server/contract.py `check_game_spec`) before a client sees it.
import art from '../../../agents/server/game_art.json';

export type Mode = 'runner' | 'dodge' | 'arena' | 'timing';
export type Role = 'hazard' | 'pickup';
export type Difficulty = 'relaxed' | 'standard' | 'expert';
export type ThemeName = keyof typeof art.themes;
export type ShapeName = keyof typeof art.shapes;
export interface Entity { id: string; name: string; role: Role; shape: ShapeName; points: number; rate: number; speed: number; size: number }
export interface MadeSpec {
  version: 2; title: string; tagline: string; mode: Mode; theme: ThemeName;
  rounds: number; seconds: number; difficulty: Difficulty;
  player: { name: string; shape: ShapeName }; rival: { name: string; shape: ShapeName };
  action: { kind: 'jump' | 'shoot' | 'dash' | 'tap'; label: string };
  entities: Entity[];
  goal: { kind: 'score' | 'distance'; label: string };
}
export interface MadeGame { id: string; spec: MadeSpec; setup: Record<string, unknown>; cover: string; created?: number; mine?: boolean }

export const SHAPES = art.shapes as Record<ShapeName, string>;
export const THEMES = art.themes;
export const PACES = ['steady', 'fast_start', 'late_push'] as const;
export const RISKS = ['safe', 'greedy'] as const;
export type Pace = (typeof PACES)[number];
export type Risk = (typeof RISKS)[number];
export type Controls = { left: boolean; right: boolean; up: boolean; down: boolean; action: boolean };
export type Outcome = 'player' | 'rival' | 'none';
export type MadeEvent = { name: 'move' | 'pickup' | 'hit' | 'action'; data: Record<string, string> };
export type Thing = { kind: Entity; x: number; y: number; vx: number; vy: number; r: number; alive: boolean };

export const WIDTH = 100;
export const HEIGHT = 56;
export const GROUND = 46;
const FACTOR: Record<Difficulty, number> = { relaxed: .78, standard: 1, expert: 1.2 };
const RUN_SPEED = 14;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const zoneOf = (x: number) => x < WIDTH / 3 ? 'left' : x > WIDTH * 2 / 3 ? 'right' : 'middle';

/** How much harder or softer the rival plays at this moment of the round. */
export function paceAt(pace: Pace, progress: number) {
  if (pace === 'fast_start') return progress < .45 ? 1.25 : .82;
  if (pace === 'late_push') return progress < .55 ? .82 : 1.25;
  return 1;
}

/** One round of a made game. `step` moves it on and returns what the player did, for the rival's adapter. */
export class MadeRound {
  readonly spec: MadeSpec;
  readonly pickups: Entity[];
  readonly hazards: Entity[];
  readonly factor: number;
  time = 0;
  player = { x: 20, y: GROUND, vy: 0, score: 0, hurt: 0, dash: 0, cooldown: 0 };
  rival = { x: 80, y: 20, score: 0, target: -1 };
  distance = 0;
  rivalDistance = 0;
  trackLength = 0;
  things: Thing[] = [];
  shots: { x: number; y: number }[] = [];
  outcome: Outcome | null = null;
  flash: { text: string; good: boolean; at: number } | null = null;
  // timing mode
  needle = 0;
  order: { kind: Entity; centre: number; width: number; burn: [number, number] | null; left: number } | null = null;
  orders = 0;
  private spawnClock = new Map<string, number>();
  private rivalBank = 0;
  private nextSample = 0;
  private wasAction = false;
  private random: () => number;

  constructor(spec: MadeSpec, readonly round: number, readonly pace: Pace = 'steady', readonly risk: Risk = 'safe', seed = round * 7919) {
    this.spec = spec;
    this.pickups = spec.entities.filter(e => e.role === 'pickup');
    this.hazards = spec.entities.filter(e => e.role === 'hazard');
    this.factor = FACTOR[spec.difficulty] ?? 1;
    let state = seed || 1;
    this.random = () => { state = (state * 16807) % 2147483647; return state / 2147483647; };
    if (spec.mode === 'dodge') this.player = { ...this.player, x: 50, y: HEIGHT - 6 };
    if (spec.mode === 'arena') this.player = { ...this.player, x: 20, y: HEIGHT / 2 };
    this.trackLength = spec.seconds * RUN_SPEED * .92;
    if (spec.mode === 'arena') for (let i = 0; i < 4; i++) this.spawn(this.pickups[i % this.pickups.length]);
    if (spec.mode === 'timing') this.nextOrder();
  }

  get progress() { return clamp(this.time / this.spec.seconds, 0, 1); }
  get left() { return Math.max(0, this.spec.seconds - this.time); }

  /** Points per second a decent player earns here; the simulated rivals aim for the same. */
  private expectedRate() {
    const gain = this.pickups.reduce((sum, e) => sum + e.rate * e.points, 0);
    return this.spec.mode === 'dodge' ? gain * .5 + this.hazards.reduce((s, e) => s + e.rate, 0) * .35 : gain * .48;
  }

  private spawn(kind: Entity) {
    const r = 2.2 * kind.size;
    const { mode } = this.spec;
    let thing: Thing;
    if (mode === 'runner') {
      const air = kind.role === 'pickup' && this.random() < .5;
      thing = { kind, x: WIDTH + r, y: air ? GROUND - 11 - this.random() * 6 : GROUND - r, vx: -RUN_SPEED * (1 + (kind.speed - 1) * .3), vy: 0, r, alive: true };
    } else if (mode === 'dodge') {
      thing = { kind, x: 6 + this.random() * (WIDTH - 12), y: -r, vx: (this.random() - .5) * 4, vy: (9 + this.random() * 5) * kind.speed * this.factor, r, alive: true };
    } else {
      const angle = this.random() * Math.PI * 2;
      const speed = kind.role === 'hazard' ? 7 * kind.speed : 0;
      thing = { kind, x: 8 + this.random() * (WIDTH - 16), y: 8 + this.random() * (HEIGHT - 16), vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, r, alive: true };
    }
    this.things.push(thing);
  }

  private nextOrder() {
    const kind = this.pickups[this.orders % this.pickups.length];
    const width = clamp(.09 * kind.size / this.factor, .04, .2);
    const centre = .2 + this.random() * .6;
    const hazard = this.hazards[this.orders % Math.max(1, this.hazards.length)];
    const burnAt = centre > .5 ? centre - width - .14 : centre + width + .04;
    this.order = { kind, centre, width, burn: hazard ? [burnAt, burnAt + .1] : null, left: 3.4 / Math.max(.6, kind.speed) };
    this.orders++;
  }

  private award(points: number, label: string) {
    this.player.score = Math.max(0, this.player.score + points);
    this.flash = { text: `${points > 0 ? '+' : ''}${points} ${label}`, good: points > 0, at: this.time };
  }

  step(dt: number, input: Controls): MadeEvent[] {
    if (this.outcome) return [];
    const events: MadeEvent[] = [];
    const pressed = input.action && !this.wasAction;
    this.wasAction = input.action;
    this.time += dt;
    const p = this.player;
    p.hurt = Math.max(0, p.hurt - dt);
    p.cooldown = Math.max(0, p.cooldown - dt);
    p.dash = Math.max(0, p.dash - dt);
    const { mode } = this.spec;

    // Spawning: every kind on its own clock.
    if (mode !== 'timing') {
      for (const kind of this.spec.entities) {
        if (mode === 'arena' && kind.role === 'pickup' && this.things.filter(t => t.alive && t.kind.role === 'pickup').length >= 5) continue;
        if (mode === 'arena' && kind.role === 'hazard' && this.things.filter(t => t.alive && t.kind === kind).length >= 2 + this.round % 2) continue;
        const clock = (this.spawnClock.get(kind.id) ?? this.random()) - dt * kind.rate * (mode === 'arena' && kind.role === 'pickup' ? 1.6 : 1);
        if (clock <= 0) { this.spawn(kind); this.spawnClock.set(kind.id, 1 + this.random() * .6); }
        else this.spawnClock.set(kind.id, clock);
      }
    }

    if (mode === 'runner') {
      if (pressed && p.y >= GROUND - .01) { p.vy = -34; events.push({ name: 'action', data: { timing: this.jumpTiming(), zone: 'middle' } }); }
      p.vy += 95 * dt;
      p.y = Math.min(GROUND, p.y + p.vy * dt);
      if (p.y >= GROUND) p.vy = 0;
      const speed = RUN_SPEED * (p.hurt > 0 ? .55 : p.dash > 0 ? 1.35 : 1);
      this.distance += speed * dt;
      const rivalSpeed = RUN_SPEED * .96 * this.factor * paceAt(this.pace, this.progress) * (this.risk === 'greedy' ? (this.random() < .02 ? .2 : 1.05) : 1);
      this.rivalDistance += rivalSpeed * dt;
    } else if (mode === 'dodge') {
      const speed = 42 * (p.dash > 0 ? 1.8 : 1);
      p.x = clamp(p.x + (Number(input.right) - Number(input.left)) * speed * dt, 4, WIDTH - 4);
      p.y = clamp(p.y + (Number(input.down) - Number(input.up)) * speed * .6 * dt, HEIGHT * .55, HEIGHT - 4);
      if (pressed) {
        if (this.spec.action.kind === 'shoot') this.shots.push({ x: p.x, y: p.y - 3 });
        else if (p.cooldown <= 0) { p.dash = .35; p.cooldown = 1.2; }
        events.push({ name: 'action', data: { timing: 'on_time', zone: zoneOf(p.x) } });
      }
      for (const shot of this.shots) shot.y -= 70 * dt;
      this.shots = this.shots.filter(s => s.y > -4);
    } else if (mode === 'arena') {
      if (pressed && p.cooldown <= 0) { p.dash = .4; p.cooldown = 1.4; events.push({ name: 'action', data: { timing: 'on_time', zone: zoneOf(p.x) } }); }
      const speed = 30 * (p.dash > 0 ? 2 : 1) * (p.hurt > 0 ? .6 : 1);
      p.x = clamp(p.x + (Number(input.right) - Number(input.left)) * speed * dt, 3, WIDTH - 3);
      p.y = clamp(p.y + (Number(input.down) - Number(input.up)) * speed * dt, 3, HEIGHT - 3);
      this.moveRival(dt);
    } else {
      this.stepTiming(dt, pressed, events);
    }

    // Things move, touch, and leave.
    for (const t of this.things) {
      if (!t.alive) continue;
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      if (mode === 'arena' && t.kind.role === 'hazard') {
        if (t.x < t.r || t.x > WIDTH - t.r) t.vx *= -1;
        if (t.y < t.r || t.y > HEIGHT - t.r) t.vy *= -1;
      }
      if (t.x < -8 || t.y > HEIGHT + 8) { t.alive = false; continue; }
      if (mode === 'dodge' && t.kind.role === 'hazard') {
        const shot = this.shots.find(s => Math.hypot(s.x - t.x, s.y - t.y) < t.r + 1.2);
        if (shot) { t.alive = false; shot.y = -10; this.award(1, t.kind.name); events.push({ name: 'action', data: { timing: 'on_time', zone: zoneOf(t.x) } }); continue; }
      }
      const reach = mode === 'runner' ? 3 : 2.6;
      const py = mode === 'runner' ? p.y - 3 : p.y;
      if (Math.hypot(t.x - p.x, t.y - py) < t.r + reach) {
        if (t.kind.role === 'pickup') {
          t.alive = false;
          this.award(t.kind.points, t.kind.name);
          if (mode === 'runner') p.dash = .6;
          events.push({ name: 'pickup', data: { kind: t.kind.id, zone: zoneOf(t.x) } });
        } else if (p.hurt <= 0) {
          if (mode !== 'arena') t.alive = false;
          p.hurt = 1;
          this.award(t.kind.points, t.kind.name);
          events.push({ name: 'hit', data: { kind: t.kind.id, zone: zoneOf(t.x) } });
        }
      }
      if (mode === 'arena' && t.alive && t.kind.role === 'pickup' && Math.hypot(t.x - this.rival.x, t.y - this.rival.y) < t.r + 2.6) {
        t.alive = false;
        this.rival.score += t.kind.points;
      }
    }
    this.things = this.things.filter(t => t.alive);

    // Simulated rivals bank points at the rate a decent player would, bent by pace and risk.
    if (mode === 'runner' || mode === 'dodge') {
      const greedy = this.risk === 'greedy';
      this.rivalBank += this.expectedRate() * this.factor * paceAt(this.pace, this.progress) * (greedy ? 1.18 : 1) * dt * (.6 + this.random() * .8);
      if (greedy && this.random() < dt * .25 && this.hazards[0]) this.rivalBank += this.hazards[0].points;
      while (this.rivalBank >= 1) { this.rival.score++; this.rivalBank--; }
      this.rivalBank = Math.max(-2, this.rivalBank);
    }

    if (this.time >= this.nextSample) {
      this.nextSample = this.time + .8;
      events.push({ name: 'move', data: { zone: zoneOf(mode === 'timing' ? this.needle * WIDTH : p.x) } });
    }

    const distanceRace = mode === 'runner' && this.spec.goal.kind === 'distance';
    if (distanceRace && Math.max(this.distance, this.rivalDistance) >= this.trackLength) {
      this.outcome = Math.abs(this.distance - this.rivalDistance) < .3 ? 'none' : this.distance > this.rivalDistance ? 'player' : 'rival';
    } else if (this.time >= this.spec.seconds) {
      const [mine, theirs] = distanceRace ? [this.distance, this.rivalDistance] : [p.score, this.rival.score];
      this.outcome = Math.abs(mine - theirs) < (distanceRace ? .3 : .5) ? 'none' : mine > theirs ? 'player' : 'rival';
    }
    return events;
  }

  private jumpTiming() {
    const next = this.things.filter(t => t.kind.role === 'hazard' && t.x > this.player.x).sort((a, b) => a.x - b.x)[0];
    if (!next) return 'early';
    const gap = next.x - this.player.x;
    return gap > 16 ? 'early' : gap < 5 ? 'late' : 'on_time';
  }

  private moveRival(dt: number) {
    const r = this.rival;
    const pickups = this.things.filter(t => t.alive && t.kind.role === 'pickup');
    const danger = (t: Thing) => this.things.some(h => h.kind.role === 'hazard' && Math.hypot(h.x - t.x, h.y - t.y) < 9);
    const score = (t: Thing) => this.risk === 'greedy' ? -t.kind.points * 30 + Math.hypot(t.x - r.x, t.y - r.y)
      : Math.hypot(t.x - r.x, t.y - r.y) + (danger(t) ? 40 : 0);
    const target = pickups.sort((a, b) => score(a) - score(b))[0];
    if (!target) return;
    const speed = 22 * this.factor * paceAt(this.pace, this.progress);
    const angle = Math.atan2(target.y - r.y, target.x - r.x);
    r.x = clamp(r.x + Math.cos(angle) * speed * dt, 3, WIDTH - 3);
    r.y = clamp(r.y + Math.sin(angle) * speed * dt, 3, HEIGHT - 3);
    const hit = this.things.find(h => h.kind.role === 'hazard' && Math.hypot(h.x - r.x, h.y - r.y) < h.r + 2);
    if (hit && this.random() < dt * 4) r.score = Math.max(0, r.score + hit.kind.points);
  }

  private stepTiming(dt: number, pressed: boolean, events: MadeEvent[]) {
    const order = this.order;
    if (!order) return;
    const sweep = (.55 + order.kind.speed * .25) * this.factor;
    this.needle = (Math.sin(this.time * sweep * Math.PI) + 1) / 2;
    order.left -= dt;
    // The rival works its own station: a hit chance per order, bent by pace and risk.
    this.rivalBank += dt / (3.4 / Math.max(.6, order.kind.speed));
    if (this.rivalBank >= 1) {
      this.rivalBank--;
      const chance = clamp(.58 * this.factor * paceAt(this.pace, this.progress), .1, .95);
      const roll = this.random();
      if (roll < chance * (this.risk === 'greedy' ? .55 : .3)) this.rival.score += order.kind.points * 2;
      else if (roll < chance) this.rival.score += order.kind.points;
      else if (this.risk === 'greedy' && this.hazards[0]) this.rival.score = Math.max(0, this.rival.score + this.hazards[0].points);
    }
    if (pressed) {
      const off = this.needle - order.centre;
      const zone = zoneOf(this.needle * WIDTH);
      if (Math.abs(off) <= order.width) {
        const perfect = Math.abs(off) <= order.width * .35;
        this.award(order.kind.points * (perfect ? 2 : 1), perfect ? 'Perfect' : order.kind.name);
        events.push({ name: 'pickup', data: { kind: order.kind.id, zone } });
        events.push({ name: 'action', data: { timing: 'on_time', zone } });
      } else {
        const burnt = order.burn && this.needle >= order.burn[0] && this.needle <= order.burn[1];
        const hazard = this.hazards[(this.orders - 1) % Math.max(1, this.hazards.length)];
        if (burnt && hazard) {
          this.award(hazard.points, hazard.name);
          events.push({ name: 'hit', data: { kind: hazard.id, zone } });
        } else this.flash = { text: 'Missed', good: false, at: this.time };
        events.push({ name: 'action', data: { timing: off < 0 ? 'early' : 'late', zone } });
      }
      this.nextOrder();
    } else if (order.left <= 0) {
      this.flash = { text: 'Too slow', good: false, at: this.time };
      events.push({ name: 'action', data: { timing: 'late', zone: 'middle' } });
      this.nextOrder();
    }
  }
}

export function parseMadeGame(value: unknown): MadeGame | undefined {
  if (!value || typeof value !== 'object') return;
  const game = value as MadeGame;
  if (typeof game.id !== 'string' || !/^made-[a-z0-9]{10}$/.test(game.id) || !game.spec || game.spec.version !== 2) return;
  if (!['runner', 'dodge', 'arena', 'timing'].includes(game.spec.mode) || !Array.isArray(game.spec.entities)) return;
  return game;
}

/** Each game's link: the made-game page reads the spec from the server. */
export const madeGameLink = (id: string) => `/made?g=${encodeURIComponent(id)}`;
