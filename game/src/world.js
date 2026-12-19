/* Screen composition: attract flight, mission cards, route briefing and results.
   The title screen is the shop window — a big winged-lantern logo, three
   route cards with mini route maps, and clear control hints — while the
   briefing / pause / results / crash screens share one glass-panel language
   with gold rules, dotted score leaders and a single obvious next action. */
import { COLORS, clamp, formatTime } from './palette.js';
import { drawTerrain } from './terrain.js';
import { drawAircraft } from './aircraft-render.js';
import { drawHUD, glassPanel } from './hud.js';
import {
  drawParticles,
  drawSpeedStreaks,
  drawFlock,
  drawSpray,
} from './particles.js';
import { ROUTES, loadProgress, objectiveList } from './missions.js';

const CREAM = '#fff0d3';
const GOLD = '#ffc875';
const GOLD_DEEP = '#e8a94e';
const MINT = '#6ed9c1';
const BODY = 'rgba(218,230,215,.92)';
const FAINT = 'rgba(205,222,210,.78)';

/* ------------------------------------------------------------------ */
/* Frame                                                               */
/* ------------------------------------------------------------------ */

export function drawWorld(ctx, w, h, game) {
  const { plane, mission, scene, screen, time, particles, dpr = 1 } = game;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  drawTerrain(ctx, w, h, time, plane, mission, scene);
  drawSpeedStreaks(ctx, w, h, time, plane.speed);
  drawFlock(ctx, w, h, time);
  drawSpray(ctx, w, h, time, plane);
  drawParticles(ctx, particles, w, h);
  // Composition offsets: on the title screen the courier eases left and up
  // a touch so its lantern clears the control bar; on the results screen it
  // settles on the water at left while the flight log takes the right side,
  // so neither screen ever hides the aircraft behind its own UI.
  ctx.save();
  let planeScale = 1;
  if (screen === 'title') {
    ctx.translate(-w * 0.045, -h * 0.01);
    planeScale = 0.9;
  } else if (screen === 'complete' && w >= 900) {
    ctx.translate(-w * 0.078, h * 0.018);
    planeScale = 0.99;
  } else if (screen === 'complete') {
    ctx.translate(0, -h * 0.05);
    planeScale = 0.85;
  }
  drawAircraft(ctx, w, h, plane, time, { scene, scale: planeScale });
  ctx.restore();
  // World and aircraft drawing may use transforms; HUD and overlays always
  // start from the resize transform.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Instruments belong to flying. Title, briefing, results and crash are
  // clean scenes — no gauges, heading tape or chart peeking out from behind
  // a card. Pause keeps the HUD, dimmed, because the flight is still there.
  if (screen === 'flight' || screen === 'pause') {
    drawHUD(ctx, w, h, plane, mission, scene, {
      message: game.message,
      targetBearing: game.targetBearing,
    });
  }
  if (screen === 'title') drawTitle(ctx, w, h, game);
  if (screen === 'briefing') drawBriefing(ctx, w, h, game);
  if (screen === 'pause') drawPause(ctx, w, h);
  if (screen === 'complete') drawResults(ctx, w, h, game);
  if (screen === 'crash') drawCrash(ctx, w, h, game);
  drawVignette(ctx, w, h);
}

export function drawVignette(ctx, w, h) {
  const g = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.24, w * 0.5, h * 0.5, h * 0.74);
  g.addColorStop(0.55, 'rgba(9,16,33,0)');
  g.addColorStop(1, 'rgba(8,15,32,.36)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Faint scanlines + warm film grain for a printed-postcard feel.
  ctx.fillStyle = 'rgba(255,255,255,.014)';
  for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
  ctx.fillStyle = 'rgba(255,225,185,.018)';
  for (let i = 0; i < 180; i++) {
    ctx.fillRect((i * 97) % w, (i * 53) % h, 1, 1);
  }
}

export function overlay(ctx, w, h, alpha) {
  ctx.fillStyle = `rgba(8,14,29,${alpha})`;
  ctx.fillRect(0, 0, w, h);
}

/* ------------------------------------------------------------------ */
/* Shared ornaments                                                    */
/* ------------------------------------------------------------------ */

