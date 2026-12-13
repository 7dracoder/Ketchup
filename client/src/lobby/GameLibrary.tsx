import { CustomCover } from '../ui/CustomCover';
import { useState } from 'react';
import { PlayerNav } from '../ui/PlayerNav';
import { BrandMark } from '../ui/TopBar';
import { customGameLink, savedGames, type CustomGame } from '../engine/CustomGame';
import { madeGameLink, THEMES, type MadeGame } from '../engine/MadeGame';
import { madeCover } from '../account/api';
import { confirmDelete, removeMadeGame, useMyGames } from '../made/library';
import { CATEGORIES, GAMES, gameCover, type Category, type Game } from './catalog';

type IconName = 'grid' | 'cube' | 'flag' | 'ball' | 'bolt' | 'signal' | 'tiles' | 'search' | 'play';
const paths: Record<IconName, string> = {
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  cube: 'm12 3 9 5v8l-9 5-9-5V8z M3 8l9 5 9-5 M12 13v8',
  flag: 'M5 22V3m0 1c5-4 10 4 15 0v11c-5 4-10-4-15 0',
  ball: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z M4 6c9 0 9 12 16 12',
  bolt: 'm13 2-9 12h7l-1 8 10-12h-7z',
  signal: 'M3 17v4m6-8v8m6-13v13m6-18v18',
  tiles: 'M9 3 7 21 M17 3l-2 18 M3 9h18 M3 15h18',
  search: 'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z M14.5 14.5 21 21',
  play: 'm8 5 12 7-12 7z',
};
const categoryIcons: IconName[] = ['grid', 'cube', 'flag', 'ball', 'bolt', 'signal', 'tiles'];

