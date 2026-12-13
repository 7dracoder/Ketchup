// The player's made games: the server's list, with a copy in this browser so the lobby can show them offline.
import { useEffect, useState } from 'react';
import { deleteMadeGame, myGames } from '../account/api';
import { parseMadeGame, type MadeGame } from '../engine/MadeGame';

const KEY = 'ketchup_made_games_v2';
const MAX = 24;

export function storedMadeGames(): MadeGame[] {
  try {
    const raw = localStorage.getItem(KEY) ?? '[]';
    if (raw.length > 400_000) return [];
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? list.flatMap(item => { const game = parseMadeGame(item); return game ? [game] : []; }).slice(0, MAX) : [];
  } catch {
    return [];
  }
}

function store(list: MadeGame[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch { /* full or blocked: the server keeps the games */ }
}

export const madeGameFromStorage = (id: string) => storedMadeGames().find(game => game.id === id);
export function rememberMadeGame(game: MadeGame) {
  store([{ ...game, mine: true }, ...storedMadeGames().filter(item => item.id !== game.id)]);
}
export function forgetMadeGame(id: string) {
  store(storedMadeGames().filter(item => item.id !== id));
}

/** The confirm every Delete button shows. */
export const confirmDelete = (title: string) => window.confirm(`Delete ${title}? This can't be undone.`);

/** Delete on the server first (only the creator may), then the browser copy. Resolves with an error, or null. */
export async function removeMadeGame(game: Pick<MadeGame, 'id'>): Promise<string | null> {
  const problem = await deleteMadeGame(game.id);
  if (!problem) forgetMadeGame(game.id);
  return problem;
}

/** The player's games: the browser copy at once, replaced by the server's list when it arrives. */
export function useMyGames() {
  const [games, setGames] = useState<MadeGame[]>(() => storedMadeGames());
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const refresh = async () => {
    const list = await myGames();
    setLoading(false);
    if (list === null) { setOffline(true); return; }
    setOffline(false);
    store(list.map(game => ({ ...game, mine: true })));
    setGames(list);
  };
  useEffect(() => { void refresh(); }, []);
  return { games, loading, offline, refresh, setGames };
}
