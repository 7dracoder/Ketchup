import { useEffect, useRef, useState } from 'react';
import { Client } from '../../../agents/sdk/js/client.js';
import { agentSocketUrl, ensureGuest, withSession } from '../account/WhopAccount';
import { TopBar } from '../ui/TopBar';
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
  const previous = useRef<Signal | Position | 'none'>('none');
  const [match, setMatch] = useState(0);
  const [connection, setConnection] = useState<Connection>(custom ? 'local' : 'connecting');
  const [round, setRound] = useState(1);
  const [score, setScore] = useState({ player: 0, rival: 0 });
  const [result, setResult] = useState<Winner | null>(null);
  const [board, setBoard] = useState<Board>(() => Array(9).fill(null));
  const [signals, setSignals] = useState<{ player: Signal; rival: Signal } | null>(null);
  const [rivalNote, setRivalNote] = useState('');

  useEffect(() => {
    if (custom) return;
    let active = true;
    const setup = { ...details.setup, match_id: `${game}-${crypto.randomUUID()}` };
    const socket = new Client(setup, {
      bufferBeforeConnect: true,
      onMessage: (message) => {
        if (!active) return;
        if (message.type === 'ready') setConnection('connected');
        if (message.type === 'error') setRivalNote(message.about || 'The rival could not sync.');
      },
    });
    agent.current = socket;
    void (async () => {
      const url = agentSocketUrl();
      if (!url) { setConnection('local'); return; }
      await ensureGuest();
      if (!active) return;
      const connected = await socket.connect(5500, withSession(url));
      if (!connected && active) setConnection((status) => status === 'connected' ? status : 'local');
    })().catch(() => { if (active) setConnection('local'); });
    return () => {
      active = false;
      socket.close();
      agent.current = null;
    };
  }, [custom, details.setup, game, match]);

  const showStrategy = () => {
    const client = agent.current;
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
  };

  const playSignal = (player: Signal) => {
    if (result !== null) return;
    showStrategy();
    const client = agent.current;
    const lastSignal = SIGNALS.find((signal) => signal === previous.current);
    const difficulty = custom?.difficulty;
    const predictable = lastSignal && difficulty && difficulty !== 'standard';
    const localSignal = predictable
      ? SIGNALS.find((signal) => signalWinner(signal, lastSignal) === (difficulty === 'expert' ? 'player' : 'rival'))
      : undefined;
    const [pick, rule] = client?.pick('rival', 'signal', [...SIGNALS], { last_signal: previous.current })
      ?? [localSignal ?? SIGNALS[Math.floor(Math.random() * SIGNALS.length)], false];
    const rival = pick as Signal;
    client?.event('signal_played', { round, by: 'player', data: { signal: player } });
    client?.event('signal_played', {
      round, by: 'rival', data: { signal: rival }, picked: { signal: rival }, byRule: rule ? ['signal'] : [],
    });
    previous.current = player;
    setSignals({ player, rival });
    finish(signalWinner(player, rival));
  };

  const playTile = (index: number) => {
    if (result !== null || board[index] !== null) return;
    if (board.every((mark) => mark === null)) showStrategy();
    const next = [...board];
    next[index] = 'player';
    const client = agent.current;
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
    <>
      <TopBar section={game} />
      <main className="page arcade-match">
        <section className="card stack arcade-board">
          <div className="row between">
            <span className="eyebrow">{custom ? `Custom game · ${custom.difficulty}` : details.category}</span>
            <span className="chip" role="status">
              {connection === 'connected' ? 'Rival connected' : connection === 'local' ? 'Local play' : 'Connecting rival…'}
            </span>
          </div>
          <h1>{custom?.title ?? details.title}</h1>
          <p className="muted arcade-rules">{details.rules}</p>
          <div className="row between arcade-score" aria-label="Score">
            <strong>You {score.player}</strong>
            <span>Round {round} of {total}</span>
            <strong>Rival {score.rival}</strong>
          </div>
          {game === 'signal-duel' ? (
            <div className="signal-options">
              {SIGNALS.map((signal) => (
                <button key={signal} type="button" className="btn arcade-move" disabled={result !== null}
                  onClick={() => playSignal(signal)} aria-pressed={signals?.player === signal}>
                  {signalNames[signal]}
                </button>
              ))}
            </div>
          ) : (
            <div className="tile-grid" aria-label="Tile board">
              {board.map((mark, index) => (
                <button key={index} type="button" className="btn arcade-move" aria-label={`Tile ${index + 1}${mark ? `, ${mark === 'player' ? 'X' : 'O'}` : ''}`}
                  disabled={mark !== null || result !== null} onClick={() => playTile(index)}>
                  {mark === 'player' ? 'X' : mark === 'rival' ? 'O' : ''}
                </button>
              ))}
            </div>
          )}
          <div className="stack arcade-result" aria-live="polite">
            {signals ? <span>You chose {signalNames[signals.player]}. Rival chose {signalNames[signals.rival]}.</span> : null}
            {result !== null ? <strong>{result === 'none' ? 'Draw.' : result === 'player' ? 'You won the round.' : 'The rival won the round.'}</strong> : null}
            {complete ? <strong>{score.player === score.rival ? 'Match drawn.' : score.player > score.rival ? 'You won the match!' : 'The rival won the match.'}</strong> : null}
            {rivalNote ? <span className="muted">Rival strategy · {rivalNote}</span> : null}
          </div>
          <div className="row between">
            <a href={custom ? "/create" : "/"} className="btn">{custom ? "Game studio" : "All games"}</a>
            {result !== null ? <button className="btn btn-primary" type="button" onClick={next}>{complete ? 'Play again' : 'Next round'}</button> : null}
          </div>
        </section>
      </main>
    </>
  );
}
