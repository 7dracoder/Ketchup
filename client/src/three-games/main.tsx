import { createRoot } from 'react-dom/client';
import '../ui/theme.css';
import { readCustomGame } from '../engine/CustomGame';
import { ThreeMatch } from './ThreeMatch';
import { launchGame } from '../account/campaigns';

const id = document.body.dataset.game;
const game = id === 'orb-rush' || id === 'sky-stack' || id === 'dash-run' ? id : 'neon-drift';
const custom = readCustomGame(window.location.search, game);
if (custom) document.title = `${custom.title} | Ketchup`;
void launchGame(game, () => createRoot(document.getElementById('root')!).render(<ThreeMatch game={game} custom={custom} />));
