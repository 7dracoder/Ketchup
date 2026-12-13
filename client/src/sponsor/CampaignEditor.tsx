import { useState, type CSSProperties } from 'react';
import { designGame, type Campaign, type CampaignDraft, type World } from '../account/campaigns';
import { GAMES, gameCover } from '../lobby/catalog';

const steps = ['Brand brief', 'Game & copy', 'Dates & rewards'];
const hooks = {
  'neon-drift': 'Across the finish line',
  'sky-stack': 'One floor closer to the skyline',
  'dash-run': 'Keep the streak alive',
  tennis: 'Make every rally count',
  'orb-rush': 'Keep the streak glowing',
  'signal-duel': 'Read the next move',
  'tile-tactics': 'Line up your next win',
  'pulse-tiles': 'Play to the beat',
};
const day = (offset = 0) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

const concepts = {
  'sky-stack': { name: 'Skyline', item: 'Floor', placement: 'Your logo wraps the tower. Center a drop for double score.' },
  'dash-run': { name: 'Sprint', item: 'Token', placement: 'Your colors dress the runner and tokens. Your logo marks each checkpoint.' },
  'neon-drift': { name: 'Grand Prix', item: 'Boost', placement: 'Your colors wrap the kart and rails. Your logo appears trackside and at the finish.' },
};

function startDraft(company: string, initial?: Campaign): CampaignDraft {
  if (initial) {
    const { slug, status, plays, rounds, issued, clicks, ...draft } = initial;
    return draft;
  }
  return {
    brand: company.slice(0, 40), description: '', audience: '', url: '', logo: '',
    color: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
    game: GAMES[0].id, message: '', callout: '', cta: '',
    points: 2, dailyCap: 10, budget: 1000, start: day(), end: day(29),
  };
}

function shorten(text: string, max: number) {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (clean.length <= max) return clean;
  return clean.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
}

function suggestions(d: CampaignDraft, benefit: string) {
  const brand = d.brand.trim() || 'Your brand';
  const detail = d.description.trim().split(/[.!?]\s/)[0] || 'Your story goes here';
  const audience = d.audience.trim() || 'arcade fans';
  return {
    message: shorten(`${brand} — ${detail}`, 90),
    callout: shorten(`${hooks[d.game]} • ${benefit.trim() || `For ${audience}`}`, 70),
    cta: brand.length <= 19 ? `Discover ${brand}` : 'Explore the brand',
  };
}

async function encodeLogo(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Choose a PNG, JPEG or WebP file.');
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    for (const edge of [512, 320, 192, 128]) {
      const scale = Math.min(1, edge / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const png = canvas.toDataURL('image/png');
      if (png.startsWith('data:image/png;base64,') && png.length <= 200000) return png;
    }
    throw new Error('Try a smaller logo.');
  } finally { image.close(); }
}

type Props = {
  initial?: Campaign;
  company: string;
  demo: boolean;
  busy: boolean;
  close: () => void;
  save: (draft: CampaignDraft, launch: boolean) => void;
  preview: (draft: CampaignDraft) => void;
};

