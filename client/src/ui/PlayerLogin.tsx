import { useEffect, useRef, useState } from 'react';
import { fetchAccount, signIn, type AccountInfo } from '../account/WhopAccount';

export function PlayerLogin({ account }: { account?: AccountInfo }) {
  const dialog = useRef<HTMLDialogElement>(null);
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
    <dialog ref={dialog} className="login-dialog" aria-label="Player login"
      onClick={e => { if (e.target === dialog.current) dialog.current?.close(); }}>
      <div className="stack">
        <button className="login-close" type="button" aria-label="Close" onClick={() => dialog.current?.close()}>×</button>
        <img src="/ketchup.svg" width="42" height="42" alt="Ketchup" />
        <h2>Log in to Ketchup</h2>
        <p>Keep your progress and rewards across devices.</p>
        <button className="btn btn-lg" type="button" disabled={!google} onClick={() => signIn('google')}>
          Continue with Google{whop && !google ? ' · Unavailable' : ''}
        </button>
        <button className="btn btn-lg" type="button" disabled={!whop} onClick={() => signIn('whop')}>
          Continue with Whop{google && !whop ? ' · Unavailable' : ''}
        </button>
        {!google && !whop && <small role="status">{info === undefined ? 'Checking sign-in options…'
          : info === null ? 'Could not reach the account server.' : 'Google and Whop sign-in aren’t configured on this server yet.'}</small>}
        <button className="login-guest" type="button" onClick={() => dialog.current?.close()}>Continue as guest</button>
      </div>
    </dialog>
  </>;
}
