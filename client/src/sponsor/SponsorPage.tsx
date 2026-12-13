import { useEffect, useRef, useState } from 'react';
import {
  authenticate, campaignAction, unlockCampaign, campaignUrl, dashboard, embedUrl, LINK_GAME, logoutSponsor, previewCampaign,
  publishOptions, saveCampaign, sponsorSession, type Campaign, type CampaignDraft, type Publishing,
} from '../account/campaigns';
import { portalBuild } from './portalZip';
import { GAMES, gameCover } from '../lobby/catalog';
import { BrandMark } from '../ui/TopBar';
import { CampaignEditor } from './CampaignEditor';

type Desk = Awaited<ReturnType<typeof dashboard>>;
const metrics = { plays: 'Plays', rounds: 'Rounds', issued: 'Points issued', clicks: 'Link clicks' };
const metricKeys = Object.keys(metrics) as (keyof typeof metrics)[];
const singular = { plays: 'play', rounds: 'round', issued: 'point issued', clicks: 'link click' };

function ShareCampaign({ campaign }: { campaign: Campaign }) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const url = campaignUrl(campaign);
  return <>
    <a className="btn" href={url} target="_blank" rel="noreferrer">Campaign link ↗</a>
    <button className="btn" onClick={async () => {
      try {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } catch { setManual(true); }
    }}>{copied ? 'Copied!' : 'Copy link'}</button>
    {manual && <input aria-label="Campaign URL" readOnly value={url} onFocus={event => event.target.select()} />}
  </>;
}

const shareNames: Record<string, string> = {
  x: 'X', facebook: 'Facebook', reddit: 'Reddit', linkedin: 'LinkedIn', whatsapp: 'WhatsApp', telegram: 'Telegram', discord: 'Discord',
};
function shareIntent(network: string, url: string, text: string) {
  const u = encodeURIComponent(url), t = encodeURIComponent(text);
  return {
    x: `https://twitter.com/intent/tweet?url=${u}&text=${t}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${u}`,
    reddit: `https://www.reddit.com/submit?url=${u}&title=${t}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${u}`,
    whatsapp: `https://wa.me/?text=${t}%20${u}`,
    telegram: `https://t.me/share/url?url=${u}&text=${t}`,
  }[network];
}

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return <label className="creator-field">{label}
    <span className="row">
      <input readOnly value={value} onFocus={event => event.target.select()} />
      <button type="button" className="btn" onClick={async () => {
        try { await navigator.clipboard.writeText(value); setCopied(true); window.setTimeout(() => setCopied(false), 2000); }
        catch { /* the field is selectable */ }
      }}>{copied ? 'Copied!' : 'Copy'}</button>
    </span>
  </label>;
}

