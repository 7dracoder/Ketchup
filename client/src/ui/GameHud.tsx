import type { ReactNode } from 'react';

export function GameHud({ player, rival, detail, pause, paused = false }: {
  player: number; rival: number; detail?: ReactNode; pause?: () => void; paused?: boolean;
}) {
  return <>
    <div className="game-score" role="group" aria-label="Score">
      <div className="score-cards" aria-live="polite">
        <span>You</span>
        <b key={`you-${player}`}>{player}</b>
        <b key={`rival-${rival}`}>{rival}</b>
        <span>Rival</span>
      </div>
      {detail && <small>{detail}</small>}
    </div>
    {pause && <button type="button" className="game-pause" aria-label={paused ? 'Resume' : 'Pause'} onClick={pause}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden>
        {paused ? <path d="M6 3v18l15-9z" /> : <><rect x="5" y="3" width="5" height="18" rx="2" /><rect x="14" y="3" width="5" height="18" rx="2" /></>}
      </svg>
    </button>}
  </>;
}
