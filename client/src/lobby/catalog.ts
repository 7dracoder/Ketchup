import stackCover from '../assets/sky-stack-cover.webp';
import runCover from '../assets/dash-run-cover.webp';

export function gameCover(id: string) {
  if (id === 'pulse-tiles') return '/art/pulse-tiles.svg';
  if (id === 'sky-stack') return stackCover;
  if (id === 'dash-run') return runCover;
  return `/art/${id}.webp`;
}

export const GAMES = [
  { id: 'neon-drift', title: 'Neon Drift', category: 'Racing', href: '/neon-drift', dimension: '3D', blurb: 'Dodge barriers, hit boost strips, and beat your rival to the finish.' },
  { id: 'sky-stack', title: 'Sky Stack', category: 'Action', href: '/sky-stack', dimension: '3D', blurb: 'Time each drop to build the tallest rooftop tower before the clock expires. Perfect drops earn extra score.' },
  { id: 'dash-run', title: 'Dash Run', category: 'Action', href: '/dash-run', dimension: '3D', blurb: 'Sprint down a rooftop track. Change lanes and jump hurdles to collect more tokens than the rival.' },
  { id: 'tennis', title: 'Tennis', category: 'Sports', href: '/match', dimension: '3D', blurb: 'Take the court against a rival that learns your favorite shots.' },
  { id: 'orb-rush', title: 'Orb Rush', category: 'Action', href: '/orb-rush', dimension: '3D', blurb: 'Pilot a hover bot and grab glowing orbs before your rival gets there.' },
  { id: 'signal-duel', title: 'Signal Duel', category: 'Mind games', href: '/signal-duel', dimension: '2D', blurb: 'Choose a signal and read your rival over seven rounds.' },
  { id: 'pulse-tiles', title: 'Pulse Tiles', category: 'Action', href: '/pulse-tiles', dimension: '3D', blurb: 'Hit incoming tiles on the beat with keys, touch, or webcam hand tracking.' },
  { id: 'tile-tactics', title: 'Tile Tactics', category: 'Strategy', href: '/tile-tactics', dimension: '2D', blurb: 'Make three in a row before your rival blocks your opening.' },
] as const;

export type Game = (typeof GAMES)[number];
export const CATEGORIES = ['All games', '3D', 'Racing', 'Sports', 'Action', 'Mind games', 'Strategy'] as const;
export type Category = (typeof CATEGORIES)[number];
