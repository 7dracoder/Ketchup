import { useEffect, useState, type CSSProperties } from 'react';
import { isPreview, trackClick, useCampaign, type Placement } from '../account/campaigns';
import { initials, inkOn } from '../scene/useSponsorBoard';
import { brandArt } from '../account/sponsorLogos';
import './Sponsor.css';

export function confirmBonus(points: number) {
  window.dispatchEvent(new CustomEvent('campaign-reward', { detail: points }));
  sponsorMoment(`+${points}`, true);
}

/** A big game moment (a won point, a lap, a combo). The sponsor's burst may pop for it. */
export function sponsorMoment(label: string, force = false) {
  window.dispatchEvent(new CustomEvent('sponsor-moment', { detail: { label, force } }));
}

const BURST_GAP_MS = 7000;
let lastBurst = -BURST_GAP_MS;

/** A comic-style callout with the sponsor's tagline, popped over the edge of the play area for ~1.6s. */
export function SponsorBurst() {
  const campaign = useCampaign();
  const [burst, setBurst] = useState<{ id: number; label: string } | null>(null);
  useEffect(() => {
    if (!campaign) return;
    let timer = 0;
    const onMoment = (event: Event) => {
      const { label, force } = (event as CustomEvent<{ label: string; force: boolean }>).detail;
      const now = performance.now();
      if (!force && now - lastBurst < BURST_GAP_MS) return; // not every event
      lastBurst = now;
      setBurst({ id: now, label });
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setBurst(null), 1700);
    };
    window.addEventListener('sponsor-moment', onMoment);
    return () => { window.clearTimeout(timer); window.removeEventListener('sponsor-moment', onMoment); };
  }, [campaign]);
  if (!campaign || !burst) return null;
  const tagline = campaign.tagline || `${campaign.brand} it!`;
  return <div key={burst.id} className="sponsor-burst" role="status" style={{ '--sponsor': campaign.color } as CSSProperties}>
    <strong>{tagline}</strong>
    <span><b>{burst.label}</b> {campaign.brand}</span>
  </div>;
}

export function SponsorLink() {
  const campaign = useCampaign();
  if (!campaign) return null;
  const click = () => { if (!isPreview() && campaign.status === 'live') trackClick(campaign.slug); };
  const link = <a className="btn sponsor-link" href={campaign.url} target="_blank" rel="noopener noreferrer sponsored"
    style={{ '--sponsor': campaign.color } as CSSProperties} onClick={click}>
    {campaign.cta} <span aria-hidden="true">↗</span>
  </a>;
  if (!campaign.banner) return link;
  // The sponsor's uploaded banner, between rounds, above its link.
  return <span className="sponsor-banner-wrap">
    <a className="sponsor-banner" href={campaign.url} target="_blank" rel="noopener noreferrer sponsored" tabIndex={-1}
      aria-hidden="true" onClick={click} style={{ '--sponsor': campaign.color } as CSSProperties}>
      <img src={campaign.banner} alt="" />
    </a>
    {link}
  </span>;
}

/** An animated ad band inside a 2D game board. Decorative: it never takes focus or clicks. */
export function SponsorMarquee({ lines = false }: { lines?: boolean }) {
  const campaign = useCampaign();
  if (!campaign) return null;
  const { brand, color, callout, message } = campaign;
  const copy = lines ? brandLines(campaign) : [callout || message];
  const item = (text: string, key: number) => <span key={key}><SponsorMark campaign={campaign} /><b>{brand}</b>{text}</span>;
  const track = Array.from({ length: Math.max(4, copy.length) }, (_, i) => item(copy[i % copy.length], i));
  return <div className="ad-marquee" aria-hidden="true" style={{ '--sponsor': color } as CSSProperties}>
    <div>{track}</div><div>{track}</div>
  </div>;
}

/** What the brand does, one short line at a time. Falls back to the campaign copy. */
export function brandLines(campaign: Placement) {
  const lines = campaign.brand_lines?.length ? campaign.brand_lines
    : [campaign.tagline, campaign.callout, campaign.message];
  return [...new Set(lines.map(line => line?.trim()).filter(Boolean) as string[])];
}

