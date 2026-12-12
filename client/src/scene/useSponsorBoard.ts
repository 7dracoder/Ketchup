import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { CanvasTexture, Color, RepeatWrapping, SRGBColorSpace } from 'three';
import { useCampaign } from '../account/campaigns';

const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** One 4:1 sign shared by all boards in a venue. Never suspend play for the logo. */
export function useSponsorBoard() {
  const campaign = useCampaign();
  const texture = useMemo(() => {
    if (!campaign) return null;
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    const { color, brand, logo } = campaign;
    const { r, g, b } = new Color(color);
    const ink = .2126 * r + .7152 * g + .0722 * b > .18 ? 'black' : 'white';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1024, 256);
    ctx.fillStyle = ink;
    ctx.font = '900 148px Inter, Arial, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(brand, logo ? 620 : 512, 134, logo ? 750 : 940);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 8;
    map.wrapS = RepeatWrapping;
    return map;
  }, [campaign]);

  // A slow marquee: only the texture offset moves, so nothing is redrawn or re-uploaded.
  useFrame((_, dt) => {
    if (texture && !still) texture.offset.x = (texture.offset.x + Math.min(dt, .1) * .08) % 1;
  });

  useEffect(() => {
    if (!texture) return;
    const image = new Image();
    if (campaign?.logo) {
      image.onload = () => {
        const ctx = texture.image.getContext('2d')!;
        const scale = 162 / Math.max(image.width, image.height);
        const w = image.width * scale, h = image.height * scale;
        ctx.fillStyle = 'white';
        ctx.fillRect(32, 32, 192, 192);
        ctx.drawImage(image, 128 - w / 2, 128 - h / 2, w, h);
        texture.needsUpdate = true;
      };
      image.src = campaign.logo;
    }
    return () => {
      image.onload = null;
      texture.dispose();
    };
  }, [campaign, texture]);
  return texture;
}
