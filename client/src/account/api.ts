// Typed calls to the agent server's player profile endpoints.
import { agentHttpBase, ensureGuest, getSessionToken, tzOffset, type AccountInfo } from './WhopAccount';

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
