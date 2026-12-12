import { createRoot } from 'react-dom/client';
import '../ui/theme.css';
import { readCustomGame } from '../engine/CustomGame';
import { ThreeMatch } from './ThreeMatch';

const game = document.body.dataset.game === 'orb-rush' ? 'orb-rush' : 'neon-drift';
const custom = readCustomGame(window.location.search, game);
if (custom) document.title = `${custom.title} | Ketchup`;
createRoot(document.getElementById('root')!).render(<ThreeMatch game={game} custom={custom} />);
