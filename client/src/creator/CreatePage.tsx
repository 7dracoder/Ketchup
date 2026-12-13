import { CustomCover } from '../ui/CustomCover';
import { useEffect, useRef, useState } from 'react';
import { customGameLink, deleteCustomGame, gameNameKey, savedGames, type CustomGame } from '../engine/CustomGame';
import { madeGameLink, type MadeGame } from '../engine/MadeGame';
import { buildGame, madeCover } from '../account/api';
import { TopBar } from '../ui/TopBar';
import { confirmDelete, rememberMadeGame, removeMadeGame, useMyGames } from '../made/library';
import { Mascot, type Mood } from './Mascot';
import { ACCEPT, MAX_FILES, MAX_TOTAL, readAttachment, sizeLabel, type Attachment } from './uploads';
import './studio.css';

type Step = { label: string; detail?: string };
type FileChip = Pick<Attachment, 'id' | 'name' | 'type' | 'size' | 'preview'>;
type Turn = { prompt: string; files: FileChip[]; reply: string; steps: Step[]; pending?: boolean; game?: MadeGame; error?: boolean };
const starters = ['A five-round rooftop race', 'A space shooter dodging asteroids', 'A cooking timing game'];
const modeNames: Record<MadeGame['spec']['mode'], string> = { runner: 'Runner', dodge: 'Dodge & shoot', arena: 'Arena grab', timing: 'Timing' };
const fallbackNote = {
  off: 'AI building is off here, so I built it from your words.',
  busy: 'You’re building fast, so I built this one from your words.',
  limit: 'You’ve used today’s AI builds, so I built this one from your words. Pro gets more each day.',
  failed: 'The AI designer didn’t answer in time, so I built it from your words.',
};

export function describe(game: MadeGame) {
  const { spec } = game;
  const pickups = spec.entities.filter(e => e.role === 'pickup').map(e => e.name);
  const hazards = spec.entities.filter(e => e.role === 'hazard').map(e => e.name);
  return `${modeNames[spec.mode]} · ${spec.rounds} ${spec.rounds === 1 ? 'round' : 'rounds'} · grab ${pickups.join(', ')} · avoid ${hazards.join(', ')}`;
}

function fileIcon(type: string) {
  return type === 'application/pdf' ? 'PDF' : type === 'text/markdown' ? 'MD' : 'TXT';
}

function Chip({ file, onRemove }: { file: FileChip; onRemove?: () => void }) {
  return (
    <span className="studio-file">
      {file.preview ? <img src={file.preview} alt="" /> : <span className="studio-file-icon" aria-hidden="true">{fileIcon(file.type)}</span>}
      <span className="studio-file-name"><strong>{file.name}</strong><small>{sizeLabel(file.size)}</small></span>
      {onRemove && <button type="button" aria-label={'Remove ' + file.name} onClick={onRemove}>×</button>}
    </span>
  );
}

function Steps({ steps, pending }: { steps: Step[]; pending?: boolean }) {
  if (!steps.length && !pending) return null;
  return (
    <details className="studio-steps" open={pending || undefined}>
      <summary>
        {pending ? <span className="studio-spinner" aria-hidden="true" /> : <span className="studio-check" aria-hidden="true">✓</span>}
        {pending ? 'Building your game…' : `${steps.length} build ${steps.length === 1 ? 'step' : 'steps'}`}
      </summary>
      <ol>
        {steps.map((step, index) => <li key={index}><span>{step.label}</span>{step.detail && <small>{step.detail}</small>}</li>)}
      </ol>
    </details>
  );
}

