import { createCanvas } from '@napi-rs/canvas';
import { writeFileSync } from 'node:fs';
function draw(size) {
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, size, size);
  g.addColorStop(0, '#2a1c12'); g.addColorStop(1, '#120d09');
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  const cx = size / 2, r = size * 0.37;
  const wood = ctx.createRadialGradient(cx - r * 0.3, cx - r * 0.35, r * 0.2, cx, cx, r);
  wood.addColorStop(0, '#e9c98c'); wood.addColorStop(0.65, '#cfa768'); wood.addColorStop(1, '#a97c3f');
  ctx.beginPath(); ctx.arc(cx, cx, r, 0, Math.PI * 2); ctx.fillStyle = wood; ctx.fill();
  ctx.lineWidth = size * 0.02; ctx.strokeStyle = '#6b4a24'; ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cx, r * 0.86, 0, Math.PI * 2); ctx.lineWidth = size * 0.008; ctx.strokeStyle = 'rgba(107,74,36,0.7)'; ctx.stroke();
  ctx.fillStyle = '#a92f1e';
  ctx.font = '700 ' + Math.round(size * 0.44) + 'px "CJK", "Noto Serif CJK SC", serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('弈', cx, cx + size * 0.015);
  return c;
}
for (const size of [192, 512]) {
  const c = draw(size);
  writeFileSync('public/icon-' + size + '.png', await c.encode('png'));
  console.log('icon-' + size + '.png');
}
