export const GAMES = [
  { id: 'neon-drift', title: 'Neon Drift', category: 'Racing', href: '/neon-drift', dimension: '3D', blurb: 'Dodge barriers, hit boost strips, and beat your rival to the finish.' },
  { id: 'tennis', title: 'Tennis', category: 'Sports', href: '/match', dimension: '3D', blurb: 'Take the court against a rival that learns your favorite shots.' },
  { id: 'orb-rush', title: 'Orb Rush', category: 'Action', href: '/orb-rush', dimension: '3D', blurb: 'Pilot a hover bot and grab glowing orbs before your rival gets there.' },
  { id: 'signal-duel', title: 'Signal Duel', category: 'Mind games', href: '/signal-duel', dimension: '2D', blurb: 'Choose a signal and read your rival over seven rounds.' },
  { id: 'tile-tactics', title: 'Tile Tactics', category: 'Strategy', href: '/tile-tactics', dimension: '2D', blurb: 'Make three in a row before your rival blocks your opening.' },
] as const;

export type Game = (typeof GAMES)[number];
export const CATEGORIES = ['All games', '3D', 'Racing', 'Sports', 'Action', 'Mind games', 'Strategy'] as const;
export type Category = (typeof CATEGORIES)[number];