/** Take a live campaign off Ketchup: embed it, share it, or send it to a web game portal. */
function Publish({ campaign, close }: { campaign: Campaign; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [options, setOptions] = useState<Publishing>();
  const [problem, setProblem] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => { publishOptions().then(setOptions, (error: Error) => setProblem(error.message)); }, []);
  const title = GAMES.find(g => g.id === LINK_GAME)?.title ?? 'Ketchup';
  const text = `Play ${title} on Ketchup, sponsored by ${campaign.brand}`;
  const embed = embedUrl(campaign);
  const sources = Object.entries(campaign.sources ?? {}).sort((a, b) => b[1] - a[1]);
  return <dialog className="card publish" ref={dialog} aria-labelledby="publish-title" onCancel={event => { event.preventDefault(); close(); }}>
    <div className="stack">
      <div className="row between"><h2 id="publish-title">Publish {campaign.brand} · {title}</h2>
        <button className="btn btn-sm" onClick={close}>Close</button></div>
      <h3>Embed on a site</h3>
      <CopyField label="Iframe" value={`<iframe src="${embed}" width="960" height="600" style="border:0" allow="autoplay; fullscreen; gamepad" allowfullscreen title="${title}"></iframe>`} />
      <CopyField label="Direct link" value={campaignUrl(campaign, 'direct')} />
      <h3>Share</h3>
      <div className="row wrap">
        {(options?.shares ?? Object.keys(shareNames)).map(network => {
          const url = campaignUrl(campaign, network);
          const intent = shareIntent(network, url, text);
          return intent
            ? <a key={network} className="btn" href={intent} target="_blank" rel="noopener noreferrer">{shareNames[network]} ↗</a>
            : <button key={network} type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(url)}>{shareNames[network]}: copy link</button>;
        })}
      </div>
      <h3>Web game portals</h3>
      {problem && <p role="alert">{problem}</p>}
      {options?.portals.map(portal => <details key={portal.id}>
        <summary>{portal.name}{portal.id === 'itch' ? (options.itch.connected ? ` · connected as ${options.itch.user}` : ' · connect itch.io') : ''}</summary>
        <ol>{portal.steps.map(step => <li key={step}>{step}</li>)}</ol>
        {portal.id === 'itch' && !options.itch.connected && <p className="muted">Add an itch.io API key as ITCHIO_API_KEY on the server to connect.</p>}
        {portal.id === 'itch' && options.itch.connected && <p className="muted">Upload with <code>butler push ketchup-{campaign.slug}-itch.zip {options.itch.user}/&lt;game&gt;:html5</code></p>}
        <div className="row wrap">
          <button type="button" className="btn btn-primary" onClick={async () => {
            const blob = await portalBuild({ title, brand: campaign.brand, src: embedUrl(campaign, portal.id), cover: new URL(gameCover(LINK_GAME), location.origin).href, steps: portal.steps, portal: portal.name });
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = `ketchup-${campaign.slug}-${portal.id}.zip`;
            link.click();
            window.setTimeout(() => URL.revokeObjectURL(link.href), 4000);
          }}>Download portal build</button>
          <a className="btn" href={portal.submit} target="_blank" rel="noopener noreferrer">Submit on {portal.name} ↗</a>
        </div>
      </details>)}
      <h3>Plays by platform</h3>
      {sources.length ? <div className="row wrap numbers">{sources.map(([source, plays]) =>
        <span key={source}><b>{plays.toLocaleString()}</b> {shareNames[source] ?? options?.portals.find(p => p.id === source)?.name ?? source}</span>)}</div>
        : <p className="muted">No plays yet. Each link above is tagged, so plays show up here by platform.</p>}
    </div>
  </dialog>;
}

function ArcadeFan() {
  return <div className="fan" aria-hidden>
    {[GAMES[1], GAMES[0], GAMES[2]].map(game => (
      <div key={game.id}>
        <img src={gameCover(game.id)} alt="" />
        <b>{game.title}</b>
      </div>
    ))}
  </div>;
}

function Access({ busy, login }: {
  busy: boolean;
  login: (mode: 'register' | 'login', email: string, password: string, company: string) => void;
}) {
  const [register, setRegister] = useState(true);
  return <main className="access">
    <section>
      <span className="eyebrow">Ketchup for brands</span>
      <h1>Put your brand<br /><em>in play.</em></h1>
      <p>Sponsor a game, reward players for finishing rounds and see how many visit your site.</p>
      <ArcadeFan />
    </section>
    <form className="card stack" onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      login(register ? 'register' : 'login', String(data.get('email')).trim(),
        String(data.get('password')), String(data.get('company') ?? '').trim());
    }}>
      <div className="switch row">
        <button type="button" disabled={busy} aria-pressed={register} onClick={() => setRegister(true)}>Sign up</button>
        <button type="button" disabled={busy} aria-pressed={!register} onClick={() => setRegister(false)}>Log in</button>
      </div>
      <div>
        <h2>{register ? 'Create a sponsor account' : 'Welcome back'}</h2>
        <p>Sponsor accounts are separate from player accounts.</p>
      </div>
      {register && <label>Company<input name="company" autoComplete="organization" required maxLength={100} pattern=".*\S.*" /></label>}
      <label>Work email<input name="email" type="email" autoComplete="username" required maxLength={254} /></label>
      <label>Password<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'}
        minLength={8} maxLength={256} required />{register && <small>At least 8 characters</small>}</label>
      <button className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create account →' : 'Log in →'}</button>
    </form>
  </main>;
}

