import { CustomCover } from '../ui/CustomCover';
import { useEffect, useRef, useState } from 'react';
import {
  customGameLink, deleteCustomGame, DIFFICULTIES, gameNameKey, parseCustomGame, savedGames, saveCustomGame, TEMPLATES,
  type CustomGame, type Difficulty, type Template,
} from '../engine/CustomGame';
import { studioDesign } from '../account/api';
import { GAMES, gameCover } from '../lobby/catalog';
import { TopBar } from '../ui/TopBar';
import { isRhythmIdea, matchingCreations, matchingGames } from './matches';
import { Mascot, type Mood } from './Mascot';
import { ACCEPT, MAX_FILES, MAX_TOTAL, readAttachment, sizeLabel, type Attachment } from './uploads';
import './studio.css';

const templates = TEMPLATES.map(id => GAMES.find(game => game.id === id)!);
const difficultyNames: Record<Difficulty, string> = { relaxed: 'Relaxed', standard: 'Standard', expert: 'Expert' };
type Draft = Partial<Omit<CustomGame, 'version'>>;
type Step = { label: string; detail?: string };
type FileChip = Pick<Attachment, 'id' | 'name' | 'type' | 'size' | 'preview'>;
type Turn = {
  prompt: string; files: FileChip[]; reply: string; steps: Step[]; pending?: boolean;
  matches?: { title: string; href: string }[]; suggestions?: string[]; game?: CustomGame;
};
const numberWords = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const starters = ['A five-lap rooftop kart race', 'A tower stack in a storm, expert rival', 'A quick mind game called Bluff'];

function question(draft: Draft) {
  if (!draft.template) return 'Which game would you like to build from?';
  if (!draft.title) return 'What should your game be called?';
  if (!draft.rounds) return 'How many rounds should a match last? Choose 1 to 9.';
  if (draft.template === 'pulse-tiles' && !draft.difficulty) return 'How fast should the track play?';
  if (!draft.difficulty) return 'How tough should the rival be?';
  return 'Your game is ready to build. Create it now or tell me what to change.';
}