export function CreatePage() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [current, setCurrent] = useState<MadeGame>();
  const [legacy, setLegacy] = useState(savedGames);
  const [notice, setNotice] = useState('');
  const [files, setFiles] = useState<Attachment[]>([]);
  const [context, setContext] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [panel, setPanel] = useState(false);
  const library = useMyGames();
  const composer = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const previews = useRef<string[]>([]);
  const mood: Mood = busy ? 'thinking' : current ? 'happy' : turns.length ? 'idle' : 'greet';

  useEffect(() => {
    thread.current?.scrollTo({ top: thread.current.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [turns]);
  useEffect(() => () => previews.current.forEach(url => URL.revokeObjectURL(url)), []);

  async function attach(list: FileList | File[]) {
    const incoming = Array.from(list);
    if (!incoming.length) return;
    const room = MAX_FILES - files.length;
    if (room <= 0) { setNotice(`Attach up to ${MAX_FILES} files.`); return; }
    const added: Attachment[] = [];
    const problems: string[] = [];
    let total = files.reduce((sum, file) => sum + file.size, 0);
    for (const file of incoming.slice(0, room)) {
      const result = await readAttachment(file);
      if (typeof result === 'string') { problems.push(result); continue; }
      if (total + result.size > MAX_TOTAL) { problems.push(`${result.name} would pass the 3 MB limit for one message.`); continue; }
      total += result.size;
      if (result.preview) previews.current.push(result.preview);
      added.push(result);
    }
    if (incoming.length > room) problems.push(`Only ${MAX_FILES} files fit in one message.`);
    setFiles(previous => [...previous, ...added]);
    setNotice(problems.join(' '));
    composer.current?.focus();
  }

  function reset() {
    setCurrent(undefined);
    setInput('');
    setNotice('');
    setTurns([]);
    setFiles([]);
    setContext([]);
    setPanel(false);
    requestAnimationFrame(() => composer.current?.focus());
  }

  /** Every message builds a game: the first makes a new one, later ones change the game on screen. */
  async function send(value: string) {
    const prompt = value.trim();
    if (busy || (!gameNameKey(prompt) && !files.length)) return;
    const sending = files;
    const chips: FileChip[] = sending.map(({ id, name, type, size, preview }) => ({ id, name, type, size, preview }));
    const history = turns;
    setInput('');
    setNotice('');
    setFiles([]);
    setBusy(true);
    setTurns([...history, { prompt, files: chips, reply: '', steps: chips.map(file => ({ label: 'Reading ' + file.name })), pending: true }]);
    const result = await buildGame({
      idea: prompt.slice(0, 600), context: context.slice(-10), base: current?.id,
      files: sending.map(({ name, type, data }) => ({ name, type, data })),
    });
    setBusy(false);
    if (!result.game) {
      setTurns([...history, { prompt, files: chips, reply: result.error, steps: [], error: true }]);
      return;
    }
    const { game, reply, notes, why } = result;
    rememberMadeGame(game);
    void library.refresh();
    setCurrent(game);
    if (notes.length) setContext(previous => [...previous, ...notes].slice(-10));
    const { spec } = game;
    const text = [reply || `I built ${spec.title}: ${spec.tagline}`, why ? fallbackNote[why] : ''].filter(Boolean).join(' ');
    const steps: Step[] = [
      ...chips.map((file, index) => ({ label: 'Read ' + file.name, detail: notes[index] })),
      { label: current ? 'Changed the game' : 'Designed a new game', detail: `${modeNames[spec.mode]} · ${spec.theme} theme` },
      { label: 'Made the rules', detail: `${spec.rounds} ${spec.rounds === 1 ? 'round' : 'rounds'} of ${spec.seconds}s · ${spec.difficulty} rival` },
      { label: 'Drew the cover', detail: spec.entities.map(e => e.name).join(', ') },
      { label: 'Saved it to your games' },
    ];
    setTurns([...history, { prompt, files: chips, reply: text, steps, game }]);
  }

  async function remove(game: MadeGame) {
    if (!confirmDelete(game.spec.title)) return;
    const problem = await removeMadeGame(game);
    if (problem) { setNotice(problem); return; }
    library.setGames(list => list.filter(item => item.id !== game.id));
    void library.refresh();
    if (current?.id === game.id) setCurrent(undefined);
    setTurns(previous => previous.map(turn => turn.game?.id === game.id ? { ...turn, game: undefined, reply: turn.reply + ' (Deleted.)' } : turn));
    setNotice(`${game.spec.title} was deleted.`);
  }

  function removeLegacy(game: CustomGame) {
    if (!confirmDelete(game.title)) return;
    if (!deleteCustomGame(game)) { setNotice('Could not delete this game.'); return; }
    setLegacy(savedGames());
    setNotice(`${game.title} was deleted.`);
  }

  const latest = turns.length - 1;
  const shareLink = (game: MadeGame) => new URL(madeGameLink(game.id), window.location.origin).href;
  const panelBody = <>
    <h2>Your games</h2>
    {library.loading && !library.games.length && <p className="muted">Loading your games…</p>}
    {library.offline && <p className="muted">Can’t reach the arcade right now. Showing the games saved in this browser.</p>}
    {!library.loading && !library.games.length && !legacy.length && <p className="muted">Games you build show up here.</p>}
    {(library.games.length > 0 || legacy.length > 0) && <section className="studio-library" aria-label="Your games">
      {library.games.map(game => <div className="studio-saved-game" key={game.id}>
        <a href={madeGameLink(game.id)} aria-label={'Play ' + game.spec.title}>
          <img src={madeCover(game)} alt="" /><span><strong>{game.spec.title}</strong><small>{modeNames[game.spec.mode]} · {game.spec.rounds} {game.spec.rounds === 1 ? 'round' : 'rounds'}</small></span>
        </a>
        <button type="button" className="btn btn-sm" aria-label={'Delete ' + game.spec.title} onClick={() => void remove(game)}>Delete</button>
      </div>)}
      {legacy.map(game => <div className="studio-saved-game" key={game.title}>
        <a href={customGameLink(game)} aria-label={'Play ' + game.title}>
          <CustomCover game={game} /><span><strong>{game.title}</strong><small>Remix · saved in this browser</small></span>
        </a>
        <button type="button" className="btn btn-sm" aria-label={'Delete ' + game.title} onClick={() => removeLegacy(game)}>Delete</button>
      </div>)}
    </section>}
  </>;

  return (
    <>
      <TopBar section="create" />
      <main className="studio-app">
        <section className={'studio-chat' + (dragging ? ' is-dragging' : '')} aria-label="Game design conversation"
          onDragOver={event => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDragging(true); } }}
          onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }}
          onDrop={event => { event.preventDefault(); setDragging(false); attach(event.dataTransfer.files); }}>
          <header className="studio-bar">
            <Mascot mood={mood} size={28} />
            <div><a href="/">Arcade</a><h1>Game Studio</h1></div>
            <button type="button" className="btn btn-sm studio-panel-toggle" aria-expanded={panel} onClick={() => setPanel(open => !open)}>Games</button>
            {turns.length > 0 && <button type="button" className="btn btn-sm" onClick={reset}>New game</button>}
          </header>

          <div ref={thread} className="studio-thread" role="log" aria-label="Conversation" aria-live="polite" aria-busy={busy}>
            {!turns.length ? (
              <div className="studio-hello">
                <Mascot mood="greet" size={96} />
                <h2>Hi, I’m Ketchup. What game should I make?</h2>
                <p>Describe any game, or drop in a sketch, a screenshot or your design notes. I’ll build a new game, rules, rival and cover included.</p>
                <div className="studio-suggestions">
                  {starters.map(text => <button type="button" key={text} onClick={() => send(text)}>{text}</button>)}
                </div>
              </div>
            ) : turns.map((turn, index) => (
              <article key={index} className="studio-exchange">
                {(turn.prompt || turn.files.length > 0) && <div className="studio-user">
                  {turn.files.length > 0 && <div className="studio-files">{turn.files.map(file => <Chip key={file.id} file={file} />)}</div>}
                  {turn.prompt && <p>{turn.prompt}</p>}
                </div>}
                <div className="studio-agent">
                  <Mascot mood={index === latest ? mood : 'idle'} size={30} still={index !== latest} />
                  <div className="studio-agent-body">
                    <span className="studio-agent-name">Ketchup</span>
                    <Steps steps={turn.steps} pending={turn.pending} />
                    {turn.pending ? <p className="studio-typing" aria-label="Ketchup is typing"><span /><span /><span /></p>
                      : <p role={turn.error ? 'alert' : undefined}>{turn.reply}</p>}
                    {turn.game && <div className="studio-ready" data-game={turn.game.id}>
                      <img src={madeCover(turn.game)} alt={`${turn.game.spec.title} cover`} />
                      <div>
                        <strong>{turn.game.spec.title}</strong>
                        <small>{describe(turn.game)}</small>
                      </div>
                      <div className="studio-ready-actions">
                        <a className="btn btn-primary" href={madeGameLink(turn.game.id)}>Play {turn.game.spec.title}</a>
                        <button type="button" className="btn" onClick={async () => {
                          try { await navigator.clipboard.writeText(shareLink(turn.game!)); setNotice('Link copied.'); }
                          catch { setNotice(shareLink(turn.game!)); }
                        }}>Copy share link</button>
                        <button type="button" className="btn" aria-label={'Delete ' + turn.game.spec.title} onClick={() => void remove(turn.game!)}>Delete</button>
                      </div>
                      <small>Saved to your games and the arcade lobby.</small>
                    </div>}
                    {index === latest && !turn.pending && turn.game && <div className="studio-suggestions">
                      {['Make it harder', 'Add two more rounds', 'Change the theme'].map(option => <button type="button" key={option} onClick={() => send(option)}>{option}</button>)}
                      <button type="button" onClick={reset}>Start a new game</button>
                    </div>}
                  </div>
                </div>
              </article>
            ))}
          </div>

          <div className="studio-dock">
            {notice && <p className="studio-notice" role="status">{notice}</p>}
            <form className="studio-composer" onSubmit={event => { event.preventDefault(); send(input); }}>
              {files.length > 0 && <div className="studio-files">
                {files.map(file => <Chip key={file.id} file={file} onRemove={() => setFiles(previous => previous.filter(item => item.id !== file.id))} />)}
              </div>}
              <textarea ref={composer} aria-label="Message Ketchup" rows={1} maxLength={600} value={input}
                placeholder={current ? `Change ${current.spec.title}…` : 'A five-round rooftop race…'}
                onChange={event => setInput(event.target.value)}
                onPaste={event => { if (event.clipboardData.files.length) { event.preventDefault(); attach(event.clipboardData.files); } }}
                onKeyDown={event => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }} />
              <div className="studio-composer-row">
                <input ref={picker} type="file" accept={ACCEPT} multiple hidden onChange={event => { attach(event.target.files ?? []); event.target.value = ''; }} />
                <button type="button" className="studio-attach" aria-label="Attach pictures or notes" title="Attach pictures, notes or PDFs"
                  disabled={files.length >= MAX_FILES} onClick={() => picker.current?.click()}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m21 11-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7" /></svg>
                </button>
                <span>Enter to send · Shift+Enter for a new line</span>
                <button type="submit" className="studio-send" aria-label="Send message" disabled={busy || (!gameNameKey(input) && !files.length)}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20V4m-7 7 7-7 7 7" /></svg>
                </button>
              </div>
            </form>
          </div>
          {dragging && <div className="studio-drop" aria-hidden="true"><Mascot mood="happy" size={64} />Drop pictures, notes or PDFs</div>}
        </section>

        <aside className={'studio-panel' + (panel ? ' is-open' : '')} aria-label="Your games">
          <button type="button" className="studio-panel-close btn btn-sm" onClick={() => setPanel(false)}>Close</button>
          {panelBody}
        </aside>
      </main>
    </>
  );
}
