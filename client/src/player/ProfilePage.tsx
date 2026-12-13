import React, { useCallback, useEffect, useRef, useState } from 'react';
import { fetchProfile, redeemReward, type ProfileData, type Progress, type Reward, type Rival } from '../account/api';
import { agentHttpBase, ensureGuest, justUpgraded, redeemCode, signOut, startUpgrade, waitForPro, type AccountInfo } from '../account/WhopAccount';
import { PlayerLogin } from '../ui/PlayerLogin';
import { TopBar } from '../ui/TopBar';
import { GAMES } from '../lobby/catalog';
import { madeCover } from '../account/api';
import { customGameLink, deleteCustomGame, savedGames } from '../engine/CustomGame';
import { madeGameLink, type MadeGame } from '../engine/MadeGame';
import { confirmDelete, removeMadeGame, useMyGames } from '../made/library';

function CircuitCard({ circuit }: { circuit: NonNullable<Progress['circuit']> }) {
  return (
    <section className="card stack" aria-label="Bilt Arcade Circuit">
      <div className="row between">
        <h2 className="section-title">Bilt Arcade Circuit</h2>
        <span className="chip">{circuit.completed.length} / {circuit.games.length}</span>
      </div>
      <p className="muted arcade-rules">Finish a round in each circuit game today to earn {circuit.bonus} Ketchup points.</p>
      <div className="row circuit-games">
        {GAMES.filter((game) => circuit.games.includes(game.id)).map((game) => (
          <a className={`btn btn-sm ${circuit.completed.includes(game.id) ? 'chip-green' : ''}`}
            href={game.href} key={game.id}>
            {circuit.completed.includes(game.id) ? '✓ ' : ''}{game.title}
          </a>
        ))}
      </div>
    </section>
  );
}

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

function Flame({ lit }: { lit: boolean }): React.ReactElement {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden fill={lit ? '#f97316' : 'none'} stroke={lit ? '#ea580c' : '#b5b4ae'} strokeWidth="1.6">
      <path d="M12 2.5c.6 3.2 4.5 5.3 4.5 10a4.5 4.5 0 0 1-9 0c0-2 1-3.4 2-4.5.2 1.6 1 2.6 2 3 0-3.2.2-5.6.5-8.5Z" strokeLinejoin="round" />
    </svg>
  );
}

function TodayCard({ progress }: { progress: Progress }): React.ReactElement {
  const goal = progress.today.goal;
  const share = Math.min(1, progress.today.progress / Math.max(1, goal.target));
  const next = progress.next_milestone;
  return (
    <section className="card stack" style={{ gap: 14 }} aria-label="Today">
      <div className="row between">
        <span className="eyebrow">Today</span>
        {progress.today.done ? <span className="chip chip-green"><span className="dot" />Goal done · +100</span> : <span className="chip">+100 on completion</span>}
      </div>
      <div className="row" style={{ gap: 14, alignItems: 'flex-start' }}>
        <div className="stack" style={{ gap: 2, minWidth: 92 }}>
          <div className="row" style={{ gap: 6 }}>
            <Flame lit={progress.played_today && progress.streak > 0} />
            <span className="stat-value">{progress.streak}</span>
          </div>
          <span className="stat-label">day streak</span>
        </div>
        <div className="grow stack" style={{ gap: 8 }}>
          <div style={{ fontWeight: 500 }}>{goal.title}</div>
          <div className={`bar ${progress.today.done ? 'bar-green' : ''}`}><span style={{ width: pct(share) }} /></div>
          <div className="row between muted" style={{ fontSize: 12 }}>
            <span>{progress.today.progress} of {goal.target}</span>
            <span>{progress.played_today ? 'Streak safe today' : 'Play a round to keep your streak'}</span>
          </div>
        </div>
      </div>
      {next ? (
        <div className="row muted" style={{ fontSize: 12, gap: 6 }}>
          <span className="chip chip-amber">{next.days - progress.streak} {next.days - progress.streak === 1 ? 'day' : 'days'} to “{next.name}”</span>
          <span>+{next.bonus} points</span>
          {progress.freezes > 0 ? <span className="chip chip-blue">{progress.freezes} streak {progress.freezes === 1 ? 'freeze' : 'freezes'}</span> : null}
        </div>
      ) : null}
    </section>
  );
}

