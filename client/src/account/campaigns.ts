import { useSyncExternalStore } from 'react';
import { marketplace } from './api';
import { fetchAccount, getSessionToken, setCampaignSlug, setCampaignSource } from './WhopAccount';
import { GAMES, type Game } from '../lobby/catalog';
import type { Difficulty } from '../engine/CustomGame';

export interface CampaignDraft {
  gameTitle?: string; item?: string; difficulty?: Difficulty; setting?: 'sunset' | 'midnight' | 'lagoon';
  brand: string; description: string; audience: string; message: string; callout: string; tagline?: string;
  /** Short lines about what the brand does, rotated as in-game comments. */
  brand_lines?: string[];
  logo: string; color: string; cta: string; url: string;
  /** An optional wide banner image (data URL), shown between rounds. */
  banner?: string;
  /** Campaigns run in every game. Older drafts named one game; it no longer limits where they run. */
  game?: Game['id'] | 'all';
  points: number; dailyCap: number; budget: number; start: string; end: string;
}
export interface Campaign extends CampaignDraft {
  slug: string; status: 'draft' | 'scheduled' | 'live' | 'paused' | 'ended';
  plays: number; rounds: number; issued: number; clicks: number; sources?: Record<string, number>;
}
export type Placement = Omit<Campaign, 'plays' | 'rounds' | 'issued' | 'clicks' | 'audience' | 'budget' | 'start' | 'end'> & {
  /** Points the campaign has left; each game visit picks among live campaigns in proportion to it. */
  weight?: number;
};
type Sponsor = { company: string; token: string };
const key = 'ketchup.sponsor';
const previewKey = 'ketchup.preview';

export function sponsorSession(): Sponsor | null {
  try { return JSON.parse(sessionStorage.getItem(key) || 'null'); }
  catch { return null; }
}

export async function authenticate(mode: 'register' | 'login', email: string, password: string, company: string) {
  const session = await marketplace<Sponsor>(`/sponsor/${mode}`, 'POST', { email, password, company });
  sessionStorage.setItem(key, JSON.stringify(session));
}

async function sponsor<T>(path: string, method = 'GET', body?: unknown) {
  const session = sponsorSession();
  if (!session) throw new Error('Sign in to manage your campaigns.');
  try {
    return await marketplace<T>('/sponsor' + path, method, body, session.token);
  } catch (error) {
    if (error instanceof Error && error.name === 'Unauthorized') sessionStorage.removeItem(key);
    throw error;
  }
}

export async function logoutSponsor() {
  try { await sponsor('/logout', 'POST'); }
  finally { sessionStorage.removeItem(key); }
}
export const dashboard = () => sponsor<{ campaigns: Campaign[]; demo: boolean; price: number }>('/campaigns');
export type World = Pick<CampaignDraft, 'game' | 'gameTitle' | 'setting' | 'difficulty' | 'item' | 'message' | 'callout' | 'cta'>;
export function designGame(draft: CampaignDraft, request: string) {
  const { brand, description, audience, game, gameTitle, item, setting, difficulty, message, callout, cta } = draft;
  const current = JSON.stringify({ game, gameTitle, item, setting, difficulty, message, callout, cta }).slice(0, 500);
  return sponsor<World>('/sponsor/design', 'POST', { brand, description, audience, request, current });
}
export const saveCampaign = (draft: CampaignDraft, slug?: string) =>
  sponsor<Campaign>(slug ? `/campaigns/${slug}` : '/campaigns', slug ? 'PUT' : 'POST',
    { ...draft, brand_lines: (draft.brand_lines ?? []).map(line => line.trim()).filter(Boolean) });
export const campaignAction = (slug: string, action: 'checkout' | 'pause' | 'resume') =>
  sponsor<{ purchase_url?: string; demo?: boolean }>(`/campaigns/${slug}/${action}`, 'POST');
export const unlockCampaign = (slug: string, code: string) =>
  sponsor<{ unlocked: boolean; campaign: Campaign }>(`/campaigns/${slug}/checkout`, 'POST', { code });
export const liveCampaigns = () => marketplace<{ campaigns: Placement[] }>('/campaigns');
export function trackClick(slug: string) {
  void marketplace(`/campaigns/${encodeURIComponent(slug)}/click`, 'POST').catch(() => {});
}

