import type { CustomGame } from '../engine/CustomGame';
import { pulsePalette } from '../engine/PulseDesign';

export function drawPulseCover(ctx: CanvasRenderingContext2D, game: CustomGame) {
  const palette = pulsePalette(game.arena);
  const sky = ctx.createLinearGradient(0, 0, 640, 360);
  sky.addColorStop(0, palette.road);
  sky.addColorStop(1, palette.sky);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 640, 360);

  function polygon(points: [number, number][], color: string) {
    ctx.beginPath();
    points.forEach(([x, y], index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  polygon([[393, 56], [459, 56], [710, 360], [180, 360]], palette.sky);
  for (const lane of [-1.5, -.5, .5, 1.5]) {
    polygon([[426 + lane * 22, 56], [428 + lane * 22, 56], [433 + lane * 177, 360], [424 + lane * 177, 360]], palette.road);
  }
  for (const [x, y, size, color] of [
    [491, 123, 36, palette.lights[1]], [363, 162, 55, palette.lights[0]], [520, 204, 89, palette.lights[2]],
  ] as const) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-.17);
    ctx.shadowColor = color;
    ctx.shadowBlur = 19;
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    if (game.object === 'crystal') {
      polygon([[0, -size * .65], [size * .43, 0], [0, size * .63], [-size * .43, 0]], color);
      polygon([[0, -size * .65], [size * .43, 0], [0, size * .63]], '#ffffff55');
    } else if (game.object === 'ring') {
      ctx.beginPath();
      ctx.arc(0, 0, size * .43, 0, 2 * Math.PI);
      ctx.lineWidth = size * .2;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.roundRect(-size / 2, -size * .4, size, size * .8, size * .12);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff66';
      ctx.fillRect(-size * .35, -size * .32, size * .7, size * .08);
    }
    ctx.restore();
  }
  ctx.save();
  ctx.translate(546, 326);
  ctx.rotate(.56);
  ctx.fillStyle = palette.lights[1];
  ctx.shadowColor = palette.lights[1];
  ctx.shadowBlur = 20;
  ctx.fillRect(-5, -116, 10, 116);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#252537';
  ctx.fillRect(-10, -8, 20, 43);
  ctx.restore();
}
