export type Controls = { left: boolean; right: boolean; up: boolean; down: boolean };
export type Outcome = 'player' | 'rival' | 'none';
export type Zone = 'left' | 'middle' | 'right';
export type Point = { x: number; z: number };
export type Pace = 'balanced' | 'fast_start' | 'late_charge';
export type Route = 'nearest' | 'contest' | 'wide';
export type GameEvent = { name: 'drive' | 'pickup'; data: Record<string, string> };

function clamp(value: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, value));
}

export function zone(x: number): Zone {
  return x < -1.4 ? 'left' : x > 1.4 ? 'right' : 'middle';
}

export const SECTOR_LENGTH = 310;
export const TRACK_LENGTH = SECTOR_LENGTH * 3;
const LANES = [-4, 0, 4];
export type RoadMarker = { distance: number; barrier: number; boost: number };

export function roadMarkers(round: number): RoadMarker[] {
  return Array.from({ length: 3 }, (_, sector) => {
    const count = [8, 9, 10][sector];
    return Array.from({ length: count }, (_, index) => {
      const lane = (index * 2 + Math.floor(index / 3) + sector + round) % 3;
      return {
        distance: sector * SECTOR_LENGTH + 32 + index * (SECTOR_LENGTH - 60) / (count - 1),
        barrier: LANES[lane],
        boost: LANES[(lane + 1 + (index + sector) % 2) % 3],
      };
    });
  }).flat();
}

export class DriftHeat {
  readonly kind = 'neon-drift';
  readonly markers: RoadMarker[];
  x = 0;
  distance = 0;
  rivalDistance = 0;
  rivalX = 4;
  speed = 22;
  lateralSpeed = 0;
  seconds = 0;
  boosts = 0;
  hits = 0;
  outcome: Outcome | null = null;
  effect: 'boost' | 'hit' | null = null;
  private effectUntil = 0;
  private nextSample = 0;
  private nextMarker = 0;

  constructor(readonly round: number, private pace: Pace, private rivalFactor = 1) {
    this.markers = roadMarkers(round);
  }

  step(dt: number, input: Controls): GameEvent | null {
    if (this.outcome !== null) return null;
    this.seconds += dt;
    if (this.seconds > this.effectUntil) this.effect = null;
    const steer = Number(input.right) - Number(input.left);
    this.lateralSpeed += (steer * 12 - this.lateralSpeed) * (1 - Math.exp(-dt * 9));
    this.x = clamp(this.x + this.lateralSpeed * dt, -5.3, 5.3);
    const target = input.down ? 13 : this.effect === 'boost' ? 45 : 31;
    this.speed += (target - this.speed) * Math.min(1, dt * 2);
    const speedBeforeLine = this.speed;
    const playerBeforeLine = this.distance;
    const rivalBeforeLine = this.rivalDistance;
    const stretch = this.rivalDistance / TRACK_LENGTH;
    const pace = this.pace === 'fast_start' ? (stretch < .45 ? 39 : 33)
      : this.pace === 'late_charge' ? (stretch < .55 ? 32.5 : 40) : 35.7;
    const rivalSpeed = pace * this.rivalFactor;
    this.distance += this.speed * dt;
    this.rivalDistance += rivalSpeed * dt;
    const rivalTarget = 3.1 * Math.cos(this.rivalDistance * .035 + this.round);
    this.rivalX += (rivalTarget - this.rivalX) * dt * 2;
    const marker = this.markers[this.nextMarker];
    if (marker && this.distance >= marker.distance) {
      this.nextMarker++;
      if (Math.abs(this.x - marker.barrier) < 1.35) {
        this.speed *= .48;
        this.hits++;
        this.effect = 'hit';
        this.effectUntil = this.seconds + .7;
      } else if (Math.abs(this.x - marker.boost) < 1.45) {
        this.speed = 43;
        this.boosts++;
        this.effect = 'boost';
        this.effectUntil = this.seconds + 1.4;
      }
    }
    if (Math.max(this.distance, this.rivalDistance) >= TRACK_LENGTH) {
      const you = (TRACK_LENGTH - playerBeforeLine) / speedBeforeLine;
      const rival = (TRACK_LENGTH - rivalBeforeLine) / rivalSpeed;
      this.outcome = Math.abs(you - rival) < .011 ? 'none' : you < rival ? 'player' : 'rival';
    }
    if (this.seconds >= this.nextSample) {
      this.nextSample = this.seconds + .7;
      return { name: 'drive', data: { lane: zone(this.x), pedal: input.down ? 'brake' : 'coast' } };
    }
    return null;
  }
}

