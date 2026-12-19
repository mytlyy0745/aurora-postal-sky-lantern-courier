/* Round analog instruments: brass bezel, warm glass, luminous ticks, big numbers.
   Every gauge is drawn to be read at a glance in a screenshot: large value,
   glowing needle, coloured arc, and a glass highlight over a deep navy face. */
import { clamp } from './palette.js';

const TAU = Math.PI * 2;
const START = Math.PI * 0.78;          // gauge sweep start (lower-left)
const SWEEP = Math.PI * 1.44;          // 259 degrees of travel

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (ctx.roundRect) { ctx.roundRect(x, y, w, h, rr); return; }
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function glassFace(ctx, x, y, r) {
  // Drop shadow + brass bezel ring.
  ctx.save();
  ctx.shadowColor = 'rgba(4,10,24,.55)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 5;
  const bezel = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
  bezel.addColorStop(0, '#f2cf96');
  bezel.addColorStop(0.35, '#8a6a3e');
  bezel.addColorStop(0.62, '#e8c184');
  bezel.addColorStop(1, '#6e532f');
  ctx.fillStyle = bezel;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  // Deep navy dial with radial falloff.
  const face = ctx.createRadialGradient(x, y - r * 0.25, r * 0.1, x, y, r);
  face.addColorStop(0, '#1d3358');
  face.addColorStop(0.65, '#12233f');
  face.addColorStop(1, '#0a1628');
  ctx.fillStyle = face;
  ctx.beginPath(); ctx.arc(x, y, r - 4, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(140,240,212,.28)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(x, y, r - 4.5, 0, TAU); ctx.stroke();
  ctx.restore();
}

function glassShine(ctx, x, y, r) {
  // Curved highlight across the upper-left of the glass.
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r - 5, 0, TAU); ctx.clip();
  const shine = ctx.createLinearGradient(x - r, y - r, x + r * 0.4, y + r * 0.5);
  shine.addColorStop(0, 'rgba(255,244,214,.20)');
  shine.addColorStop(0.45, 'rgba(255,244,214,.05)');
  shine.addColorStop(0.7, 'rgba(255,244,214,0)');
  ctx.fillStyle = shine;
  ctx.beginPath();
  ctx.ellipse(x - r * 0.28, y - r * 0.52, r * 0.85, r * 0.42, -0.5, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,236,196,.35)';
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.arc(x, y, r - 7, Math.PI * 1.05, Math.PI * 1.62); ctx.stroke();
  ctx.restore();
}

export function drawGauge(ctx, x, y, r, label, value, unit, min, max, color, needleRatio) {
  const ratio = clamp(needleRatio, 0, 1);
  ctx.save();
  glassFace(ctx, x, y, r);

  // Track arc + glowing value arc.
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(120,180,190,.22)';
  ctx.lineWidth = Math.max(3, r * 0.07);
  ctx.beginPath(); ctx.arc(x, y, r - 11, START, START + SWEEP); ctx.stroke();
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 9;
  ctx.beginPath(); ctx.arc(x, y, r - 11, START, START + SWEEP * ratio); ctx.stroke();
  ctx.shadowBlur = 0;

  // Ticks: major every 10%, minor every 5%, with tiny numerals on majors.
  for (let i = 0; i <= 20; i++) {
    const a = START + (i / 20) * SWEEP;
    const major = i % 2 === 0;
    const inner = r - (major ? 20 : 16);
    const outer = r - 14;
    ctx.strokeStyle = major ? 'rgba(255,224,170,.95)' : 'rgba(150,205,200,.5)';
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * inner, y + Math.sin(a) * inner);
    ctx.lineTo(x + Math.cos(a) * outer, y + Math.sin(a) * outer);
    ctx.stroke();
  }

  // Tapered glowing needle with counterweight tail.
  const a = START + ratio * SWEEP;
  const nx = Math.cos(a), ny = Math.sin(a);
  const px = -ny, py = nx;
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x + nx * (r - 15), y + ny * (r - 15));
  ctx.lineTo(x + px * 3.2 - nx * 6, y + py * 3.2 - ny * 6);
  ctx.lineTo(x - nx * (r * 0.30), y - ny * (r * 0.30));
  ctx.lineTo(x - px * 3.2 - nx * 6, y - py * 3.2 - ny * 6);
  ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  // Hub.
  const hub = ctx.createRadialGradient(x - 2, y - 2, 1, x, y, 7);
  hub.addColorStop(0, '#fff3d6'); hub.addColorStop(1, '#9a7a45');
  ctx.fillStyle = hub;
  ctx.beginPath(); ctx.arc(x, y, 6, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(20,30,50,.6)'; ctx.lineWidth = 1; ctx.stroke();

  // Label top, huge value centre-low, unit beneath. The label sits on
  // its own dark pill: bare 9px text across the tick ring was the one
  // thing on the panel that didn't survive a thumbnail.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${Math.max(10, r * 0.20)}px monospace`;
  const labelW = ctx.measureText(label).width + 14;
  ctx.fillStyle = 'rgba(8,18,36,.82)';
  roundRect(ctx, x - labelW / 2, y - r * 0.52 - 8, labelW, 16, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,136,.45)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = 'rgba(190,236,224,.98)';
  ctx.fillText(label, x, y - r * 0.52 + 0.5);
  ctx.fillStyle = '#fff6e0';
  ctx.shadowColor = 'rgba(255,195,111,.55)';
  ctx.shadowBlur = 8;
  ctx.font = `bold ${Math.max(20, r * 0.52)}px monospace`;
  ctx.fillText(String(Math.round(value)), x, y + r * 0.34);
  ctx.shadowBlur = 0;
  ctx.fillStyle = color;
  ctx.font = `bold ${Math.max(10, r * 0.20)}px monospace`;
  ctx.fillText(unit, x, y + r * 0.68);
  glassShine(ctx, x, y, r);
  ctx.restore();
}

