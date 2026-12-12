import { createRoot } from 'react-dom/client';
import '../ui/theme.css';
import { ProfilePage } from './ProfilePage';

createRoot(document.getElementById('root')!).render(<ProfilePage />);