export const ARENA_LIMIT = 9;
export const ORB_TARGET = 5;
export const ORB_SECONDS = 24;
type Orb = Point & { collected: boolean };
const FORMATION: Point[] = [
  { x: -5, z: -5 }, { x: 0, z: -6.5 }, { x: 5, z: -5 },
  { x: -6.5, z: 0 }, { x: 0, z: 0 }, { x: 6.5, z: 0 },
  { x: -5, z: 5 }, { x: 0, z: 6.5 }, { x: 5, z: 5 },
];

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export class OrbHeat {
  readonly kind = 'orb-rush';
  readonly orbs: Orb[];
  readonly player: Point = { x: -6, z: 3 };
  readonly rival: Point = { x: 6, z: -3 };
  seconds = 0;
  playerScore = 0;
  rivalScore = 0;
  heading = 0;
  rivalHeading = Math.PI;
  outcome: Outcome | null = null;
  private target: Orb | undefined;
  private retargetAt = 0;

  constructor(readonly round: number, private route: Route, private rivalFactor = 1) {
    this.orbs = FORMATION.map(({ x, z }, index) => ({
      x: x + Math.sin(index * 3 + round) * .8,
      z: z + Math.cos(index * 2 + round) * .8,
      collected: false,
    }));
  }

  step(dt: number, input: Controls): GameEvent | null {
    if (this.outcome !== null) return null;
    this.seconds += dt;
    const x = Number(input.right) - Number(input.left);
    const z = Number(input.down) - Number(input.up);
    const magnitude = Math.hypot(x, z);
    if (magnitude) {
      this.heading = Math.atan2(-x, -z);
      this.player.x = clamp(this.player.x + x / magnitude * 6.1 * dt, -ARENA_LIMIT, ARENA_LIMIT);
      this.player.z = clamp(this.player.z + z / magnitude * 6.1 * dt, -ARENA_LIMIT, ARENA_LIMIT);
    }

    if (this.seconds >= this.retargetAt || this.target?.collected) {
      let priority = Infinity;
      this.target = undefined;
      for (const orb of this.orbs) {
        if (orb.collected) continue;
        const extra = this.route === 'contest' ? distance(this.player, orb) * .42
          : this.route === 'wide' ? -Math.hypot(orb.x, orb.z) * .55 : 0;
        const value = distance(this.rival, orb) + extra;
        if (value >= priority) continue;
        priority = value;
        this.target = orb;
      }
      this.retargetAt = this.seconds + .65;
    }
    if (this.target) {
      const x = this.target.x - this.rival.x;
      const z = this.target.z - this.rival.z;
      const magnitude = Math.hypot(x, z);
      if (magnitude > 0) {
        const step = Math.min(magnitude, 3.7 * this.rivalFactor * dt);
        this.rival.x += x / magnitude * step;
        this.rival.z += z / magnitude * step;
        this.rivalHeading = Math.atan2(-x, -z);
      }
    }

    let event: GameEvent | null = null;
    for (const orb of this.orbs) {
      if (orb.collected) continue;
      const playerDist = distance(this.player, orb);
      const rivalDist = distance(this.rival, orb);
      if (Math.min(playerDist, rivalDist) > .95) continue;
      orb.collected = true;
      if (playerDist <= rivalDist) {
        this.playerScore++;
        event = { name: 'pickup', data: { zone: zone(orb.x) } };
      } else {
        this.rivalScore++;
      }
    }
    if (Math.max(this.playerScore, this.rivalScore) >= ORB_TARGET || this.seconds >= ORB_SECONDS) {
      this.outcome = this.playerScore === this.rivalScore ? 'none' : this.playerScore > this.rivalScore ? 'player' : 'rival';
    }
    return event;
  }
}
