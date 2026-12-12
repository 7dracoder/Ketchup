import signalSetup from '../../../agents/examples/signal-duel/setup.json';
import tileSetup from '../../../agents/examples/tile-tactics/setup.json';

export const SIGNALS = ['flare', 'echo', 'shield'] as const;
export type Signal = (typeof SIGNALS)[number];

const beats: Record<Signal, Signal> = { flare: 'echo', echo: 'shield', shield: 'flare' };
export type Winner = 'player' | 'rival' | 'none';

export function signalWinner(player: Signal, rival: Signal): Winner {
  if (player === rival) return 'none';
  return beats[player] === rival ? 'player' : 'rival';
}

type Mark = 'player' | 'rival';
export type Board = (Mark | null)[];
export type Position = 'center' | 'corner' | 'edge';

const lines = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

export function tileResult(board: Board): Winner | null {
  for (const [first, second, third] of lines) {
    const mark = board[first];
    if (mark && mark === board[second] && mark === board[third]) return mark;
  }
  return board.includes(null) ? null : 'none';
}

export function tilePosition(index: number): Position {
  if (index === 4) return 'center';
  return index % 2 === 0 ? 'corner' : 'edge';
}

export function rivalTile(board: Board, choose: (legal: Position[]) => Position, block = true): number {
  const open = board.flatMap((mark, index) => mark === null ? [index] : []);
  for (const side of block ? ['rival', 'player'] as const : ['rival'] as const) {
    const index = open.find((square) => {
      const candidate = [...board];
      candidate[square] = side;
      return tileResult(candidate) === side;
    });
    if (index !== undefined) return index;
  }
  const positions = [...new Set(open.map(tilePosition))];
  const position = choose(positions);
  const candidates = open.filter((index) => tilePosition(index) === position);
  return candidates[Math.floor(Math.random() * candidates.length)] ?? open[0];
}

export const ARCADE = {
  'signal-duel': {
    title: 'Signal Duel', category: 'Mind games', setup: signalSetup,
    rules: 'Pick a signal. Flare beats Echo, Echo beats Shield, and Shield beats Flare.',
  },
  'tile-tactics': {
    title: 'Tile Tactics', category: 'Strategy', setup: tileSetup,
    rules: 'You play X. Line up three marks in a row, column, or diagonal before the rival does.',
  },
} as const;
export type ArcadeGame = keyof typeof ARCADE;