/* Winged paper lantern — the postal service crest. */
function drawCrest(ctx, cx, cy, s, time = 0) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  // Wings sweeping out either side.
  for (const side of [-1, 1]) {
    const wing = ctx.createLinearGradient(0, 0, side * 46, 0);
    wing.addColorStop(0, '#f7e8c8');
    wing.addColorStop(1, 'rgba(247,232,200,.25)');
    ctx.fillStyle = wing;
    ctx.beginPath();
    ctx.moveTo(side * 7, -2);
    ctx.quadraticCurveTo(side * 30, -11, side * 47, -9);
    ctx.quadraticCurveTo(side * 32, -2, side * 20, 1);
    ctx.quadraticCurveTo(side * 30, 3, side * 38, 6);
    ctx.quadraticCurveTo(side * 22, 7, side * 8, 5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(180,72,77,.8)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(side * 10, 3.5);
    ctx.quadraticCurveTo(side * 26, 1, side * 42, -6);
    ctx.stroke();
  }
  // Lantern body with a breathing glow.
  const pulse = 0.5 + Math.sin(time * 3.2) * 0.5;
  const halo = ctx.createRadialGradient(0, 0, 1, 0, 0, 20 + pulse * 4);
  halo.addColorStop(0, 'rgba(255,199,99,.55)');
  halo.addColorStop(1, 'rgba(255,199,99,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, 24, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.shadowColor = '#ffc763';
  ctx.shadowBlur = 12 + pulse * 6;
  const paper = ctx.createRadialGradient(-2, -3, 1, 0, 0, 11);
  paper.addColorStop(0, '#fff3cf');
  paper.addColorStop(0.55, '#f6c96e');
  paper.addColorStop(1, '#d98e3c');
  ctx.fillStyle = paper;
  ctx.beginPath();
  ctx.ellipse(0, 0, 9, 10.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(160,96,44,.6)';
  ctx.lineWidth = 0.8;
  for (const rx of [-5.5, 0, 5.5]) {
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.abs(rx) + 0.6, 10.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Caps and tassel.
  ctx.fillStyle = '#8a2f3e';
  ctx.fillRect(-4.5, -13, 9, 3);
  ctx.fillRect(-4.5, 10, 9, 3);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 1.1;
  for (const dx of [-2.5, 0, 2.5]) {
    ctx.beginPath();
    ctx.moveTo(dx, 13);
    ctx.lineTo(dx, 17.5);
    ctx.stroke();
  }
  ctx.restore();
}

/* Gold rule with a diamond centre, used under headings. */
function drawRule(ctx, cx, y, halfWidth) {
  ctx.save();
  const g = ctx.createLinearGradient(cx - halfWidth, 0, cx + halfWidth, 0);
  g.addColorStop(0, 'rgba(255,200,117,0)');
  g.addColorStop(0.5, 'rgba(255,200,117,.9)');
  g.addColorStop(1, 'rgba(255,200,117,0)');
  ctx.fillStyle = g;
  ctx.fillRect(cx - halfWidth, y, halfWidth * 2, 1.2);
  ctx.translate(cx, y + 0.6);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = GOLD;
  ctx.fillRect(-3, -3, 6, 6);
  ctx.restore();
}

/* The one panel language every menu screen shares: the HUD's glass panel
   plus an inset gold hairline with brass corner brackets, like a framed
   chart in the post office. Masthead, route cards, briefing, pause and the
   flight log all sit in this frame, so the UI reads as one set. */
function panel(ctx, x, y, w, h, alpha = 0.92) {
  glassPanel(ctx, x, y, w, h, alpha);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,206,134,.32)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x + 4.5, y + 4.5, w - 9, h - 9, 7);
  ctx.stroke();
  // Brass corners.
  ctx.strokeStyle = 'rgba(255,214,150,.85)';
  ctx.lineWidth = 1.6;
  const c = 11;
  for (const [px, py, sx, sy] of [
    [x + 4.5, y + 4.5, 1, 1], [x + w - 4.5, y + 4.5, -1, 1],
    [x + 4.5, y + h - 4.5, 1, -1], [x + w - 4.5, y + h - 4.5, -1, -1],
  ]) {
    ctx.beginPath();
    ctx.moveTo(px + sx * c, py);
    ctx.lineTo(px, py);
    ctx.lineTo(px, py + sy * c);
    ctx.stroke();
  }
  ctx.restore();
}

/* The primary action, always the same object: a solid gold pill with navy
   lettering and a breathing glow. One per screen, never competing. */
function drawActionPill(ctx, cx, y, label, time = 0) {
  ctx.save();
  ctx.font = 'bold 11px monospace';
  const width = ctx.measureText(label).width + 52;
  const pulse = 0.5 + Math.sin(time * 3.4) * 0.5;
  ctx.shadowColor = `rgba(255,190,100,${0.45 + pulse * 0.3})`;
  ctx.shadowBlur = 10 + pulse * 10;
  ctx.shadowOffsetY = 2;
  const gold = ctx.createLinearGradient(0, y - 16, 0, y + 16);
  gold.addColorStop(0, '#ffe7b3');
  gold.addColorStop(0.5, '#ffc875');
  gold.addColorStop(1, '#e09a42');
  ctx.fillStyle = gold;
  ctx.beginPath();
  ctx.roundRect(cx - width / 2, y - 16, width, 32, 16);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.strokeStyle = 'rgba(122,72,28,.65)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,246,221,.75)';
  ctx.beginPath();
  ctx.roundRect(cx - width / 2 + 3, y - 13, width - 6, 26, 13);
  ctx.stroke();
  // Diamond rivets at either end, echoing the heading rules.
  ctx.fillStyle = '#8a5a24';
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(cx + side * (width / 2 - 13), y);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-2.6, -2.6, 5.2, 5.2);
    ctx.restore();
  }
  ctx.fillStyle = '#2a1c0e';
  ctx.textAlign = 'center';
  ctx.fillText(label, cx, y + 4);
  ctx.restore();
}

/* Circular postal cancellation stamp: ring text, inner rule, and a short
   centre inscription. The title screen wears the EST. 1948 mark in the sky;
   the flight log gets stamped DELIVERED across its corner. */
