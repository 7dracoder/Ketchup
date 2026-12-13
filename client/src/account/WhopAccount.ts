// Player sign-in with Google or Whop.
//
// The agent server runs the OAuth flow. It sends the browser back here with
// `#whop_session=<token>` in the URL fragment; this module keeps that token in
// localStorage, strips it from the address bar, and adds it to the game's
// WebSocket URL so the server knows who is playing and on which plan.
//
// Safe to import in Node (headless practice runs): without `window` every
// function is a no-op and there is never a token.

export interface WhopUser {
  id: string;
  name: string;
  picture: string;
}

export interface AccountInfo {
  providers?: Record<'google' | 'whop', boolean>;
  signed_in: boolean;
  /** a guest account made automatically; can buy Pro and sign in later */
  guest: boolean;
  user: WhopUser | null;
  /** "pro" = paid plan, "free", or "open" when the server has Whop turned off */
  plan: 'pro' | 'free' | 'open';
  /** whether this player gets the adaptive opponent */
  adaptive: boolean;
  checkout_url: string | null;
  /** whether an Upgrade button should show */
  can_upgrade: boolean;
  /** whether "Sign in" is available */
  can_sign_in: boolean;
  /** whether this server has accounts at all */
  whop: boolean;
}

import { tapped } from '../ui/rivalFeed';

const STORAGE_KEY = 'npc_whop_session';
const HASH_KEY = 'whop_session';
const hasWindow = typeof window !== 'undefined';

function env(): Record<string, string | undefined> {
  return (typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string | undefined> }).env) || {};
}

/** Use the configured server, or a local server during development. */
export function agentSocketUrl(): string | null {
  if (hasWindow && new URLSearchParams(window.location.search).has('preview')) return null;
  return serverSocketUrl();
}

/** The API's address even in a sponsor preview, for public reads (a made game's spec and cover). */
export function publicApiBase(): string | null {
  const configured = env().VITE_AGENT_HTTP_URL;
  if (configured) return configured.replace(/\/+$/, '');
  return serverSocketUrl()?.replace(/^ws(s?):/, 'http$1:').replace(/\/ws\/?$/, '').replace(/\/+$/, '') ?? null;
}

function serverSocketUrl(): string | null {
  const e = env();
  if (e.VITE_AGENT_WS_URL) return e.VITE_AGENT_WS_URL;
  if (e.VITE_AGENT_HTTP_URL) return e.VITE_AGENT_HTTP_URL.replace(/^http(s?):/, 'ws$1:').replace(/\/+$/, '') + '/ws';
  if (!hasWindow) return 'ws://localhost:8000/ws';
  const host = window.location.hostname;
  if (e.DEV || ['localhost', '127.0.0.1', '[::1]'].includes(host)) return `ws://${host}:8000/ws`;
  if (host === 'ketchup-navy.vercel.app' || host === 'ketchup-arcade.netlify.app') {
    return 'wss://ketchup-navy.vercel.app/api/ws';
  }
  return null;
}

/** The game socket, or null where the server can't hold one (Vercel functions). Rounds then go through `recordRound`. */
export function gameSocketUrl(): string | null {
  const url = agentSocketUrl();
  return url && !/\.vercel\.app\//.test(url) ? url : null;
}

/** True when rounds are counted over HTTP because the host has no game socket. */
export function httpRounds(): boolean {
  return !gameSocketUrl() && agentHttpBase() !== null;
}

/** Report one finished live round over HTTP when the game has no socket. Resolves with any sponsor bonus. */
export async function recordRound(matchId: string, game: string, round: number, winner: string): Promise<number> {
  const base = agentHttpBase();
  const query = hasWindow ? new URLSearchParams(window.location.search) : null;
  if (!base || !matchId || !query || query.has('preview') || query.has('custom')) return 0;
  await ensureGuest();
  const token = getSessionToken();
  if (!token) return 0;
  try {
    const response = await fetch(`${base}/rounds?tz=${tzOffset()}`, {
      method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ match_id: matchId, game, round, winner, campaign: campaignSlug || undefined, source: campaignSource }),
    });
    const data = (await response.json()) as { bonus?: number };
    return response.ok ? data.bonus ?? 0 : 0;
  } catch {
    return 0; // offline: the round still plays, it just isn't counted
  }
}

