import { RivalRadio } from './RivalRadio';
import { useEffect, useState, type ReactNode } from 'react';
import { agentHttpBase } from '../account/WhopAccount';
import { TopBar, type Section } from './TopBar';

export function loadMatchPanels() {
  const base = agentHttpBase();
  if (!base || customElements.get('npc-panel') || document.querySelector('script[data-npc-panels]')) return;
  const script = document.createElement('script');
  script.type = 'module';
  script.dataset.npcPanels = '1';
  script.src = `${base}/screen/panels.js`;
  script.onerror = () => script.remove();
  document.head.appendChild(script);
}

export function MatchLayout({ game, matchId, sponsor, connection, line, children }: {
  line: string; game: Section; matchId: string; sponsor: ReactNode; connection: string; children: ReactNode;
}) {
  const [cinema, setCinema] = useState(false);
  useEffect(() => {
    if (matchId) loadMatchPanels();
  }, [matchId]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'f' && !event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey) {
        setCinema(value => !value);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const panel = (side: 'left' | 'right') => {
    const you = side === 'left';
    return <aside className="match-panel" aria-label={you ? 'Player habits' : 'Rival tactics'}>
      {you && !cinema && sponsor}
      {!you && <div className="match-connection" role="status">{connection}</div>}
      {matchId && <npc-panel side={side} match={matchId} />}
    </aside>;
  };
  return <>
    <TopBar section={game} right={<button className="btn btn-sm cinema" type="button" aria-pressed={cinema}
      onClick={() => setCinema(!cinema)}>{cinema ? 'Panels' : 'Cinema'} <kbd>F</kbd></button>} />
    <RivalRadio line={line} />
    {cinema && sponsor}
    <div className={`match-layout${cinema ? ' is-cinema' : ''}`}>
      {panel('left')}
      {children}
      {panel('right')}
    </div>
  </>;
}
