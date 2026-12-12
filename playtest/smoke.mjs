import assert from 'node:assert/strict';
import { gameUrl, local, openBrowser } from './browser.mjs';

const url = gameUrl();
const staticBuild = process.argv.includes('--static');
const browser = await openBrowser(12);
try {
  const context = browser.contexts()[0] ?? await browser.newContext();
  const page = context.pages()[0] ?? await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(url);
  await page.getByRole('heading', { name: /neon\s*drift/i }).waitFor();
  const search = page.getByRole('searchbox');
  await search.fill('orb rush');
  await page.getByRole('heading', { name: 'Search results' }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Play Orb Rush' }).count(), 1);
  await search.fill('');
  const playerNav = page.getByRole('navigation', { name: 'Player' });
  await playerNav.getByRole('button', { name: 'Profile', exact: true }).click();
  await playerNav.getByRole('link', { name: 'My profile', exact: true }).click();
  await page.getByRole('heading', { name: 'Player profile' }).waitFor();
  await page.getByRole('link', { name: 'Ketchup', exact: true }).click();

  await page.getByRole('region', { name: 'All games' }).getByRole('link', { name: 'Play Tennis' }).click();
  await page.locator('canvas').first().waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => window.__arenaBot !== undefined, null, { timeout: 60_000 });
  const state = () => page.evaluate(() => ({ ...window.__arenaBot.state().score }));
  const before = await state();
  const deadline = Date.now() + 45_000;
  let played = false;
  while (Date.now() < deadline) {
    await page.keyboard.press('Space');
    await page.waitForTimeout(600);
    const current = await state();
    if (current.humanPoints !== before.humanPoints || current.aiPoints !== before.aiPoints) {
      played = true;
      break;
    }
  }
  assert(played, 'Tennis did not finish a point.');
  await page.getByRole('region', { name: 'Rival commentary' }).getByText(/Point \d+/).waitFor();
  console.log('Tennis: court loaded and one point scored');

  await page.goto(`${url}/signal-duel`);
  await page.getByRole('heading', { name: 'Signal Duel' }).waitFor();
  for (let round = 1; round <= 7; round += 1) {
    await page.getByRole('button', { name: 'Flare' }).click();
    await page.getByText(/You chose Flare. Rival chose/).waitFor();
    if (round < 7) await page.getByRole('button', { name: 'Next round' }).click();
  }
  await page.getByRole('button', { name: 'Play again' }).waitFor();
  console.log('Signal Duel: completed seven rounds');

  await page.goto(`${url}/tile-tactics`);
  await page.getByRole('heading', { name: 'Tile Tactics' }).waitFor();
  for (let round = 1; round <= 3; round += 1) {
    const openTile = page.locator('button[aria-label^="Tile "]:enabled').first();
    while (await openTile.count()) await openTile.click();
    if (round < 3) await page.getByRole('button', { name: 'Next round' }).click();
  }
  await page.getByRole('button', { name: 'Play again' }).waitFor();
  console.log('Tile Tactics: completed three boards');

  if (!staticBuild) {
    const circuit = page.getByRole('region', { name: 'Bilt Arcade Circuit' });
    const deadlineForProgress = Date.now() + 20_000;
    let completed = false;
    do {
      const progress = page.waitForResponse(
        (response) => response.url().includes('/me/progress?') && response.ok(), { timeout: 8_000 },
      );
      await page.goto(`${url}/profile#progress`);
      const result = await (await progress).json();
      completed = result.progress?.circuit?.completed.length === 3;
      if (!completed) await page.waitForTimeout(500);
    } while (!completed && Date.now() < deadlineForProgress);
    assert(completed, 'The server did not record all three circuit games.');
    await circuit.getByText('3 / 3', { exact: true }).waitFor();
    await page.getByText('Completed the Bilt Arcade Circuit', { exact: true }).waitFor();
    await playerNav.getByRole('button', { name: 'Profile', exact: true }).click();
    await playerNav.getByRole('link', { name: 'Rewards', exact: true }).click();
    assert.equal(new URL(page.url()).hash, '#rewards');
    await page.getByRole('region', { name: 'Redeemed rewards' }).waitFor();
    console.log('Player profile: Bilt circuit, points and rewards are accessible from top navigation');
  }
  for (const [slug, name, key] of [
    ['neon-drift', 'Neon Drift', 'ArrowRight'],
    ['orb-rush', 'Orb Rush', 'ArrowUp'],
    ['sky-stack', 'Sky Stack', 'Space'],
    ['dash-run', 'Dash Run', 'ArrowUp'],
  ]) {
    await page.goto(`${url}/${slug}`);
    await page.getByRole('heading', { name, exact: true }).waitFor();
    await page.locator('canvas').waitFor();
    await page.getByRole('button', { name: 'Start match' }).click();
    await page.keyboard.down(key);
    await page.waitForTimeout(650);
    await page.keyboard.up(key);
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await page.getByRole('button', { name: 'Resume', exact: true }).click();
    await page.getByRole('region', { name: 'Round result' }).waitFor({ timeout: 120_000 });
    await page.getByRole('region', { name: 'Rival commentary' }).getByText(/You scored|boost pads/).waitFor();
    await page.getByRole('button', { name: 'Next round' }).click();
    await page.getByText(/Round 2 \/ 3/).waitFor();
    console.log(`${name}: 3D scene rendered, first round completed, and next round started`);
  }

  await page.goto(url);
  await page.getByRole('navigation', { name: 'Player' }).getByRole('link', { name: 'Create game' }).click();
  await page.getByRole('heading', { name: 'Game Studio' }).waitFor();
  const composer = page.getByRole('textbox', { name: 'Describe your idea' });
  await composer.fill('Kart racing');
  await composer.press('Enter');
  const matches = page.getByRole('region', { name: 'Already in the arcade' });
  await matches.getByRole('link', { name: 'Play Neon Drift' }).waitFor();

  await page.getByLabel('Template').selectOption('signal-duel');
  await page.getByLabel('Game name').fill('Signal Duel');
  await page.getByText('This name is already in the arcade.').waitFor();
  await page.getByLabel('Game name').fill('Weekend Signals');
  await page.getByLabel('Rounds').selectOption('2');
  await page.getByLabel('Rival').selectOption('expert');
  await page.getByRole('button', { name: 'Create playable game' }).click();
  const sharedLink = await page.getByLabel('Share link').inputValue();
  assert.equal(new URL(sharedLink).pathname, '/signal-duel');
  await page.getByRole('link', { name: 'Play Weekend Signals', exact: true }).first().click();
  await page.getByRole('heading', { name: 'Weekend Signals', exact: true }).waitFor();
  await page.getByText('Round 1 of 2').waitFor();
  await page.getByText('Local play', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Flare', exact: true }).click();
  await page.getByRole('button', { name: 'Next round' }).click();
  await page.getByRole('button', { name: 'Flare', exact: true }).click();
  await page.getByText('You chose Flare. Rival chose Shield.').waitFor();
  await page.getByRole('button', { name: 'Play again' }).waitFor();
  await page.goto(url);
  const catalog = page.getByRole('region', { name: 'All games' });
  await catalog.getByRole('link', { name: 'Play Weekend Signals', exact: true }).waitFor();

  const shared = await browser.newContext();
  try {
    const recipient = await shared.newPage();
    await recipient.goto(sharedLink);
    await recipient.getByRole('heading', { name: 'Weekend Signals', exact: true }).waitFor();
    await recipient.getByText('Round 1 of 2').waitFor();
  } finally {
    await shared.close();
  }
  console.log('Game Studio: existing match, duplicate title, custom rules, catalog and share link passed');

  assert.deepEqual(errors, [], 'Uncaught browser errors');
  console.log(`Passed in ${local ? 'local Chrome' : 'String Browser'}`);
} finally {
  await browser.close();
}
