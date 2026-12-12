import React from 'react';
import ReactDOM from 'react-dom/client';
import '../ui/theme.css';
import { GameLibrary } from './GameLibrary';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <GameLibrary />
  </React.StrictMode>,
);
