import { createRoot } from 'react-dom/client';
import '../ui/theme.css';
import { ThreeMatch } from './ThreeMatch';

const game = document.body.dataset.game === 'orb-rush' ? 'orb-rush' : 'neon-drift';
createRoot(document.getElementById('root')!).render(<ThreeMatch game={game} />);
