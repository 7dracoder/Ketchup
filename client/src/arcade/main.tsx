import { createRoot } from 'react-dom/client';
import '../ui/theme.css';
import { readCustomGame } from '../engine/CustomGame';
import { ArcadeMatch } from './ArcadeMatch';
import { launchGame } from '../account/campaigns';

const game = document.body.dataset.game === 'tile-tactics' ? 'tile-tactics' : 'signal-duel';
const custom = readCustomGame(window.location.search, game);
if (custom) document.title = `${custom.title} | Ketchup`;
void launchGame(game, () => createRoot(document.getElementById('root')!).render(<ArcadeMatch game={game} custom={custom} />));