function Icon({ name }: { name: IconName }) {
  return <svg width="19" height="19" viewBox="0 0 24 24" fill={name === 'play' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={paths[name]} /></svg>;
}

function GameTile({ game, custom }: { game: Game; custom?: CustomGame }) {
  const title = custom?.title ?? game.title;
  const href = custom ? customGameLink(custom) : game.href;
  return (
    <a className="cover-tile" href={href} aria-label={`Play ${title}`} style={{ '--tile-accent': `var(--cover-${game.id})` } as React.CSSProperties}>
      {custom ? <CustomCover game={custom} width={764} height={338} draggable={false} /> : <img src={gameCover(game.id)} width="764" height="338" alt="" draggable={false} />}
      <span className="tile-info">
        <span><span className="tile-title">{title}</span><span className="tile-category">{custom && 'Custom · '}{game.category} · {game.dimension}</span></span>
        <span className="tile-play"><Icon name="play" /></span>
      </span>
    </a>
  );
}

const madeCategory = (game: MadeGame): Category => game.spec.mode === 'runner' ? 'Racing' : 'Action';

/** A game the player made: its own cover, and a menu with Delete. */
function MadeTile({ game, onDelete }: { game: MadeGame; onDelete: (game: MadeGame) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="made-tile">
      <a className="cover-tile" href={madeGameLink(game.id)} aria-label={`Play ${game.spec.title}`}
        style={{ '--tile-accent': THEMES[game.spec.theme]?.colors[0] } as React.CSSProperties}>
        <img src={madeCover(game)} width="764" height="338" alt="" draggable={false} />
        <span className="tile-info">
          <span><span className="tile-title">{game.spec.title}</span><span className="tile-category">Made by you · {madeCategory(game)} · 2D</span></span>
          <span className="tile-play"><Icon name="play" /></span>
        </span>
      </a>
      <button type="button" className="made-tile-menu" aria-label={`Options for ${game.spec.title}`} aria-expanded={open} onClick={() => setOpen(!open)}>⋯</button>
      {open && <div className="made-tile-actions" role="menu">
        <button type="button" role="menuitem" onClick={() => { setOpen(false); onDelete(game); }}>Delete</button>
      </div>}
    </div>
  );
}

export function GameLibrary() {
  const [category, setCategory] = useState<Category>('All games');
  const [search, setSearch] = useState('');
  const [creations] = useState(savedGames);
  const made = useMyGames();
  const [notice, setNotice] = useState('');
  async function deleteMade(game: MadeGame) {
    if (!confirmDelete(game.spec.title)) return;
    const problem = await removeMadeGame(game);
    if (problem) { setNotice(problem); return; }
    made.setGames(list => list.filter(item => item.id !== game.id));
    void made.refresh();
    setNotice(`${game.spec.title} was deleted.`);
  }
  const [spotlight, setSpotlight] = useState<Game>(GAMES[0]);
  const query = search.trim().toLowerCase();
  const filtered = GAMES.filter((game) => (
    (category === 'All games' || game.category === category || game.dimension === category)
    && `${game.title} ${game.category} ${game.dimension}`.toLowerCase().includes(query)
  ));
  const filteredCreations = creations.flatMap((custom) => {
    const game = GAMES.find(({ id }) => id === custom.template);
    if (!game || (category !== 'All games' && game.category !== category && game.dimension !== category)) return [];
    return `${custom.title} ${game.category} ${game.dimension}`.toLowerCase().includes(query) ? [{ game, custom }] : [];
  });
  const filteredMade = made.games.filter(game => (category === 'All games' || madeCategory(game) === category)
    && `${game.spec.title} ${madeCategory(game)}`.toLowerCase().includes(query));
  const gameCount = filtered.length + filteredCreations.length + filteredMade.length;
  const showFeatured = category === 'All games' && !query;
  const choose = (next: Category) => {
    setCategory(next);
    setSearch('');
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="library">
      <header className="library-header">
        <a href="/" className="brand library-brand" aria-label="Ketchup home"><BrandMark size={39} />ketchup<span>.</span></a>
        <label className="library-search">
          <Icon name="search" />
          <input type="search" placeholder="Find a game or genre" aria-label="Find a game or genre" value={search}
            onChange={(event) => { setSearch(event.target.value); setCategory('All games'); }} />
        </label>
        <div className="library-actions"><PlayerNav lobby /></div>
      </header>
      <aside className="library-rail" aria-label="Arcade categories">
        <nav>
          {CATEGORIES.map((name, index) => (
            <button type="button" key={name} className="rail-action" aria-label={name}
              aria-pressed={category === name && !query} onClick={() => choose(name)}>
              <Icon name={categoryIcons[index]} /><span>{name}</span>
            </button>
          ))}
        </nav>
      </aside>
      <main className="library-main">
        {showFeatured ? (
            <section className="arcade-hero" aria-label="Featured game" style={{ '--feature': `var(--cover-${spotlight.id})` } as React.CSSProperties}>
              <img key={spotlight.id} src={gameCover(spotlight.id)} alt="" fetchPriority="high" />
              <div className="hero-copy" key={spotlight.title}>
                <span className="hero-label">Featured <span className="hero-label-divider" /> {spotlight.dimension} {spotlight.category}</span>
                <h1>{spotlight.title}</h1>
                <p>{spotlight.blurb}</p>
                <a href={spotlight.href} className="hero-play"><Icon name="play" /> Play now</a>
              </div>
              <div className="feature-picker" role="group" aria-label="Choose featured game">
                {GAMES.map(game => <button key={game.id} aria-label={`Feature ${game.title}`} aria-pressed={spotlight === game}
                  title={game.title} onClick={() => setSpotlight(game)}>
                  <img src={gameCover(game.id)} alt="" />
                </button>)}
              </div>
            </section>
        ) : null}
        <section className="catalog-section" aria-labelledby="catalog-title">
          <div className="library-heading"><h2 id="catalog-title">{query ? 'Search results' : category}</h2><span>{gameCount} {gameCount === 1 ? 'game' : 'games'}</span></div>
          {notice && <p className="muted" role="status">{notice}</p>}
          <div className="category-filters" aria-label="Filter games">
            {CATEGORIES.map((name) => <button type="button" key={name} aria-pressed={category === name} onClick={() => setCategory(name)}>{name}</button>)}
          </div>
          {gameCount ? <div className="catalog-grid">
            {filtered.map((game) => <GameTile key={game.id} game={game} />)}
            {filteredCreations.map(({ game, custom }) => <GameTile key={custom.title} game={game} custom={custom} />)}
            {filteredMade.map(game => <MadeTile key={game.id} game={game} onDelete={deleteMade} />)}
          </div>
            : <p className="empty-library">No games found. Try another name or genre.</p>}
        </section>
        <footer className="library-footer">
          <a href="/sponsor">Sponsor a game <span aria-hidden>↗</span></a>
        </footer>
      </main>
    </div>
  );
}