/** The rival's AI line for a finished round, when the host has no game socket. Null when none comes back. */
export async function fetchRivalLine(game: string, round: number, winner: string, player: number, rival: number): Promise<string | null> {
  const base = agentHttpBase();
  const token = getSessionToken();
  if (!base || !token || !httpRounds()) return null;
  try {
    const response = await fetch(`${base}/rival/line`, {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ game, round, winner, player, rival, campaign: campaignSlug || undefined }),
    });
    const data = (await response.json()) as { line?: string | null };
    return response.ok && data.line ? data.line : null;
  } catch {
    return null; // keep the local line
  }
}

/** Unlock Pro with the owner's code. Resolves with an error message, or null once Pro is on. */
export async function redeemCode(code: string): Promise<string | null> {
  const base = agentHttpBase();
  if (!hasWindow || !base) return 'Codes are unavailable in this build.';
  await ensureGuest();
  const token = getSessionToken();
  try {
    const response = await fetch(`${base}/billing/code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ code }),
    });
    const data = (await response.json()) as { ok?: boolean; error?: string };
    return data.ok ? null : data.error || 'That code didn’t work.';
  } catch {
    return 'Couldn’t reach the server.';
  }
}

export function agentHttpBase(): string | null {
  const configured = env().VITE_AGENT_HTTP_URL;
  if (configured) return configured.replace(/\/+$/, '');
  return agentSocketUrl()?.replace(/^ws(s?):/, 'http$1:').replace(/\/ws\/?$/, '').replace(/\/+$/, '') ?? null;
}

function read(): string | null {
  if (!hasWindow) return null;
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function write(token: string | null): void {
  if (!hasWindow) return;
  try {
    if (token) window.localStorage.setItem(STORAGE_KEY, token);
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage blocked: the token lives only for this page */
  }
}

let memoryToken: string | null = null;

/** Pick up a token the server just handed back, and clean it out of the URL. Runs once on import. */
function captureFromUrl(): void {
  if (!hasWindow) return;
  const hash = window.location.hash.replace(/^#/, '');
  if (!hash) return;
  const params = new URLSearchParams(hash);
  const token = params.get(HASH_KEY);
  if (!token) return;
  memoryToken = token;
  write(token);
  params.delete(HASH_KEY);
  const rest = params.toString();
  const clean = window.location.pathname + window.location.search + (rest ? `#${rest}` : '');
  window.history.replaceState(null, '', clean);
}
captureFromUrl();

export function getSessionToken(): string | null {
  return read() ?? memoryToken;
}

/** The player's UTC offset in minutes, so streaks follow their own calendar day. */
export function tzOffset(): number {
  return typeof Date === 'function' ? -new Date().getTimezoneOffset() : 0;
}

let campaignSlug: string | null = null;
let campaignSource = 'direct';
/** Where this player came from (a share, an embed, a portal), counted per campaign. */
export function setCampaignSource(source: string): void {
  campaignSource = /^[a-z0-9-]{1,24}$/.test(source) ? source : 'other';
}
/** The live campaign sponsoring this game (set by campaigns.ts), so its rounds earn the bonus. */
export function setCampaignSlug(slug: string | null): void {
  campaignSlug = slug;
}

/** Add the session token (if signed in) and the time zone to the game's WebSocket URL. */
export function withSession(wsUrl: string): string {
  const token = getSessionToken();
  const params = [`tz=${tzOffset()}`];
  const query = hasWindow ? new URLSearchParams(window.location.search) : null;
  if (campaignSlug && !query?.has('preview') && !query?.has('custom')) params.push(`campaign=${encodeURIComponent(campaignSlug)}`, `src=${campaignSource}`);
  if (token) params.push(`session=${encodeURIComponent(token)}`);
  return `${wsUrl}${wsUrl.includes('?') ? '&' : '?'}${params.join('&')}`;
}

export async function playerLogin(register: boolean, username: string, password: string) {
  const base = agentHttpBase();
  if (!base) throw new Error('Account server unavailable.');
  const guest = getSessionToken();
  const response = await fetch(`${base}/player/${register ? 'register' : 'login'}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(guest ? { Authorization: `Bearer ${guest}` } : {}) },
    body: JSON.stringify({ username, password }), signal: AbortSignal.timeout(15000),
  });
  const result = await response.json();
  if (!response.ok || !result.token) throw new Error(result.error || 'Login failed. Please try again.');
  write(result.token);
  if (read() !== result.token) throw new Error('Allow site storage to stay signed in.');
  window.location.assign('/profile');
}

export function signIn(provider: 'whop' | 'google'): void {
  const base = agentHttpBase();
  if (!hasWindow || !base) return;
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = `${base}/auth/${provider}/login`;
  for (const [name, value] of Object.entries({
    return_to: `${window.location.origin}/profile`,
    guest: getSessionToken() ?? '',
  })) {
    const field = document.createElement('input');
    field.type = 'hidden';
    field.name = name;
    field.value = value;
    form.appendChild(field);
  }
  document.body.appendChild(form);
  form.submit();
}

let guestPromise: Promise<void> | null = null;

/** Give a new visitor a guest account (when the server has accounts), so streaks and Pro work right away. */
export function ensureGuest(): Promise<void> {
  const base = agentHttpBase();
  if (!hasWindow || !base || getSessionToken()) return Promise.resolve();
  if (!guestPromise) {
    guestPromise = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      try {
        const res = await fetch(`${base}/auth/guest`, { method: 'POST', signal: controller.signal });
        if (res.ok) {
          const { token } = (await res.json()) as { token?: string };
          if (token) {
            memoryToken = token;
            write(token);
          }
        }
      } catch {
        /* server down or accounts off: play without an account */
      } finally {
        clearTimeout(timer);
      }
    })();
  }
  return guestPromise;
}

/** Open Whop checkout for Pro. Resolves with an error message if it couldn't start. */
export async function startUpgrade(): Promise<string | null> {
  if (!hasWindow) return null;
  const base = agentHttpBase();
  if (!base) return 'Checkout is unavailable in this build.';
  await ensureGuest();
  const token = getSessionToken();
  try {
    const res = await fetch(`${base}/billing/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ return_to: window.location.href.split('#')[0].replace(/[?&]upgraded=1/, '') }),
    });
    const data = (await res.json()) as { ok?: boolean; purchase_url?: string; error?: string };
    if (data.ok && data.purchase_url) {
      window.location.href = data.purchase_url;
      return null;
    }
    return data.error || 'Checkout couldn’t be started.';
  } catch {
    return 'Couldn’t reach the server.';
  }
}

