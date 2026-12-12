/**
 * Official sponsor logos shipped in /public/sponsors (sources in SOURCES.md).
 * `wide` is the wordmark for boards, `mark` the square symbol for small spots, `plate` the dark
 * or brand background the white artwork sits on. A campaign's own uploaded logo wins over these.
 */
export type BrandArt = { wide?: string; mark: string; plate: string };

const ART: Record<string, BrandArt> = {
  bilt: { wide: '/sponsors/bilt.png', mark: '/sponsors/bilt-mark.png', plate: '#0f0d1f' },
  whop: { wide: '/sponsors/whop.png', mark: '/sponsors/whop-mark.png', plate: '#e8572f' },
  netlify: { wide: '/sponsors/netlify.svg', mark: '/sponsors/netlify-mark.svg', plate: '#0e1e25' },
  vercel: { wide: '/sponsors/vercel.svg', mark: '/sponsors/vercel-mark.svg', plate: '#000000' },
  string: { mark: '/sponsors/string-mark.svg', plate: '#0b1433' },
  massive: { wide: '/sponsors/massive.svg', mark: '/sponsors/massive-mark.svg', plate: '#1b222d' },
};

export function brandArt(brand: string, logo?: string): BrandArt | null {
  if (logo) return { wide: logo, mark: logo, plate: '#ffffff' };
  return ART[brand.trim().toLowerCase()] ?? null;
}
