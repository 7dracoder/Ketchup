import { useEffect, useRef, useState } from 'react';
import {
  customGameLink, DIFFICULTIES, gameNameKey, parseCustomGame, savedGames, saveCustomGame, TEMPLATES,
  type CustomGame, type Difficulty, type Template,
} from '../engine/CustomGame';
import { GAMES, gameCover } from '../lobby/catalog';
import { BrandMark, TopBar } from '../ui/TopBar';
import { matchingCreations, matchingGames } from './matches';
import './studio.css';

const templates = TEMPLATES.map(id => GAMES.find(game => game.id === id)!);
const difficultyNames: Record<Difficulty, string> = { relaxed: 'Relaxed', standard: 'Standard', expert: 'Expert' };
type Draft = Partial<Omit<CustomGame, 'version'>>;
type Turn = { prompt: string; reply: string; matches?: { title: string; href: string }[] };
const numberWords = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

function question(draft: Draft) {
  if (!draft.template) return 'Which game would you like to build from?';
  if (!draft.title) return 'What should your game be called?';
  if (!draft.rounds) return 'How many rounds should a match last? Choose 1 to 9.';
  if (!draft.difficulty) return 'How tough should the rival be?';
  return 'Your game is ready to build. Create it now or tell me what to change.';
}

function readReply(text: string, draft: Draft): Draft {
  const name = text.match(/\b(?:called|named|call it|name it|rename it)\s+(?:["“]([^"”\n]+)["”]|([^\n]+?)(?=\s+(?:with|for|and make)\b|[.!]?$))/i);
  const request = name ? text.replace(name[0], '') : text;
  const match = matchingGames(request).find(game => game.id !== 'tennis');
  const count = request.match(/\b(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten)[ -]*(?:rounds?|laps?)\b/i)?.[1]
    ?? (draft.title && (/^\d+$/.test(request) || numberWords.includes(request.toLowerCase())) ? request : undefined);
  const level = /\b(expert|hard|harder|tough)\b/i.test(request) ? 'expert'
    : /\b(easy|easier|relaxed)\b/i.test(request) ? 'relaxed'
    : /\b(standard|normal|medium)\b/i.test(request) ? 'standard' : undefined;
  const next = { ...draft };
  if (match) next.template = match.id;
  if (level) next.difficulty = level;
  if (count) next.rounds = /^\d+$/.test(count) ? Number(count) : numberWords.indexOf(count.toLowerCase());
  if (name) next.title = (name[1] ?? name[2]).trim();
  else if (draft.template && !draft.title && !level && !count && (!match || gameNameKey(text) === gameNameKey(match.title))) {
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

export function CreatePage() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [draft, setDraft] = useState<Draft>({});
  const [created, setCreated] = useState<CustomGame>();
  const [stored, setStored] = useState(false);
  const [saved, setSaved] = useState(savedGames);
  const [notice, setNotice] = useState('');
  const composer = useRef<HTMLTextAreaElement>(null);
  const history = useRef<HTMLDivElement>(null);
  const ready = useRef<HTMLHeadingElement>(null);
  const base = templates.find(game => game.id === draft.template);
  const duplicate = draft.title ? getExisting(draft.title, saved) : undefined;
  const shareLink = created ? new URL(customGameLink(created), window.location.origin).href : '';

  useEffect(() => {
    if (created) ready.current?.focus({ preventScroll: true });
    else if (turns.length && history.current) {
      history.current.scrollTop = history.current.scrollHeight;
      composer.current?.focus({ preventScroll: true });
    }
  }, [turns, created]);

  function reset() {
    setCreated(undefined);
    setDraft({});
    setInput('');
    setNotice('');
    setTurns([]);
    requestAnimationFrame(() => composer.current?.focus());
  }

  function create() {
    if (getExisting(draft.title)) {
      setNotice('Choose another name or play the existing game.');
      return;
    }
    const game = parseCustomGame({ version: 1, rounds: 3, difficulty: 'standard', ...draft });
    if (!game) {
      setNotice('Choose a base game and enter a name of up to 44 characters.');
      return;
    }
    setStored(saveCustomGame(game));
    setSaved(savedGames());
    setCreated(game);
    setNotice('');
  }

  function send(value: string, startNew = false) {
    const prompt = value.trim();
    if (!gameNameKey(prompt)) return;
    const previousDraft = startNew ? {} : draft;
    if (previousDraft.template && previousDraft.title && /^(create|build|make|play)( it| game)?[!.]?$/i.test(prompt)) {
      create();
      return;
    }
    const next = readReply(prompt, previousDraft);
    const matches = [
      ...matchingGames(prompt).map(game => ({ title: game.title, href: game.href })),
      ...matchingCreations(prompt, savedGames()).map(game => ({ title: game.title, href: customGameLink(game) })),
    ];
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
    if (next.template && next.template !== previousDraft.template) {
      reply += 'Let’s start with ' + templates.find(game => game.id === next.template)!.title + '. ';
    }
    setTurns(previous => [...(startNew ? [] : previous), { prompt, reply: reply + question(next), matches }]);
    setCreated(undefined);
    setDraft(next);
    setInput('');
    setNotice('');
  }

  const updateDraft = (changes: Draft) => {
    setDraft(previous => ({ ...previous, ...changes }));
    setNotice('');
  };
  const options = !draft.template ? templates.map(game => game.title) : !draft.title ? []
    : !draft.rounds ? ['1 round', '3 rounds', '5 rounds'] : !draft.difficulty ? Object.values(difficultyNames)
    : ['Create it'];

  return (
    <>
      <TopBar section="create" />
      <main className="page studio-workspace">
        <header className="workbench-heading">
          <div><a href="/">Arcade</a><h1>Game Studio</h1></div>
          {turns.length > 0 && <button type="button" className="btn" onClick={reset}>New chat</button>}
        </header>

        <div className="workbench-columns">
          <section className="studio-chat" aria-label="Game design conversation">
            {created ? (
              <div className="studio-finished">
                <img className="studio-finish-cover" src={gameCover(created.template)} alt="" />
                <p>Ready to play</p>
                <h2 ref={ready} tabIndex={-1}>{created.title}</h2>
                <span>{difficultyNames[created.difficulty]} rival · {created.rounds} {created.rounds === 1 ? 'round' : 'rounds'}</span>
                <div className="studio-actions">
                  <a className="btn btn-primary" href={customGameLink(created)}>Play {created.title}</a>
                  <button className="btn" onClick={reset}>Create another</button>
                </div>
                <label className="creator-field"><span>Share link</span>
                  <input readOnly value={shareLink} onFocus={event => event.target.select()} />
                </label>
                <div className="studio-share">
                  <span>{stored ? 'Saved in this browser.' : 'Keep the link to play again.'}</span>
                  <button className="btn btn-sm" onClick={async () => {
                    try { await navigator.clipboard.writeText(shareLink); setNotice('Link copied.'); }
                    catch { setNotice('Select the share link to copy it.'); }
                  }}>Copy link</button>
                </div>
              </div>
            ) : (
              <>
                <div ref={history} className="studio-history" role="log" aria-label="Conversation" aria-live="polite">
                  <div className="studio-intro"><BrandMark size={34} />
                    <div><h2>What do you want to play?</h2><p>Describe your idea or pick a game to remix.</p></div>
                  </div>
                  {turns.map((turn, index) => (
                    <article key={index} className="studio-exchange">
                      <p className="studio-user">{turn.prompt}</p>
                      <div className="studio-answer"><BrandMark size={24} /><div>
                        <p>{turn.reply}</p>
                        {!!turn.matches?.length && <section className="studio-matches" aria-label="Already in the arcade">
                          <span>Already in the arcade</span>
                          {turn.matches.map(game => <a key={game.href} href={game.href}>Play {game.title}</a>)}
                        </section>}
                      </div></div>
                    </article>
                  ))}
                </div>
                <div className="studio-compose">
                  {turns.length > 0 && options.length > 0 && <div className="studio-actions">
                    {options.map(option => <button type="button" className="btn btn-sm" key={option} onClick={() => send(option)}>{option}</button>)}
                  </div>}
                  <form className="studio-input" onSubmit={event => { event.preventDefault(); send(input); }}>
                    <textarea ref={composer} aria-label="Describe your idea" rows={2} maxLength={240} value={input}
                      placeholder={turns.length ? 'Reply to Game Studio…' : 'A five-round rooftop race…'}
                      onChange={event => setInput(event.target.value)}
                      onKeyDown={event => {
                        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                          event.preventDefault();
                          event.currentTarget.form?.requestSubmit();
                        }
                      }} />
                    <div className="row between"><span>Enter to send</span>
                      <button type="submit" aria-label="Send message" disabled={!gameNameKey(input)}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20V4m-7 7 7-7 7 7" /></svg>
                      </button>
                    </div>
                  </form>
                </div>
              </>
            )}
            {notice && <p className="studio-notice" role="status">{notice}</p>}
          </section>

          <aside className="studio-inspector" aria-label={base && !created ? 'Game draft' : 'Game templates'}>
            {!created && turns.length > 0 && base ? (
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
                  <label className="creator-field"><span id="studio-rival">Rival</span>
                    <select aria-labelledby="studio-rival" value={draft.difficulty ?? 'standard'} onChange={event => updateDraft({ difficulty: event.target.value as Difficulty })}>
                      {DIFFICULTIES.map(key => <option key={key} value={key}>{difficultyNames[key]}</option>)}
                    </select>
                  </label>
                </div>
                {duplicate && <p className="studio-duplicate">This name is already in the arcade. <a href={duplicate.href}>Play {duplicate.title}</a></p>}
                <button type="submit" className="btn btn-primary">Create playable game</button>
              </form>
            ) : (
              <><h2>{created ? 'Remix another game' : 'Choose a starting game'}</h2>
                <div className="studio-template-list">
                  {templates.map(game => <button type="button" key={game.id} onClick={() => send(game.title, Boolean(created))}>
                    <img src={gameCover(game.id)} alt="" /><span><strong>{game.title}</strong><small>{game.category}</small></span>
                    <span aria-hidden="true">↗</span>
                  </button>)}
                </div>
              </>
            )}
          </aside>
        </div>
        {saved.length > 0 && !turns.length && <section className="studio-library" aria-labelledby="your-games">
          <h2 id="your-games">Your games</h2>
          {saved.map(game => <a key={game.title} href={customGameLink(game)} aria-label={'Play ' + game.title}>
            <img src={gameCover(game.template)} alt="" /><span><strong>{game.title}</strong><small>{difficultyNames[game.difficulty]} · {game.rounds} {game.rounds === 1 ? 'round' : 'rounds'}</small></span>
          </a>)}
        </section>}
      </main>
    </>
  );
}
