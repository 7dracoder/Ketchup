// The match conversation and the difficulty meter, shared by every game.
//
// The game's socket is tapped (`tapped`), so whatever the game sends and the
// agents send back lands here without each game wiring it: `setup` starts a
// match, `round_end` moves the win share, and a `strategy_update` carries the
// meter the server counted (`difficulty`, see agents/docs/api.md). The game
// adds its own rival lines with `rivalSays`.

import { useSyncExternalStore } from 'react';

export interface ChatEntry { id: number; kind: 'rival' | 'note'; text: string; round?: number; /** ms since the match began */ at: number }
export interface Meter {
  /** 0-100: how hard the rival plays this player now. 50 is the play the match started with. */
  level: number;
  was: number;
  move: 'up' | 'down' | 'hold';
  why: string;
  /** the player's share of the last rounds the fair band reads, 0-1 */
  share: number;
  won: number;
  of: number;
  band: [number, number];
  /** server: counted by the adapter; start: no update yet */
  from: 'server' | 'start';
}
export interface Feed { entries: ChatEntry[]; meter: Meter; adapting: boolean; started: number; round: number }

const WINDOW = 8; // the fair band's window (NPC_FAIR_WINDOW_ROUNDS); the server's own count replaces this on each update
const BAND: [number, number] = [0.4, 0.6];
const START: Meter = { level: 50, was: 50, move: 'hold', why: '', share: 0.5, won: 0, of: 0, band: BAND, from: 'start' };
const MAX_ENTRIES = 200;

let feed: Feed = { entries: [], meter: START, adapting: false, started: Date.now(), round: 0 };
let matchId = '';
let winners: string[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function set(next: Partial<Feed>) {
  feed = { ...feed, ...next };
  listeners.forEach((listener) => listener());
}

function add(kind: ChatEntry['kind'], text: string) {
  const last = feed.entries[feed.entries.length - 1];
  if (!text || (last && last.text === text && last.kind === kind)) return;
  const entry = { id: nextId++, kind, text, round: feed.round || undefined, at: Date.now() - feed.started };
  set({ entries: [...feed.entries, entry].slice(-MAX_ENTRIES) });
}

/** A rival line from the game: its own local line, or the AI line that came back. */
export function rivalSays(text: string) {
  add('rival', text);
}

function windowShare(): Pick<Meter, 'share' | 'won' | 'of'> {
  const latest = winners.slice(-WINDOW);
  const won = latest.filter((winner) => winner === 'player').length;
  return { won, of: latest.length, share: (won + 0.5 * (WINDOW - latest.length)) / WINDOW };
}

function outgoing(message: Record<string, unknown>) {
  if (message.type === 'setup' && typeof message.match_id === 'string' && message.match_id !== matchId) {
    if (matchId && feed.entries.length) add('note', 'New match. The rival starts from its first play again.');
    matchId = message.match_id;
    winners = [];
    set({ meter: START, started: Date.now(), round: 0 });
  } else if (message.type === 'event' && typeof message.round === 'number') {
    if (message.round !== feed.round) set({ round: message.round });
  } else if (message.type === 'round_end' && typeof message.winner === 'string') {
    winners.push(message.winner);
    set({ meter: { ...feed.meter, ...windowShare() }, round: typeof message.round === 'number' ? message.round : feed.round });
  }
}

interface Difficulty { level: number; was: number; move: Meter['move']; why?: string; player_share: number; won: number; of: number; band?: [number, number] }

function incoming(message: Record<string, unknown>) {
  if (message.type === 'ready') set({ adapting: true });
  if (message.type !== 'strategy_update') return;
  const meter = message.difficulty as Difficulty | undefined;
  if (meter && typeof meter.level === 'number') {
    set({
      adapting: true,
      meter: { level: meter.level, was: meter.was, move: meter.move, why: meter.why ?? '', share: meter.player_share,
        won: meter.won, of: meter.of, band: meter.band ?? BAND, from: 'server' },
    });
  }
  const plan = Array.isArray(message.plan) ? message.plan.filter((line): line is string => typeof line === 'string') : [];
  if (Array.isArray(message.changes) && message.changes.length && plan[0]) {
    add('note', `${meter?.move === 'down' ? 'Rival eased' : 'Rival adapted'}: ${plan[0]}`);
  }
}

function parse(data: unknown): Record<string, unknown> | null {
  try {
    const value = typeof data === 'string' ? JSON.parse(data) : data;
    return value && typeof value === 'object' ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

interface SocketLike {
  readyState: number;
  onopen: ((event?: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event?: unknown) => void) | null;
  onerror: ((event?: unknown) => void) | null;
  send(data: string): void;
  close(code?: number): void;
}

/** The same socket, with what passes through it copied into the feed. */
export function tapped<T>(Inner: new (url: string) => T): new (url: string) => T {
  class Tapped {
    onopen: SocketLike['onopen'] = null;
    onmessage: SocketLike['onmessage'] = null;
    onclose: SocketLike['onclose'] = null;
    onerror: SocketLike['onerror'] = null;
    private inner: SocketLike;
    constructor(url: string) {
      this.inner = new Inner(url) as unknown as SocketLike;
      this.inner.onopen = (event) => this.onopen?.(event);
      this.inner.onclose = (event) => this.onclose?.(event);
      this.inner.onerror = (event) => this.onerror?.(event);
      this.inner.onmessage = (event) => {
        const message = parse(event.data);
        if (message) incoming(message);
        this.onmessage?.(event);
      };
    }
    get readyState() { return this.inner.readyState; }
    send(data: string) {
      const message = parse(data);
      if (message) outgoing(message);
      this.inner.send(data);
    }
    close(code?: number) { this.inner.close(code); }
  }
  return Tapped as unknown as new (url: string) => T;
}

export function useRivalFeed(): Feed {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => feed);
}
