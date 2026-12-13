// Typed calls to the agent server's player profile endpoints.
import { agentHttpBase, ensureGuest, getSessionToken, publicApiBase, tzOffset, type AccountInfo } from './WhopAccount';
import type { MadeGame } from '../engine/MadeGame';

// The marketplace never uses player credentials, even when both accounts are signed in.
export async function marketplace<T>(path: string, method = 'GET', body?: unknown, token?: string): Promise<T> {
  const base = agentHttpBase();
  if (!base) throw new Error('Campaigns are not configured on this server.');
  const response = await fetch(base + path, {
    method, credentials: 'omit', cache: 'no-store',
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
    },
    body: JSON.stringify(body), keepalive: path.endsWith('/click'),
    signal: AbortSignal.timeout(method === 'GET' ? 6500 : 20000),
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || 'Could not load campaign data.');
    if (response.status === 401) error.name = 'Unauthorized';
    throw error;
  }
  return data;
}

export interface Goal {
  id: string;
  title: string;
  metric: string;
  target: number;
}

export interface Milestone {
  days: number;
  bonus: number;
  name: string;
  earned: boolean;
}

export interface LedgerEntry {
  day: string;
  points: number;
  why: string;
}

export interface Progress {
  points: number;
  lifetime_points: number;
  streak: number;
  best_streak: number;
  played_today: boolean;
  rounds: number;
  wins: number;
  matches: number;
  freezes: number;
  today: { day: string; goal: Goal; progress: number; done: boolean };
  circuit?: { games: string[]; completed: string[]; bonus: number };
  next_milestone: { days: number; bonus: number; name: string } | null;
  milestones: Milestone[];
  ledger: LedgerEntry[];
  redeemed: { id: string; status: string; at: string; title?: string; order_id?: string }[];
}

export interface RivalNote {
  name: string;
  label: string;
  kind: string;
  value: number;
  confidence: number;
}

export interface Rival {
  notes: RivalNote[];
  matches: number;
  updated_at: string | null;
  locked: boolean;
}

export interface Reward {
  id: string;
  title: string;
  about: string;
  cost: number;
  kind: 'in_game' | 'bilt';
  mode?: 'live' | 'demo' | 'off';
  owned?: number;
  available: boolean;
  affordable: boolean;
  why_not: string | null;
}

export interface ProfileData {
  account: AccountInfo;
  progress: Progress | null;
  rivals: Record<string, Rival>;
  rewards: Reward[];
}


function headers(json = false): Record<string, string> {
  const h: Record<string, string> = {};
  const token = getSessionToken();
  if (token) h.Authorization = `Bearer ${token}`;
  if (json) h['Content-Type'] = 'application/json';
  return h;
}

export async function fetchProfile(): Promise<ProfileData | null> {
  const base = agentHttpBase();
  if (!base) return null;
  try {
    const res = await fetch(`${base}/me/progress?tz=${tzOffset()}`, { headers: headers() });
    return res.ok ? ((await res.json()) as ProfileData) : null;
  } catch {
    return null;
  }
}

export async function redeemReward(id: string): Promise<{ ok: boolean; error?: string; status?: string; progress?: Progress }> {
  const base = agentHttpBase();
  if (!base) return { ok: false, error: "Rewards are unavailable in this build." };
  try {
    const res = await fetch(`${base}/rewards/redeem?tz=${tzOffset()}`, {
      method: 'POST',
      headers: headers(true),
      body: JSON.stringify({ id }),
    });
    return (await res.json()) as { ok: boolean; error?: string; status?: string; progress?: Progress };
  } catch {
    return { ok: false, error: "Couldn't reach the server." };
  }
}

export interface StudioFile { name: string; type: string; data: string }
export interface StudioDraft { template?: string; title?: string; rounds?: number; difficulty?: string; arena?: string; object?: string; input?: string }
export interface StudioDesign { reply: string; draft: StudioDraft; notes: string[]; suggestions: string[] }
export type StudioResult = { design: StudioDesign } | { design: null; why: 'off' | 'busy' | 'failed' | 'offline'; error?: string };

/** Game Studio's designer (POST /studio/design). Never throws: a null design means use the local reader. */
export async function studioDesign(body: { idea: string; draft: StudioDraft; context: string[]; files: StudioFile[] }): Promise<StudioResult> {
  const base = agentHttpBase();
  if (!base) return { design: null, why: 'offline' };
  await ensureGuest();
  try {
    const res = await fetch(`${base}/studio/design`, {
      method: 'POST', headers: headers(true), body: JSON.stringify(body), signal: AbortSignal.timeout(50000),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.design) return { design: data.design as StudioDesign };
    return { design: null, why: data.why ?? 'failed', error: res.ok ? undefined : data.error };
  } catch {
    return { design: null, why: 'offline' };
  }
}

export type BuildResult =
  | { game: MadeGame; reply: string; notes: string[]; source: 'model' | 'keywords'; why?: 'off' | 'busy' | 'limit' | 'failed' }
  | { game: null; error: string };

/** Game Studio's builder (POST /studio/build): a NEW game from the idea and uploads, saved under this player. */
export async function buildGame(body: { idea: string; context: string[]; files: StudioFile[]; base?: string }): Promise<BuildResult> {
  const base = agentHttpBase();
  if (!base) return { game: null, error: 'Game Studio needs the arcade server, which this build does not have.' };
  await ensureGuest();
  try {
    const res = await fetch(`${base}/studio/build`, {
      method: 'POST', headers: headers(true), body: JSON.stringify(body), signal: AbortSignal.timeout(70000),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.game) return data as BuildResult;
    return { game: null, error: data.error || (res.status === 401 ? 'Start playing first.' : 'Could not build that game. Try again.') };
  } catch {
    return { game: null, error: 'Couldn’t reach the server. Check your connection and try again.' };
  }
}

/** Absolute URL of a made game's cover, served by the API. */
export function madeCover(game: Pick<MadeGame, 'cover'>): string {
  return (publicApiBase() ?? '') + game.cover;
}

/** The player's own made games. Null when the server can't be reached. */
export async function myGames(): Promise<MadeGame[] | null> {
  const base = agentHttpBase();
  if (!base) return null;
  await ensureGuest();
  try {
    const res = await fetch(`${base}/studio/games`, { headers: headers(false), cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!res.ok) return res.status === 401 ? [] : null;
    return ((await res.json()).games ?? []) as MadeGame[];
  } catch {
    return null;
  }
}

/** One made game by id, for anyone with the link. */
export async function fetchMadeGame(id: string): Promise<MadeGame | null> {
  const base = publicApiBase();
  if (!base) return null;
  try {
    const res = await fetch(`${base}/studio/games/${encodeURIComponent(id)}`, { headers: headers(false), signal: AbortSignal.timeout(8000) });
    return res.ok ? (await res.json()) as MadeGame : null;
  } catch {
    return null;
  }
}

/** Delete one of the player's made games (and its cover) on the server. Resolves with an error message, or null. */
export async function deleteMadeGame(id: string): Promise<string | null> {
  const base = agentHttpBase();
  if (!base) return 'The arcade server is unavailable.';
  try {
    const res = await fetch(`${base}/studio/games/${encodeURIComponent(id)}`, { method: 'DELETE', headers: headers(false) });
    if (res.ok || res.status === 404) return null;
    return res.status === 403 ? 'Only the player who made this game can delete it.' : 'Could not delete this game.';
  } catch {
    return 'Couldn’t reach the server.';
  }
}
