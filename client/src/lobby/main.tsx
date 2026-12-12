import React from 'react';
import ReactDOM from 'react-dom/client';
import '../ui/theme.css';
import { Lobby } from './Lobby';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Lobby />
  </React.StrictMode>,
);