/** True on the page Whop sends people back to after paying. */
export function justUpgraded(): boolean {
  return hasWindow && new URLSearchParams(window.location.search).get('upgraded') === '1';
}

/** After checkout: wait for the payment webhook to unlock Pro, then reload clean. Gives up after a minute. */
export async function waitForPro(onTick?: (seconds: number) => void): Promise<boolean> {
  for (let i = 0; i < 30; i++) {
    const info = await fetchAccount(true);
    if (info?.plan === 'pro') {
      const url = new URL(window.location.href);
      url.searchParams.delete('upgraded');
      window.location.replace(url.toString());
      return true;
    }
    onTick?.(i * 2);
    await new Promise((r) => setTimeout(r, 2000));
  }
  return false;
}

export function signOut(): void {
  memoryToken = null;
  write(null);
  if (hasWindow) window.location.reload();
}

/** Who is signed in and on which plan. Null when the agent server can't be reached. */
export async function fetchAccount(fresh = false, signal?: AbortSignal): Promise<AccountInfo | null> {
  const base = agentHttpBase();
  if (!hasWindow || !base) return null;
  const token = getSessionToken();
  try {
    const res = await fetch(`${base}/me${fresh ? '?fresh=1' : ''}`, {
      signal,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return null;
    const info = (await res.json()) as AccountInfo;
    if (token && token === getSessionToken() && !info.signed_in) {
      memoryToken = null;
      write(null); // expired or from an old server secret
    }
    return info;
  } catch {
    return null;
  }
}

// The game's socket over HTTP, for hosts with no WebSocket (Vercel functions).
//
// It looks like a WebSocket to the SDK client and to AgentClient: `send` keeps
// every message of the match in order, and batches go to POST /rival/sync. The
// reply holds what the agents sent back (`ready`, `player_read`,
// `strategy_update`), handed to `onmessage` as if the socket had delivered it.
// Nothing here blocks the game: a slow or failed batch is sent again later.

type Listener = ((event: { data: string }) => void) | null;

const BATCH = 100;
const POLL_MS = 5000;     // ask again for a look that finished after the last reply
const IDLE_MS = 60000;    // stop asking once nobody has played for a minute

export class HttpSocket {
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: Listener = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private log: Record<string, unknown>[] = [];
  private sent = 0;
  private busy = false;
  private dead = false;
  private soon: ReturnType<typeof setTimeout> | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;
  private lastPlay = Date.now();
  private readonly url: string;

  constructor(url: string) {
    const parsed = new URL(url, window.location.href);
    parsed.searchParams.delete('session'); // the token goes in a header, never in a logged URL
    this.url = parsed.toString();
    setTimeout(() => {
      if (this.dead) return;
      this.readyState = 1;
      this.onopen?.();
    }, 0);
    this.poll = setInterval(() => {
      if (this.log.length && Date.now() - this.lastPlay < IDLE_MS && document.visibilityState === 'visible') this.flush();
    }, POLL_MS);
  }

  send(text: string) {
    if (this.readyState !== 1) return;
    const message = JSON.parse(text) as Record<string, unknown>;
    if (message.type === 'frames') return; // pictures are too large to post; they stay on the socket path
    this.log.push(message);
    this.lastPlay = Date.now();
    if (message.type === 'setup' || message.type === 'round_end') this.flush();
    else if (!this.soon) this.soon = setTimeout(() => { this.soon = null; this.flush(); }, 1500);
  }

  close() {
    this.dead = true;
    this.readyState = 3;
    if (this.soon) clearTimeout(this.soon);
    if (this.poll) clearInterval(this.poll);
    this.onclose?.();
  }

  private async flush() {
    if (this.busy || this.dead || !this.log.length) return;
    this.busy = true;
    const start = this.sent;
    const batch = this.log.slice(start, start + BATCH);
    try {
      await ensureGuest();
      const token = getSessionToken();
      const response = await fetch(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ match_id: this.log[0].match_id, start, messages: batch }),
      });
      const data = (await response.json()) as { messages?: unknown[]; known?: boolean };
      if (!response.ok) {
        if (response.status === 401 || response.status === 422) this.close();
        return;
      }
      if (data.known === false) {
        if (start === 0) this.close(); // the server refused this game's setup
        else this.sent = 0;           // another server instance: send the whole match again
      } else {
        this.sent = start + batch.length;
      }
      for (const message of data.messages ?? []) {
        if (!this.dead) this.onmessage?.({ data: JSON.stringify(message) });
      }
    } catch {
      // offline or slow: the batch stays and goes with the next one
    } finally {
      this.busy = false;
      if (!this.dead && this.sent < this.log.length && !this.soon) {
        this.soon = setTimeout(() => { this.soon = null; this.flush(); }, 400);
      }
    }
  }
}

/** The game's socket: a WebSocket where the host holds one, else the same messages in batches over HTTP. */
export function rivalSocket(): { url: string; WebSocket: new (url: string) => WebSocket } | null {
  const url = gameSocketUrl();
  if (url) return { url, WebSocket: tapped(globalThis.WebSocket) };
  const base = agentHttpBase();
  if (!hasWindow || !base || !httpRounds()) return null;
  const query = new URLSearchParams(window.location.search);
  if (query.has('preview') || query.has('custom')) return null;
  return { url: `${base}/rival/sync`, WebSocket: tapped(HttpSocket as unknown as new (url: string) => WebSocket) };
}
