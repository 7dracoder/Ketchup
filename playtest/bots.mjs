// Bot players for the tennis game.
//
// Each persona opens /match in its own browser and plays a whole match with one fixed habit,
// using the same keys and mouse a person would (Space swings, 1/2/3 pick the shot, the mouse
// aims). The agent server's viewer stream (/watch) is recorded alongside, and the report says,
// per persona, whether the rival changed its plan and what it said it noticed.
//
// Browsers come from String Browser (hosted Chrome over CDP) when STRING_API_KEY is set:
//   wss://browser.usestring.ai/v1/connect?timeout=<minutes>m   with  Authorization: Bearer <key>
// String's browsers are on the internet, so GAME_URL and the agent server must be public
// (for example the Netlify deploy). For a local run use --local, which drives your own Chrome.
//
//   npm run bots                              # String Browser; keys from ../.env
//   npm run bots:local                        # your own Chrome against http://localhost:5173
//   node bots.mjs --only=slicer,dropper       # pick personas
import { mkdir, writeFile } from 'node:fs/promises';
import { gameUrl, local as LOCAL, openBrowser } from './browser.mjs';
import { PERSONAS } from './personas.mjs';

const args = process.argv.slice(2);
const ONLY = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const GAME_URL = gameUrl();
const WATCH_URL = process.env.AGENT_WS || 'ws://localhost:8000/watch';
const MATCH_MINUTES = Number(process.env.BOT_MATCH_MINUTES || 8);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Record every viewer-stream message, grouped by match id. */
function watchAll() {
  const byMatch = new Map();
  let socket;
  try {
    socket = new WebSocket(WATCH_URL);
    socket.onmessage = (e) => {
      let line;
      try { line = JSON.parse(e.data); } catch { return; }
      const body = line.message || line;
      const id = line.match || line.match_id || body.match_id;
      if (!id) return;
      if (!byMatch.has(id)) byMatch.set(id, []);
      byMatch.get(id).push(body);
    };
    socket.onerror = () => console.warn(`[watch] Can't read ${WATCH_URL}; the report will only have what the page shows.`);
  } catch {
    console.warn('[watch] No viewer stream.');
  }
  return { byMatch, close: () => socket?.close() };
}

/**
 * Runs inside the game page. Plays with keyboard and mouse events only, through the same
 * listeners a person's input reaches, and reads the match through window.__arenaBot.
 */
function inPageBot(persona) {
  const pick = (v, choices) => (v === 'mix' ? choices[Math.floor(Math.random() * choices.length)] : v);
  const key = (code, type = 'keydown') => window.dispatchEvent(new KeyboardEvent(type, { code, key: code === 'Space' ? ' ' : code.replace('Digit', ''), bubbles: true }));
  const aimAt = (aim) => window.dispatchEvent(new MouseEvent('mousemove', { clientX: ((aim + 1) / 2) * window.innerWidth, clientY: window.innerHeight * 0.35, bubbles: true }));
  let swungThisBall = false;
  let lastDir = 0;
  let lastStart = 0;
  window.__botLog = { swings: 0, shots: {} };
  const timer = setInterval(() => {
    const view = window.__arenaBot;
    if (!view) return;
    const s = view.state();
    const now = performance.now();
    if (s.phase === 'match_over') {
      window.__botDone = true;
      clearInterval(timer);
      return;
    }
    if ((s.phase === 'ready' || s.phase === 'demo_pause') && now - lastStart > 1500) {
      lastStart = now;
      key('Space');
      key('Space', 'keyup');
      return;
    }
    if (!s.ball.active || Math.abs(s.ball.vz) < 0.01) return;
    const toward = Math.sign(s.player.z - s.ball.z) === Math.sign(s.ball.vz);
    const dir = Math.sign(s.ball.vz);
    if (dir !== lastDir) {
      swungThisBall = false;
      lastDir = dir;
    }
    if (!toward || swungThisBall) return;
    const timeToPlayer = (s.player.z - s.ball.z) / s.ball.vz;
    const lead = pick(persona.lead, [0.12, 0.16, 0.22, 0.3]);
    if (timeToPlayer > 0 && timeToPlayer <= lead) {
      swungThisBall = true;
      const shot = pick(persona.shot, ['1', '2', '3']);
      key(`Digit${shot}`);
      key(`Digit${shot}`, 'keyup');
      aimAt(pick(persona.aim, [-0.7, -0.3, 0, 0.3, 0.7]));
      key('Space');
      key('Space', 'keyup');
      window.__botLog.swings += 1;
      window.__botLog.shots[shot] = (window.__botLog.shots[shot] || 0) + 1;
    }
  }, 25);
}