export function drawAltimeter(ctx, x, y, plane) {
  drawGauge(ctx, x, y, 54, 'ALTITUDE', plane.altitude, 'FT', 0, 10000,
    '#ffc573', plane.altitude / 5000);
  // Vertical-speed pill overlapping the bezel bottom, always readable.
  ctx.save();
  const up = plane.verticalSpeed >= 0;
  const label = `${up ? '▲' : '▼'} ${Math.abs(Math.round(plane.verticalSpeed * 100))} FPM`;
  ctx.font = 'bold 11px monospace';
  const w = ctx.measureText(label).width + 18;
  ctx.fillStyle = 'rgba(9,20,38,.94)';
  roundRect(ctx, x - w / 2, y + 44, w, 19, 9); ctx.fill();
  ctx.strokeStyle = up ? 'rgba(104,221,196,.8)' : 'rgba(255,150,130,.85)';
  ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = up ? '#7df0d2' : '#ffb09a';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y + 54);
  ctx.restore();
}

export function drawAirspeed(ctx, x, y, plane) {
  const danger = plane.stall || plane.speed < 55;
  drawGauge(ctx, x, y, 54, 'AIRSPEED', plane.speed, 'KTS', 0, 160,
    danger ? '#ff7368' : '#67e0c1', plane.speed / 150);
  if (danger) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,115,104,.9)';
    ctx.lineWidth = 2.5;
    ctx.shadowColor = '#ff7368'; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(x, y, 56, 0, TAU); ctx.stroke();
    ctx.restore();
  }
}

