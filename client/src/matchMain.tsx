import React from 'react';
import ReactDOM from 'react-dom/client';
import { ensureGuest } from './account/WhopAccount';
import { launchGame, isPreview } from './account/campaigns';
import './ui/theme.css';
import { LiveMatchView } from './dashboard/LiveMatchView';

// A first-time visitor gets a guest account before the match socket opens.
void launchGame('tennis', async () => {
  if (!isPreview()) await ensureGuest();
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <LiveMatchView />
    </React.StrictMode>,
  );
});
