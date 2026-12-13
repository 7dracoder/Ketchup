// The bar across the top of the home screen.
import React from 'react';
import { PlayerNav } from './PlayerNav';

export type Section = 'home' | 'pulse-tiles' | 'sky-stack' | 'dash-run' | 'tennis' | 'signal-duel' | 'tile-tactics' | 'neon-drift' | 'orb-rush' | 'profile' | 'create';

export function BrandMark({ size = 22 }: { size?: number }): React.ReactElement {
  return <img className="ketchup-mark" src="/ketchup.svg" width={size} height={size} alt="" />;
}

export function TopBar({ section, right }: { section: Section; right?: React.ReactNode }): React.ReactElement {
  return (
    <header className="topbar">
      <div className="row" style={{ gap: 18 }}>
        <a className="brand" href="/">
          <BrandMark />
          Ketchup
        </a>
      </div>
      <div className="row">
        {right}
        <PlayerNav profile={section === 'profile'} creating={section === 'create'} />
      </div>
    </header>
  );
}
