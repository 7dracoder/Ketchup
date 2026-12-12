import React from 'react';
import ReactDOM from 'react-dom/client';
import { ensureGuest } from './account/WhopAccount';
import './ui/theme.css';
import { LiveMatchView } from './dashboard/LiveMatchView';

// A first-time visitor gets a guest account before the match socket opens.
void ensureGuest().finally(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <LiveMatchView />
    </React.StrictMode>,
  );
});
