import { useRef, useState } from 'react';
import { AccountBadge } from '../account/AccountBadge';
import { BrandMark } from '../ui/TopBar';
import { CATEGORIES, GAMES, type Category, type Game } from './catalog';

type IconName = 'grid' | 'cube' | 'flag' | 'ball' | 'bolt' | 'signal' | 'tiles' | 'reward' | 'search' | 'left' | 'right' | 'play';
const paths: Record<IconName, string> = {
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  cube: 'm12 3 9 5v8l-9 5-9-5V8z M3 8l9 5 9-5 M12 13v8',
  flag: 'M5 22V3m0 1c5-4 10 4 15 0v11c-5 4-10-4-15 0',
  ball: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z M4 6c9 0 9 12 16 12',
  bolt: 'm13 2-9 12h7l-1 8 10-12h-7z',
  signal: 'M3 17v4m6-8v8m6-13v13m6-18v18',
  tiles: 'M9 3 7 21 M17 3l-2 18 M3 9h18 M3 15h18',
  reward: 'M4 10h16v11H4z M3 7h18v4H3z M12 7v14m0-14C6 7 6 2 9 2c2 0 3 5 3 5Zm0 0c6 0 6-5 3-5-2 0-3 5-3 5Z',
  search: 'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z M14.5 14.5 21 21',
  left: 'm15 5-7 7 7 7',
  right: 'm9 5 7 7-7 7',
  play: 'm8 5 12 7-12 7z',
};
const categoryIcons: IconName[] = ['grid', 'cube', 'flag', 'ball', 'bolt', 'signal', 'tiles'];

function Icon({ name }: { name: IconName }) {
  return <svg width="19" height="19" viewBox="0 0 24 24" fill={name === 'play' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={paths[name]} /></svg>;
}

function GameTile({ game }: { game: Game }) {
  return (
    <a className="cover-tile" href={game.href} aria-label={`Play ${game.title}`} style={{ '--tile-accent': `var(--cover-${game.id})` } as React.CSSProperties}>
      <img src={`/art/${game.id}.webp`} width="764" height="338" alt="" draggable={false} />
      <span className="tile-format">{game.dimension}</span>
      <span className="tile-info">
        <span><span className="tile-title">{game.title}</span><span className="tile-category">{game.category}</span></span>
        <span className="tile-play"><Icon name="play" /></span>
      </span>
    </a>
  );
}

export function GameLibrary({ points, children }: { points?: number; children: React.ReactNode }) {
  const [category, setCategory] = useState<Category>('All games');
  const [search, setSearch] = useState('');
  const shelf = useRef<HTMLDivElement>(null);
  const query = search.trim().toLowerCase();
  const filtered = GAMES.filter((game) => (
    (category === 'All games' || game.category === category || game.dimension === category)
    && `${game.title} ${game.category} ${game.dimension}`.toLowerCase().includes(query)
  ));
  const spotlight = GAMES[0];
  const showFeatured = category === 'All games' && !query;
  const choose = (next: Category) => {
    setCategory(next);
    setSearch('');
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
        <div className="library-account">
          {points !== undefined ? <a className="point-link" href="#rewards" aria-label={`${points} points, view rewards`}><Icon name="bolt" />{points.toLocaleString()}</a> : null}
          <AccountBadge />
        </div>
      </header>
      <aside className="library-rail" aria-label="Arcade categories">
        <nav>
          {CATEGORIES.map((name, index) => (
            <button type="button" key={name} className="rail-action" aria-label={name}
              aria-pressed={category === name && !query} title={name} onClick={() => choose(name)}>
              <Icon name={categoryIcons[index]} />
            </button>
          ))}
          <a href="#rewards" className="rail-action rail-rewards" aria-label="Rewards" title="Rewards"><Icon name="reward" /></a>
        </nav>
      </aside>
      <main className="library-main">
        {showFeatured ? (
          <>
            <section className="arcade-hero" aria-label="Featured game">
              <img src="/art/neon-drift.webp" alt="" fetchPriority="high" />
              <div className="hero-copy">
                <span className="hero-label"><span /> FEATURED <span className="hero-label-divider" /> 3D RACING</span>
                <h1>NEON<br /><em>DRIFT</em></h1>
                <p>{spotlight.blurb}</p>
                <a href={spotlight.href} className="hero-play"><Icon name="play" /> Play now</a>
              </div>
            </section>
            <section className="featured-shelf" aria-labelledby="featured-title">
              <div className="library-heading">
                <h2 id="featured-title">Featured games</h2>
                <div className="shelf-controls">
                  <button type="button" aria-label="Previous featured games" onClick={() => shelf.current?.scrollBy({ left: -280, behavior: 'auto' })}><Icon name="left" /></button>
                  <button type="button" aria-label="Next featured games" onClick={() => shelf.current?.scrollBy({ left: 280, behavior: 'auto' })}><Icon name="right" /></button>
                </div>
              </div>
              <div className="shelf-scroll" ref={shelf}>
                {GAMES.map((game) => <GameTile key={game.id} game={game} />)}
              </div>
            </section>
          </>
        ) : null}
        <section className="catalog-section" aria-labelledby="catalog-title">
          <div className="library-heading"><h2 id="catalog-title">{query ? 'Search results' : 'Browse games'}</h2><span>{filtered.length} {filtered.length === 1 ? 'game' : 'games'}</span></div>
          <div className="category-filters" aria-label="Filter games">
            {CATEGORIES.map((name) => <button type="button" key={name} aria-pressed={category === name} onClick={() => setCategory(name)}>{name}</button>)}
          </div>
          {filtered.length ? <div className="catalog-grid">{filtered.map((game) => <GameTile key={game.id} game={game} />)}</div>
            : <p className="empty-library">No games found. Try another name or genre.</p>}
        </section>
        <section id="rewards" className="library-rewards" aria-labelledby="rewards-title">
          <div className="library-heading"><h2 id="rewards-title">Rewards &amp; progress</h2></div>
          {children}
        </section>
      </main>
    </div>
  );
}
