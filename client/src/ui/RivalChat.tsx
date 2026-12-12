import { useEffect, useRef, useState } from 'react';
import { rivalSays, useRivalFeed, type Meter } from './rivalFeed';

function clock(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

const moves = {
  up: { arrow: '▲', label: 'Stepped up' },
  down: { arrow: '▼', label: 'Eased off' },
  hold: { arrow: '■', label: 'Holding' },
} as const;

function RivalMeter({ meter, adapting }: { meter: Meter; adapting: boolean }) {
  const share = Math.round(meter.share * 100);
  const [low, high] = meter.band.map((edge) => Math.round(edge * 100));
  const move = moves[meter.move];
  const fair = share < low ? 'under' : share > high ? 'over' : 'in';
  return <div className="rival-meter" role="group" aria-label="Rival difficulty">
    <div className="rival-meter-row">
      <span>Rival difficulty</span>
      <b aria-live="polite">{adapting ? `${meter.level}%` : 'Off'}</b>
    </div>
    <div className="meter-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={meter.level}
      aria-label="How hard the rival plays you">
      <i style={{ width: `${adapting ? meter.level : 50}%` }} />
      <em style={{ left: '50%' }} title="Where the match started" />
    </div>
    <p className="rival-move" data-move={meter.move}>
      {!adapting ? 'Local play. The rival does not adapt here.'
        : meter.from === 'start' ? 'Starting play. It adapts as you play rounds.'
          : <><span aria-hidden>{move.arrow}</span> {move.label}{meter.was !== meter.level ? ` (${meter.was}% → ${meter.level}%)` : ''}{meter.why ? `: ${meter.why}` : ''}</>}
    </p>
    <div className="rival-meter-row">
      <span>Your wins, last {meter.of || 8}</span>
      <b>{share}%</b>
    </div>
    <div className="meter-bar share-bar" data-fair={fair}>
      <s style={{ left: `${low}%`, width: `${high - low}%` }} title={`Fair band ${low}–${high}%`} />
      <i style={{ width: `${share}%` }} />
    </div>
    <small className="muted">{meter.of ? `Won ${meter.won} of ${meter.of}. ` : ''}Fair is {low}–{high}%.</small>
  </div>;
}

/** The rival's side of the match: the whole conversation and how hard it is playing you. */
export function RivalChat({ line, connection }: { line: string; connection?: string }) {
  const feed = useRivalFeed();
  const [open, setOpen] = useState(false);
  const [voice, setVoice] = useState(false);
  const log = useRef<HTMLOListElement>(null);
  const speech = typeof window !== 'undefined' ? window.speechSynthesis : undefined;

  useEffect(() => { rivalSays(line); }, [line]);
  useEffect(() => {
    const list = log.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [feed.entries.length, open]);
  const last = feed.entries[feed.entries.length - 1];
  useEffect(() => {
    if (!voice || !speech || !last || last.kind !== 'rival') return;
    const utterance = new SpeechSynthesisUtterance(last.text);
    utterance.lang = 'en-US';
    speech.speak(utterance);
    return () => speech.cancel();
  }, [last, speech, voice]);

  return <section className="rival-chat" data-open={open} aria-label="Rival chat">
    <header className="rival-chat-head">
      <span className="rival-avatar" aria-hidden>R</span>
      <div className="grow">
        <strong>Rival</strong>
        {connection && <small className="muted">{connection}</small>}
      </div>
      {speech && <button className="btn btn-sm" type="button" aria-label="Rival voice" aria-pressed={voice}
        onClick={() => setVoice(!voice)}>{voice ? 'Voice on' : 'Voice off'}</button>}
      <button className="btn btn-sm rival-toggle" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide' : `Chat · ${feed.meter.level}%`}
      </button>
    </header>
    {!open && last && <p className="rival-peek" aria-hidden>{last.text}</p>}
    <div className="rival-chat-body">
      <RivalMeter meter={feed.meter} adapting={feed.adapting} />
      <ol className="rival-log" ref={log} aria-live="polite" aria-label="Match conversation">
        {feed.entries.map((entry) => <li key={entry.id} data-kind={entry.kind}>
          <small>{entry.round ? `R${entry.round} · ` : ''}{clock(entry.at)}</small>
          <span>{entry.text}</span>
        </li>)}
      </ol>
    </div>
  </section>;
}
