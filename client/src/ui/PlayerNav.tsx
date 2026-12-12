import { useEffect, useId, useRef, useState } from 'react';
import { fetchProfile, type ProfileData } from '../account/api';
import { getSessionToken } from '../account/WhopAccount';
import { PlayerLogin } from './PlayerLogin';

const links = [
  ['My profile', '/profile', 'M20 21v-2a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v2 M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0'],
  ['Progress', '/profile#progress', 'M4 20v-6m8 6V9m8 11V4'],
  ['Rewards', '/profile#rewards', 'M4 10h16v11H4z M3 7h18v4H3z M12 7v14m0-14C6 7 6 2 9 2c2 0 3 5 3 5Zm0 0c6 0 6-5 3-5-2 0-3 5-3 5Z'],
  ['Sponsor desk', '/sponsor', 'M3 7h5l12-4v16L8 15H3z M8 7v8l2 6H6l-2-6'],
];

function Glyph({ path }: { path: string }) {
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={path} /></svg>;
}

export function PlayerNav({ profile = false, creating = false, lobby = false }: { profile?: boolean; creating?: boolean; lobby?: boolean }) {
  const [open, setOpen] = useState(false);
  const [player, setPlayer] = useState<ProfileData | null>(null);
  const menuId = useId();
  const menu = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    let active = true;
    if (getSessionToken()) void fetchProfile().then(data => { if (active) setPlayer(data); });
    const outside = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        toggle.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      active = false;
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  const name = player?.account.signed_in && !player.account.guest ? player.account.user?.name : null;
  return (
    <nav className="player-nav" aria-label="Player">
      {!creating && <a className="create-nav-link" href="/create"><Glyph path="M12 5v14M5 12h14" />Create game</a>}
      {lobby && <PlayerLogin />}
      <div className="profile-control" ref={menu}>
        <button className="profile-toggle" ref={toggle} type="button" aria-label="Profile" aria-controls={menuId} aria-expanded={open}
          aria-current={profile ? 'page' : undefined} onClick={() => setOpen(!open)}>
          <Glyph path={links[0][2]} />
        </button>
        {open && <div id={menuId} className="profile-links">
          <div className="profile-summary">
            <strong>{name || (getSessionToken() && !player ? 'Player account' : 'Guest player')}</strong>
            {player?.progress && <span>{player.progress.points.toLocaleString()} Ketchup points</span>}
          </div>
          {links.map(([label, href, path]) => <a key={href} href={href} onClick={() => setOpen(false)}><Glyph path={path} />{label}</a>)}
        </div>}
      </div>
    </nav>
  );
}
