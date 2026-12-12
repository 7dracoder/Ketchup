import { useEffect, useState, type CSSProperties } from 'react';
import { isPreview, trackClick, useCampaign } from '../account/campaigns';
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

function BonusReceipt() {
  const [earned, setEarned] = useState(0);
  useEffect(() => {
    let timer: number;
    const onReward = (event: Event) => {
      setEarned((event as CustomEvent<number>).detail);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setEarned(0), 4200);
    };
    window.addEventListener('campaign-reward', onReward);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('campaign-reward', onReward);
    };
  }, []);
  return earned ? <strong role="status" className="bonus-receipt">+{earned} Ketchup {earned === 1 ? 'point' : 'points'} earned</strong> : null;
}

export function SponsorLink() {
  const campaign = useCampaign();
  if (!campaign) return null;
  return <a className="btn sponsor-link" href={campaign.url} target="_blank" rel="noopener noreferrer sponsored"
    style={{ '--sponsor': campaign.color } as CSSProperties}
    onClick={() => { if (!isPreview() && campaign.status === 'live') trackClick(campaign.slug); }}>
    {campaign.cta} <span aria-hidden="true">↗</span>
  </a>;
}

/** The small line beside the game: who sponsors it and how points work. The ad itself lives in the game. */
export function SponsorStrip({ connected, showLink = false }: { connected: boolean; showLink?: boolean }) {
  const campaign = useCampaign();
  if (!campaign) return null;
  const { brand, color, points, dailyCap } = campaign;
  const preview = isPreview();
  const terms = preview || campaign.status !== 'live' ? 'No points available'
    : !connected ? 'Online play required for points'
    : `Up to ${points} ${points === 1 ? 'pt' : 'pts'} per round · ${dailyCap} pts/day max`;
  return <aside className="sponsor-strip" aria-label={`Sponsored by ${brand}`}
    style={{ '--sponsor': color } as CSSProperties}>
    <small>{preview ? 'Sponsor preview' : 'Sponsored by'}</small> <strong>{brand}</strong>
    <div className="sponsor-terms">{!preview && <BonusReceipt />}{terms}</div>
    {showLink && <SponsorLink />}
  </aside>;
}

/** An animated ad band inside a 2D game board. Decorative: it never takes focus or clicks. */
export function SponsorMarquee() {
  const campaign = useCampaign();
  if (!campaign) return null;
  const { brand, logo, color, callout, message } = campaign;
  const item = <span>{logo ? <img src={logo} alt="" /> : null}<b>{brand}</b>{callout || message}</span>;
  return <div className="ad-marquee" aria-hidden="true" style={{ '--sponsor': color } as CSSProperties}>
    <div>{item}{item}{item}{item}</div><div>{item}{item}{item}{item}</div>
  </div>;
}
