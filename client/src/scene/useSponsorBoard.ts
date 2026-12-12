import { useFrame } from '@react-three/fiber';
import { CanvasTexture, Color, RepeatWrapping, SRGBColorSpace } from 'three';
import { useCampaign, type Placement } from '../account/campaigns';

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

/** Puts the uploaded logo over the drawn mark once it loads. Never delays the game. */
function overlayLogo(map: CanvasTexture, logo: string, x: number, y: number, size: number) {
  if (!logo) return;
  const image = new Image();
  image.onload = () => {
    const ctx = (map.image as HTMLCanvasElement).getContext('2d')!;
    const scale = size * .84 / Math.max(image.width, image.height);
    const w = image.width * scale, h = image.height * scale;
    ctx.fillStyle = 'white';
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, size * .22);
    ctx.fill();
    ctx.drawImage(image, x + (size - w) / 2, y + (size - h) / 2, w, h);
    map.needsUpdate = true;
    if (cached?.board === map) cached.sign.needsUpdate = true;
  };
  image.src = logo;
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
  overlayLogo(map, brand.logo, 40, 40, 176);
  return map;
}

function makeMark(brand: Brand) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  drawMark(canvas.getContext('2d')!, 8, 8, 240, brand);
  const map = texture(canvas);
  overlayLogo(map, brand.logo, 8, 8, 240);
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