async function play(name, persona) {
  const browser = await openBrowser(MATCH_MINUTES);
  const context = browser.contexts()[0] ?? (await browser.newContext());
  const page = context.pages()[0] ?? (await context.newPage());
  try {
    await page.goto(`${GAME_URL}/match`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__arenaBot), null, { timeout: 60_000 });
    await page.evaluate(inPageBot, persona);
    const deadline = Date.now() + MATCH_MINUTES * 60_000;
    while (Date.now() < deadline) {
      if (await page.evaluate(() => Boolean(window.__botDone))) break;
      await sleep(2000);
    }
    const result = await page.evaluate(() => ({
      matchId: window.__arenaBot?.matchId() || '',
      score: window.__arenaBot?.state().score,
      done: Boolean(window.__botDone),
      log: window.__botLog,
    }));
    return { name, about: persona.about, ...result };
  } finally {
    await browser.close().catch(() => {});
  }
}

function judge(messages) {
  const updates = messages.filter((m) => m.type === 'strategy_update');
  const changed = updates.filter((m) => Array.isArray(m.changes) && m.changes.length > 0);
  const reads = messages.filter((m) => m.type === 'player_read');
  return {
    updates: updates.length,
    changes: changed.reduce((n, m) => n + m.changes.length, 0),
    adapted: changed.length > 0,
    noticed: changed.flatMap((m) => m.observations || []).slice(0, 4),
    changed: changed.flatMap((m) => m.changes.map((c) => `${c.where}: ${c.why || ''}`)).slice(0, 4),
    read: reads[reads.length - 1]?.values || {},
  };
}

function markdown(rows, startedAt) {
  const lines = [
    '# Tennis bot playtest',
    '',
    `${startedAt} · ${LOCAL ? 'local Chrome' : 'String Browser'} · ${GAME_URL}`,
    '',
    '| Persona | Finished | Score (you–rival) | Rival adapted | What the rival noticed |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const r of rows) {
    const score = r.score ? `${r.score.humanPoints}–${r.score.aiPoints}` : '—';
    lines.push(`| **${r.name}** (${r.about}) | ${r.done ? 'Yes' : 'No'} | ${score} | ${r.verdict.adapted ? 'Yes' : 'No'} | ${(r.verdict.noticed[0] || '—').replace(/\|/g, '/')} |`);
  }
  lines.push('', '## Detail', '');
  for (const r of rows) {
    lines.push(`### ${r.name}`, '', `- Match: \`${r.matchId || 'unknown'}\`, ${r.log?.swings ?? 0} swings, shots ${JSON.stringify(r.log?.shots || {})}`);
    if (r.error) lines.push(`- Error: ${r.error}`);
    for (const line of r.verdict.noticed) lines.push(`- Noticed: ${line}`);
    for (const line of r.verdict.changed) lines.push(`- Changed: ${line}`);
    lines.push('');
  }
  return lines.join('\n');
}

async function main() {
  const startedAt = new Date().toISOString();
  const names = Object.keys(PERSONAS).filter((n) => ONLY.length === 0 || ONLY.includes(n));
  console.log(`Playing ${names.length} bots on ${LOCAL ? 'local Chrome' : 'String Browser'} → ${GAME_URL}/match`);
  const watch = watchAll();
  const runs = await Promise.allSettled(names.map((n) => play(n, PERSONAS[n])));
  await sleep(2500); // let the last updates arrive
  watch.close();
  const rows = runs.map((run, i) => {
    const base = run.status === 'fulfilled' ? run.value : { name: names[i], about: PERSONAS[names[i]].about, error: String(run.reason?.message || run.reason) };
    const verdict = judge(watch.byMatch.get(base.matchId) || []);
    console.log(`${base.name.padEnd(10)} ${verdict.adapted ? 'adapted ✓' : 'no change'}  (${verdict.changes} changes)${base.error ? '  ERROR ' + base.error : ''}`);
    return { ...base, verdict };
  });
  await mkdir('reports', { recursive: true });
  const stamp = startedAt.replace(/[:.]/g, '-');
  await writeFile(`reports/${stamp}.json`, JSON.stringify({ startedAt, gameUrl: GAME_URL, rows }, null, 2));
  await writeFile(`reports/${stamp}.md`, markdown(rows, startedAt));
  console.log(`Report: playtest/reports/${stamp}.md`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