function PlayerIdentity({ account }: { account?: AccountInfo }) {
  const linked = Boolean(account?.signed_in && !account.guest);
  const name = linked ? account?.user?.name || 'Player' : 'Guest player';
  const picture = linked ? account?.user?.picture : undefined;
  const [pictureFailed, setPictureFailed] = useState(false);
  return (
    <section className="card player-identity" aria-label="Player identity">
      <span className="player-avatar" aria-hidden>
        {picture && !pictureFailed ? <img src={picture} alt="" referrerPolicy="no-referrer" onError={() => setPictureFailed(true)} /> : name.charAt(0).toUpperCase()}
      </span>
      <div className="stack grow">
        <div className="row player-identity-title">
          <h2 className="section-title">{name}</h2>
          {linked && <span className="chip chip-green">{account?.user?.id.startsWith('player_') ? 'Signed in'
            : account?.user?.id.startsWith('google_') ? 'Google linked' : 'Whop linked'}</span>}
          {account?.plan === 'pro' ? <span className="chip chip-amber">Rival Pass</span> : null}
        </div>
        <p className="muted arcade-rules">{linked
          ? 'Your Ketchup progress and rewards are tied to this account.'
          : account?.guest ? 'Your guest progress is tied to this browser.' : 'You can play as a guest.'}</p>
      </div>
      {linked ? <button type="button" className="btn" onClick={signOut}>Sign out</button>
        : <PlayerLogin account={account} />}
    </section>
  );
}

function StatsCard({ progress }: { progress: Progress }) {
  return (
    <dl className="player-stats card" aria-label="Lifetime stats">
      {[
        ['Matches played', progress.matches],
        ['Rounds won', progress.wins],
        ['Best streak', `${progress.best_streak} days`],
        ['Points earned', progress.lifetime_points],
      ].map(([label, value]) => (
        <div key={label}><dt className="stat-label">{label}</dt><dd className="stat-value">{value.toLocaleString()}</dd></div>
      ))}
    </dl>
  );
}

