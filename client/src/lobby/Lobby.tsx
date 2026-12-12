// The home screen: today's goal and streak, the game, what the rival has learned, how it learns, and rewards.
import React, { useCallback, useEffect, useState } from 'react';
import { fetchLobby, redeemReward, type LobbyData, type Progress, type Reward, type Rival } from '../account/api';
import { agentHttpBase, ensureGuest, signIn, startUpgrade } from '../account/WhopAccount';
import { GameLibrary } from './GameLibrary';
import { GAMES } from './catalog';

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

function GuestCard({ whop }: { whop: boolean }): React.ReactElement {
  return (
    <section className="card stack" style={{ gap: 12 }}>
      <span className="eyebrow">Your progress</span>
      <div style={{ fontWeight: 600, fontSize: 15 }}>Keep a streak, earn points, and let your rival remember you.</div>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>
        {whop ? 'Sign in to save your streak and points between visits. You can play right away without an account.' : 'Progress isn’t saved on this server. All games are playable.'}
      </p>
      {whop ? (
        <div>
          <button type="button" className="btn btn-primary" onClick={signIn}>Sign in</button>
        </div>
      ) : null}
    </section>
  );
}

function UpgradeButton({ small }: { small?: boolean }): React.ReactElement {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <span className="row" style={{ gap: 8 }}>
      <button
        type="button"
        className={`btn btn-primary ${small ? 'btn-sm' : ''}`}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setProblem(await startUpgrade());
          setBusy(false);
        }}
      >
        {busy ? 'Opening checkout…' : 'Get Rival Pass'}
      </button>
      {problem ? <span className="muted" style={{ fontSize: 12 }}>{problem}</span> : null}
    </span>
  );
}

function RivalNotes({ rival, canUpgrade }: { rival: Rival | undefined; canUpgrade: boolean }): React.ReactElement {
  if (rival?.locked) {
    return (
      <div className="stack" style={{ gap: 10 }}>
        <div style={{ filter: 'blur(3px)', opacity: 0.6, pointerEvents: 'none' }} aria-hidden>
          {[0.72, 0.4, 0.61].map((v, i) => (
            <div key={i} className="stack" style={{ gap: 4, marginBottom: 8 }}>
              <div className="skeleton" style={{ height: 10, width: `${50 + i * 12}%` }} />
              <div className="bar"><span style={{ width: pct(v) }} /></div>
            </div>
          ))}
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <span className="muted" style={{ fontSize: 12.5 }}>Rival Pass keeps your rival’s notes between matches.</span>
          {canUpgrade ? <UpgradeButton small /> : null}
        </div>
      </div>
    );
  }
  if (!rival || rival.notes.length === 0) {
    return <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>Rival notes appear here for Rival Pass players.</p>;
  }
  return (
    <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0, gap: 10 }}>
      {rival.notes.slice(0, 4).map((note) => (
        <li key={note.name} className="stack" style={{ gap: 4 }}>
          <div className="row between" style={{ fontSize: 12.5 }}>
            <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{note.label}</span>
            <span className="mono muted" style={{ fontSize: 11.5 }}>{pct(note.value)}</span>
          </div>
          <div className="bar"><span style={{ width: pct(note.value), opacity: 0.35 + 0.65 * note.confidence }} /></div>
        </li>
      ))}
    </ul>
  );
}

function RewardRow({ reward, onRedeem, busy }: { reward: Reward; onRedeem: (r: Reward) => void; busy: boolean }): React.ReactElement {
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
        disabled={!reward.available || !reward.affordable || busy}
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
        {rewards.map((r) => <RewardRow key={r.id} reward={r} onRedeem={onRedeem} busy={busyId === r.id} />)}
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

export function Lobby(): React.ReactElement {
  const [data, setData] = useState<LobbyData | null | undefined>(undefined);
  const [toast, setToast] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    await ensureGuest();
    setData(await fetchLobby());
  }, []);

  useEffect(() => {
    void load();
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const onRedeem = async (reward: Reward) => {
    setBusyId(reward.id);
    const result = await redeemReward(reward.id);
    setBusyId(null);
    if (result.ok) {
      setToast(result.status === 'demo' ? `${reward.title} redeemed (demo, nothing was sent).` : `${reward.title} redeemed.`);
      await load();
    } else {
      setToast(result.error || 'That didn’t work.');
    }
  };

  const account = data?.account;
  const progress = data?.progress ?? null;
  const signedIn = Boolean(account?.signed_in);

  return (
    <>
      <GameLibrary points={progress?.points}>
        {progress ? (
          <>
            <section className="grid grid-2" aria-label="Daily challenges">
              {progress.circuit ? <CircuitCard circuit={progress.circuit} /> : null}
              <TodayCard progress={progress} />
            </section>
            <section className="grid grid-2" aria-label="Points and rewards">
              <RewardsCard progress={progress} rewards={data?.rewards ?? []} onRedeem={onRedeem} busyId={busyId} />
              <ActivityCard progress={progress} />
            </section>
          </>
        ) : !agentHttpBase() ? (
          <p className="muted">Play any game against a local rival. Rewards and saved profiles require a game server.</p>
        ) : data === null ? (
          <section className="card row between" role="status">
            <span>Game server offline. You can still play locally.</span>
            <button type="button" className="btn btn-sm" onClick={() => void load()}>Reconnect</button>
          </section>
        ) : data === undefined ? (
          <div role="status" className="muted">Loading challenges and rewards…</div>
        ) : (
          <GuestCard whop={Boolean(account?.can_sign_in)} />
        )}
        {account?.can_upgrade ? (
          <section className="card row between rival-pass">
            <div className="stack">
              <h2 className="section-title">Ketchup Rival Pass</h2>
              <p className="muted arcade-rules">Keep a rival profile for every game with Whop.</p>
            </div>
            <UpgradeButton />
          </section>
        ) : null}
        {signedIn && account?.plan === 'pro' ? (
          <section className="card stack" aria-label="Rival profiles">
            <h2 className="section-title">Rival profiles</h2>
            {GAMES.map((game) => (
              <details key={game.id}>
                <summary>{game.title}</summary>
                <RivalNotes rival={data?.rivals[game.id]} canUpgrade={false} />
              </details>
            ))}
          </section>
        ) : null}
      </GameLibrary>
      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </>
  );
}
