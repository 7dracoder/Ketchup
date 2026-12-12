// The bar across the top of the home screen.
import React from 'react';
import { PlayerNav } from './PlayerNav';

export type Section = 'home' | 'sky-stack' | 'dash-run' | 'tennis' | 'signal-duel' | 'tile-tactics' | 'neon-drift' | 'orb-rush' | 'profile' | 'create';

const LINKS: { id: Section; href: string; label: string }[] = [
  { id: 'neon-drift', href: '/neon-drift', label: 'Neon Drift' },
  { id: 'sky-stack', href: '/sky-stack', label: 'Sky Stack' },
  { id: 'dash-run', href: '/dash-run', label: 'Dash Run' },
  { id: 'orb-rush', href: '/orb-rush', label: 'Orb Rush' },
  { id: 'tennis', href: '/match', label: 'Tennis' },
  { id: 'signal-duel', href: '/signal-duel', label: 'Signal Duel' },
  { id: 'tile-tactics', href: '/tile-tactics', label: 'Tile Tactics' },
];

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
        <nav className="nav" aria-label="Main">
          {LINKS.map((link) => (
            <a key={link.id} href={link.href} aria-current={link.id === section ? 'page' : undefined}>
              {link.label}
            </a>
          ))}
        </nav>
      </div>
      <div className="row">
        {right}
        <PlayerNav profile={section === 'profile'} creating={section === 'create'} />
      </div>
    </header>
  );
}
