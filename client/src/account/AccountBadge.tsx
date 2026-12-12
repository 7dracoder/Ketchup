// Header control: who is playing, their plan, Upgrade (Whop checkout) and Sign in / Sign out.
import React, { useEffect, useRef, useState } from 'react';
import {
  ensureGuest, fetchAccount, justUpgraded, signIn, signOut, startUpgrade, waitForPro, type AccountInfo,
} from './WhopAccount';

const MONO = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

const chip: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  height: 26,
  padding: '0 9px',
  borderRadius: 6,
  background: '#fafaf8',
  border: '1px solid #e5e4df',
  fontFamily: MONO,
  fontSize: 10.5,
  fontWeight: 500,
  color: '#141413',
  letterSpacing: '0.02em',
  whiteSpace: 'nowrap',
  textDecoration: 'none',
  cursor: 'pointer',
};

export function AccountBadge(): React.ReactElement | null {
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(justUpgraded());
  // The plan the current match connected with. A purchase mid-match needs a reload to apply.
  const startedAdaptive = useRef<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      await ensureGuest();
      const info = await fetchAccount(justUpgraded());
      if (!alive) return;
      setAccount(info);
      if (info && startedAdaptive.current === null) startedAdaptive.current = info.adaptive;
      if (justUpgraded() && info?.plan !== 'pro') {
        const ok = await waitForPro();
        if (alive && !ok) {
          setUnlocking(false);
          setNote('Payment received? It can take a minute. Refresh to check.');
        }
      } else {
        setUnlocking(false);
      }
    })();
    const onFocus = () => {
      void fetchAccount(true).then((info) => alive && info && setAccount(info));
    };
    window.addEventListener('focus', onFocus);
    return () => {
      alive = false;
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 4000);
    return () => clearTimeout(t);
  }, [note]);

  if (!account || !account.whop) return null;

  const upgrade = async () => {
    setBusy(true);
    const problem = await startUpgrade();
    setBusy(false);
    if (problem) setNote(problem);
  };

  const pro = account.plan === 'pro';
  const needsReload = pro && startedAdaptive.current === false;
  const name = account.guest ? 'Guest' : account.user?.name || 'Player';

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, position: 'relative' }}>
      {account.signed_in ? (
        <span style={{ ...chip, cursor: 'default' }} title={pro ? 'Rival Pass saves your play profile between matches.' : 'Free play'}>
          {account.user?.picture ? <img src={account.user.picture} alt="" width={14} height={14} style={{ borderRadius: '50%' }} /> : null}
          <span>{name}</span>
          <span style={{ padding: '1px 5px', borderRadius: 3, background: pro ? '#ecfdf5' : '#f4f4f1', color: pro ? '#047857' : '#8c8b85', fontWeight: 600 }}>
            {unlocking ? 'UNLOCKING…' : pro ? 'PASS' : 'FREE'}
          </span>
        </span>
      ) : null}
      {needsReload ? (
        <button type="button" className="lab-btn" style={{ ...chip, background: '#ecfdf5', borderColor: '#a7f3d0' }} onClick={() => window.location.reload()}>
          Reload to unlock
        </button>
      ) : null}
      {!pro && !unlocking && account.can_upgrade ? (
        <button type="button" className="lab-btn" disabled={busy} style={{ ...chip, background: '#141413', color: '#ffffff', borderColor: '#141413', opacity: busy ? 0.6 : 1 }} onClick={() => void upgrade()} title="Get Rival Pass through Whop">
          {busy ? 'Opening…' : 'Rival Pass'}
        </button>
      ) : null}
      {account.can_sign_in && (!account.signed_in || account.guest) ? (
        <button type="button" className="lab-btn" style={chip} onClick={signIn} title="Keep your streak and Pro on any device">
          Sign in with Whop
        </button>
      ) : null}
      {account.signed_in && !account.guest ? (
        <button type="button" className="lab-btn" style={{ ...chip, color: '#8c8b85' }} onClick={signOut}>
          Sign out
        </button>
      ) : null}
      {note ? (
        <span role="status" style={{ position: 'absolute', top: 32, right: 0, background: '#141413', color: '#fff', fontSize: 12, padding: '6px 10px', borderRadius: 8, whiteSpace: 'nowrap', zIndex: 60 }}>
          {note}
        </span>
      ) : null}
    </span>
  );
}
