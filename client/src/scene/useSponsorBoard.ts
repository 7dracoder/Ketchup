import { useFrame } from '@react-three/fiber';
import { CanvasTexture, Color, RepeatWrapping, SRGBColorSpace } from 'three';
import { useCampaign, type Placement } from '../account/campaigns';
import { brandArt } from '../account/sponsorLogos';

const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

type Brand = Pick<Placement, 'brand' | 'color' | 'logo'>;

/** Black or white, whichever reads on the brand colour. */
export function inkOn(color: string) {
  const { r, g, b } = new Color(color);
  return .2126 * r + .7152 * g + .0722 * b > .18 ? '#000000' : '#ffffff';
}

/** The brand's initials, for a logo mark made from its name. */
export const initials = (brand: string) =>
  (brand.match(/\b[\p{L}\p{N}]/gu) ?? [brand[0] ?? '?']).slice(0, 2).join('').toUpperCase();

/** A simple logo mark: a rounded square in the brand colour with its initials. Used when no logo was uploaded. */
function drawMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, { brand, color }: Brand) {
  const r = size * .22;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, r);
  ctx.fill();
  ctx.lineWidth = size * .05;
  ctx.strokeStyle = inkOn(color);
  ctx.globalAlpha = .35;
  ctx.beginPath();
  ctx.roundRect(x + size * .1, y + size * .1, size * .8, size * .8, r * .7);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = inkOn(color);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const text = initials(brand);
  ctx.font = `900 ${size * (text.length > 1 ? .42 : .58)}px Inter, Arial, sans-serif`;
  ctx.fillText(text, x + size / 2, y + size * .53, size * .8);
}

function texture(canvas: HTMLCanvasElement, repeat = false) {
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  if (repeat) map.wrapS = RepeatWrapping;
  return map;
}

/** Loads a logo and draws it once ready. Never delays the game. */
function whenLoaded(src: string, map: CanvasTexture, draw: (ctx: CanvasRenderingContext2D, image: HTMLImageElement) => void) {
  const image = new Image();
  image.onload = () => {
    draw((map.image as HTMLCanvasElement).getContext('2d')!, image);
    map.needsUpdate = true;
    if (cached?.board === map) cached.sign.needsUpdate = true;
  };
  image.src = src;
}

function contain(ctx: CanvasRenderingContext2D, image: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const scale = Math.min(w / (image.naturalWidth || w), h / (image.naturalHeight || h));
  const iw = (image.naturalWidth || w) * scale, ih = (image.naturalHeight || h) * scale;
  ctx.drawImage(image, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
}

function makeBoard(brand: Brand) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = brand.color;
  ctx.fillRect(0, 0, 1024, 256);
  ctx.fillStyle = 'rgba(255,255,255,.9)';
  ctx.beginPath();
  ctx.roundRect(30, 30, 196, 196, 44);
  ctx.fill();
  drawMark(ctx, 40, 40, 176, brand);
  ctx.fillStyle = inkOn(brand.color);
  ctx.font = '900 148px Inter, Arial, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(brand.brand, 625, 134, 740);
  const map = texture(canvas, true);
  const art = brandArt(brand.brand, brand.logo);
  if (art) whenLoaded(art.wide ?? art.mark, map, (c, image) => {
    // The official artwork on its own plate, with a brand-colour rule top and bottom.
    c.fillStyle = art.plate;
    c.fillRect(0, 0, 1024, 256);
    c.fillStyle = brand.color;
    c.fillRect(0, 0, 1024, 12);
    c.fillRect(0, 244, 1024, 12);
    if (art.wide) contain(c, image, 90, 46, 844, 164);
    else {
      contain(c, image, 60, 38, 180, 180);
      c.fillStyle = '#ffffff';
      c.font = '900 140px Inter, Arial, sans-serif';
      c.textBaseline = 'middle';
      c.textAlign = 'center';
      c.fillText(brand.brand, 630, 134, 700);
    }
  });
  return map;
}

function makeMark(brand: Brand) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  drawMark(canvas.getContext('2d')!, 8, 8, 240, brand);
  const map = texture(canvas);
  const art = brandArt(brand.brand, brand.logo);
  if (art) whenLoaded(art.mark, map, (c, image) => {
    c.clearRect(0, 0, 256, 256);
    c.fillStyle = art.plate;
    c.beginPath();
    c.roundRect(8, 8, 240, 240, 52);
    c.fill();
    c.lineWidth = 10;
    c.strokeStyle = brand.color;
    c.stroke();
    contain(c, image, 42, 42, 172, 172);
  });
  return map;
}

// One board and one mark per campaign, shared by every surface in every scene, so adding signs adds no textures.
let cached: { campaign: Placement; board: CanvasTexture; sign: CanvasTexture; mark: CanvasTexture } | null = null;
function textures(campaign: Placement) {
  if (cached?.campaign !== campaign) {
    cached?.board.dispose();
    cached?.mark.dispose();
    cached?.sign.dispose();
    const board = makeBoard(campaign);
    // Same picture, its own offset: small decals read better standing still. Shares the canvas.
    const sign = board.clone();
    cached = { campaign, board, sign, mark: makeMark(campaign) };
  }
  return cached;
}

/** One 4:1 sign shared by all boards in a venue. Scrolls slowly unless the player prefers less motion. */
export function useSponsorBoard() {
  const campaign = useCampaign();
  const board = campaign ? textures(campaign).board : null;
  // Only the texture offset moves, so nothing is redrawn. Set from the clock, so many users agree.
  useFrame(({ clock }) => {
    if (board && !still) board.offset.x = (clock.elapsedTime * .08) % 1;
  });
  return board;
}

/** The square logo mark for decals: floors, liveries, tiles, orbs. Static. */
export function useSponsorMark() {
  const campaign = useCampaign();
  return campaign ? textures(campaign).mark : null;
}

/** The board picture, standing still: liveries, hurdles, floor paint, tower floors. */
export function useSponsorSign() {
  const campaign = useCampaign();
  return campaign ? textures(campaign).sign : null;
}