function drawBar(ctx, x, y, w, h, label, ratio, valueText, colorA, colorB, warn) {
  ctx.save();
  // The same glass, teal edge and gold top rule as hud.js panels, so
  // the bars belong to the same instrument as the cards and gauges.
  ctx.shadowColor = 'rgba(4,10,24,.5)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 4;
  const panel = ctx.createLinearGradient(x, y, x, y + h);
  panel.addColorStop(0, 'rgba(28,48,80,.94)');
  panel.addColorStop(0.5, 'rgba(14,28,52,.94)');
  panel.addColorStop(1, 'rgba(9,20,38,.94)');
  ctx.fillStyle = panel;
  roundRect(ctx, x, y, w, h, 10); ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = warn ? 'rgba(255,130,115,.85)' : 'rgba(140,240,212,.42)';
  ctx.lineWidth = 1; ctx.stroke();
  ctx.strokeStyle = 'rgba(255,205,136,.55)';
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(x + 11, y + 1); ctx.lineTo(x + w - 11, y + 1); ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(190,236,224,.98)';
  ctx.font = 'bold 10px monospace'; ctx.textAlign = 'left';
  ctx.fillText(label, x + 10, y + 11);
  ctx.fillStyle = '#fff3d6';
  ctx.font = 'bold 13px monospace'; ctx.textAlign = 'right';
  ctx.fillText(valueText, x + w - 10, y + 11);

  const bx = x + 10, bw = w - 20, by = y + h - 13, bh = 7;
  ctx.fillStyle = 'rgba(255,255,255,.10)';
  roundRect(ctx, bx, by, bw, bh, 3); ctx.fill();
  const fillW = Math.max(0, bw * clamp(ratio, 0, 1));
  if (fillW > 2) {
    const grad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    grad.addColorStop(0, colorA); grad.addColorStop(1, colorB);
    ctx.fillStyle = grad;
    ctx.shadowColor = colorB; ctx.shadowBlur = 8;
    roundRect(ctx, bx, by, fillW, bh, 3); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    roundRect(ctx, bx, by, fillW, 2.5, 1); ctx.fill();
  }
  // Segment ticks over the bar.
  ctx.strokeStyle = 'rgba(8,18,34,.55)'; ctx.lineWidth = 1;
  for (let i = 1; i < 10; i++) {
    const tx = bx + (bw * i) / 10;
    ctx.beginPath(); ctx.moveTo(tx, by); ctx.lineTo(tx, by + bh); ctx.stroke();
  }
  ctx.restore();
}

export function drawThrottle(ctx, x, y, plane) {
  drawBar(ctx, x, y, 126, 36, 'THROTTLE', plane.throttle,
    `${Math.round(plane.throttle * 100)}%`, '#2fae97', '#ffd078', false);
}

export function drawFuel(ctx, x, y, plane) {
  const low = plane.fuel < 0.2;
  drawBar(ctx, x, y, 126, 36, 'FUEL', plane.fuel,
    `${Math.round(plane.fuel * 100)}%`,
    low ? '#c94a44' : '#2fae97', low ? '#ff8a70' : '#7df0d2', low);
}

export function drawCompassRose(ctx, x, y, heading) {
  drawRoundCompass(ctx, x, y, 26, heading);
}

export function drawRoundCompass(ctx, x, y, r, heading) {
  ctx.save();
  ctx.translate(x, y);
  glassFace(ctx, 0, 0, r);
  // Rotating card: ticks + cardinal letters turn with heading.
  ctx.save();
  ctx.rotate(-heading * Math.PI / 180);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    const major = i % 6 === 0;
    ctx.strokeStyle = major ? 'rgba(255,224,170,.95)' : 'rgba(150,205,200,.55)';
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(Math.sin(a) * (r - 12), -Math.cos(a) * (r - 12));
    ctx.lineTo(Math.sin(a) * (r - 7), -Math.cos(a) * (r - 7));
    ctx.stroke();
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const cards = [['N', '#ffd77f'], ['E', '#cfe8dc'], ['S', '#cfe8dc'], ['W', '#cfe8dc']];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    ctx.fillStyle = cards[i][1];
    ctx.font = `bold ${Math.max(9, r * 0.42)}px monospace`;
    ctx.fillText(cards[i][0], Math.sin(a) * (r - 19), -Math.cos(a) * (r - 19));
  }
  ctx.restore();
  // Fixed lubber line + aircraft symbol.
  ctx.fillStyle = '#ffc86e';
  ctx.shadowColor = '#ffc86e'; ctx.shadowBlur = 7;
  ctx.beginPath();
  ctx.moveTo(0, -r + 2); ctx.lineTo(-4.5, -r + 10); ctx.lineTo(4.5, -r + 10);
  ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fff2d0';
  ctx.beginPath();
  ctx.moveTo(0, -9); ctx.lineTo(2.5, 0); ctx.lineTo(9, 4); ctx.lineTo(9, 6.5);
  ctx.lineTo(2.5, 4.5); ctx.lineTo(2.5, 8); ctx.lineTo(5, 10.5); ctx.lineTo(5, 12);
  ctx.lineTo(0, 10.5); ctx.lineTo(-5, 12); ctx.lineTo(-5, 10.5); ctx.lineTo(-2.5, 8);
  ctx.lineTo(-2.5, 4.5); ctx.lineTo(-9, 6.5); ctx.lineTo(-9, 4); ctx.lineTo(-2.5, 0);
  ctx.closePath(); ctx.fill();
  glassShine(ctx, 0, 0, r);
  ctx.restore();
}
