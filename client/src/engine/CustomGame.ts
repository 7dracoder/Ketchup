import { PULSE_ARENAS, PULSE_OBJECTS, type PulseArena, type PulseObject } from './PulseDesign';

export const TEMPLATES = ['neon-drift', 'sky-stack', 'dash-run', 'orb-rush', 'signal-duel', 'tile-tactics', 'pulse-tiles'] as const;
export const DIFFICULTIES = ['relaxed', 'standard', 'expert'] as const;

export type Template = (typeof TEMPLATES)[number];
export type Difficulty = (typeof DIFFICULTIES)[number];

export interface CustomGame {
  version: 1;
  template: Template;
  title: string;
  rounds: number;
  difficulty: Difficulty;
  arena?: PulseArena;
  object?: PulseObject;
  input?: 'camera' | 'manual';
}

const MAX_TITLE = 44;
const MAX_SAVED = 24;
const STORAGE_KEY = 'ketchup_created_games_v1';

export const difficultyFactor: Record<Difficulty, number> = {
  relaxed: .77,
  standard: 1,
  expert: 1.18,
};

export function gameNameKey(name: string): string {
  return name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function parseCustomGame(value: unknown): CustomGame | undefined {
  if (!value || typeof value !== 'object') return;
  const { version, template, title, rounds, difficulty, arena, object, input } = value as Partial<CustomGame>;
  if (version !== 1 || !TEMPLATES.includes(template as Template) || !DIFFICULTIES.includes(difficulty as Difficulty)) return;
  if (typeof title !== 'string' || typeof rounds !== 'number' || !Number.isInteger(rounds) || rounds < 1 || rounds > 9) return;
  const clean = title.replace(/[\p{Cc}\p{Cf}]/gu, '').trim();
  if (!gameNameKey(clean) || clean.length > MAX_TITLE) return;
  const game: CustomGame = { version, template: template as Template, title: clean, rounds, difficulty: difficulty as Difficulty };
  if (template === 'pulse-tiles') {
    if (arena && Object.prototype.hasOwnProperty.call(PULSE_ARENAS, arena)) game.arena = arena;
    if (object && PULSE_OBJECTS.includes(object)) game.object = object;
    if (input === 'camera' || input === 'manual') game.input = input;
  }
  return game;
}

export function customGameLink(game: CustomGame): string {
  return `/${game.template}?${new URLSearchParams({ custom: JSON.stringify(game) })}`;
}

export function readCustomGame(search: string, template: Template): CustomGame | undefined {
  const raw = new URLSearchParams(search).get('custom');
  if (!raw || raw.length > 512) return;
  try {
    const game = parseCustomGame(JSON.parse(raw));
    if (game?.template === template) return game;
  } catch {
    // An invalid link opens the original game.
  }
}

export function savedGames(): CustomGame[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? '[]';
    if (raw.length > 24_000) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const games = parsed.slice(0, MAX_SAVED).flatMap((item) => {
      const game = parseCustomGame(item);
      return game ? [game] : [];
    });
    const corrected = games.filter(game => !(game.template === 'tile-tactics' && game.rounds === 1
      && game.difficulty === 'standard' && gameNameKey(game.title) === 'beat saber'));
    if (corrected.length !== games.length) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(corrected)); } catch { /* Keep the corrected list in memory. */ }
    }
    return corrected;
  } catch {
    return [];
  }
}

export function saveCustomGame(game: CustomGame): boolean {
  try {
    const others = savedGames().filter((item) => gameNameKey(item.title) !== gameNameKey(game.title));
    localStorage.setItem(STORAGE_KEY, JSON.stringify([game, ...others].slice(0, MAX_SAVED)));
    return true;
  } catch {
    return false;
  }
}

export function deleteCustomGame(game: CustomGame): boolean {
  try {
    const link = customGameLink(game);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(savedGames().filter(item => customGameLink(item) !== link)));
    return true;
  } catch {
    return false;
  }
}
