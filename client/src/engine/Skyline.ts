import { zone, type Controls, type Outcome, type Pace } from './ThreeArcade';

export const HEAT_SECONDS = 20;

abstract class Challenge {
  seconds = 0;
  playerScore = 0;
  rivalScore = 0;
  outcome: Outcome | null = null;
  effect = '';
  protected effectUntil = 0;
  x = 0;

  constructor(readonly round: number, private pace: Pace, private factor: number) {}

  protected advance(dt: number, target: number) {
    this.seconds = Math.min(HEAT_SECONDS, this.seconds + dt);
    if (this.seconds > this.effectUntil) this.effect = '';
    const t = this.seconds / HEAT_SECONDS;
    const lead = this.pace === 'fast_start' ? 1 : this.pace === 'late_charge' ? -1 : 0;
    this.rivalScore = Math.floor((t + lead * .12 * Math.sin(Math.PI * t)) * (target + this.round - 1) * this.factor);
    if (t === 1) {
      this.outcome = this.playerScore === this.rivalScore ? 'none' : this.playerScore > this.rivalScore ? 'player' : 'rival';
    }
  }
}

export class StackHeat extends Challenge {
  readonly kind = 'sky-stack';
  floors = [{ x: 0, width: 4 }];
  private start = 0;
  private direction = 1;
  private dropping = false;
  get top() { return this.floors[this.floors.length - 1]; }
  get age() { return this.seconds - this.start; }

  drop() {
    if (this.age >= .25 && !this.outcome) this.dropping = true;
  }

  step(dt: number, _input: Controls) {
    if (this.outcome) return null;
    this.advance(dt, 14);
    if (this.outcome) return null;
    const { x, width } = this.top;
    const speed = 2 + Math.min(2, this.floors.length * .1);
    this.x = x + this.direction * 3.1 * Math.cos(this.age * speed);
    if (!this.dropping) return null;
    this.dropping = false;
    const error = Math.abs(this.x - x);
    const result = error < .28 ? 'perfect' : error < width * .75 ? 'landed' : 'miss';
    if (result !== 'miss') {
      this.playerScore += result === 'perfect' ? 2 : 1;
      this.floors.push(result === 'perfect' ? { x, width: Math.min(4, width + .4) }
        : { x: (x + this.x) / 2, width: Math.max(1.6, width - error * .5) });
    }
    this.effect = result === 'perfect' ? 'Perfect +2' : result === 'landed' ? 'Floor +1' : 'Miss';
    this.effectUntil = this.seconds + .55;
    this.start = this.seconds;
    this.direction *= -1;
    return { name: 'drop', data: { lane: zone(this.x - x), result } };
  }
}

export class RunHeat extends Challenge {
  readonly kind = 'dash-run';
  readonly gates = Array.from({ length: 18 }, (_, i) => ({
    distance: 18 + i * 12, x: ((i * 2 + Math.floor(i / 3) + this.round) % 3 - 1) * 3,
    hurdle: i % 3 === 2,
  }));
  lane = 0;
  jump = 0;
  passed = 0;
  private takeoff = -1;
  get distance() { return this.seconds * 12; }

  move(key: keyof Controls) {
    if (key === 'up' && this.jump === 0) this.takeoff = this.seconds;
    if (key === 'left' || key === 'right') this.lane = Math.max(-1, Math.min(1, this.lane + (key === 'left' ? -1 : 1)));
  }

  step(dt: number, _input: Controls) {
    if (this.outcome) return null;
    this.advance(dt, 9);
    this.x += Math.max(-18 * dt, Math.min(18 * dt, this.lane * 3 - this.x));
    this.jump = 2.1 * Math.sin(Math.PI * Math.min(1, (this.seconds - this.takeoff) / .8));
    if (this.seconds - this.takeoff >= .8) this.jump = 0;
    const gate = this.gates[this.passed];
    if (!gate || this.distance < gate.distance) return null;
    this.passed++;
    const result = gate.hurdle && this.jump < .85 ? 'hit' : Math.abs(this.x - gate.x) < 1.1 ? 'collected' : 'miss';
    if (result === 'collected') this.playerScore++;
    this.effect = result === 'collected' ? '+1' : result === 'hit' ? 'Jump earlier' : '';
    this.effectUntil = this.seconds + .55;
    return { name: 'gate', data: { lane: zone(this.x), result } };
  }
}
