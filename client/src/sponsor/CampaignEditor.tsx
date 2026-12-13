import { useState, type CSSProperties } from 'react';
import { LINK_GAME, type Campaign, type CampaignDraft } from '../account/campaigns';
import { GAMES, gameCover } from '../lobby/catalog';

const steps = ['Brand brief', 'Your ad', 'Dates & rewards'];
const day = (offset = 0) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function startDraft(company: string, initial?: Campaign): CampaignDraft {
  if (initial) {
    const { slug, status, plays, rounds, issued, clicks, sources, ...draft } = initial;
    return { ...draft, game: 'all' };
  }
  return {
    brand: company.slice(0, 40), description: '', audience: '', url: '', logo: '', banner: '',
    color: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
    game: 'all', message: '', callout: '', cta: '',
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
    callout: shorten(`Play on with ${brand} • ${benefit.trim() || `For ${audience}`}`, 70),
    cta: brand.length <= 19 ? `Discover ${brand}` : 'Explore the brand',
  };
}

/** Shrink an image in the browser until it fits. The server checks the type, size and pixels again. */
async function encodeImage(file: File, edges: number[], limit: number, type: 'image/png' | 'image/webp') {
  if (!IMAGE_TYPES.includes(file.type)) throw new Error('Choose a PNG, JPEG or WebP file.');
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    for (const edge of edges) {
      const scale = Math.min(1, edge / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const kind of type === 'image/png' ? ['image/png'] : ['image/webp', 'image/jpeg']) {
        const data = canvas.toDataURL(kind, .84);
        // 4/3 for base64, plus the prefix.
        if (data.startsWith(`data:${kind};base64,`) && data.length <= limit * 4 / 3 + 30) return data;
      }
    }
    throw new Error('Try a smaller image.');
  } finally { image.close(); }
}
const encodeLogo = (file: File) => encodeImage(file, [512, 320, 192, 128], 200 * 1024, 'image/png');
const encodeBanner = (file: File) => encodeImage(file, [1200, 960, 720, 480], 600 * 1024, 'image/webp');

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
  const locked = busy || encoding;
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
  async function upload(file: File, field: 'logo' | 'banner') {
    setEncoding(true);
    try { update({ [field]: await (field === 'logo' ? encodeLogo : encodeBanner)(file) }); }
    catch (error) { setProblem(`Could not use that ${field}. ${error instanceof Error ? error.message : ''}`.trim()); }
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
  const picker = (field: 'logo' | 'banner', label: string, hint: string) => <label className="grow">{label}
    <input type="file" accept={IMAGE_TYPES.join(',')} disabled={locked} aria-label={`Upload ${field}`} onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) void upload(file, field);
    }} />
    <small>{encoding ? 'Optimizing…' : hint}</small>
  </label>;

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
          <div><h2>Introduce your brand</h2><p>Your ad runs in every game on Ketchup, including games players make. Each game visit picks one live ad at random.</p></div>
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
            {picker('logo', 'Logo · optional', 'PNG, JPEG or WebP · saved as PNG under 200 KB')}
            <label>Accent<input type="color" value={draft.color} onChange={e => update({ color: e.target.value })} /><small>{draft.color}</small></label>
          </div>
          {draft.logo && <button type="button" className="btn" disabled={locked} onClick={() => update({ logo: '' })}>Remove logo</button>}
          <div className="row wrap">{picker('banner', 'Banner image · optional', 'A wide picture, PNG, JPEG or WebP · saved under 600 KB · shown between rounds')}</div>
          {draft.banner && <button type="button" className="btn" disabled={locked} onClick={() => update({ banner: '' })}>Remove banner</button>}
        </> : step === 1 ? <>
          <div className="row between wrap">
            <h2>Write your ad</h2>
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
            <small>One line per row, up to 12, about what you do. They rotate as comments inside every game.</small>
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
          <p>A bigger budget left means your ad comes up more often. {demo ? 'Demo mode · No money will be charged.' : 'Payment takes place at hosted checkout.'} You’ll review the campaign before payment.</p>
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
        <div className="row between"><span className="eyebrow">Live preview</span><b>Every game · {GAMES.length}+ games</b></div>
        <div className="mock" style={{ '--brand': draft.color } as CSSProperties}>
          <div className="scene">
            <img src={draft.banner || gameCover(LINK_GAME)} alt="" />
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
        <p>Illustrative placement. The preview opens one game; the live ad runs in all of them.</p>
      </aside>
    </form>
  </main>;
}