function drawPostmark(ctx, cx, cy, r, ringText, centreTop, centreMain, options = {}) {
  const { rotation = -0.18, ink = 'rgba(255,214,150,.9)', waves = 0 } = options;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation);
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  // Wavy cancellation lines trailing off one side, as on a real envelope.
  if (waves) {
    ctx.lineWidth = 1.4;
    ctx.globalAlpha = 0.75;
    for (let row = -1; row <= 1; row++) {
      ctx.beginPath();
      for (let i = 0; i <= 24; i++) {
        const px = waves * (r + 4 + i * 2.2);
        const py = row * 7 + Math.sin(i * 0.9) * 2.4;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, r - 13, 0, Math.PI * 2);
  ctx.stroke();
  // Ring text, letter by letter around the circle.
  ctx.font = 'bold 7px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const step = (Math.PI * 2) / ringText.length;
  [...ringText].forEach((ch, i) => {
    ctx.save();
    ctx.rotate(i * step - Math.PI / 2 + step / 2);
    ctx.fillText(ch, 0, -(r - 6.5));
    ctx.restore();
  });
  // Centre inscription between two short rules.
  ctx.lineWidth = 1;
  for (const ly of [-11, 12]) {
    ctx.beginPath();
    ctx.moveTo(-13, ly);
    ctx.lineTo(13, ly);
    ctx.stroke();
  }
  ctx.font = 'bold 6.5px monospace';
  ctx.fillText(centreTop, 0, -4);
  ctx.font = 'bold 12.5px Georgia,serif';
  ctx.fillText(centreMain, 0, 6);
  ctx.restore();
}

/* A struck-metal star with a halo and a glint — filled for earned stars,
   a faint outline socket for the ones still waiting. */
function drawStar(ctx, cx, cy, r, filled, time = 0, phase = 0) {
  ctx.save();
  ctx.translate(cx, cy);
  const trace = () => {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? r : r * 0.48;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };
  if (!filled) {
    trace();
    ctx.fillStyle = 'rgba(160,180,190,.12)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(180,200,205,.4)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
    return;
  }
  const pulse = 0.5 + Math.sin(time * 2.6 + phase) * 0.5;
  const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, r * (1.9 + pulse * 0.35));
  halo.addColorStop(0, 'rgba(255,203,110,.5)');
  halo.addColorStop(0.55, 'rgba(255,180,90,.16)');
  halo.addColorStop(1, 'rgba(255,180,90,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, r * 2.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.shadowColor = 'rgba(255,196,100,.9)';
  ctx.shadowBlur = 12 + pulse * 6;
  const metal = ctx.createLinearGradient(0, -r, 0, r);
  metal.addColorStop(0, '#fff6dd');
  metal.addColorStop(0.45, '#ffd98f');
  metal.addColorStop(1, '#dd943c');
  trace();
  ctx.fillStyle = metal;
  ctx.fill();
  ctx.restore();
  trace();
  ctx.strokeStyle = 'rgba(140,88,34,.7)';
  ctx.lineWidth = 1;
  ctx.stroke();
  // Facet lines from the centre, so it reads as struck metal, not a glyph.
  ctx.strokeStyle = 'rgba(170,110,46,.4)';
  ctx.lineWidth = 0.8;
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    ctx.stroke();
  }
  // Four-point glint on the top tip.
  const gy = -r * 0.98;
  const glint = 3 + pulse * 2.5;
  ctx.strokeStyle = 'rgba(255,248,225,.8)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, gy - glint);
  ctx.lineTo(0, gy + glint);
  ctx.moveTo(-glint, gy);
  ctx.lineTo(glint, gy);
  ctx.stroke();
  ctx.restore();
}

/* Full-width control bar along the bottom edge: key caps and labels in one
   calm line on dark glass, so help text never sits raw on the runway. */
