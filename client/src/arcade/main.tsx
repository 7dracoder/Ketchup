import { createRoot } from 'react-dom/client';
import '../ui/theme.css';
import { ArcadeMatch } from './ArcadeMatch';

const game = document.body.dataset.game === 'tile-tactics' ? 'tile-tactics' : 'signal-duel';
createRoot(document.getElementById('root')!).render(<ArcadeMatch game={game} />);
