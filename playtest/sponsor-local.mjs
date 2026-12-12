// Run with SPONSOR_DEMO=1, BILT_DEMO=1 and guest progress enabled on localhost.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const base = `http://localhost:${Number(process.env.KETCHUP_PORT || 5173)}`;
const sponsor = await browser.newPage({ viewport: { width: 1360, height: 920 }, deviceScaleFactor: .8 });
const player = await browser.newPage();
const button = (name) => sponsor.getByRole('button', { name, exact: true });
const errors = [];
for (const page of [sponsor, player]) {
  page.setDefaultTimeout(6500);
  page.on('pageerror', e => errors.push(e.message));
}
const shot = async (page, name) => {
  if (process.env.SPONSOR_SHOTS) await page.screenshot({ path: `/tmp/ketchup-${name}.png`, animations: 'disabled' });
};
try {
  await sponsor.goto(`${base}/sponsor`);
  await button('Create account →').waitFor();
  await shot(sponsor, 'brands');
  const email = `${randomUUID()}@example.invalid`;
  const password = randomUUID();
  await sponsor.fill('[name=company]', 'Orbit Coffee');
  await sponsor.fill('[name=email]', email);
  await sponsor.fill('[name=password]', password);
  await button('Create account →').click();
  await sponsor.getByText('Demo', { exact: true }).waitFor();
  await button('+ New campaign').click();
  await sponsor.getByLabel('What does your brand do?').fill('Fresh cold brew delivered every Monday.');
  await sponsor.getByLabel('Who is it for').fill('early risers');
  await sponsor.getByLabel('What should players remember').fill('Your first coffee ships free');
  await sponsor.getByLabel('Destination URL').fill('https://example.invalid/coffee');
  const logo = await sponsor.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#281837'; ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#ffad68'; ctx.beginPath(); ctx.arc(64, 64, 36, 0, 2 * Math.PI); ctx.fill();
    ctx.strokeStyle = 'white'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.ellipse(64, 64, 58, 16, -.5, 0, 2 * Math.PI); ctx.stroke();
    return canvas.toDataURL().split(',')[1];
  });
  await sponsor.setInputFiles('input[type=file]', { name: 'orbit.png', mimeType: 'image/png', buffer: Buffer.from(logo, 'base64') });
  await button('Remove logo').waitFor();
  await button('Continue →').click();
  await button('Neon Drift').click();
  assert.match(await sponsor.getByLabel('Callout').inputValue(), /coffee ships free/);
  await sponsor.setViewportSize({ width: 390, height: 844 });
  assert.equal(await sponsor.evaluate(() => document.documentElement.scrollWidth), 390);
  await sponsor.setViewportSize({ width: 1360, height: 920 });
  await shot(sponsor, 'brief');
  for (const game of ['Sky Stack', 'Dash Run', 'Neon Drift', 'Orb Rush', 'Tennis', 'Tile Tactics', 'Signal Duel']) {
    await button(game).click();
    const world = ['Sky Stack', 'Dash Run', 'Neon Drift'].includes(game);
    if (world) {
      await sponsor.getByLabel('Game title').fill(`Orbit ${game}`);
      await sponsor.getByLabel('Environment').selectOption('midnight');
      await sponsor.getByLabel('Scoring item').fill('Bean');
    }
    const [tab] = await Promise.all([sponsor.waitForEvent('popup'), button('Play preview ↗').click()]);
    tab.setDefaultTimeout(12000);
    tab.on('pageerror', err => errors.push(err.message));
    await tab.locator('.sponsor-strip').waitFor();
    assert.match(await tab.locator('.sponsor-strip').innerText(), /No points available/i);
    if (world || ['Orb Rush', 'Tennis'].includes(game)) await tab.locator('canvas').first().waitFor();
    if (world) await tab.getByRole('heading', { name: `Orbit ${game}` }).waitFor();
    if (game === 'Sky Stack' || game === 'Dash Run') {
      await tab.getByRole('button', { name: 'Start match' }).click();
      await tab.locator('.game-pause').waitFor();
      if (game === 'Sky Stack') {
        await tab.waitForTimeout(700);
        await tab.keyboard.press('Space');
      } else await tab.keyboard.press('ArrowUp');
      await tab.waitForFunction(() => Number(document.querySelector('.score-cards b').textContent) > 0);
      await shot(tab, game === 'Sky Stack' ? 'stack-ad' : 'run-ad');
      await tab.locator('.game-pause').click();
      await tab.getByRole('button', { name: 'Resume' }).click();
    }
    if (game === 'Neon Drift') {
      await tab.getByRole('button', { name: 'Start match' }).click();
      await tab.waitForFunction(() => parseInt(document.querySelector('.hud-you strong').textContent) > 5);
      await shot(tab, 'race-ad');
    }
    await tab.close();
    console.log('Preview:', game);
  }
  await button('Continue →').click();
  await button('Save draft').click();
  await button('Edit draft').click();
  await button('Continue →').click();
  await button('Continue →').click();
  await button('Review checkout →').click();
  await button('Confirm demo payment').click();
  const url = await sponsor.getByText('Campaign link ↗').getAttribute('href');
  assert(url.startsWith(`${base}/signal-duel?campaign=`));
  await player.goto(base);
  await player.locator(`a[href="${url}"]`).click();
  await player.getByText('Rival connected').waitFor();
  await player.getByRole('button', { name: 'Flare' }).click();
  await player.locator('.sponsor-link').waitFor();
  await player.getByText('+2 Ketchup points earned', { exact: true }).waitFor();
  await shot(player, 'sponsored-round');
  await player.context().route('https://example.invalid/**', route => route.abort());
  await Promise.all([player.waitForResponse(r => r.url().endsWith('/click') && r.ok()), player.locator('.sponsor-link').click()]);
  await player.goto(`${base}/profile`);
  await player.getByText('Sponsored by Orbit Coffee', { exact: true }).waitFor();
  await button('Refresh').click();
  await sponsor.getByText('2 points issued', { exact: true }).waitFor();
  assert.deepEqual(await sponsor.locator('.totals .stat-value').allTextContents(), ['1', '1', '2', '1']);
  await shot(sponsor, 'desk');
  await button('Pause').click();
  await button('Resume').waitFor();
  await player.goto(url);
  await player.getByText('Browse games').waitFor();
  await button('Resume').click();
  await button('Pause').click();
  await button('Resume').waitFor();
  await button('Log out').click();
  await button('Log in').click();
  await sponsor.fill('[name=email]', email);
  await sponsor.fill('[name=password]', password);
  await button('Log in →').click();
  await button('Resume').waitFor();
  assert.deepEqual(errors, []);
  console.log('Sponsor flow, guest reward, analytics, pause/resume and login passed.');
} catch (error) {
  console.error(await sponsor.locator('[role=alert]').allTextContents(), errors);
  throw error;
} finally {
  await browser.close();
}
