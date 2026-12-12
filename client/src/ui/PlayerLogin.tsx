import { useEffect, useRef, useState } from 'react';
import { fetchAccount, playerLogin, signIn, type AccountInfo } from '../account/WhopAccount';

export function PlayerLogin({ account }: { account?: AccountInfo }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState<AccountInfo | null | undefined>(account);
  useEffect(() => {
    if (account) { setInfo(account); return; }
    const controller = new AbortController();
    void fetchAccount(false, controller.signal).then(value => {
      if (!controller.signal.aborted) setInfo(value);
    });
    return () => controller.abort();
  }, [account]);
  if (info?.signed_in && !info.guest) return null;
  const google = info?.providers?.google;
  const whop = info?.providers?.whop ?? info?.can_sign_in;
  return <>
    <button className="btn player-login" type="button" onClick={() => dialog.current?.showModal()}>Log in</button>
    <dialog ref={dialog} className="login-dialog" aria-label="Player login" onClose={() => {
      dialog.current?.querySelector('form')?.reset(); setError(''); setRegister(false);
    }}
      onClick={e => { if (e.target === dialog.current) dialog.current?.close(); }}>
      <div className="stack">
        <button className="login-close" type="button" aria-label="Close" onClick={() => dialog.current?.close()}>×</button>
        <img src="/ketchup.svg" width="42" height="42" alt="Ketchup" />
        <h2>{register ? 'Create player account' : 'Log in to Ketchup'}</h2>
        <p>Keep your progress and rewards across devices.</p>
        {google && <button className="btn btn-lg" type="button" onClick={() => signIn('google')}>Continue with Google</button>}
        {whop && <button className="btn btn-lg" type="button" onClick={() => signIn('whop')}>Continue with Whop</button>}
        {info?.whop ? <>
          <form className="stack" onSubmit={async event => {
            event.preventDefault();
            if (busy) return;
            const data = new FormData(event.currentTarget);
            setBusy(true); setError('');
            try { await playerLogin(register, String(data.get('username')), String(data.get('password'))); }
            catch (err) { setError(err instanceof Error ? err.message : 'Please try again.'); }
            finally { setBusy(false); }
          }}>
            <label>Player name<input name="username" autoComplete="username" required pattern="[a-zA-Z0-9_\-]{3,30}"
              title="3–30 letters, numbers, underscores or hyphens" /></label>
            <label>Password<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'}
              required minLength={10} maxLength={128} placeholder={register ? 'At least 10 characters' : ''} /></label>
            {error && <small role="alert">{error}</small>}
            <button className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create account' : 'Log in'}</button>
          </form>
          <button className="login-switch" type="button" disabled={busy} onClick={() => { setRegister(!register); setError(''); }}>
            {register ? 'Already a player? Log in' : 'New player? Create account'}
          </button>
        </> : <small role="status">{info === undefined ? 'Checking sign-in options…' : 'Player accounts are unavailable right now.'}</small>}
        <button className="login-guest" type="button" onClick={() => dialog.current?.close()}>Continue as guest</button>
      </div>
    </dialog>
  </>;
}
