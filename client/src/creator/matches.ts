import { gameNameKey, type CustomGame } from '../engine/CustomGame';
import { GAMES, type Game } from '../lobby/catalog';

export function isRhythmIdea(idea: string) {
  return /\b(saber|sabre|rhythm|beat matching)\b|\b(on the beat|slice (?:the )?(?:blocks|tiles))\b/.test(gameNameKey(idea));
}

const keywords: Record<Game['id'], readonly string[]> = {
  'neon-drift': ['race', 'racing', 'kart', 'karts', 'car', 'cars', 'drive', 'driving', 'drift', 'track', 'boost', 'speed'],
  'sky-stack': ['stack', 'stacking', 'tower', 'build', 'building', 'skyscraper', 'apartment'],
  'dash-run': ['runner', 'running', 'dash', 'jump', 'jumping', 'hurdles', 'sprint'],
  tennis: ['tennis', 'racket', 'racquet', 'rally', 'serve', 'sports', 'forehand', 'backhand'],
  'orb-rush': ['orb', 'orbs', 'crystal', 'crystals', 'collect', 'collecting', 'pickup', 'hover', 'hovercraft', 'action'],
  'signal-duel': ['signal', 'signals', 'duel', 'rock paper scissors', 'bluff', 'guess', 'pattern', 'mind game', 'mind games'],
  'pulse-tiles': ['pulse tiles', 'rhythm', 'saber', 'sabre'],
  'tile-tactics': ['tile', 'tiles', 'tactics', 'board', 'grid', 'three in a row', 'tic tac toe', 'strategy'],
};

export function matchingGames(idea: string): Game[] {
  const normalized = gameNameKey(idea);
  if (!normalized) return [];
  if (isRhythmIdea(idea)) return GAMES.filter(game => game.id === 'pulse-tiles');
  const query = ` ${normalized} `;
  return GAMES.map((game) => ({
    game,
    score: query.includes(` ${gameNameKey(game.title)} `) ? 100
      : keywords[game.id].filter((word) => query.includes(` ${word} `)).length,
  })).filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score).map(({ game }) => game);
}

export function matchingCreations(idea: string, games: CustomGame[]): CustomGame[] {
  const normalized = gameNameKey(idea);
  if (!normalized) return [];
  return games.filter((game) => {
    const title = gameNameKey(game.title);
    return title.includes(normalized) || ` ${normalized} `.includes(` ${title} `);
  });
}
