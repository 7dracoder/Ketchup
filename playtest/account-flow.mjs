// Creates one player and one sponsor QA account. Never checks out or publishes.
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';

const base = process.argv.includes('--production') ? 'https://ketchup-navy.vercel.app' : 'http://localhost:5173';
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
page.setDefaultTimeout(20000);
const name = `QA_${randomUUID().slice(0, 12)}`;
const password = randomUUID();
const sponsorPassword = randomUUID();
const button = (label, root = page) => root.getByRole('button', { name: label, exact: true });
async function player(register) {
  await page.goto(base);
  await button('Log in').click();
  const modal = page.getByRole('dialog');
  if (register) await button('New player? Create account', modal).click();
  await modal.getByLabel('Player name').fill(name);
  await modal.getByLabel('Password').fill(password);
  await button(register ? 'Create account' : 'Log in', modal).click();
  await page.waitForURL(`${base}/profile`);
  await page.getByText(name, { exact: true }).waitFor();
}
async function sponsor(register) {
  if (register) await page.fill('[name=company]', 'Ketchup QA');
  else await button('Log in').click();
  await page.fill('[name=email]', `${name}@example.invalid`);
  await page.fill('[name=password]', sponsorPassword);
  await button(register ? 'Create account →' : 'Log in →').click();
  await button('+ New campaign').waitFor();
}
try {
  await player(true);
  await page.goto(`${base}/signal-duel`);
  await page.getByText('Rival connected').waitFor();
  await button('Flare').click();
  await page.locator('.arcade-result').waitFor();
  await page.goto(`${base}/profile`);
  await page.getByText(/Played a round of signal-duel/i).first().waitFor();
  await button('Sign out').click();
  await page.getByText('Guest player').waitFor();
  await player(false);
  await page.getByText(/Played a round of signal-duel/i).first().waitFor();
  console.log('Player registration, play, logout, login and persisted progress passed');
  await page.goto(`${base}/sponsor`);
  await sponsor(true);
  await button('Log out').click();
  await sponsor(false);
  await button('Log out').click();
  await page.goto(`${base}/profile`);
  await page.getByText(name, { exact: true }).waitFor();
  await button('Sign out').click();
  await button('Log in').waitFor();
  console.log('Sponsor registration, logout, login and player isolation passed');
} catch (error) {
  console.error(new URL(page.url()).pathname, await page.locator('[role=alert]').allTextContents());
  throw error;
} finally {
  await browser.close();
}
