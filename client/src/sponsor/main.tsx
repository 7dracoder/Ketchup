import { createRoot } from 'react-dom/client';
import '../ui/theme.css';
import './sponsor.css';
import { SponsorPage } from './SponsorPage';

createRoot(document.getElementById('root')!).render(<SponsorPage />);
