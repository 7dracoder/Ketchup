import { GameHud } from '../ui/GameHud';
import type { MatchRenderState } from '@shared/contracts';

export interface CourtToolbarProps {
  score: MatchRenderState['score'];
  phase: MatchRenderState['phase'];
  onResume: () => void;
  onRestart: () => void;
  onTogglePause: () => void;
  onForceStart?: () => void;
  showPausedArcs?: boolean;
  onTogglePausedArcs?: () => void;
}

export function PauseDashboard({
  score,
  phase,
  onResume,
  onRestart,
  onTogglePause,
  onForceStart,
  showPausedArcs = true,
  onTogglePausedArcs,
}: CourtToolbarProps) {
  const ready = phase === 'ready';
  const paused = phase === 'demo_pause';
  const over = phase === 'match_over';
  return <>
    <GameHud player={score.humanPoints} rival={score.aiPoints}
      pause={ready || over ? undefined : onTogglePause} paused={paused} />
    {ready && <button type="button" className="game-start" onClick={onForceStart}>Start match</button>}
    {(paused || over) && <div className="game-menu">
      <strong>{paused ? 'Paused' : score.humanPoints === score.aiPoints ? 'Draw' : score.humanPoints > score.aiPoints ? 'You won' : 'Rival won'}</strong>
      {paused && <>
        <button className="btn btn-primary" onClick={onResume}>Resume play</button>
        <button className="btn" onClick={onTogglePausedArcs}>{showPausedArcs ? 'Hide' : 'Show'} shot paths</button>
      </>}
      <button className="btn" onClick={onRestart}>{over ? 'Play again' : 'Restart'}</button>
    </div>}
  </>;
}
