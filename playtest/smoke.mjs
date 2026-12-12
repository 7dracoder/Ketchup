import assert from 'node:assert/strict';
import { gameUrl, local, openBrowser } from './browser.mjs';

const url = gameUrl();
const browser = await openBrowser();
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

  await page.getByRole('region', { name: 'Featured games' }).getByRole('link', { name: 'Play Tennis' }).click();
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

  const circuit = page.getByRole('region', { name: 'Bilt Arcade Circuit' });
  const deadlineForProgress = Date.now() + 20_000;
  let completed = false;
  do {
    const progress = page.waitForResponse(
      (response) => response.url().includes('/me/progress?') && response.ok(), { timeout: 8_000 },
    );
    await page.goto(url);
    const result = await (await progress).json();
    completed = result.progress?.circuit?.completed.length === 3;
    if (!completed) await page.waitForTimeout(500);
  } while (!completed && Date.now() < deadlineForProgress);
  assert(completed, 'The server did not record all three circuit games.');
  await circuit.getByText('3 / 3', { exact: true }).waitFor();
  await page.getByText('Completed the Bilt Arcade Circuit', { exact: true }).waitFor();
  console.log('Bilt Arcade Circuit: progress and bonus persisted across games');
  for (const [slug, name, key] of [
    ['neon-drift', 'Neon Drift', 'ArrowRight'],
    ['orb-rush', 'Orb Rush', 'ArrowUp'],
  ]) {
    await page.goto(`${url}/${slug}`);
    await page.getByRole('heading', { name, exact: true }).waitFor();
    await page.locator('canvas').waitFor();
    await page.getByRole('button', { name: 'Start match' }).click();
    await page.keyboard.down(key);
    await page.waitForTimeout(650);
    await page.keyboard.up(key);
    await page.getByRole('region', { name: 'Round result' }).waitFor({ timeout: 45_000 });
    await page.getByRole('button', { name: 'Next round' }).click();
    await page.getByText('Round 2 / 3').waitFor();
    console.log(`${name}: 3D scene rendered, first round completed, and next round started`);
  }

  assert.deepEqual(errors, [], 'Uncaught browser errors');
  console.log(`Passed in ${local ? 'local Chrome' : 'String Browser'}`);
} finally {
  await browser.close();
}
