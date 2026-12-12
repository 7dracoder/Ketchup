import { createRoot } from 'react-dom/client';
import '../ui/theme.css';
import { CreatePage } from './CreatePage';

createRoot(document.getElementById('root')!).render(<CreatePage />);