function RedemptionHistory({ redeemed }: { redeemed: Progress['redeemed'] }) {
  return (
    <section className="card stack" aria-label="Redeemed rewards">
      <h3 className="section-title">Redeemed rewards</h3>
      {redeemed.length === 0 ? <p className="muted arcade-rules">Redeemed rewards appear here.</p> : (
        <ul className="redemption-list">
          {redeemed.map((item, index) => (
            <li className="row between" key={item.order_id ?? `${item.id}-${item.at}-${index}`}>
              <span>{item.title ?? (item.id === 'streak_freeze' ? 'Streak freeze' : 'Bilt reward')}</span>
              <span className="muted">{item.status === 'demo' ? 'Demo · ' : ''}{item.at.slice(0, 10)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function UpgradeButton(): React.ReactElement {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <span className="stack">
      <button type="button" className="btn btn-primary" disabled={busy} onClick={async () => {
        setBusy(true);
        setProblem(await startUpgrade());
        setBusy(false);
      }}>{busy ? 'Opening checkout…' : 'Get Rival Pass'}</button>
      {problem ? <span className="muted" role="status">{problem}</span> : null}
    </span>
  );
}

function CodeEntry({ onUnlocked }: { onUnlocked: () => void }): React.ReactElement {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <form className="stack code-entry" onSubmit={async (event) => {
      event.preventDefault();
      setBusy(true);
      const error = await redeemCode(code.trim());
      setBusy(false);
      setProblem(error);
      if (!error) { setCode(''); onUnlocked(); }
    }}>
      <label className="creator-field">Have a code?
        <span className="row">
          <input value={code} onChange={(event) => setCode(event.target.value)} autoComplete="off"
            spellCheck={false} maxLength={200} aria-describedby="code-problem" />
          <button type="submit" className="btn" disabled={busy || !code.trim()}>{busy ? 'Checking…' : 'Apply'}</button>
        </span>
      </label>
      <span id="code-problem" className="muted" role="status">{problem}</span>
    </form>
  );
}

function RivalNotes({ rival }: { rival: Rival | undefined }): React.ReactElement {
  if (!rival?.notes.length) {
    return <p className="muted arcade-rules">Play this game to start building a rival profile.</p>;
  }
  return (
    <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0, gap: 10 }}>
      {rival.notes.slice(0, 4).map((note) => (
        <li key={note.name} className="stack" style={{ gap: 4 }}>
          <div className="row between" style={{ fontSize: 12.5 }}>
            <span className="grow">{note.label}</span>
            <span className="mono muted">{pct(note.value)}</span>
          </div>
          <div className="bar"><span style={{ width: pct(note.value), opacity: 0.35 + 0.65 * note.confidence }} /></div>
        </li>
      ))}
    </ul>
  );
}

function RewardRow({ reward, onRedeem, busy, disabled }: { reward: Reward; onRedeem: (r: Reward) => void; busy: boolean; disabled: boolean }): React.ReactElement {
  const label = !reward.available ? 'Unavailable' : reward.affordable ? `Redeem · ${reward.cost} pts` : `${reward.cost} pts`;
  return (
    <li className="row" style={{ gap: 12, padding: '10px 0', borderTop: '1px solid var(--border)' }}>
      <div className="grow stack" style={{ gap: 2 }}>
        <div className="row" style={{ gap: 6 }}>
          <span style={{ fontWeight: 500 }}>{reward.title}</span>
          {reward.kind === 'bilt' ? <span className="chip">Bilt</span> : null}
          {reward.kind === 'bilt' && reward.mode === 'demo' ? <span className="chip chip-amber">Demo</span> : null}
          {reward.owned ? <span className="chip chip-blue">{reward.owned} owned</span> : null}
        </div>
        <span className="muted" style={{ fontSize: 12.5 }}>{reward.available ? reward.about : reward.why_not}</span>
      </div>
      <button
        type="button"
        className={`btn btn-sm ${reward.available && reward.affordable ? 'btn-primary' : ''}`}
        disabled={!reward.available || !reward.affordable || disabled}
        onClick={() => onRedeem(reward)}
      >
        {busy ? 'Working…' : label}
      </button>
    </li>
  );
}

function RewardsCard({ progress, rewards, onRedeem, busyId }: {
  progress: Progress;
  rewards: Reward[];
  onRedeem: (r: Reward) => void;
  busyId: string | null;
}): React.ReactElement {
  return (
    <section className="card stack" style={{ gap: 12 }} aria-label="Rewards">
      <div className="row between">
        <div className="stack" style={{ gap: 2 }}>
          <span className="eyebrow">Points</span>
          <span className="stat-value">{progress.points.toLocaleString()}</span>
        </div>
        <div className="stack" style={{ gap: 2, textAlign: 'right' }}>
          <span className="stat-label">Best streak {progress.best_streak}d</span>
          <span className="stat-label">{progress.wins} of {progress.rounds} rounds won</span>
        </div>
      </div>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {progress.milestones.map((m) => (
          <span key={m.days} className={`chip ${m.earned ? 'chip-green' : ''}`} title={`${m.name}: +${m.bonus} points`}>
            {m.earned ? '✓ ' : ''}{m.days}-day
          </span>
        ))}
      </div>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {rewards.map((r) => <RewardRow key={r.id} reward={r} onRedeem={onRedeem} busy={busyId === r.id} disabled={busyId !== null} />)}
      </ul>
    </section>
  );
}

function ActivityCard({ progress }: { progress: Progress }): React.ReactElement {
  return (
    <section className="card stack" style={{ gap: 8 }} aria-label="Recent points">
      <span className="eyebrow">Recent</span>
      {progress.ledger.length === 0 ? (
        <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>Points you earn show up here.</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {progress.ledger.slice(0, 7).map((entry, i) => (
            <li key={i} className="row between" style={{ padding: '7px 0', borderTop: i ? '1px solid var(--border)' : 'none', fontSize: 12.5 }}>
              <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.why}</span>
              <span className="mono" style={{ color: entry.points >= 0 ? 'var(--green)' : 'var(--ink-3)' }}>
                {entry.points >= 0 ? '+' : ''}{entry.points}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The games this player made in Game Studio, each with Play and Delete. Remixes saved only in this browser show too. */
function MyGames({ onDone }: { onDone: (message: string) => void }) {
  const { games, loading, offline, refresh, setGames } = useMyGames();
  const [legacy, setLegacy] = useState(savedGames);
  const [busy, setBusy] = useState('');
  async function remove(game: MadeGame) {
    if (!confirmDelete(game.spec.title)) return;
    setBusy(game.id);
    const problem = await removeMadeGame(game);
    setBusy('');
    if (problem) { onDone(problem); return; }
    setGames(list => list.filter(item => item.id !== game.id));
    void refresh();
    onDone(`${game.spec.title} was deleted.`);
  }
  return (
    <section id="games" className="player-section" aria-labelledby="player-games">
      <h2 id="player-games">Your games</h2>
      {loading && !games.length ? <p className="muted" role="status">Loading your games…</p> : null}
      {offline ? <p className="muted">Can’t reach the game server. Showing games saved in this browser.</p> : null}
      {!loading && !games.length && !legacy.length ? <p className="muted">Games you make in <a href="/create">Game Studio</a> show up here.</p> : null}
      <div className="grid grid-3 player-games">
        {games.map(game => <article key={game.id} className="card stack" data-game={game.id}>
          <img src={madeCover(game)} alt="" className="player-game-cover" />
          <strong>{game.spec.title}</strong>
          <small className="muted">{game.spec.rounds} {game.spec.rounds === 1 ? 'round' : 'rounds'} · {game.created ? new Date(game.created * 1000).toLocaleDateString() : ''}</small>
          <div className="row">
            <a className="btn btn-sm btn-primary" href={madeGameLink(game.id)}>Play</a>
            <button type="button" className="btn btn-sm" disabled={busy === game.id} aria-label={`Delete ${game.spec.title}`}
              onClick={() => void remove(game)}>{busy === game.id ? 'Deleting…' : 'Delete'}</button>
          </div>
        </article>)}
        {legacy.map(game => <article key={game.title} className="card stack">
          <strong>{game.title}</strong>
          <small className="muted">Remix · saved in this browser</small>
          <div className="row">
            <a className="btn btn-sm btn-primary" href={customGameLink(game)}>Play</a>
            <button type="button" className="btn btn-sm" aria-label={`Delete ${game.title}`} onClick={() => {
              if (!confirmDelete(game.title)) return;
              if (deleteCustomGame(game)) { setLegacy(savedGames()); onDone(`${game.title} was deleted.`); }
            }}>Delete</button>
          </div>
        </article>)}
      </div>
    </section>
  );
}

export function ProfilePage(): React.ReactElement {
  const [data, setData] = useState<ProfileData | null | undefined>(undefined);
  const [toast, setToast] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(justUpgraded());

  const load = useCallback(async () => {
    await ensureGuest();
    setData(await fetchProfile());
  }, []);

  useEffect(() => {
    void load();
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [load]);

  useEffect(() => {
    if (!justUpgraded()) return;
    if (!agentHttpBase()) { setUnlocking(false); return; }
    let active = true;
    void waitForPro().then((paid) => {
      if (active && !paid) {
        setUnlocking(false);
        setToast('Whop is still confirming your Rival Pass. Check back shortly.');
      }
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const onRedeem = async (reward: Reward) => {
    setBusyId(reward.id);
    const result = await redeemReward(reward.id);
    if (result.ok) {
      setToast(result.status === 'demo' ? `${reward.title} redeemed in demo mode.` : `${reward.title} redeemed.`);
      await load();
    } else {
      setToast(result.error || 'Redemption failed. Try again.');
    }
    setBusyId(null);
  };

  const account = data?.account;
  const progress = data?.progress;
  const online = Boolean(agentHttpBase());
  const unavailable = !online ? 'Connect a game server to save a profile and earn rewards.'
    : 'Progress and rewards are unavailable until your player session is ready.';

  return (
    <>
      <TopBar section="profile" />
      <main className="page player-page">
        <header className="player-page-heading">
          <h1>Player profile</h1>
          <a className="btn" href="/">Back to games</a>
        </header>
        <PlayerIdentity key={account?.user?.id ?? 'guest'} account={account} />
        {data === undefined && online ? <p role="status" className="muted">Loading your player profile…</p> : null}
        {data === null && online ? (
          <section className="card row between" role="status">
            <span>Can’t reach the game server.</span>
            <button type="button" className="btn btn-sm" onClick={() => void load()}>Reconnect</button>
          </section>
        ) : null}

        {online ? <MyGames onDone={setToast} /> : null}

        <section id="progress" className="player-section" aria-labelledby="player-progress">
          <h2 id="player-progress">Progress</h2>
          {progress ? (
            <>
              <StatsCard progress={progress} />
              <div className="grid grid-2">
                <TodayCard progress={progress} />
                {progress.circuit ? <CircuitCard circuit={progress.circuit} /> : null}
              </div>
              <ActivityCard progress={progress} />
            </>
          ) : <p className="muted">{unavailable}</p>}
        </section>

        <section id="rewards" className="player-section" aria-labelledby="player-rewards">
          <h2 id="player-rewards">Rewards</h2>
          <details className="card bilt-how">
            <summary>How Bilt rewards work</summary>
            <p className="muted arcade-rules">Finish a round each in Tennis, Signal Duel, and Tile Tactics on the same day to earn the Bilt Arcade Circuit bonus. Spend your Ketchup points on rewards from the catalog.</p>
            <p className="muted arcade-rules">Demo redemptions spend Ketchup points and show a receipt here. Live Bilt rewards require the Bilt partner connection.</p>
          </details>
          {progress ? (
            <div className="grid grid-2">
              <RewardsCard progress={progress} rewards={data?.rewards ?? []} onRedeem={onRedeem} busyId={busyId} />
              <RedemptionHistory redeemed={progress.redeemed ?? []} />
            </div>
          ) : <p className="muted">{unavailable}</p>}
        </section>

        {account?.plan === 'pro' ? (
          <section className="card player-rivals stack" aria-labelledby="player-rivals">
            <h2 id="player-rivals" className="section-title">Rival profiles</h2>
            {GAMES.map((game) => (
              <details key={game.id}>
                <summary>{game.title}</summary>
                <RivalNotes rival={data?.rivals[game.id]} />
              </details>
            ))}
          </section>
        ) : account?.plan === 'free' || unlocking ? (
          <section className="card row between rival-pass">
            <div className="stack">
              <h2 className="section-title">Ketchup Rival Pass</h2>
              <p className="muted arcade-rules">Keep a rival profile for each game with Whop.</p>
            </div>
            {unlocking ? <span role="status">Confirming with Whop…</span> : <div className="stack">
              {account?.can_upgrade ? <UpgradeButton /> : null}
              <CodeEntry onUnlocked={() => { setToast('Rival Pass unlocked.'); void load(); }} />
            </div>}
          </section>
        ) : null}
        {toast ? <div className="toast" role="status">{toast}</div> : null}
      </main>
    </>
  );
}
