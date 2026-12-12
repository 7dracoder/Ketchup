import { useState, type FormEvent } from 'react';
import {
  customGameLink, DIFFICULTIES, gameNameKey, parseCustomGame, savedGames, saveCustomGame, TEMPLATES,
  type CustomGame, type Difficulty, type Template,
} from '../engine/CustomGame';
import { GAMES, type Game } from '../lobby/catalog';
import { TopBar } from '../ui/TopBar';
import { matchingCreations, matchingGames } from './matches';

const starters = ['Kart racing', 'Collect crystals', 'Tennis', 'Three in a row', 'Rock paper scissors'];
const templates = TEMPLATES.map((id) => GAMES.find((game) => game.id === id)!);
const difficultyNames: Record<Difficulty, string> = { relaxed: 'Relaxed', standard: 'Standard', expert: 'Expert' };

function GameSuggestion({ game }: { game: Game }) {
  return (
    <article className="creator-suggestion">
      <img src={`/art/${game.id}.webp`} alt="" width="764" height="338" />
      <div className="stack">
        <h3 className="section-title">{game.title}</h3>
        <p className="muted arcade-rules">{game.blurb}</p>
        <a className="btn btn-sm" href={game.href}>Play {game.title}</a>
      </div>
    </article>
  );
}

export function CreatePage() {
  const [stage, setStage] = useState<'idea' | 'options' | 'ready'>('idea');
  const [idea, setIdea] = useState('');
  const [template, setTemplate] = useState<Template>('neon-drift');
  const [title, setTitle] = useState('');
  const [rounds, setRounds] = useState(3);
  const [difficulty, setDifficulty] = useState<Difficulty>('standard');
  const [created, setCreated] = useState<CustomGame>();
  const [saved, setSaved] = useState(savedGames);
  const [stored, setStored] = useState(false);
  const [message, setMessage] = useState('');
  const suggested = matchingGames(idea);
  const similarSaves = matchingCreations(idea, saved);
  const exactGame = GAMES.find((game) => gameNameKey(game.title) === gameNameKey(title));
  const exactSave = saved.find((game) => gameNameKey(game.title) === gameNameKey(title));

  const answer = (event: FormEvent) => {
    event.preventDefault();
    if (!gameNameKey(idea)) {
      setMessage('Describe an idea or choose a suggestion.');
      return;
    }
    const match = suggested.find((game) => TEMPLATES.includes(game.id as Template));
    if (match) setTemplate(match.id as Template);
    setMessage('');
    setStage('options');
  };

  const create = (event: FormEvent) => {
    event.preventDefault();
    if (exactGame || exactSave) {
      setMessage('Choose another name or play the game already listed.');
      return;
    }
    const game = parseCustomGame({ version: 1, template, title, rounds, difficulty });
    if (!game) {
      setMessage('Enter a name and choose 1 to 9 rounds.');
      return;
    }
    const didSave = saveCustomGame(game);
    setStored(didSave);
    if (didSave) setSaved(savedGames());
    setCreated(game);
    setMessage('');
    setStage('ready');
  };

  const reset = () => {
    setTitle('');
    setIdea('');
    setDifficulty('standard');
    setRounds(3);
    setMessage('');
    setCreated(undefined);
    setStage('idea');
  };

  return (
    <>
      <TopBar section="create" />
      <main className="page creator-page">
        <header className="creator-heading">
          <span className="eyebrow">Ketchup game studio</span>
          <h1>Create a game</h1>
          <p className="muted arcade-rules">Tell us what you want to play. Find a match in the arcade, or build your own version.</p>
        </header>

        {stage === 'idea' ? (
          <form className="card creator-card" onSubmit={answer}>
            <h2>What would you like to play?</h2>
            <label className="creator-field">
              <span>Describe your idea</span>
              <textarea rows={3} maxLength={180} value={idea} placeholder="A fast kart race with a tough rival"
                onChange={(event) => { setIdea(event.target.value); setMessage(''); }} required />
            </label>
            <div className="creator-chips" aria-label="Try an idea">
              {starters.map((starter) => (
                <button key={starter} className="btn btn-sm" type="button" onClick={() => { setIdea(starter); setMessage(''); }}>{starter}</button>
              ))}
            </div>
            <div className="row"><button className="btn btn-primary" type="submit">Find games</button></div>
          </form>
        ) : null}

        {stage === 'options' ? (
          <>
            <section className="creator-results" aria-labelledby="creator-results">
              <div className="creator-results-heading">
                <h2 id="creator-results">Already in the arcade</h2>
                <button type="button" className="btn btn-sm" onClick={() => { setStage('idea'); setMessage(''); }}>Change idea</button>
              </div>
              {suggested.length === 0 && similarSaves.length === 0 ? (
                <p className="muted">No match for that idea. Choose a template below to make a version you can play.</p>
              ) : null}
              <div className="creator-suggestions">
                {suggested.map((game) => <GameSuggestion key={game.id} game={game} />)}
                {similarSaves.map((game) => (
                  <article className="card stack" key={game.title}>
                    <h3 className="section-title">{game.title}</h3>
                    <p className="muted arcade-rules">Saved on this browser · {difficultyNames[game.difficulty]}</p>
                    <div><a className="btn btn-sm" href={customGameLink(game)}>Play {game.title}</a></div>
                  </article>
                ))}
              </div>
            </section>
            <form className="card creator-card" onSubmit={create}>
              <h2>Make a custom version</h2>
              <label className="creator-field">
                <span>Which game should it play like?</span>
                <select value={template} onChange={(event) => setTemplate(event.target.value as Template)}>
                  {templates.map((game) => <option key={game.id} value={game.id}>{game.title} · {game.category}</option>)}
                </select>
              </label>
              <div className="creator-form-grid">
                <label className="creator-field">
                  <span>What should it be called?</span>
                  <input value={title} maxLength={44} placeholder="Name your game" required
                    onChange={(event) => { setTitle(event.target.value); setMessage(''); }} />
                </label>
                <label className="creator-field">
                  <span>How many rounds?</span>
                  <select value={rounds} onChange={(event) => setRounds(Number(event.target.value))}>
                    {Array.from({ length: 9 }, (_, index) => index + 1).map((count) => <option key={count}>{count}</option>)}
                  </select>
                </label>
              </div>
              <label className="creator-field">
                <span>How tough should the rival be?</span>
                <select value={difficulty} onChange={(event) => setDifficulty(event.target.value as Difficulty)}>
                  {DIFFICULTIES.map((key) => <option key={key} value={key}>{difficultyNames[key]}</option>)}
                </select>
              </label>
              {exactGame || exactSave ? (
                <p className="creator-notice">
                  This name is already in the arcade. <a href={exactGame?.href ?? customGameLink(exactSave!)}>Play {exactGame?.title ?? exactSave?.title}</a>
                </p>
              ) : null}
              <div className="row"><button className="btn btn-primary" type="submit">Create playable game</button></div>
            </form>
          </>
        ) : null}

        {stage === 'ready' && created ? (
          <section className="card creator-card">
            <span className="eyebrow">Ready to play</span>
            <h2>{created.title}</h2>
            <p className="muted arcade-rules">{difficultyNames[created.difficulty]} rival · {created.rounds} {created.rounds === 1 ? 'round' : 'rounds'}</p>
            <p className="muted arcade-rules">{stored ? 'Saved on this browser.' : 'Browser storage is unavailable. Keep the link to play again.'}</p>
            <label className="creator-field">
              <span>Share link</span>
              <input readOnly value={new URL(customGameLink(created), window.location.origin).href} onFocus={(event) => event.target.select()} />
            </label>
            <div className="row creator-chips">
              <a className="btn btn-primary" href={customGameLink(created)}>Play {created.title}</a>
              <button className="btn" type="button" onClick={async () => {
                try {
                  await navigator.clipboard.writeText(new URL(customGameLink(created), window.location.origin).href);
                  setMessage('Link copied.');
                } catch { setMessage('Select the share link to copy it.'); }
              }}>Copy link</button>
              <button className="btn" type="button" onClick={reset}>Create another</button>
            </div>
          </section>
        ) : null}

        {message ? <p className="creator-notice" role="status">{message}</p> : null}
        {saved.length > 0 ? (
          <section className="creator-results" aria-labelledby="saved-games">
            <h2 id="saved-games">Your games</h2>
            <ul className="creator-saved">
              {saved.map((game) => (
                <li className="card row between" key={game.title}>
                  <div className="grow"><strong>{game.title}</strong> <span className="muted">· {difficultyNames[game.difficulty]} · {game.rounds} {game.rounds === 1 ? 'round' : 'rounds'}</span></div>
                  <a className="btn btn-sm" href={customGameLink(game)}>Play {game.title}</a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </main>
    </>
  );
}
