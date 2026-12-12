import { useEffect, useState, type CSSProperties } from 'react';
import { activeCampaign, isPreview, trackClick } from '../account/campaigns';
import './Sponsor.css';

export function confirmBonus(points: number) {
  window.dispatchEvent(new CustomEvent('campaign-reward', { detail: points }));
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
  const campaign = activeCampaign();
  if (!campaign) return null;
  return <a className="btn sponsor-link" href={campaign.url} target="_blank" rel="noopener noreferrer sponsored"
    style={{ '--sponsor': campaign.color } as CSSProperties}
    onClick={() => { if (!isPreview() && campaign.status === 'live') trackClick(campaign.slug); }}>
    {campaign.cta} <span aria-hidden="true">↗</span>
  </a>;
}

function Moment({ label, active }: { label: string; active: boolean }) {
  const [visible, setVisible] = useState(active);
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => setVisible(false), 2600);
    return () => window.clearTimeout(timer);
  }, [active]);
  return <b aria-hidden={!visible}>{label}</b>;
}

export function SponsorStrip({ count, moment, connected, showLink }: {
  count: number; moment: string; connected: boolean; showLink: boolean;
}) {
  const campaign = activeCampaign();
  if (!campaign) return null;
  const { brand, logo, color, message, callout, points, dailyCap } = campaign;
  const preview = isPreview();
  const terms = preview || campaign.status !== 'live' ? 'No points available'
    : !connected ? 'Online play required for points'
    : `Up to ${points} ${points === 1 ? 'pt' : 'pts'} per eligible completed round · ${dailyCap} pts/day max`;
  return <aside className="sponsor-strip" aria-label={`Sponsored by ${brand}`}
    style={{ '--sponsor': color } as CSSProperties}>
    <div className="sponsor-content">
      <div className="sponsor-mark">
        {logo ? <img src={logo} alt="" /> : brand.slice(0, 1).toUpperCase()}
      </div>
      <div className="sponsor-copy">
        <div className="sponsor-name"><small>{preview ? 'Sponsor preview' : 'Sponsored by'}</small> <strong>{brand}</strong></div>
        <div className="sponsor-message" aria-live="polite">
          <Moment key={count} active={count > 0} label={`${moment} · ${callout || message}`} />
          <span>{message}</span>
        </div>
        <div className="sponsor-terms">{!preview && <BonusReceipt />}{terms}</div>
      </div>
      {showLink && <SponsorLink />}
    </div>
  </aside>;
}