function readReply(text: string, draft: Draft, bareTitle = true): Draft {
  const name = text.match(/\b(?:called|named|call it|name it|rename it)\s+(?:["“]([^"”\n]+)["”]|([^\n]+?)(?=\s+(?:with|for|and make)\b|[.!]?$))/im);
  const request = name ? text.replace(name[0], '') : text;
  const match = matchingGames(request).find(game => game.id !== 'tennis');
  const count = request.match(/\b(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten)[ -]*(?:rounds?|laps?)\b/i)?.[1]
    ?? (draft.title && (/^\d+$/.test(request) || numberWords.includes(request.toLowerCase())) ? request : undefined);
  const level = /\b(expert|hard|harder|tough)\b/i.test(request) ? 'expert'
    : /\b(easy|easier|relaxed)\b/i.test(request) ? 'relaxed'
    : /\b(standard|normal|medium)\b/i.test(request) ? 'standard' : undefined;
  const next = { ...draft };
  if (match && (match.id === 'pulse-tiles' || !draft.template || /\b(?:switch|remix|template)\b/i.test(request))) next.template = match.id as Template;
  if (next.template === 'pulse-tiles') {
    if (/\b(camera|webcam|hands?|motion)\b/i.test(request)) next.input = 'camera';
    else if (/\b(keyboard|manual|touch)\b/i.test(request)) next.input = 'manual';
    if (/\b(glacier|ice|icy|snow|frozen)\b/i.test(request)) next.arena = 'glacier';
    else if (/\b(solar|sunset|fire|lava)\b/i.test(request)) next.arena = 'solar';
    else if (/\b(neon|night|cyberpunk)\b/i.test(request)) next.arena = 'neon';
    if (/\b(crystals?|gems?)\b/i.test(request)) next.object = 'crystal';
    else if (/\b(rings?|hoops?)\b/i.test(request)) next.object = 'ring';
    else if (/\b(tiles?|blocks?)\b/i.test(request)) next.object = 'tile';
  }
  if (level) next.difficulty = level;
  if (count) next.rounds = /^\d+$/.test(count) ? Number(count) : numberWords.indexOf(count.toLowerCase());
  if (name) next.title = (name[1] ?? name[2]).trim();
  if (next.template === 'pulse-tiles' && ((!next.title && isRhythmIdea(request)) || gameNameKey(next.title ?? '') === 'beat saber')) {
    next.title = 'Pulse Circuit';
    return next;
  }
  else if (bareTitle && draft.template && !draft.title && !level && !count && (!match || gameNameKey(text) === gameNameKey(match.title))) {
    next.title = text;
    next.template = draft.template;
  }
  return next;
}

function getExisting(title: string = '', creations = savedGames()) {
  const key = gameNameKey(title);
  const base = GAMES.find(game => gameNameKey(game.title) === key);
  if (base) return { title: base.title, href: base.href };
  const saved = creations.find(game => gameNameKey(game.title) === key);
  if (saved) return { title: saved.title, href: customGameLink(saved) };
}

/** What changed between two drafts, as step rows. */
function draftSteps(before: Draft, after: Draft): Step[] {
  const steps: Step[] = [];
  if (after.template && after.template !== before.template) steps.push({ label: 'Picked a base game', detail: templates.find(game => game.id === after.template)?.title });
  if (after.title && after.title !== before.title) steps.push({ label: 'Named the game', detail: after.title });
  if (after.rounds && after.rounds !== before.rounds) steps.push({ label: 'Set the rounds', detail: String(after.rounds) });
  if (after.difficulty && after.difficulty !== before.difficulty) steps.push({ label: after.template === 'pulse-tiles' ? 'Set the tempo' : 'Set the rival', detail: difficultyNames[after.difficulty] });
  return steps;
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
        {pending ? 'Working on your game…' : `${steps.length} design ${steps.length === 1 ? 'step' : 'steps'}`}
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
  const [draft, setDraft] = useState<Draft>({});
  const [created, setCreated] = useState<CustomGame>();
  const [stored, setStored] = useState(false);
  const [saved, setSaved] = useState(savedGames);
  const [notice, setNotice] = useState('');
  const [files, setFiles] = useState<Attachment[]>([]);
  const [context, setContext] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [panel, setPanel] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const previews = useRef<string[]>([]);
  const base = templates.find(game => game.id === draft.template);
  const duplicate = draft.title ? getExisting(draft.title, saved) : undefined;
  const mood: Mood = busy ? 'thinking' : created ? 'happy' : turns.length ? 'idle' : 'greet';

  useEffect(() => {
    thread.current?.scrollTo({ top: thread.current.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [turns, created]);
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
    setCreated(undefined);
    setDraft({});
    setInput('');
    setNotice('');
    setTurns([]);
    setFiles([]);
    setContext([]);
    setPanel(false);
    requestAnimationFrame(() => composer.current?.focus());
  }

  function create() {
    if (getExisting(draft.title)) {
      setNotice('Choose another name or play the existing game.');
      return;
    }
    const layout = draft.template === 'pulse-tiles' ? { arena: 'neon', object: 'tile', input: 'manual' } : {};
    const game = parseCustomGame({ ...layout, version: 1, rounds: 3, difficulty: 'standard', ...draft });
    if (!game) {
      setNotice('Choose a base game and enter a name of up to 44 characters.');
      return;
    }
    setStored(saveCustomGame(game));
    setSaved(savedGames());
    setCreated(game);
    setPanel(false);
    setTurns(previous => [...previous, {
      prompt: 'Create it', files: [], reply: `${game.title} is ready to play!`, game,
      steps: [{ label: 'Built the game', detail: `${templates.find(t => t.id === game.template)?.title} · ${game.rounds} ${game.rounds === 1 ? 'round' : 'rounds'} · ${difficultyNames[game.difficulty]} ${game.template === 'pulse-tiles' ? 'tempo' : 'rival'}` }],
    }]);
    setNotice('');
  }

  /** The same checks the studio has always made, on whatever the reader or the designer proposed. */
  function settle(next: Draft, previousDraft: Draft, prompt: string) {
    const matches = prompt ? [
      ...matchingGames(prompt).map(game => ({ title: game.title, href: game.href })),
      ...matchingCreations(prompt, savedGames()).map(game => ({ title: game.title, href: customGameLink(game) })),
    ] : [];
    const existing = getExisting(next.title);
    let reply = '';
    if (next.rounds !== undefined && (next.rounds < 1 || next.rounds > 9)) {
      if (previousDraft.rounds) next.rounds = previousDraft.rounds;
      else delete next.rounds;
      reply = 'A match can have 1 to 9 rounds. ';
    }
    if (existing) {
      delete next.title;
      if (!matches.some(game => game.href === existing.href)) matches.push(existing);
      reply += 'That name is already in the arcade. ';
    } else if (next.title && (next.title.length > 44 || !gameNameKey(next.title))) {
      delete next.title;
      reply += 'Use a name of up to 44 characters. ';
    }
    return { next, reply, matches };
  }

  async function send(value: string, startNew = false) {
    const prompt = value.trim();
    const sending = startNew ? [] : files;
    if (busy || (!gameNameKey(prompt) && !sending.length)) return;
    const previousDraft = startNew ? {} : draft;
    if (!sending.length && previousDraft.template && previousDraft.title && /^(create|build|make|play)( it| game)?[!.]?$/i.test(prompt)) {
      create();
      return;
    }
    let local = prompt ? readReply(prompt, previousDraft) : { ...previousDraft };
    for (const file of sending) if (file.text) local = readReply(file.text.slice(0, 4000), local, false);
    const learned = JSON.stringify(local) !== JSON.stringify(previousDraft);
    const chips: FileChip[] = sending.map(({ id, name, type, size, preview }) => ({ id, name, type, size, preview }));
    const history = startNew ? [] : turns;
    setCreated(undefined);
    setInput('');
    setNotice('');
    setFiles(startNew ? files : []);

    let designed: Awaited<ReturnType<typeof studioDesign>> | undefined;
    if (sending.length || (prompt && (!learned || (local.template === 'pulse-tiles' && !previousDraft.template)))) {
      setBusy(true);
      setTurns([...history, { prompt, files: chips, reply: '', steps: chips.map(file => ({ label: 'Reading ' + file.name })), pending: true }]);
      designed = await studioDesign({
        idea: prompt.slice(0, 600), draft: previousDraft, context: context.slice(-10),
        files: sending.map(({ name, type, data }) => ({ name, type, data })),
      });
      setBusy(false);
    }
    const design = designed?.design;
    const proposed = design ? { ...local, ...(design.draft as Draft) } : local;
    if (local.template === 'pulse-tiles' && (isRhythmIdea(prompt) || local.input !== previousDraft.input
      || local.arena !== previousDraft.arena || local.object !== previousDraft.object)) {
      proposed.template = 'pulse-tiles';
      proposed.title = local.title ?? proposed.title;
      if (local.input) proposed.input = local.input;
      if (local.arena) proposed.arena = local.arena;
      if (local.object) proposed.object = local.object;
    }
    const { next, reply: fixes, matches } = settle(proposed, previousDraft, prompt);
    let reply = fixes;
    if (isRhythmIdea(prompt)) reply += `I’ll build a ${next.arena ?? 'neon'} rhythm track with ${next.object ?? 'tile'} targets. ${next.input === 'camera' ? 'Your hand will steer the blade.' : 'Use the keyboard, touch, or turn on the camera.'} ${question(next)}`;
    else if (design) reply += design.reply;
    else {
      if (designed && sending.some(file => !file.text)) {
        reply += designed.why === 'off'
          ? 'I kept your files, but reading pictures and PDFs needs Pro. Tell me what they show. '
          : 'I couldn’t read your files just now. Try again, or tell me what they show. ';
      }
      if (next.template && next.template !== previousDraft.template) reply += 'Let’s start with ' + templates.find(game => game.id === next.template)!.title + '. ';
      reply += question(next);
    }
    if (!/[?.!]$/.test(reply.trim())) reply += '.';
    const notes = design?.notes ?? [];
    const fileSteps = chips.map((file, index) => ({ label: 'Read ' + file.name, detail: notes[index] ?? (design ? undefined : file.preview || file.type === 'application/pdf' ? 'Attached' : 'Read in your browser') }));
    if (notes.length) setContext(previous => [...previous, ...notes].slice(-10));
    const options = !next.template ? templates.slice(0, 4).map(game => game.title) : !next.title ? []
      : !next.rounds ? ['1 round', '3 rounds', '5 rounds'] : !next.difficulty ? Object.values(difficultyNames) : ['Create it'];
    const suggestions = [...new Set([...(design?.suggestions ?? []), ...options])].slice(0, 5);
    setTurns([...history, { prompt, files: chips, reply: reply.trim(), matches, suggestions, steps: [...fileSteps, ...draftSteps(previousDraft, next)] }]);
    setDraft(next);
  }

  const updateDraft = (changes: Draft) => {
    setDraft(previous => ({ ...previous, ...changes }));
    setNotice('');
  };
  const latest = turns.length - 1;
  const shareLink = (game: CustomGame) => new URL(customGameLink(game), window.location.origin).href;

  const panelBody = !created && base ? (
    <form className="studio-draft" onSubmit={event => { event.preventDefault(); create(); }}>
      <h2>Game draft</h2>
      <img src={gameCover(base.id)} alt="" />
      <label className="creator-field"><span id="studio-template">Template</span>
        <select aria-labelledby="studio-template" value={base.id} onChange={event => updateDraft({ template: event.target.value as Template })}>
          {templates.map(game => <option key={game.id} value={game.id}>{game.title}</option>)}
        </select>
      </label>
      <label className="creator-field"><span>Game name</span>
        <input value={draft.title ?? ''} maxLength={44} placeholder="Name your game" required onChange={event => updateDraft({ title: event.target.value })} />
      </label>
      <div className="studio-settings">
        <label className="creator-field"><span id="studio-rounds">Rounds</span>
          <select aria-labelledby="studio-rounds" value={draft.rounds ?? 3} onChange={event => updateDraft({ rounds: Number(event.target.value) })}>
            {Array.from({ length: 9 }, (_, index) => <option key={index}>{index + 1}</option>)}
          </select>
        </label>
        <label className="creator-field"><span id="studio-rival">{base.id === 'pulse-tiles' ? 'Tempo' : 'Rival'}</span>
          <select aria-labelledby="studio-rival" value={draft.difficulty ?? 'standard'} onChange={event => updateDraft({ difficulty: event.target.value as Difficulty })}>
            {DIFFICULTIES.map(key => <option key={key} value={key}>{difficultyNames[key]}</option>)}
          </select>
        </label>
      </div>
      {base.id === 'pulse-tiles' && <div className="studio-settings">
        <label className="creator-field"><span>Arena</span><select value={draft.arena ?? 'neon'}
          onChange={event => updateDraft({ arena: event.target.value as CustomGame['arena'] })}>
          <option value="neon">Neon</option><option value="glacier">Glacier</option><option value="solar">Solar</option>
        </select></label>
        <label className="creator-field"><span>Targets</span><select value={draft.object ?? 'tile'}
          onChange={event => updateDraft({ object: event.target.value as CustomGame['object'] })}>
          <option value="tile">Tiles</option><option value="crystal">Crystals</option><option value="ring">Rings</option>
        </select></label>
        <label className="creator-field"><span>Preferred controls</span><select value={draft.input ?? 'manual'}
          onChange={event => updateDraft({ input: event.target.value as CustomGame['input'] })}>
          <option value="manual">Keyboard or touch</option><option value="camera">Webcam</option>
        </select></label>
      </div>}
      {duplicate && <p className="studio-duplicate">This name is already in the arcade. <a href={duplicate.href}>Play {duplicate.title}</a></p>}
      <button type="submit" className="btn btn-primary">Create playable game</button>
    </form>
  ) : (
    <>
      <h2>{created ? 'Remix another game' : 'Choose a starting game'}</h2>
      <div className="studio-template-list">
        {templates.map(game => <button type="button" key={game.id} disabled={busy} onClick={() => { setPanel(false); send(game.title, Boolean(created)); }}>
          <img src={gameCover(game.id)} alt="" /><span><strong>{game.title}</strong><small>{game.category}</small></span>
          <span aria-hidden="true">↗</span>
        </button>)}
      </div>
      {saved.length > 0 && <section className="studio-library" aria-labelledby="your-games">
        <h2 id="your-games">Your games</h2>
        {saved.map(game => <div className="studio-saved-game" key={game.title}><a href={customGameLink(game)} aria-label={'Play ' + game.title}>
          <CustomCover game={game} /><span><strong>{game.title}</strong><small>{difficultyNames[game.difficulty]} · {game.rounds} {game.rounds === 1 ? 'round' : 'rounds'}</small></span>
        </a><button type="button" className="btn btn-sm" aria-label={'Delete ' + game.title} onClick={() => {
          if (!window.confirm(`Delete “${game.title}” from this browser?`)) return;
          if (!deleteCustomGame(game)) { setNotice('Could not delete this game.'); return; }
          setSaved(savedGames());
          if (created?.title === game.title) reset();
          setNotice('Game removed.');
        }}>Delete</button></div>)}
      </section>}
    </>
  );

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
            <button type="button" className="btn btn-sm studio-panel-toggle" aria-expanded={panel} onClick={() => setPanel(open => !open)}>
              {base && !created ? 'Draft' : 'Games'}
            </button>
            {turns.length > 0 && <button type="button" className="btn btn-sm" onClick={reset}>New chat</button>}
          </header>

          <div ref={thread} className="studio-thread" role="log" aria-label="Conversation" aria-live="polite" aria-busy={busy}>
            {!turns.length ? (
              <div className="studio-hello">
                <Mascot mood="greet" size={96} />
                <h2>Hi, I’m Ketchup. What do you want to play?</h2>
                <p>Describe your idea, or drop in a sketch, a screenshot or your design notes.</p>
                <div className="studio-suggestions">
                  {starters.map(text => <button type="button" key={text} onClick={() => send(text)}>{text}</button>)}
                </div>
                <div className="studio-starter-chips">
                  {templates.map(game => <button type="button" key={game.id} onClick={() => send(game.title)}>
                    <img src={gameCover(game.id)} alt="" />{game.title}
                  </button>)}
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
                    {turn.pending ? <p className="studio-typing" aria-label="Ketchup is typing"><span /><span /><span /></p> : <p>{turn.reply}</p>}
                    {turn.game && <div className="studio-ready">
                      <CustomCover game={turn.game} />
                      <div>
                        <strong>{turn.game.title}</strong>
                        <small>{difficultyNames[turn.game.difficulty]} {turn.game.template === 'pulse-tiles' ? 'tempo' : 'rival'} · {turn.game.rounds} {turn.game.rounds === 1 ? 'round' : 'rounds'}</small>
                      </div>
                      <div className="studio-ready-actions">
                        <a className="btn btn-primary" href={customGameLink(turn.game)}>Play {turn.game.title}</a>
                        <button type="button" className="btn" onClick={async () => {
                          try { await navigator.clipboard.writeText(shareLink(turn.game!)); setNotice('Link copied.'); }
                          catch { setNotice(shareLink(turn.game!)); }
                        }}>Copy share link</button>
                      </div>
                      <small>{stored ? 'Saved in this browser.' : 'Keep the link to play again.'}</small>
                    </div>}
                    {!!turn.matches?.length && <section className="studio-matches" aria-label="Already in the arcade">
                      <span>Already in the arcade</span>
                      {turn.matches.map(game => <a key={game.href} href={game.href}>Play {game.title}</a>)}
                    </section>}
                    {index === latest && !turn.pending && <div className="studio-suggestions">
                      {(turn.game ? ['Create another'] : turn.suggestions ?? []).map(option => <button type="button" key={option}
                        onClick={() => (option === 'Create another' ? reset() : option === 'Create it' ? create() : send(option))}>{option}</button>)}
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
                placeholder={turns.length ? 'Reply to Ketchup…' : 'A five-round rooftop race…'}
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

        <aside className={'studio-panel' + (panel ? ' is-open' : '')} aria-label={base && !created ? 'Game draft' : 'Game templates'}>
          <button type="button" className="studio-panel-close btn btn-sm" onClick={() => setPanel(false)}>Close</button>
          {panelBody}
        </aside>
      </main>
    </>
  );
}
