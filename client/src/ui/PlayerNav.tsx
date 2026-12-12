export function PlayerNav({ profile = false, creating = false }: { profile?: boolean; creating?: boolean }) {
  return (
    <nav className="player-nav" aria-label="Player">
      <a className="create-nav-link" href="/create" aria-current={creating ? 'page' : undefined}>Create game</a>
      <a href="/profile" aria-current={profile ? 'page' : undefined}>Profile</a>
      <a href="/profile#progress">Progress</a>
      <a href="/profile#rewards">Rewards</a>
    </nav>
  );
}
