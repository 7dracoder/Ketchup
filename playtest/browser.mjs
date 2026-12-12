import { chromium } from 'playwright-core';

try { process.loadEnvFile(new URL('../.env', import.meta.url)); } catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

export const local = process.argv.includes('--local');

export function openBrowser(minutes = 5) {
  if (local) {
    return chromium.launch({
      channel: process.env.CHROME_CHANNEL || 'chrome',
      headless: !process.argv.includes('--headed'),
    });
  }
  const key = process.env.STRING_API_KEY;
  if (!key) throw new Error('Set STRING_API_KEY or use --local.');
  const url = new URL(process.env.STRING_CDP_URL || 'wss://browser.usestring.ai/v1/connect');
  url.searchParams.set('timeout', `${minutes}m`);
  return chromium.connectOverCDP(url.toString(), { headers: { Authorization: `Bearer ${key}` } });
}

export function gameUrl() {
  const url = new URL(process.env.GAME_URL || 'http://localhost:5173');
  if (!local && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error('Set GAME_URL to a reachable Netlify URL for String Browser.');
  }
  return url.toString().replace(/\/+$/, '');
}