function drawControlBar(ctx, w, h) {
  const barH = 34;
  const y = h - barH;
  ctx.save();
  const grad = ctx.createLinearGradient(0, y, 0, h);
  grad.addColorStop(0, 'rgba(10,18,36,.78)');
  grad.addColorStop(1, 'rgba(6,11,24,.95)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, y, w, barH);
  const rule = ctx.createLinearGradient(0, 0, w, 0);
  rule.addColorStop(0, 'rgba(255,200,117,0)');
  rule.addColorStop(0.5, 'rgba(255,200,117,.75)');
  rule.addColorStop(1, 'rgba(255,200,117,0)');
  ctx.fillStyle = rule;
  ctx.fillRect(0, y, w, 1.2);

  let groups = [
    ['WASD', 'steer'], ['DRAG', 'bank & climb'], ['SPACE', 'release lantern'],
    ['SHIFT', 'throttle'], ['P', 'pause'], ['M', 'mute'],
  ];
  if (w < 820) groups = groups.filter(([k]) => k !== 'DRAG' && k !== 'M');
  if (w < 560) groups = groups.filter(([k]) => k !== 'SHIFT' && k !== 'P');
  ctx.font = 'bold 8.5px monospace';
  const capW = groups.map(([k]) => ctx.measureText(k).width + 13);
  ctx.font = '9px monospace';
  const labelW = groups.map(([, l]) => ctx.measureText(l).width);
  const gap = 26;
  const total = groups.reduce((s, _, i) => s + capW[i] + 8 + labelW[i], 0)
    + gap * (groups.length - 1);
  let x = w * 0.5 - total / 2;
  const cy = y + barH / 2 + 1;
  groups.forEach(([key, label], i) => {
    // Key cap.
    const cap = ctx.createLinearGradient(0, cy - 9, 0, cy + 9);
    cap.addColorStop(0, 'rgba(52,76,112,.95)');
    cap.addColorStop(1, 'rgba(20,34,58,.95)');
    ctx.fillStyle = cap;
    ctx.beginPath();
    ctx.roundRect(x, cy - 9, capW[i], 18, 4.5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,214,150,.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#ffe4ae';
    ctx.font = 'bold 8.5px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(key, x + capW[i] / 2, cy + 3);
    ctx.fillStyle = 'rgba(216,231,222,.92)';
    ctx.font = '9px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(label, x + capW[i] + 8, cy + 3);
    x += capW[i] + 8 + labelW[i] + gap;
  });
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Title screen                                                        */
/* ------------------------------------------------------------------ */

/* One source of truth for the title geometry, so the drawing and the click
   bounds can never drift apart. The whole menu — masthead, cards, begin
   pill — lives in the top half; the courier owns the bottom half, and the
   control bar closes the frame. */
function titleLayout(w, h) {
  const mastW = Math.min(580, w * 0.84);
  const mastY = clamp(h * 0.025, 10, 24);
  const mastH = clamp(h * 0.21, 96, 132);
  const cardW = Math.min(232, w * 0.26);
  const cardH = clamp(h * 0.175, 78, 102);
  const gap = 14;
  const cardY = mastY + mastH + clamp(h * 0.025, 10, 20);
  return {
    mastW, mastY, mastH, cardW, cardH, gap, cardY,
    cardX: w * 0.5 - (cardW * 3 + gap * 2) / 2,
    buttonY: cardY + cardH + clamp(h * 0.052, 21, 36),
  };
}

export function drawTitle(ctx, w, h, game) {
  const progress = loadProgress();
  const time = game.time || 0;
  const L = titleLayout(w, h);
  const x = w * 0.5 - L.mastW / 2;
  const y = L.mastY;

  // A soft scrim behind the menu so the cards sit on calm sky, fading out
  // well above the aircraft.
  const scrim = ctx.createLinearGradient(0, 0, 0, L.buttonY + 30);
  scrim.addColorStop(0, 'rgba(7,13,29,.42)');
  scrim.addColorStop(0.72, 'rgba(7,13,29,.18)');
  scrim.addColorStop(1, 'rgba(7,13,29,0)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, w, L.buttonY + 30);

  panel(ctx, x, y, L.mastW, L.mastH, 0.86);
  // Crest overlapping the top edge like a wax seal on the frame.
  drawCrest(ctx, w * 0.5, y + 2, clamp(h / 600, 0.78, 1.1), time);

  ctx.save();
  ctx.textAlign = 'center';
  // Layered wordmark: deep shadow, gold body, cream top-light.
  const logoSize = clamp(L.mastH * 0.42, 30, 52);
  const logoY = y + L.mastH * 0.52;
  ctx.font = `900 ${logoSize}px Georgia,serif`;
  ctx.fillStyle = 'rgba(60,26,24,.85)';
  ctx.fillText('AURORA POSTAL', w * 0.5, logoY + 2.5);
  const goldText = ctx.createLinearGradient(0, logoY - logoSize, 0, logoY + 4);
  goldText.addColorStop(0, '#fff6dd');
  goldText.addColorStop(0.55, '#ffd98f');
  goldText.addColorStop(1, GOLD_DEEP);
  ctx.save();
  ctx.shadowColor = 'rgba(255,195,112,.5)';
  ctx.shadowBlur = 14;
  ctx.fillStyle = goldText;
  ctx.fillText('AURORA POSTAL', w * 0.5, logoY);
  ctx.restore();

  // Courier line, flanked by gold rules running to the frame.
  const subY = y + L.mastH * 0.72;
  ctx.fillStyle = GOLD;
  ctx.font = 'bold 9.5px monospace';
  const sub = 'S K Y   L A N T E R N   C O U R I E R';
  ctx.fillText(sub, w * 0.5, subY);
  const subHalf = ctx.measureText(sub).width / 2 + 16;
  for (const side of [-1, 1]) {
    const g = ctx.createLinearGradient(
      w * 0.5 + side * subHalf, 0, w * 0.5 + side * (L.mastW / 2 - 24), 0,
    );
    g.addColorStop(0, 'rgba(255,200,117,.8)');
    g.addColorStop(1, 'rgba(255,200,117,.05)');
    ctx.fillStyle = g;
    ctx.fillRect(
      Math.min(w * 0.5 + side * subHalf, w * 0.5 + side * (L.mastW / 2 - 24)),
      subY - 3.5, L.mastW / 2 - 24 - subHalf, 1.1,
    );
  }
  ctx.fillStyle = BODY;
  ctx.font = 'italic 11px Georgia,serif';
  ctx.fillText(
    'A small island chain. A sky full of lights. Every parcel matters.',
    w * 0.5, y + L.mastH * 0.9,
  );
  ctx.restore();

  // The service's cancellation mark in the open sky at top right — it used
  // to be a line of small type at the bottom, right where the lantern hangs.
  if (w >= 880) {
    drawPostmark(
      ctx, w - 76, 68, 42,
      'GOLDEN HOUR MAIL SERVICE • ISLAND CIRCUIT • ',
      'EST.', '1948', { rotation: -0.16, waves: -1 },
    );
  }

  ROUTES.forEach((route, i) => {
    const unlocked = i <= progress.unlocked;
    drawMissionCardTitle(
      ctx, L.cardX + i * (L.cardW + L.gap), L.cardY, L.cardW,
      route, i, progress, unlocked, game.selected === i, time, L.cardH,
    );
  });

  drawActionPill(ctx, w * 0.5, L.buttonY, 'ENTER  ·  BEGIN FLIGHT', time);
  drawControlBar(ctx, w, h);
}

export function drawMissionCardTitle(ctx, x, y, w, route, index, progress, unlocked, selected, time = 0, h = 84) {
  ctx.save();

  // Selected card lifts with a warm glow; locked cards sit back.
  if (selected && unlocked) {
    ctx.shadowColor = 'rgba(255,190,100,.55)';
    ctx.shadowBlur = 14 + Math.sin(time * 3.4) * 4;
  }
  const cardGrad = ctx.createLinearGradient(0, y, 0, y + h);
  if (selected) {
    cardGrad.addColorStop(0, 'rgba(40,66,88,.96)');
    cardGrad.addColorStop(1, 'rgba(22,38,60,.96)');
  } else {
    cardGrad.addColorStop(0, 'rgba(18,32,54,.88)');
    cardGrad.addColorStop(1, 'rgba(11,20,38,.88)');
  }
  ctx.fillStyle = cardGrad;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 9);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = selected ? 'rgba(255,205,126,.95)' : 'rgba(126,188,182,.45)';
  ctx.lineWidth = selected ? 1.6 : 1;
  ctx.stroke();
  // The shared inset gold hairline, brighter on the chosen route.
  ctx.strokeStyle = selected ? 'rgba(255,206,134,.55)' : 'rgba(255,206,134,.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x + 4.5, y + 4.5, w - 9, h - 9, 6);
  ctx.stroke();
  // Top accent bar.
  ctx.fillStyle = selected ? GOLD : 'rgba(110,217,193,.55)';
  ctx.beginPath();
  ctx.roundRect(x + 12, y + 5, w - 24, 2, 1);
  ctx.fill();

  ctx.textAlign = 'left';
  // Route number in a struck badge, status beside it.
  ctx.save();
  if (selected) { ctx.shadowColor = 'rgba(255,196,100,.8)'; ctx.shadowBlur = 7; }
  ctx.fillStyle = selected ? '#ffc875' : 'rgba(110,217,193,.28)';
  ctx.beginPath();
  ctx.arc(x + 19, y + 18, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = selected ? '#2a1c0e' : MINT;
  ctx.font = 'bold 9px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(String(index + 1), x + 19, y + 21.5);
  ctx.textAlign = 'left';
  ctx.fillStyle = selected ? '#ffcf80' : MINT;
  ctx.font = 'bold 7.5px monospace';
  ctx.fillText(
    selected && unlocked ? 'SELECTED ROUTE' : unlocked ? 'ROUTE OPEN' : 'LOCKED',
    x + 32, y + 21,
  );

  ctx.fillStyle = unlocked ? CREAM : '#8e9a9e';
  ctx.font = 'bold 13.5px Georgia,serif';
  ctx.fillText(route.name, x + 12, y + 40);
  ctx.fillStyle = FAINT;
  ctx.font = 'italic 9.5px Georgia,serif';
  ctx.fillText(route.subtitle, x + 12, y + 54);

  // Mini route map drawn from the route's real delivery coordinates:
  // faint islands, a dotted lantern line, glowing stops, a flag home.
  const mapTop = y + 58;
  const mapH = Math.max(10, h - 76);
  const mapX = (v) => x + 16 + ((v - 0.28) / 0.62) * (w - 38);
  const mapY = (v) => mapTop + ((v - 0.28) / 0.56) * mapH;
  ctx.fillStyle = unlocked ? 'rgba(110,180,160,.22)' : 'rgba(140,155,155,.13)';
  for (const [, dx, dy] of route.deliveries) {
    ctx.beginPath();
    ctx.ellipse(mapX(dx), mapY(dy), 9, 3.4, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = unlocked ? 'rgba(255,200,117,.7)' : 'rgba(150,160,160,.4)';
  ctx.lineWidth = 1;
  ctx.setLineDash([2.5, 3]);
  ctx.beginPath();
  route.deliveries.forEach(([, dx, dy], i) => {
    if (i === 0) ctx.moveTo(mapX(dx), mapY(dy));
    else ctx.lineTo(mapX(dx), mapY(dy));
  });
  ctx.lineTo(mapX(route.runway[0]), mapY(route.runway[1]));
  ctx.stroke();
  ctx.setLineDash([]);
  for (const [, dx, dy] of route.deliveries) {
    if (unlocked) {
      const glow = ctx.createRadialGradient(mapX(dx), mapY(dy), 0, mapX(dx), mapY(dy), 7);
      glow.addColorStop(0, 'rgba(255,199,99,.55)');
      glow.addColorStop(1, 'rgba(255,199,99,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(mapX(dx), mapY(dy), 7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = unlocked ? '#ffd98f' : '#77828a';
    ctx.beginPath();
    ctx.arc(mapX(dx), mapY(dy), 2, 0, Math.PI * 2);
    ctx.fill();
  }
  // Home flag at the runway.
  const fx = mapX(route.runway[0]);
  const fy = mapY(route.runway[1]);
  ctx.strokeStyle = unlocked ? 'rgba(255,240,211,.9)' : 'rgba(160,170,170,.6)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(fx, fy + 2);
  ctx.lineTo(fx, fy - 7);
  ctx.stroke();
  ctx.fillStyle = unlocked ? '#d96a63' : '#77828a';
  ctx.beginPath();
  ctx.moveTo(fx, fy - 7);
  ctx.lineTo(fx + 7, fy - 5);
  ctx.lineTo(fx, fy - 3);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(255,208,133,.92)';
  ctx.font = 'bold 7.5px monospace';
  ctx.fillText(
    `${route.deliveries.length} STOPS · ${route.time.toUpperCase()}`,
    x + 12, y + h - 8,
  );
  ctx.textAlign = 'right';
  ctx.fillStyle = FAINT;
  ctx.fillText(`PAR ${formatTime(route.par)}`, x + w - 12, y + h - 8);
  ctx.textAlign = 'left';

  // Best score / stars, top right.
  const best = progress.best?.[index];
  if (best) {
    ctx.fillStyle = '#ffc86e';
    ctx.font = 'bold 8px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`★ BEST ${best}`, x + w - 9, y + 18);
  }

  if (!unlocked) {
    ctx.fillStyle = 'rgba(8,15,31,.38)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 9);
    ctx.fill();
    // Padlock.
    const lx = x + w - 20;
    const ly = y + h - 22;
    ctx.strokeStyle = 'rgba(220,228,220,.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(lx, ly - 3, 4.4, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(220,228,220,.9)';
    ctx.beginPath();
    ctx.roundRect(lx - 6, ly - 3, 12, 9.5, 2);
    ctx.fill();
    ctx.fillStyle = '#22314a';
    ctx.beginPath();
    ctx.arc(lx, ly + 1.4, 1.7, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function titleCardBounds(w, h, index) {
  const L = titleLayout(w, h);
  return {
    x: L.cardX + index * (L.cardW + L.gap),
    y: L.cardY,
    w: L.cardW,
    h: L.cardH,
  };
}

/* ------------------------------------------------------------------ */
/* Briefing                                                            */
/* ------------------------------------------------------------------ */

export function drawBriefing(ctx, w, h, game) {
  overlay(ctx, w, h, 0.55);
  const panelW = Math.min(430, w * 0.86);
  const x = w * 0.5 - panelW / 2;
  const y = h * 0.5 - 132;
  panel(ctx, x, y, panelW, 264, 0.95);
  drawCrest(ctx, w * 0.5, y + 2, 0.72, game.time || 0);
  drawPostmark(
    ctx, x + panelW - 6, y + 14, 31,
    'AURORA POSTAL • FLIGHT BRIEFING • SKY MAIL • ',
    'ROUTE', String(game.mission.index + 1).padStart(2, '0'),
    { rotation: 0.2, ink: 'rgba(110,217,193,.85)' },
  );

  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = GOLD;
  ctx.font = 'bold 9px monospace';
  ctx.fillText(
    'FLIGHT BRIEFING  /  ROUTE ' + String(game.mission.index + 1).padStart(2, '0'),
    w * 0.5, y + 34,
  );
  ctx.fillStyle = CREAM;
  ctx.font = 'bold 24px Georgia,serif';
  ctx.fillText(game.mission.route.name, w * 0.5, y + 64);
  ctx.fillStyle = FAINT;
  ctx.font = '10px monospace';
  ctx.fillText(game.mission.route.subtitle, w * 0.5, y + 83);
  drawRule(ctx, w * 0.5, y + 94, panelW * 0.36);

  // Objectives as a stamped checklist.
  objectiveList(game.mission).forEach((objective, i) => {
    const oy = y + 118 + i * 19;
    ctx.textAlign = 'left';
    // Checkbox.
    ctx.strokeStyle = objective.done ? MINT : 'rgba(255,214,150,.7)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.roundRect(x + 34, oy - 8, 10, 10, 2.5);
    ctx.stroke();
    if (objective.done) {
      ctx.strokeStyle = MINT;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(x + 36, oy - 3.4);
      ctx.lineTo(x + 38.6, oy - 0.6);
      ctx.lineTo(x + 42.6, oy - 6.6);
      ctx.stroke();
    }
    ctx.fillStyle = objective.done ? '#70e1c3' : '#f2dfbd';
    ctx.font = '9.5px monospace';
    ctx.fillText(objective.label, x + 54, oy);
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(194,217,208,.85)';
  ctx.font = '8.5px monospace';
  ctx.fillText(
    `PAR TIME ${formatTime(game.mission.route.par)}   ·   STARS FOR MAIL, SCORE & PACE`,
    w * 0.5, y + 206,
  );
  ctx.restore();
  drawActionPill(ctx, w * 0.5, y + 234, 'ENTER / SPACE  TO DEPART', game.time || 0);
}

/* ------------------------------------------------------------------ */
/* Pause                                                               */
/* ------------------------------------------------------------------ */

export function drawPause(ctx, w, h) {
  overlay(ctx, w, h, 0.56);
  const panelW = Math.min(300, w * 0.8);
  const x = w * 0.5 - panelW / 2;
  const y = h * 0.5 - 70;
  panel(ctx, x, y, panelW, 140, 0.95);
  drawCrest(ctx, w * 0.5, y + 2, 0.66, 0);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe2ab';
  ctx.font = 'bold 20px Georgia,serif';
  ctx.fillText('HOLD POSITION', w * 0.5, y + 44);
  drawRule(ctx, w * 0.5, y + 54, panelW * 0.32);
  ctx.fillStyle = BODY;
  ctx.font = '9px monospace';
  ctx.fillText('Your lanterns are waiting over the islands.', w * 0.5, y + 74);
  ctx.fillStyle = MINT;
  ctx.font = 'bold 9px monospace';
  ctx.fillText('P / ENTER  RESUME     ·     M  AUDIO', w * 0.5, y + 104);
  ctx.fillStyle = FAINT;
  ctx.font = '8px monospace';
  ctx.fillText('BACKSPACE  RETURN TO FLIGHT LOG', w * 0.5, y + 121);
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Results                                                             */
/* ------------------------------------------------------------------ */

export function drawResults(ctx, w, h, game) {
  const time = game.time || 0;
  const wide = w >= 900;
  // No flat dim over the whole scene: the night stays alive at left, where
  // the courier rests on the water under the aurora, and the scrim only
  // deepens toward the flight log at right.
  const scrim = ctx.createLinearGradient(0, 0, w, 0);
  if (wide) {
    scrim.addColorStop(0, 'rgba(6,11,26,.08)');
    scrim.addColorStop(0.55, 'rgba(6,11,26,.22)');
    scrim.addColorStop(1, 'rgba(6,11,26,.58)');
  } else {
    scrim.addColorStop(0, 'rgba(6,11,26,.42)');
    scrim.addColorStop(1, 'rgba(6,11,26,.42)');
  }
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, w, h);

  const panelW = Math.min(378, w * 0.92);
  const panelH = Math.min(412, h - 44);
  const x = wide ? w - panelW - clamp(w * 0.036, 30, 54) : w * 0.5 - panelW / 2;
  const y = (h - panelH) / 2;
  const cx = x + panelW / 2;
  const k = panelH / 412; // vertical rhythm unit for shorter windows
  panel(ctx, x, y, panelW, panelH, 0.94);
  drawCrest(ctx, cx, y + 2, 0.8, time);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = GOLD;
  ctx.font = 'bold 9px monospace';
  ctx.fillText('P O S T A L   S E R V I C E   /   F L I G H T   L O G', cx, y + 38 * k);
  ctx.fillStyle = CREAM;
  ctx.font = 'bold 27px Georgia,serif';
  ctx.fillText('ROUTE COMPLETE', cx, y + 72 * k);
  ctx.fillStyle = 'rgba(183,226,212,.95)';
  ctx.font = '10px monospace';
  ctx.fillText(
    `${game.mission.route.name}  ·  LANTERN CIRCUIT CLOSED`, cx, y + 92 * k,
  );
  ctx.restore();

  // Earned stars as struck metal, the middle one raised, with a caption
  // that names the delivery rather than leaving the glyphs to speak alone.
  const stars = clamp(game.mission.stars ?? 3, 0, 3);
  [-1, 0, 1].forEach((slot, i) => {
    drawStar(
      ctx, cx + slot * 54, y + (slot === 0 ? 128 : 136) * k,
      slot === 0 ? 23 : 18, i < stars, time, i * 1.3,
    );
  });
  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = MINT;
  ctx.font = 'bold 8.5px monospace';
  const starWord = ['', 'ONE', 'TWO', 'THREE'][stars];
  ctx.fillText(
    stars ? `${starWord}-STAR DELIVERY` : 'ROUTE LOGGED, COURIER',
    cx, y + 170 * k,
  );
  ctx.restore();
  drawRule(ctx, cx, y + 184 * k, panelW * 0.38);

  // The ledger shows the real arithmetic: what you did, and what each line
  // paid, with dotted leaders to the figures.
  const b = game.mission.breakdown || {};
  const stops = game.mission.route.deliveries.length;
  const rows = [
    ['Lanterns delivered', `${game.mission.deliveries}/${stops}`, b.mail || 0],
    ['Golden ring passes', String(game.mission.ringCount || 0), b.rings || 0],
    ['Smooth landing', '', b.landing || 0],
    ...(b.style ? [['Style', '', b.style]] : []),
    ['Time bonus', formatTime(game.mission.elapsed), b.time || 0],
  ];
  const rowStep = rows.length > 4 ? 21 : 25;
  ctx.save();
  rows.forEach(([label, detail, points], i) => {
    const ry = y + (210 + i * rowStep) * k;
    const left = x + 36;
    const right = x + panelW - 36;
    ctx.font = '10.5px monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = BODY;
    ctx.fillText(label, left, ry);
    const labelEnd = left + ctx.measureText(label).width;
    ctx.font = 'bold 10.5px monospace';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffdc9e';
    const pointsText = `+${points.toLocaleString('en-US')}`;
    ctx.fillText(pointsText, right, ry);
    let figuresStart = right - ctx.measureText(pointsText).width;
    if (detail) {
      ctx.font = '10.5px monospace';
      ctx.fillStyle = MINT;
      ctx.fillText(detail, figuresStart - 14, ry);
      figuresStart -= 14 + ctx.measureText(detail).width;
    }
    ctx.fillStyle = 'rgba(205,222,210,.42)';
    for (let dx = labelEnd + 10; dx < figuresStart - 10; dx += 6) {
      ctx.fillRect(dx, ry - 2, 1.6, 1.6);
    }
  });
  ctx.restore();

  // Total on an inset brass plaque.
  const plaqueY = y + 306 * k;
  const plaqueH = 52 * k;
  ctx.save();
  const plaque = ctx.createLinearGradient(0, plaqueY, 0, plaqueY + plaqueH);
  plaque.addColorStop(0, 'rgba(58,42,22,.9)');
  plaque.addColorStop(0.5, 'rgba(34,28,20,.92)');
  plaque.addColorStop(1, 'rgba(18,16,14,.95)');
  ctx.fillStyle = plaque;
  ctx.beginPath();
  ctx.roundRect(x + 36, plaqueY, panelW - 72, plaqueH, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,206,134,.65)';
  ctx.lineWidth = 1.1;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,206,134,.25)';
  ctx.beginPath();
  ctx.roundRect(x + 39.5, plaqueY + 3.5, panelW - 79, plaqueH - 7, 6);
  ctx.stroke();
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,214,150,.85)';
  ctx.font = 'bold 8.5px monospace';
  ctx.fillText('TOTAL', x + 56, plaqueY + plaqueH / 2 - 3);
  ctx.fillText('SCORE', x + 56, plaqueY + plaqueH / 2 + 10);
  ctx.textAlign = 'right';
  ctx.shadowColor = 'rgba(255,196,100,.55)';
  ctx.shadowBlur = 12;
  const goldNum = ctx.createLinearGradient(0, plaqueY + 6, 0, plaqueY + plaqueH - 6);
  goldNum.addColorStop(0, '#fff6dd');
  goldNum.addColorStop(0.55, '#ffd98f');
  goldNum.addColorStop(1, GOLD_DEEP);
  ctx.fillStyle = goldNum;
  ctx.font = 'bold 30px Georgia,serif';
  ctx.fillText(
    game.mission.score.toLocaleString('en-US'),
    x + panelW - 56, plaqueY + plaqueH / 2 + 11,
  );
  ctx.restore();

  drawActionPill(ctx, cx, y + 386 * k, 'ENTER / SPACE  ·  FLY AGAIN', time);

  // Stamped across the corner, slightly crooked, the way the harbour clerk
  // would do it — the flight time is the cancellation date.
  drawPostmark(
    ctx, x + panelW - 2, y + 14, 38,
    'AURORA POSTAL • GOLDEN HOUR MAIL • CIRCUIT • ',
    'DELIVERED', formatTime(game.mission.elapsed),
    { rotation: 0.24, ink: 'rgba(240,138,112,.92)' },
  );
}

/* ------------------------------------------------------------------ */
/* Crash                                                               */
/* ------------------------------------------------------------------ */

export function drawCrash(ctx, w, h, game) {
  overlay(ctx, w, h, 0.55);
  const panelW = Math.min(360, w * 0.86);
  const x = w * 0.5 - panelW / 2;
  const y = h * 0.5 - 82;
  panel(ctx, x, y, panelW, 164, 0.94);

  ctx.save();
  // A tilted, dimmed lantern: the parcel that didn't make it.
  ctx.save();
  ctx.translate(w * 0.5, y + 26);
  ctx.rotate(0.38);
  ctx.globalAlpha = 0.75;
  ctx.fillStyle = '#c98a4a';
  ctx.beginPath();
  ctx.ellipse(0, 0, 9, 10.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,70,40,.7)';
  ctx.lineWidth = 0.8;
  for (const rx of [-5.5, 0, 5.5]) {
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.abs(rx) + 0.6, 10.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#8a2f3e';
  ctx.fillRect(-4.5, -13, 9, 3);
  ctx.fillRect(-4.5, 10, 9, 3);
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ff8d78';
  ctx.font = 'bold 21px Georgia,serif';
  ctx.fillText('A ROUGH LANDING', w * 0.5, y + 66);
  drawRule(ctx, w * 0.5, y + 76, panelW * 0.3);
  ctx.fillStyle = BODY;
  ctx.font = '9.5px monospace';
  ctx.fillText('The sea is kind to a seaplane. Catch your breath.', w * 0.5, y + 96);
  ctx.fillStyle = FAINT;
  ctx.font = '8.5px monospace';
  ctx.fillText('The harbour crew will tow you in — the mail can wait a minute.', w * 0.5, y + 112);
  ctx.restore();
  drawActionPill(ctx, w * 0.5, y + 138, 'SPACE  RECOVER     ·     ENTER  RETRY', game.time || 0);
}

// COLORS is part of the shared palette contract; referencing it here keeps
// the import meaningful for bundlers that tree-shake unused names.
void COLORS;
