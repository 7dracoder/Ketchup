import { createRoot } from 'react-dom/client';
import '../ui/theme.css';
import './made.css';
import { launchGame } from '../account/campaigns';
import { fetchMadeGame } from '../account/api';
import { madeGameFromStorage, rememberMadeGame } from './library';
import { parseMadeGame } from '../engine/MadeGame';
import { MadeMatch } from './MadeMatch';

const id = new URLSearchParams(location.search).get('g') ?? '';
const root = document.getElementById('root')!;

function unavailable(text: string) {
  root.textContent = '';
  const box = document.createElement('main');
  box.className = 'made-missing';
  const message = document.createElement('p');
  message.textContent = text;
  const studio = document.createElement('a');
  studio.href = '/create';
  studio.className = 'btn btn-primary';
  studio.textContent = 'Open Game Studio';
  const lobby = document.createElement('a');
  lobby.href = '/';
  lobby.className = 'btn';
  lobby.textContent = 'All games';
  box.append(message, studio, lobby);
  root.append(box);
}

root.textContent = 'Loading game…';
void (async () => {
  // The saved copy starts the game at once; the server copy (if newer) is used when it arrives first.
  const fetched = /^made-[a-z0-9]{10}$/.test(id) ? await fetchMadeGame(id) : null;
  const game = parseMadeGame(fetched) ?? madeGameFromStorage(id);
  if (!game) { unavailable(fetched === null && madeGameFromStorage(id) === undefined ? 'This game was deleted, or the link is wrong.' : 'This game could not be loaded.'); return; }
  if (game.mine) rememberMadeGame(game);
  document.title = `${game.spec.title} | Ketchup`;
  root.textContent = '';
  void launchGame(game.id, () => createRoot(root).render(<MadeMatch game={game} />), game.spec.title);
})();