export function CampaignEditor({ initial, company, demo, busy, close, save, preview }: Props) {
  const [draft, setDraft] = useState(() => startDraft(company, initial));
  const [step, setStep] = useState(0);
  const [encoding, setEncoding] = useState(false);
  const [problem, setProblem] = useState('');
  const [benefit, setBenefit] = useState('');
  const [request, setRequest] = useState('');
  const [design, setDesign] = useState<World>();
  const [designing, setDesigning] = useState(false);
  const [designError, setDesignError] = useState('');
  const locked = busy || encoding || designing;
  async function suggest() {
    setDesigning(true);
    setDesignError('');
    setDesign(undefined);
    try { setDesign(await designGame(draft, request || benefit)); }
    catch (error) { setDesignError(error instanceof Error ? error.message : 'Designer unavailable.'); }
    finally { setDesigning(false); }
  }
  const game = GAMES.find(g => g.id === draft.game)!;
  const concept = concepts[draft.game as keyof typeof concepts];
  const brief = `${draft.description} ${benefit}`.toLowerCase();
  const suggested = /rent|home|building|real estate|apartment|housing/.test(brief) ? 'sky-stack'
    : /speed|car\b|drive|delivery|energy|racing/.test(brief) ? 'neon-drift' : 'dash-run';
  const copy = suggestions(draft, benefit);

  function update(change: Partial<CampaignDraft>) {
    setDraft(old => {
      const next = { ...old, ...change };
      const before = suggestions(old, benefit);
      const after = suggestions(next, benefit);
      for (const field of ['message', 'cta', 'callout'] as const) {
        if (!(field in change) && old[field] === before[field]) next[field] = after[field];
      }
      return next;
    });
    setProblem('');
  }
  async function upload(file: File) {
    setEncoding(true);
    try { update({ logo: await encodeLogo(file) }); }
    catch { setProblem('Could not read that logo. Choose a PNG, JPEG or WebP image.'); }
    finally { setEncoding(false); }
  }
  function go(index: number) {
    setProblem('');
    setStep(index);
    window.scrollTo(0, 0);
  }
  function submit(intent: string) {
    if (locked) return;
    if (step === 0) {
      if (![draft.brand, draft.description, draft.audience].every(value => value.trim())) {
        setProblem('Fill in the brand, description and audience.'); return;
      }
      try {
        const url = new URL(draft.url);
        if (url.protocol !== 'https:' || url.username || url.password || /[\s\\]/.test(draft.url)) throw new Error();
      } catch { setProblem('Enter an HTTPS link without credentials or spaces.'); return; }
      update({ message: draft.message || copy.message, callout: draft.callout || copy.callout, cta: draft.cta || copy.cta });
      go(1);
      return;
    }
    if (![draft.message, draft.cta, draft.callout].every(value => value.trim())) {
      setProblem('Fill in all three lines of campaign copy.'); return;
    }
    if (step === 1 && intent === 'next') { go(2); return; }
    if (intent === 'preview') preview(draft);
    else save(draft, intent === 'checkout');
  }
  function reward(field: 'points' | 'dailyCap' | 'budget', label: string, max: number) {
    return <label>{label}
      <input type="number" required min={1} max={max} value={draft[field] || ''}
        onChange={e => update({ [field]: Number(e.target.value) })} />
      <small>1–{max.toLocaleString()} points</small>
    </label>;
  }

  return <main>
    <div className="row between wrap">
      <h1>{initial ? 'Edit draft' : 'New campaign'}</h1>
      <button type="button" className="btn" disabled={locked} onClick={close}>← Campaigns</button>
    </div>
    <ol className="steps">
      {steps.map((title, index) => <li key={title} aria-current={step === index ? 'step' : undefined}>
        <button disabled={locked || index >= step} onClick={() => go(index)}>
          <span>{step > index ? '✓' : `0${index + 1}`}</span>{title}
        </button>
      </li>)}
    </ol>
    <form className="editor" onSubmit={event => {
      event.preventDefault();
      const button = (event.nativeEvent as SubmitEvent).submitter;
      submit(button?.getAttribute('value') || (step === 2 ? 'save' : 'next'));
    }}>
      <section className="card stack">
        {step === 0 ? <>
          <div><h2>Introduce your brand</h2><p>We’ll use this brief to suggest in-game copy.</p></div>
          <label>Brand name<input required maxLength={40} value={draft.brand} onChange={e => update({ brand: e.target.value })} /></label>
          <label>What does your brand do?
            <textarea required rows={3} maxLength={400} placeholder="Cold brew delivered to your door every Monday."
              value={draft.description} onChange={e => update({ description: e.target.value })} />
          </label>
          <label>Who is it for, and when would they use it?
            <input required maxLength={120} placeholder="Early risers heading to their first class"
              value={draft.audience} onChange={e => update({ audience: e.target.value })} />
          </label>
          <label>What should players remember? · Optional
            <input maxLength={44} placeholder="Your first coffee ships free" value={benefit}
              onChange={e => {
                const value = e.target.value;
                if (draft.callout === copy.callout) update({ callout: suggestions(draft, value).callout });
                setBenefit(value);
              }} />
            <small>We’ll suggest this line for gameplay moments. You can edit it next.</small>
          </label>
          <label>Destination URL<input type="url" pattern="https://.+" title="Use an https:// URL" required maxLength={500} placeholder="https://example.com"
            value={draft.url} onChange={e => update({ url: e.target.value })} /></label>
          <div className="row wrap">
            <label className="grow">Logo · optional
              <input type="file" accept="image/png,image/jpeg,image/webp" disabled={locked} onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void upload(file);
              }} />
              <small>{encoding ? 'Optimizing…' : 'PNG, JPEG or WebP · saved as PNG under 200 KB'}</small>
            </label>
            <label>Accent<input type="color" value={draft.color} onChange={e => update({ color: e.target.value })} /><small>{draft.color}</small></label>
          </div>
          {draft.logo && <button type="button" className="btn" disabled={locked} onClick={() => update({ logo: '' })}>Remove logo</button>}
        </> : step === 1 ? <>
          <div className="world-designer stack">
            <label>AI game designer
              <textarea rows={2} maxLength={400} value={request} disabled={designing}
                placeholder="Make it feel like a luxury skyline at night. Keep the rival easy."
                onChange={event => setRequest(event.target.value)} />
            </label>
            <small>Sends your brief, creative settings and request to Claude. Review before applying.</small>
            <button className="btn" type="button" disabled={locked} onClick={suggest}>
              {designing ? 'Designing…' : 'Suggest a game →'}
            </button>
            {designError && <p role="alert">{designError}</p>}
            {design && <div className="stack" role="status">
              <strong>{design.gameTitle} · {GAMES.find(g => g.id === design.game)?.title}</strong>
              <small>{design.setting} · {design.difficulty} · {design.item}</small>
              <p>{design.message}</p><p>{design.callout}</p><b>{design.cta} ↗</b>
              <button type="button" className="btn btn-primary" onClick={() => {
                update(design); setDesign(undefined); setRequest('');
              }}>Apply design</button>
            </div>}
          </div>
          <div><h2>Choose your game</h2><p>{game.blurb}</p></div>
          <div className="game-picker">
            {GAMES.map(g => <button type="button" key={g.id} aria-pressed={g.id === draft.game} onClick={() => {
              if (g.id !== draft.game) update({ game: g.id, gameTitle: '', item: '', setting: 'sunset', difficulty: 'standard' });
            }}>
              <img src={gameCover(g.id)} alt="" />{g.title}
            </button>)}
          </div>
          <button type="button" className="btn" onClick={() => update({
            game: suggested, gameTitle: shorten(`${draft.brand} ${concepts[suggested].name}`, 44),
            item: /data|search|web/.test(brief) ? 'Data packet' : concepts[suggested].item,
            setting: /night|tech|data|gaming/.test(brief) ? 'midnight' : /travel|water|ocean/.test(brief) ? 'lagoon' : 'sunset',
          })}>Use brief suggestion · {GAMES.find(g => g.id === suggested)?.title}</button>
          {concept && <>
            <h2>Design the world</h2>
            <p>{concept.placement}</p>
            <label>Game title<input maxLength={44} placeholder={`${draft.brand} ${concept.name}`}
              value={draft.gameTitle ?? ''} onChange={e => update({ gameTitle: e.target.value })} /></label>
            <label>Scoring item<input maxLength={18} placeholder={concept.item}
              value={draft.item ?? ''} onChange={e => update({ item: e.target.value })} /></label>
            <div className="row wrap">
              <label className="grow">Environment<select className="btn" value={draft.setting ?? 'sunset'}
                onChange={e => update({ setting: e.target.value as CampaignDraft['setting'] })}>
                <option value="sunset">Sunset</option><option value="midnight">Midnight</option><option value="lagoon">Lagoon</option>
              </select></label>
              <label className="grow">Rival difficulty<select className="btn" value={draft.difficulty ?? 'standard'}
                onChange={e => update({ difficulty: e.target.value as CampaignDraft['difficulty'] })}>
                <option value="relaxed">Relaxed</option><option value="standard">Standard</option><option value="expert">Expert</option>
              </select></label>
            </div>
          </>}
          <div className="row between wrap">
            <h2>Make it yours</h2>
            <button type="button" className="btn btn-sm" onClick={() => update(copy)}>Use suggested copy</button>
          </div>
          <label>In-game message<textarea rows={2} required maxLength={90} value={draft.message} onChange={e => update({ message: e.target.value })} /></label>
          <label>Callout<input required maxLength={70} value={draft.callout} onChange={e => update({ callout: e.target.value })} />
            <small>Focus on your brand. Ketchup confirms earned points separately after the round.</small>
          </label>
          <label>Tagline<input maxLength={32} placeholder={`${draft.brand.toUpperCase() || 'BRAND'} IT!`} value={draft.tagline ?? ''} onChange={e => update({ tagline: e.target.value })} />
            <small>Pops up in the game at big moments. Leave empty to use the callout.</small>
          </label>
          <label>Brand lines<textarea rows={4} placeholder={'Earn points on rent\nNo annual fee'}
            value={(draft.brand_lines ?? []).join('\n')}
            onChange={e => update({ brand_lines: e.target.value.split('\n').slice(0, 12).map(line => line.slice(0, 80)) })} />
            <small>One line per row, up to 12, about what you do. They rotate as comments inside the game.</small>
          </label>
          <label>Call to action<input required maxLength={28} value={draft.cta} onChange={e => update({ cta: e.target.value })} /></label>
        </> : <>
          <div><h2>Set the schedule</h2><p>Campaign dates and daily limits use UTC.</p></div>
          <div className="grid dates">
            <label>Start date<input type="date" required value={draft.start}
              onChange={e => update({ start: e.target.value, end: e.target.value > draft.end ? e.target.value : draft.end })} /></label>
            <label>End date<input type="date" required min={draft.start} value={draft.end} onChange={e => update({ end: e.target.value })} /></label>
          </div>
          <h2>Reward completed rounds</h2>
          {reward('points', 'Points per completed round', 10)}
          {reward('dailyCap', 'Daily cap per player', 100)}
          {reward('budget', 'Total points budget', 100000)}
          <p>{demo ? 'Demo mode · No money will be charged.' : 'Payment takes place at hosted checkout.'} You’ll review the campaign before payment.</p>
        </>}
        {problem && <p role="alert">{problem}</p>}
        <div className="row wrap controls">
          {step > 0 && <button className="btn" type="button" disabled={locked} onClick={() => go(step - 1)}>Back</button>}
          <div className="grow" />
          {step === 2 && <button className="btn" value="save" disabled={locked}>Save draft</button>}
          <button className="btn btn-primary" disabled={locked} value={step === 2 ? 'checkout' : 'next'}>
            {step === 2 ? 'Review checkout →' : 'Continue →'}
          </button>
        </div>
      </section>
      <aside className="stack">
        <div className="row between"><span className="eyebrow">Live preview</span><b>{draft.gameTitle || game.title}</b></div>
        <div className="mock" style={{ '--brand': draft.color } as CSSProperties}>
          <div className="scene">
            <img src={gameCover(draft.game)} alt="" />
            <span className="chip">Up to {draft.points} pts / round</span>
            <strong>{step === 0 ? copy.callout : draft.callout}</strong>
          </div>
          <div className="stack">
            <div className="row">
              {draft.logo ? <img src={draft.logo} className="logo" alt="" /> : <span className="logo">{draft.brand[0]?.toUpperCase() || 'K'}</span>}
              <div><small>Sponsored by</small><div><b>{draft.brand || 'Your brand'}</b></div></div>
            </div>
            <p>{step === 0 ? copy.message : draft.message}</p>
            <small>{draft.dailyCap} pts per player daily</small>
            <b className="mock-link">{step === 0 ? copy.cta : draft.cta} ↗</b>
          </div>
        </div>
        {step > 0 && <button className="btn btn-lg" value="preview" disabled={locked}>Play preview ↗</button>}
        <p>Illustrative placement. {step === 0 ? 'Play a preview after choosing your game.' : 'Open the game in a new tab to try it.'}</p>
      </aside>
    </form>
  </main>;
}