function Checkout({ campaign, desk, busy, cancel, confirm, redeem }: {
  campaign: Campaign; desk: Desk; busy: boolean; cancel: () => void; confirm: () => void; redeem: (code: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [code, setCode] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog className="card" ref={dialog} aria-labelledby="payment-title"
    onCancel={event => { event.preventDefault(); if (!busy) cancel(); }}>
    <div className="stack">
      <span className="eyebrow">{desk.demo ? 'Demo checkout' : 'Hosted checkout'}</span>
      <h2 id="payment-title">{campaign.brand} · every game</h2>
      <p>{campaign.start} — {campaign.end} UTC<br />{campaign.budget.toLocaleString()} points · up to {campaign.points} per round · {campaign.dailyCap} per player daily</p>
      <strong>One-time price · {desk.price.toLocaleString('en-US', { style: 'currency', currency: 'USD' })} USD</strong>
      <p>{desk.demo ? 'Confirm a simulated payment to activate this campaign on its start date. No money will be charged.'
        : 'Approved campaigns can proceed to hosted checkout. Your campaign can start once payment is confirmed.'}</p>
      <div className="row wrap">
        <button className="btn" disabled={busy} onClick={cancel}>Cancel</button>
        <button className="btn btn-primary" disabled={busy} onClick={confirm}>
          {busy ? 'Processing…' : desk.demo ? 'Confirm demo payment' : 'Continue to checkout ↗'}
        </button>
      </div>
      {!desk.demo && <form className="stack" onSubmit={event => { event.preventDefault(); redeem(code.trim()); }}>
        <label className="creator-field">Have a code?
          <span className="row">
            <input value={code} onChange={event => setCode(event.target.value)} autoComplete="off" spellCheck={false} maxLength={200} />
            <button type="submit" className="btn" disabled={busy || !code.trim()}>Apply</button>
          </span>
        </label>
      </form>}
    </div>
  </dialog>;
}

export function SponsorPage() {
  const [session, setSession] = useState(sponsorSession);
  const [desk, setDesk] = useState<Desk>();
  const [editor, setEditor] = useState<Campaign | 'new'>();
  const [checkout, setCheckout] = useState<Campaign>();
  const [publishing, setPublishing] = useState<Campaign>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await task(); }
    catch (err) {
      setCheckout(undefined);
      setError(err instanceof Error ? err.message : 'Could not reach Ketchup. Please try again.');
      if (!sponsorSession()) { setSession(null); setDesk(undefined); setEditor(undefined); }
    } finally { setBusy(false); }
  }
  async function refresh() { setDesk(await dashboard()); }
  useEffect(() => { if (session) void run(refresh); }, [session]);

  function edit(next?: Campaign | 'new') {
    setEditor(next);
    setError('');
    window.scrollTo(0, 0);
  }
  function save(draft: CampaignDraft, launch: boolean) {
    void run(async () => {
      const saved = await saveCampaign(draft, editor && editor !== 'new' ? editor.slug : undefined);
      setDesk(current => current && ({ ...current, campaigns: [saved, ...current.campaigns.filter(c => c.slug !== saved.slug)] }));
      edit();
      if (launch) setCheckout(saved);
    });
  }
  function action(campaign: Campaign, kind: 'checkout' | 'pause' | 'resume') {
    void run(async () => {
      const result = await campaignAction(campaign.slug, kind);
      setCheckout(undefined);
      if (result.purchase_url) { window.location.assign(result.purchase_url); return; }
      if (kind === 'checkout' && !result.demo) throw new Error('Checkout link unavailable. Refresh to check campaign status.');
      await refresh();
    });
  }

  return <div className="sponsor page">
    <header className="row between">
      <a className="brand" href="/"><BrandMark size={30} />Ketchup</a>
      <span className="desk-name">Sponsor desk</span>
      <div className="grow" />
      {session ? <>
        {desk?.demo && <span className="chip">Demo</span>}
        <span className="company">{session.company}</span>
        <button className="btn" disabled={busy} onClick={() => run(async () => {
          await logoutSponsor(); setSession(null); setDesk(undefined); setEditor(undefined);
        })}>Log out</button>
      </> : <a className="btn" href="/">Arcade ↗</a>}
    </header>
    {error && <div role="alert" className="card row between">{error}<button className="btn" onClick={() => setError('')}>Dismiss</button></div>}
    {!session ? <Access busy={busy} login={(...args) => run(async () => {
      await authenticate(...args); setSession(sponsorSession());
    })} /> : !desk ? <main>{busy ? <p role="status">Loading campaigns…</p>
      : <button className="btn" onClick={() => run(refresh)}>Retry dashboard</button>}</main>
      : editor ? <CampaignEditor initial={editor === 'new' ? undefined : editor} company={session.company}
        busy={busy} demo={desk.demo} save={save} close={() => edit()} preview={draft => run(async () => previewCampaign(draft))} />
      : <main className="stack dashboard">
        <div className="row between wrap">
          <div><span className="eyebrow">{session.company}</span><h1>Campaigns</h1></div>
          <div className="row">
            <button className="btn" disabled={busy} onClick={() => run(refresh)}>{busy ? 'Updating…' : 'Refresh'}</button>
            <button className="btn btn-primary" disabled={busy} onClick={() => edit('new')}>+ New campaign</button>
          </div>
        </div>
        {desk.campaigns.length === 0 ? <section className="card welcome">
          <div className="stack"><h2>Sponsor your first game</h2>
            <p>Choose a game, try your message in a playable preview and set a points budget. Save a draft before checkout.</p>
            <button className="btn btn-primary btn-lg" disabled={busy} onClick={() => edit('new')}>Build a campaign →</button>
          </div>
          <ArcadeFan />
        </section> : <>
          <div className="totals grid">
            {metricKeys.map(key => <div className="card stack" key={key}>
              <span className="stat-label">{metrics[key]}</span>
              <span className="stat-value">{desk.campaigns.reduce((sum, c) => sum + c[key], 0).toLocaleString()}</span>
            </div>)}
          </div>
          {desk.campaigns.map(c => <article key={c.slug} className="card stack">
            <div className="row wrap">
              {c.banner ? <img className="thumb" src={c.banner} alt="" /> : c.logo ? <img className="thumb" src={c.logo} alt="" /> : <img className="thumb" src={gameCover(LINK_GAME)} alt="" />}
              <div className="grow"><h2>{c.brand}</h2><p>Runs in every game · {c.start} — {c.end} UTC</p></div>
              <span className={`chip ${c.status}`}><i className="dot" />{c.status}</span>
            </div>
            <div className="row wrap numbers">
              {metricKeys.map(key => <span key={key}><b>{c[key].toLocaleString()}</b> {c[key] === 1 ? singular[key] : metrics[key].toLowerCase()}</span>)}
              <span>{c.budget.toLocaleString()} point budget</span>
            </div>
            <div className="bar"><span style={{ width: `${Math.min(100, c.issued * 100 / c.budget)}%`, background: c.color }} /></div>
            <div className="row wrap">
              <button className="btn" disabled={busy} onClick={() => run(async () => previewCampaign(c))}>Play preview ↗</button>
              {c.status === 'draft' ? <>
                <button className="btn" disabled={busy} onClick={() => edit(c)}>Edit draft</button>
                <button className="btn btn-primary" disabled={busy} onClick={() => setCheckout(c)}>{desk.demo ? 'Demo checkout' : 'Checkout'}</button>
              </> : <>
                {c.status === 'live' && <ShareCampaign campaign={c} />}
                {c.status === 'live' && <button className="btn btn-primary" disabled={busy} onClick={() => setPublishing(c)}>Publish</button>}
                {c.status !== 'ended' && <button className="btn" disabled={busy}
                  onClick={() => action(c, c.status === 'paused' ? 'resume' : 'pause')}>{c.status === 'paused' ? 'Resume' : 'Pause'}</button>}
              </>}
            </div>
          </article>)}
        </>}
        {publishing && <Publish campaign={publishing} close={() => setPublishing(undefined)} />}
        {checkout && <Checkout campaign={checkout} desk={desk} busy={busy} cancel={() => setCheckout(undefined)} confirm={() => action(checkout, 'checkout')}
          redeem={code => void run(async () => { await unlockCampaign(checkout.slug, code); setCheckout(undefined); await refresh(); })} />}
      </main>}
  </div>;
}
