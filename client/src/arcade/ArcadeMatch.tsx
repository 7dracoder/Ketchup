import { useEffect, useRef, useState } from 'react';
import { Client } from '../../../agents/sdk/js/client.js';
import { ensureGuest, fetchRivalLine, httpRounds, recordRound, rivalSocket, withSession } from '../account/WhopAccount';
import { MatchLayout } from '../ui/MatchLayout';
import { GameHud } from '../ui/GameHud';
import { confirmBonus, SponsorLayer, SponsorLink, SponsorMark, SponsorMarquee, sponsorMoment } from '../ui/Sponsor';
import { useCampaign } from '../account/campaigns';
import type { CustomGame } from '../engine/CustomGame';
import {
  ARCADE, SIGNALS, rivalTile, signalWinner, tilePosition, tileResult,
  type ArcadeGame, type Board, type Position, type Signal, type Winner,
} from './games';

const signalNames: Record<Signal, string> = { flare: 'Flare', echo: 'Echo', shield: 'Shield' };

type Connection = 'connecting' | 'connected' | 'local';

export function ArcadeMatch({ game, custom }: { game: ArcadeGame; custom?: CustomGame }) {
  const details = ARCADE[game];
  const total = custom?.rounds ?? details.setup.plan.rounds;
  const agent = useRef<Client | null>(null);
  const localMatch = useRef('');
  const previous = useRef<Signal | Position | 'none'>('none');
  const [match, setMatch] = useState(0);
  const [paused, setPaused] = useState(false);
  const [matchId, setMatchId] = useState('');
  const [connection, setConnection] = useState<Connection>(custom ? 'local' : 'connecting');
  const [round, setRound] = useState(1);
  const [score, setScore] = useState({ player: 0, rival: 0 });
  const [result, setResult] = useState<Winner | null>(null);
  const [board, setBoard] = useState<Board>(() => Array(9).fill(null));
  const [signals, setSignals] = useState<{ player: Signal; rival: Signal } | null>(null);
  const [rivalNote, setRivalNote] = useState('');
  const campaign = useCampaign();

  useEffect(() => {
    localMatch.current = custom ? '' : `${game}-${crypto.randomUUID()}`;
    const transport = custom ? null : rivalSocket();
    if (!transport) { setConnection('local'); return; }
    let active = true;
    const setup = { ...details.setup, match_id: localMatch.current };
    const socket = new Client(setup, {
      bufferBeforeConnect: true,
      WebSocket: transport.WebSocket,
      onMessage: (message) => {
        if (!active) return;
        if (message.type === 'campaign_reward') confirmBonus(message.points);
        if (message.type === 'ready') {
          setConnection('connected');
          setMatchId(setup.match_id);
        }
        if (message.type === 'error') setRivalNote(message.about || 'The rival could not sync.');
      },
    });
    agent.current = socket;
    void (async () => {
      await ensureGuest();
      if (!active) return;
      const connected = await socket.connect(5500, withSession(transport.url));
      if (!connected && active) setConnection((status) => status === 'connected' ? status : 'local');
    })().catch(() => { if (active) setConnection('local'); });
    return () => {
      active = false;
      socket.close();
      agent.current = null;
    };
  }, [custom, details.setup, game, match]);

  const showStrategy = () => {
    const client = connection === 'connected' ? agent.current : null;
    if (client?.pending) {
      const update = client.pending;
      client.startRound();
      const line = update.plan?.[0] ?? update.observations?.[0];
      if (typeof line === 'string') setRivalNote(line);
    }
  };

  const finish = (winner: Winner) => {
    const next = {
      player: score.player + Number(winner === 'player'),
      rival: score.rival + Number(winner === 'rival'),
    };
    setScore(next);
    setResult(winner);
    agent.current?.roundEnd({ round, winner, how: winner === 'none' ? 'draw' : 'win', score: next, brk: false });
    if (!agent.current || httpRounds()) void recordRound(localMatch.current, game, round, winner).then((points) => { if (points) confirmBonus(points); });
    if (winner === 'player') sponsorMoment(game === 'tile-tactics' ? 'Three in a row' : 'Round won');
    if (!agent.current || httpRounds()) void fetchRivalLine(game, round, winner, next.player, next.rival).then((line) => { if (line) setRivalNote(line); });
  };

  const playSignal = (player: Signal) => {
    if (result !== null) return;
    showStrategy();
    const client = connection === 'connected' ? agent.current : null;
    const lastSignal = SIGNALS.find((signal) => signal === previous.current);
    const difficulty = custom?.difficulty;
    const predictable = lastSignal && (difficulty === 'expert' || difficulty === 'relaxed' || Math.random() < .65);
    const localSignal = predictable
      ? SIGNALS.find((signal) => signalWinner(signal, lastSignal) === (difficulty === 'relaxed' ? 'rival' : 'player'))
      : undefined;
    const [pick, rule] = client?.pick('rival', 'signal', [...SIGNALS], { last_signal: previous.current })
      ?? [localSignal ?? SIGNALS[Math.floor(Math.random() * SIGNALS.length)], false];
    const rival = pick as Signal;
    client?.event('signal_played', { round, by: 'player', data: { signal: player } });
    client?.event('signal_played', {
      round, by: 'rival', data: { signal: rival }, picked: { signal: rival }, byRule: rule ? ['signal'] : [],
    });
    if (!client?.update?.plan?.length) setRivalNote(lastSignal && predictable
      ? `I played ${signalNames[rival]} after your last ${signalNames[lastSignal]}.`
      : `I played ${signalNames[rival]}. You went with ${signalNames[player]}.`);
    previous.current = player;
    setSignals({ player, rival });
    finish(signalWinner(player, rival));
  };

  const playTile = (index: number) => {
    if (result !== null || board[index] !== null) return;
    if (board.every((mark) => mark === null)) showStrategy();
    const next = [...board];
    next[index] = 'player';
    const client = connection === 'connected' ? agent.current : null;
    const position = tilePosition(index);
    previous.current = position;
    client?.event('tile_played', { round, by: 'player', data: { position } });
    let winner = tileResult(next);
    if (winner === null) {
      let chosen: string | undefined;
      let byRule = false;
      const square = rivalTile(next, (legal) => {
        if (client) [chosen, byRule] = client.pick('rival', 'placement', legal, { last_position: position });
        if (custom?.difficulty === 'expert') return legal.includes('center') ? 'center' : legal.includes('corner') ? 'corner' : legal[0];
        return (chosen as Position | undefined) ?? legal[Math.floor(Math.random() * legal.length)];
      }, custom?.difficulty !== 'relaxed');
      next[square] = 'rival';
      if (!client?.update?.plan?.length) setRivalNote(`You took tile ${index + 1}. I'll take tile ${square + 1}.`);
      client?.event('tile_played', {
        round, by: 'rival', data: { position: tilePosition(square) },
        picked: chosen ? { placement: chosen } : undefined, byRule: byRule ? ['placement'] : [],
      });
      winner = tileResult(next);
    }
    setBoard(next);
    if (winner !== null) finish(winner);
  };

  const complete = result !== null && round === total;
  const next = () => {
    if (complete) {
      setMatch((number) => number + 1);
      setMatchId('');
      setRound(1);
      setScore({ player: 0, rival: 0 });
      setConnection(custom ? 'local' : 'connecting');
      setRivalNote('');
      previous.current = 'none';
    } else {
      setRound(round + 1);
    }
    setResult(null);
    setSignals(null);
    setBoard(Array(9).fill(null));
  };

  return (
    <MatchLayout line={rivalNote || (game === 'signal-duel' ? 'Pick your first signal. Let’s see how you open.' : 'Your move. Three in a row takes the board.')} game={game} matchId={matchId}
      connection={connection === 'connected' ? 'Rival connected' : connection === 'local' ? 'Local play' : 'Connecting rival…'}>
      <main className="arcade-match" style={{ '--game-art': `url(/art/${game}.webp)`, '--sponsor': campaign?.color } as React.CSSProperties}>
        <SponsorLayer />
        <GameHud {...score} detail={`Round ${round} of ${total}`} pause={() => setPaused(!paused)} paused={paused} />
        {paused ? <div className="game-menu">
          <strong>Paused</strong>
          <span>{details.rules}</span>
          <button className="btn btn-primary" onClick={() => setPaused(false)}>Resume play</button>
          <a href={custom ? '/create' : '/'} className="btn">{custom ? 'Game studio' : 'All games'}</a>
        </div> : <section className="stack arcade-board">
          <SponsorMarquee />
          <h1>{custom?.title ?? details.title}</h1>
          <p className="muted arcade-rules">{details.rules}</p>
          {game === 'signal-duel' ? (
            <div className="signal-options">
              {SIGNALS.map((signal) => (
                <button key={signal} type="button" className="btn arcade-move" disabled={result !== null}
                  onClick={() => playSignal(signal)} aria-pressed={signals?.player === signal}>
                  <svg aria-hidden="true" viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round">
                    {signal === 'flare' ? <path d="M36 5 12 36h17l-2 23 25-33H35z" />
                      : signal === 'shield' ? <path d="M32 6 10 14v16q0 17 22 28 22-11 22-28V14z M22 31l7 7 14-15" />
                      : <path d="M6 30v4m9-13v22m9-30v38m9-45v52m9-43v34m9-28v22m8-13v4" />}
                  </svg>
                  {signalNames[signal]}
                  {campaign && <span className="move-sponsor" aria-hidden="true"><SponsorMark campaign={campaign} /></span>}
                </button>
              ))}
            </div>
          ) : (
            <div className="tile-grid" aria-label="Tile board">
              {board.map((mark, index) => (
                <button key={index} type="button" className="btn arcade-move" data-mark={mark} aria-label={`Tile ${index + 1}${mark ? `, ${mark === 'player' ? 'X' : 'O'}` : ''}`}
                  disabled={mark !== null || result !== null} onClick={() => playTile(index)}>
                  {mark === 'player' ? 'X' : mark === 'rival' ? 'O'
                    : campaign ? <span className="tile-back" aria-hidden="true"><SponsorMark campaign={campaign} /></span> : ''}
                </button>
              ))}
            </div>
          )}
          <div className="stack arcade-result" aria-live="polite">
            {signals ? <span>You chose {signalNames[signals.player]}. Rival chose {signalNames[signals.rival]}.</span> : null}
            {result !== null ? <strong>{result === 'none' ? 'Draw.' : result === 'player' ? 'You won the round.' : 'The rival won the round.'}</strong> : null}
            {complete ? <strong>{score.player === score.rival ? 'Match drawn.' : score.player > score.rival ? 'You won the match!' : 'The rival won the match.'}</strong> : null}
            {result !== null && <SponsorLink />}
          </div>
          {result !== null && <button className="btn btn-primary" type="button" onClick={next}>{complete ? 'Play again' : 'Next round'}</button>}
          <SponsorMarquee lines />
        </section>}
      </main>
    </MatchLayout>
  );
}