const FIRST_MS = 2500, SHOW_MS = 5200, EVERY_MS = 11000;

/** In-game comment bubbles from the sponsor, rotating through its brand lines. Never the same line twice in a row. */
export function SponsorComments() {
  const campaign = useCampaign();
  const [comment, setComment] = useState<{ id: number; text: string; reward?: boolean } | null>(null);
  useEffect(() => {
    if (!campaign) return;
    const lines = brandLines(campaign);
    let index = Math.floor(Math.random() * lines.length);
    let hide = 0;
    const say = (text: string, reward = false) => {
      setComment({ id: performance.now(), text, reward });
      window.clearTimeout(hide);
      hide = window.setTimeout(() => setComment(null), SHOW_MS);
    };
    // Distinct lines shown in order: the same line never shows back to back.
    const next = () => { if (lines.length && !document.hidden) say(lines[index++ % lines.length]); };
    const first = window.setTimeout(next, FIRST_MS);
    const timer = window.setInterval(next, EVERY_MS);
    const onReward = (event: Event) => {
      if (isPreview()) return;
      const points = (event as CustomEvent<number>).detail;
      say(`+${points} ${campaign.brand.toUpperCase()} · Ketchup ${points === 1 ? 'point' : 'points'} earned`, true);
    };
    window.addEventListener('campaign-reward', onReward);
    return () => {
      window.clearTimeout(first); window.clearTimeout(hide); window.clearInterval(timer);
      window.removeEventListener('campaign-reward', onReward);
      setComment(null);
    };
  }, [campaign]);
  if (!campaign || !comment) return null;
  return <div key={comment.id} className={`sponsor-comment${comment.reward ? ' is-reward' : ''}`} role="status"
    style={{ '--sponsor': campaign.color } as CSSProperties}>
    <SponsorMark campaign={campaign} />
    <p><b>{campaign.brand} <small>{isPreview() ? 'Preview' : 'Sponsor'}</small></b>{comment.text}</p>
  </div>;
}

/** The brand's logo, or a mark drawn from its name and colour when none was uploaded. */
export function SponsorMark({ campaign }: { campaign: Placement }) {
  const art = brandArt(campaign.brand, campaign.logo);
  if (art) return <span className="sponsor-mark is-art" style={{ background: art.plate, borderColor: campaign.color }}>
    <img src={art.mark} alt="" />
  </span>;
  const text = initials(campaign.brand);
  const ink = inkOn(campaign.color);
  return <svg className="sponsor-mark" viewBox="0 0 48 48" aria-hidden="true">
    <rect width="48" height="48" rx="11" fill={campaign.color} />
    <rect x="5" y="5" width="38" height="38" rx="8" fill="none" stroke={ink} strokeOpacity=".35" strokeWidth="2.4" />
    <text x="24" y="25.5" textAnchor="middle" dominantBaseline="middle" fill={ink}
      fontFamily="Inter, Arial, sans-serif" fontWeight="900" fontSize={text.length > 1 ? 20 : 28}>{text}</text>
  </svg>;
}

/** A small logo in the corner of the play area. Tap it to visit the sponsor; it takes no game input. */
export function SponsorBadge() {
  const campaign = useCampaign();
  if (!campaign) return null;
  const art = brandArt(campaign.brand, campaign.logo);
  return <a className="sponsor-badge" href={campaign.url} target="_blank" rel="noopener noreferrer sponsored"
    aria-label={`Visit ${campaign.brand} (opens a new tab)`} style={{ '--sponsor': campaign.color } as CSSProperties}
    onPointerDown={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}
    onClick={event => { event.stopPropagation(); if (!isPreview() && campaign.status === 'live') trackClick(campaign.slug); }}>
    {art?.wide && !campaign.logo
      ? <span className="sponsor-wordmark" style={{ background: art.plate }}><img src={art.wide} alt="" /></span>
      : <><SponsorMark campaign={campaign} /><span>{campaign.brand}</span></>}
    <span aria-hidden="true">↗</span>
  </a>;
}

/** Everything the sponsor shows inside a game: callouts, comments and the corner logo. */
export function SponsorLayer() {
  return <><SponsorBurst /><SponsorComments /><SponsorBadge /></>;
}
