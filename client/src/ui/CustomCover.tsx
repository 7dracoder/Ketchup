import { useEffect, useState, type ComponentProps } from 'react';
import type { CustomGame } from '../engine/CustomGame';
import { drawPulseCover } from './drawPulseCover';
import { gameCover } from '../lobby/catalog';

const covers = new Map<string, string>();

export function CustomCover({ game, ...props }: Omit<ComponentProps<'img'>, 'src' | 'alt'> & { game: CustomGame }) {
  const base = gameCover(game.template);
  const key = JSON.stringify(game);
  const [preview, setPreview] = useState({ key: '', url: '' });
  useEffect(() => {
    const cached = covers.get(key);
    if (cached) { setPreview({ key, url: cached }); return; }
    const image = new Image();
    const draw = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      if (game.template === 'pulse-tiles') drawPulseCover(ctx, game);
      else {
        const scale = Math.max(640 / image.naturalWidth, 360 / image.naturalHeight);
        const width = image.naturalWidth * scale;
        const height = image.naturalHeight * scale;
        ctx.drawImage(image, (640 - width) / 2, (360 - height) / 2, width, height);
      }
      const fade = ctx.createLinearGradient(0, 110, 0, 360);
      fade.addColorStop(0, '#10101500');
      fade.addColorStop(1, '#101015');
      ctx.fillStyle = fade;
      ctx.fillRect(0, 0, 640, 360);
      ctx.fillStyle = '#ff6651';
      ctx.fillRect(55, 218, 38, 4);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 44px system-ui';
      ctx.fillText(game.title, 55, 280, game.template === 'pulse-tiles' ? 397 : 530);
      ctx.font = '600 19px system-ui';
      const label = game.input === 'camera' ? 'WEBCAM' : game.difficulty.toUpperCase();
      ctx.fillText(`${game.rounds} ${game.rounds === 1 ? 'ROUND' : 'ROUNDS'}   ·   ${label}`, 57, 312);
      const url = canvas.toDataURL('image/webp', .84);
      if (covers.size >= 64) covers.clear();
      covers.set(key, url);
      setPreview({ key, url });
    };
    if (game.template === 'pulse-tiles') draw();
    else { image.onload = draw; image.src = base; }
    return () => { image.onload = null; };
  }, [base, key, game.title, game.rounds, game.difficulty, game.template, game.arena, game.object, game.input]);
  return <img {...props} alt="" src={preview.key === key && preview.url ? preview.url : base} />;
}