/** Share and preview links open one arcade game; the campaign then also runs in every other game. */
export const LINK_GAME: Game['id'] = 'dash-run';
const pathFor = (game: Game['id']) => GAMES.find(g => g.id === game)!.href;
export const campaignUrl = (c: Placement, source = 'direct') =>
  `${location.origin}${pathFor(LINK_GAME)}?campaign=${encodeURIComponent(c.slug)}&src=${source}`;
/** The game alone, for an iframe on another site. */
export const embedUrl = (c: Placement, source = 'embed') =>
  `${location.origin}/embed/${LINK_GAME}?c=${encodeURIComponent(c.slug)}&src=${source}`;
export type Publishing = {
  shares: string[]; itch: { connected: boolean; user: string | null };
  portals: { id: string; name: string; submit: string; steps: string[] }[];
};
export const publishOptions = () => sponsor<Publishing>('/publish');

export function previewCampaign(draft: CampaignDraft) {
  const tab = window.open('about:blank', '_blank');
  if (!tab) throw new Error('Allow pop-ups to open the game preview.');
  tab.opener = null;
  tab.sessionStorage.removeItem(key);
  tab.sessionStorage.setItem(previewKey, JSON.stringify({ ...draft, slug: '', status: 'draft' }));
  tab.location.replace(`${pathFor(LINK_GAME)}?preview=1`);
}

let current: Placement | null = null;
const listeners = new Set<() => void>();
export const activeCampaign = () => current;
export const isPreview = () => current?.status === 'draft';
/** The campaign on screen. Re-renders when one arrives after the game has started. */
export const useCampaign = () => useSyncExternalStore((on) => { listeners.add(on); return () => listeners.delete(on); }, activeCampaign);

function show(placement: Placement, title: string) {
  current = placement;
  setCampaignSlug(placement.status === 'live' ? placement.slug : null);
  document.title = `${placement.brand} · ${title} | Ketchup`;
  listeners.forEach((on) => on());
}

/** One live campaign, picked at random in proportion to the points each has left. */
export function pickCampaign(campaigns: Placement[], random = Math.random): Placement | undefined {
  const live = campaigns.filter(c => c.status === 'live' && c.url.startsWith('https://'));
  const weights = live.map(c => Math.max(1, c.weight ?? 1));
  let roll = random() * weights.reduce((sum, w) => sum + w, 0);
  return live.find((_, index) => (roll -= weights[index]) < 0) ?? live[live.length - 1];
}

/** Every game, made games included, plays with one of the live campaigns. Never delays the game. */
function findSponsor(title: string) {
  void liveCampaigns().then(({ campaigns }) => {
    const placement = pickCampaign(campaigns);
    if (placement && !current) show(placement, title);
  }).catch(() => { /* no ads this time */ });
}

// Resolve the creative before mounting the scene. Ordinary games never wait for this API.
/** `game` is an arcade id or a made game's id; `title` names it in the tab. */
export async function launchGame(game: string, mount: () => void, title = GAMES.find(g => g.id === game)?.title ?? 'Ketchup') {
  const params = new URLSearchParams(location.search);
  const preview = params.has('preview');
  const embedded = location.pathname.startsWith('/embed/');
  if (embedded) document.documentElement.classList.add('embed');
  const slug = params.get('campaign') ?? params.get('c');
  setCampaignSource(params.get('src') || (embedded ? 'embed' : 'direct'));
  if (preview || slug !== null) {
    const root = document.getElementById('root')!;
    root.textContent = 'Loading campaign…';
    try {
      if (preview && slug !== null) throw new Error();
      const [placement] = await Promise.all([
        preview ? JSON.parse(sessionStorage.getItem(previewKey) || 'null') as Placement
          : marketplace<Placement>(`/campaigns/${encodeURIComponent(slug!)}`),
        !preview && getSessionToken() ? fetchAccount(false, AbortSignal.timeout(2000)) : null,
      ]);
      if (placement.status !== (preview ? 'draft' : 'live')
        || !placement.url.startsWith('https://') || (!preview && placement.slug !== slug)) throw new Error();
      show(placement, title);
    } catch {
      const back = document.createElement('a');
      back.href = preview ? '/sponsor' : '/';
      back.className = 'btn';
      back.textContent = preview ? 'Open sponsor desk' : 'Browse games';
      root.textContent = preview ? 'Preview unavailable. ' : 'Campaign unavailable. ';
      root.append(back);
      return;
    }
  }
  mount();
  if (!preview && slug === null) findSponsor(title);
}
