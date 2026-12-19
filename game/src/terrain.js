/* ---------------------------------------------------------------------------
   terrain.js — "Archipelago at the edge of evening"

   A fully procedural Canvas2D backdrop for the flight game: a dusk island
   chain with a smoking volcano, a lighthouse sweeping twin beams, rice
   terraces, a village stringing its lights on, wind turbines on the ridge,
   a lit runway in forced perspective, aurora curtains and a glitter path
   under a low sun.

   Design priorities, in order:
     1. Screenshot first — the composition is tuned for a 1280x480 frame:
        sun low right-of-centre, volcano anchoring the left, lighthouse on
        the right edge, runway pulling the eye into the foreground.
     2. Performance — gradients are cached per-context, shadowBlur is used
        only for the sun / lamp / lava (three places), everything else is
        plain fills and strokes. No allocations inside per-frame loops
        beyond path commands.
     3. Determinism — every scatter (stars, trees, glitter, houses) comes
        from hash2(), so the world is identical on every load and only the
        animated phases (beams, smoke, water, birds) move with `time`.
   --------------------------------------------------------------------------- */
import { COLORS, hash2, lerp, clamp, rgba, paletteFor } from './palette.js';

const TAU = Math.PI * 2;

/* Sun position as a fraction of the frame — shared by sky, sea glitter and
   the warm rim light so every highlight agrees on where the light is. */
const SUN_X = 0.76;
const SUN_Y = 0.40;

/* --- gradient cache --------------------------------------------------------
   CanvasGradient objects belong to the context that created them, so cache
   per-context in a WeakMap; entries die with the canvas. Keyed by a string
   describing geometry + colours, which only changes on resize / season. */
const gradientCaches = new WeakMap();
function cachedGradient(ctx, key, build) {
  let cache = gradientCaches.get(ctx);
  if (!cache) { cache = new Map(); gradientCaches.set(ctx, cache); }
  let g = cache.get(key);
  if (!g) {
    if (cache.size > 24) cache.clear(); // resize storm guard
    g = build();
    cache.set(key, g);
  }
  return g;
}
function vGrad(ctx, key, y0, y1, stops) {
  return cachedGradient(ctx, key, () => {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    for (const [at, col] of stops) g.addColorStop(at, col);
    return g;
  });
}

/* Small drawing helpers ---------------------------------------------------- */
function ellipse(ctx, x, y, rx, ry, rot = 0, a0 = 0, a1 = TAU) {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(rx, 0.1), Math.max(ry, 0.1), rot, a0, a1);
}
function glowDot(ctx, x, y, r, inner, outer) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

/* ===========================================================================
   Scene assembly
   =========================================================================== */
export function drawTerrain(ctx, w, h, time, plane, mission, scene = 'flight') {
  // The chase camera drifts with heading, pitch and altitude. Each scene uses
  // that drift differently so a live flight never feels like a static card.
  const headingDrift = ((plane?.heading || 0) - (scene === 'dusk' ? 218 : 42));
  const cameraX = clamp(headingDrift * 1.35 + Math.sin(time * 0.17) * 5, -72, 72);
  const cameraY = clamp((plane?.pitch || 0) * -2.5 + ((plane?.altitude || 1400) - 1400) * -0.012, -32, 32);
  if (scene === 'ring') {
    drawRingWorld(ctx, w, h, time, plane, mission, cameraX, cameraY);
    return;
  }
  if (scene === 'landing') {
    drawLandingWorld(ctx, w, h, time, plane, mission, cameraX, cameraY);
    return;
  }
  if (scene === 'dusk') {
    drawNightWorld(ctx, w, h, time, plane, mission, cameraX, cameraY);
    return;
  }
  drawFlightWorld(ctx, w, h, time, plane, mission, cameraX, cameraY, scene === 'title');
}

function drawFlightWorld(ctx, w, h, time, plane, mission, cameraX, cameraY, title = false) {
  /* Staged for the 1280x480 frame: the aircraft sits centre-left around
     (0.38w, 0.66h), so the scenery frames it instead of hiding behind it —
     volcano anchoring the far left, a big cliff island cropped by the
     bottom-left corner, the lit village island answering it on the right,
     and the lantern route arcing from the nose through a distant ring
     halo on the horizon to that village. Fog bands between the depth
     rows keep the rows from reading as stickers on one flat sea. */
  const horizon = h * (title ? 0.49 : 0.43) + cameraY * 0.16;
  const seaH = h - horizon;
  drawSky(ctx, w, h, time, 'sunset');
  ctx.save();
  ctx.translate(cameraX * 0.12, cameraY * 0.12);
  drawDistantIslands(ctx, w, h, horizon, time);
  ctx.restore();
  drawSea(ctx, w, h, horizon, time, plane);
  drawIslandFoam(ctx, w, horizon, time);
  // Far row: hazy islets and the volcano, small and blue with distance.
  ctx.save();
  ctx.translate(cameraX * 0.2, cameraY * 0.18);
  drawIsland(ctx, w * 0.36, horizon + seaH * 0.10, w * 0.055, seaH * 0.085, 19, time);
  drawIsland(ctx, w * 0.58, horizon + seaH * 0.07, w * 0.042, seaH * 0.065, 63, time);
  drawVolcano(ctx, w * 0.085, horizon + h * 0.055, h * (title ? 0.40 : 0.34), time);
  drawLighthouse(ctx, w * 0.955, horizon + h * 0.045, h * 0.19, time);
  ctx.restore();
  drawSeaFog(ctx, w, horizon + seaH * 0.14, h * 0.045, time, 0.30);
  // Mid row: terraced islands either side of the sun's glitter path.
  ctx.save();
  ctx.translate(cameraX * 0.38, cameraY * 0.3);
  drawIsland(ctx, w * 0.20, horizon + seaH * 0.34, w * 0.085, seaH * 0.17, 31, time);
  drawIsland(ctx, w * 0.64, horizon + seaH * 0.30, w * 0.070, seaH * 0.14, 54, time);
  ctx.restore();
  drawBoats(ctx, w, horizon, time);
  drawSeaFog(ctx, w, horizon + seaH * 0.46, h * 0.055, time + 40, 0.20);
  // Near row: the two hero islands, big enough to show cliffs and beach.
  ctx.save();
  ctx.translate(cameraX * 0.55, cameraY * 0.42);
  drawIsland(ctx, w * 0.085, horizon + seaH * 0.88, w * 0.175, seaH * 0.34, 88, time);
  drawIsland(ctx, w * 0.865, horizon + seaH * 0.52, w * 0.150, seaH * 0.28, 77, time);
  drawVillage(ctx, w * 0.865, horizon + seaH * 0.40, h * 0.24, time);
  drawHarbour(ctx, w * 0.745, horizon + seaH * 0.72, time);
  ctx.restore();
  if (title) {
    ctx.save();
    ctx.translate(cameraX * 0.25, cameraY * 0.4);
    drawRunway(ctx, w, h, horizon, 'title', mission);
    ctx.restore();
  }
  // The route itself: lanterns leaving the nose, shrinking with distance,
  // through the next ring's halo low on the horizon, home to the village.
  drawDistantRingHalo(ctx, w * 0.665, horizon - h * 0.055, h * 0.075, time);
  drawLanternGuideLine(ctx, w * 0.465, h * 0.60, w * 0.855, horizon + seaH * 0.36, time,
    w * 0.665, horizon - h * 0.055);
  drawBirds(ctx, w, h, time);
  // Foreground cloud sea below the aircraft — the strongest depth cue in
  // the frame, so it comes last and catches the sun on its upper rims.
  drawForegroundClouds(ctx, w, h, time, title ? 0.75 : 1);
  drawEdgeAtmosphere(ctx, w, h, horizon, time);
}

/* Low fog drifting between depth rows: long translucent wisps, densest
   where the sun hits them, so distant islands sit IN the air. */
function drawSeaFog(ctx, w, y, thick, time, alpha) {
  ctx.save();
  for (let i = 0; i < 9; i++) {
    const span = w + 360;
    const x = ((i * 197 + time * (6 + i % 3 * 3)) % span + span) % span - 180;
    const cy = y + (hash2(i, 17, 5) - 0.5) * thick * 1.2;
    const rx = w * (0.10 + hash2(i, 17, 9) * 0.13);
    const sunWarm = 1 - Math.min(1, Math.abs(x - w * SUN_X) / (w * 0.6));
    const g = ctx.createRadialGradient(x, cy, 0, x, cy, rx);
    g.addColorStop(0, `rgba(${215 + sunWarm * 40 | 0},${195 + sunWarm * 20 | 0},${200 - sunWarm * 30 | 0},${alpha})`);
    g.addColorStop(1, 'rgba(220,200,205,0)');
    ctx.save();
    ctx.translate(x, cy); ctx.scale(1, thick / rx); ctx.translate(-x, -cy);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, cy, rx, 0, TAU); ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/* The next ring, far away: a small halo of lantern dots low on the horizon
   with a soft bloom, so the route reads as a journey, not decoration. */
function drawDistantRingHalo(ctx, cx, cy, r, time) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const pulse = 0.8 + 0.2 * Math.sin(time * 1.8);
  glowDot(ctx, cx, cy, r * 2.2 * pulse, 'rgba(255,205,120,.30)', 'rgba(255,180,90,0)');
  ctx.strokeStyle = 'rgba(255,222,160,.75)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.ellipse(cx, cy, r * 1.25, r * 0.92, -0.05, 0, TAU); ctx.stroke();
  ctx.strokeStyle = 'rgba(110,235,215,.65)'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.ellipse(cx, cy, r * 0.95, r * 0.70, -0.05, 0, TAU); ctx.stroke();
  for (let i = 0; i < 14; i++) {
    const a = i / 14 * TAU + time * 0.15;
    const x = cx + Math.cos(a) * r * 1.25, y = cy + Math.sin(a) * r * 0.92;
    glowDot(ctx, x, y, 8, 'rgba(255,220,150,.9)', 'rgba(255,180,90,0)');
    ctx.fillStyle = '#ffe9b8';
    ctx.beginPath(); ctx.arc(x, y, 1.8, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

/* Puffy cloud sea below the aircraft. Each puff is a cluster of discs —
   violet shadow belly, peach body, near-white crown — with a hot orange
   rim arc on the sun side. Clusters hug the bottom corners and a thinner
   wisp layer crosses behind the plane, leaving the centre readable. */
function drawForegroundClouds(ctx, w, h, time, strength = 1) {
  const puff = (x, y, s, seed, a) => {
    for (let i = 0; i < 7; i++) {
      const px = x + (hash2(i, seed, 3) - 0.5) * s * 1.7;
      const py = y + (hash2(i, seed, 7) - 0.5) * s * 0.42;
      const r = s * (0.34 + hash2(i, seed, 11) * 0.30);
      // shadow belly, dropped and violet
      let g = ctx.createRadialGradient(px, py + r * 0.35, 0, px, py + r * 0.35, r);
      g.addColorStop(0, `rgba(86,72,118,${0.55 * a})`);
      g.addColorStop(1, 'rgba(86,72,118,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(px, py + r * 0.35, r * 1.25, r * 0.72, 0, 0, TAU); ctx.fill();
      // peach body lit from above-right
      g = ctx.createRadialGradient(px + r * 0.3, py - r * 0.35, 0, px, py, r * 1.15);
      g.addColorStop(0, `rgba(255,228,196,${0.95 * a})`);
      g.addColorStop(0.45, `rgba(250,192,158,${0.85 * a})`);
      g.addColorStop(0.8, `rgba(196,138,146,${0.55 * a})`);
      g.addColorStop(1, 'rgba(160,120,150,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(px, py, r * 1.25, r * 0.78, 0, 0, TAU); ctx.fill();
      // hot orange rim where the low sun grazes the crown
      ctx.strokeStyle = `rgba(255,170,95,${0.85 * a})`;
      ctx.lineWidth = Math.max(1.4, r * 0.09);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.ellipse(px, py, r * 1.12, r * 0.68, 0, Math.PI * 1.55, Math.PI * 2.02);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,230,185,${0.9 * a})`;
      ctx.lineWidth = Math.max(1, r * 0.045);
      ctx.beginPath();
      ctx.ellipse(px, py, r * 1.08, r * 0.64, 0, Math.PI * 1.68, Math.PI * 1.95);
      ctx.stroke();
    }
  };
  const drift = Math.sin(time * 0.10) * w * 0.008;
  ctx.save();
  // thin mid wisps first, behind everything near
  puff(w * 0.32 + drift * 0.5, h * 0.86, h * 0.17, 41, 0.75 * strength);
  puff(w * 0.66 - drift * 0.5, h * 0.90, h * 0.19, 53, 0.8 * strength);
  // hero banks cropping out of the bottom corners
  puff(w * 0.02 + drift, h * 0.97, h * 0.32, 7, strength);
  puff(w * 0.22 + drift, h * 1.06, h * 0.24, 13, strength);
  puff(w * 0.98 - drift, h * 0.98, h * 0.33, 29, strength);
  puff(w * 0.80 - drift, h * 1.08, h * 0.22, 37, strength);
  ctx.restore();
}

function drawRingWorld(ctx, w, h, time, plane, mission, cameraX, cameraY) {
  const horizon = h * 0.49 + cameraY * 0.12;
  drawSky(ctx, w, h, time, 'dusk');
  // Teal and violet wash pushes this encounter into a different time of day.
  const duskWash = ctx.createLinearGradient(0, 0, 0, h * 0.68);
  duskWash.addColorStop(0, 'rgba(18,28,75,.58)');
  duskWash.addColorStop(0.55, 'rgba(25,101,112,.24)');
  duskWash.addColorStop(1, 'rgba(10,28,58,0)');
  ctx.fillStyle = duskWash; ctx.fillRect(0, 0, w, h * 0.72);
  drawSea(ctx, w, h, horizon, time, plane);
  ctx.save();
  ctx.translate(cameraX * 0.35, cameraY * 0.28);
  drawPeakIsland(ctx, w * 0.13, horizon + h * 0.10, w * 0.19, h * 0.36, -1, time);
  drawPeakIsland(ctx, w * 0.88, horizon + h * 0.09, w * 0.20, h * 0.37, 1, time);
  drawIsland(ctx, w * 0.55, horizon + h * 0.34, w * 0.21, h * 0.17, 66, time);
  ctx.restore();
  /* Dusk wash over the land, then the festival village burning bright
     directly under the ring — the ring is strung over somewhere worth
     flying to, and the warm mass below balances the glow above. */
  const landWash = ctx.createLinearGradient(0, horizon - h * 0.10, 0, h);
  landWash.addColorStop(0, 'rgba(16,24,64,.18)');
  landWash.addColorStop(1, 'rgba(10,16,48,.42)');
  ctx.fillStyle = landWash;
  ctx.fillRect(0, horizon - h * 0.10, w, h - horizon + h * 0.10);
  ctx.save();
  ctx.translate(cameraX * 0.35, cameraY * 0.28);
  drawFestivalVillage(ctx, w * 0.55, horizon + h * 0.26, h * 0.34, time);
  drawFestivalVillage(ctx, w * 0.14, horizon + h * 0.16, h * 0.17, time + 9);
  drawFestivalVillage(ctx, w * 0.89, horizon + h * 0.15, h * 0.18, time + 19);
  ctx.restore();
  drawBoats(ctx, w, horizon, time);
  // Guy-lines from the peaks: the ring is moored, not floating by magic.
  ctx.save();
  ctx.strokeStyle = 'rgba(220,215,200,.4)'; ctx.lineWidth = 1.2;
  for (const [ax, ay, bx, by] of [
    [w * 0.20, horizon - h * 0.13, w * 0.42, h * 0.30],
    [w * 0.20, horizon - h * 0.13, w * 0.44, h * 0.52],
    [w * 0.82, horizon - h * 0.14, w * 0.68, h * 0.30],
    [w * 0.82, horizon - h * 0.14, w * 0.66, h * 0.52],
  ]) {
    ctx.beginPath(); ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo((ax + bx) / 2, Math.max(ay, by) + h * 0.03, bx, by);
    ctx.stroke();
  }
  ctx.restore();
  /* THE RING — centre locked at exactly (0.55w, 0.40h), no camera drift,
     so the aircraft can be staged against a known target. Outer lantern
     ellipse is 0.155w x 0.275h (about 397x264 px in a 1280x480 frame). */
  drawLanternRing(ctx, w * 0.55, h * 0.40, h * 0.275, time, w);
  // Lantern trail the courier has flown, curving up into the ring's mouth.
  drawRingApproachDots(ctx, w * 0.06, h * 0.86, w * 0.50, h * 0.47, time);
  drawSkyLanterns(ctx, w, h, horizon, time);
  drawBirds(ctx, w, h, time);
  drawEdgeAtmosphere(ctx, w, h, horizon, time);
}

function drawLandingWorld(ctx, w, h, time, plane, mission, cameraX, cameraY) {
  /* Final approach, composed like a film still: the runway owns the
     foreground centre (centreline at 0.54w, exactly under the aircraft),
     cliff islands and the harbour frame it, and everything that says
     "landing" is big enough to read at thumbnail size — threshold piano
     keys, converging edge lights, PAPI, windsock, waving villagers. */
  const horizon = h * 0.38 + cameraY * 0.12;
  drawSky(ctx, w, h, time, 'sunset');
  const warm = ctx.createLinearGradient(0, 0, 0, h);
  warm.addColorStop(0, 'rgba(106,44,67,.18)');
  warm.addColorStop(0.48, 'rgba(232,132,83,.16)');
  warm.addColorStop(1, 'rgba(255,181,104,.10)');
  ctx.fillStyle = warm; ctx.fillRect(0, 0, w, h);
  drawSea(ctx, w, h, horizon, time, plane);
  ctx.save();
  ctx.translate(cameraX * 0.15, cameraY * 0.18);
  drawDistantIslands(ctx, w, h, horizon, time);
  drawVolcano(ctx, w * 0.07, horizon + h * 0.04, h * 0.30, time);
  drawLighthouse(ctx, w * 0.945, horizon + h * 0.035, h * 0.18, time);
  ctx.restore();
  // Side islands cropped by the frame edges — near, dark, framing.
  drawIsland(ctx, w * 0.055, horizon + h * 0.42, w * 0.165, h * 0.20, 12, time);
  drawIsland(ctx, w * 0.955, horizon + h * 0.38, w * 0.155, h * 0.19, 42, time);
  drawVillage(ctx, w * 0.93, horizon + h * 0.28, h * 0.20, time);
  drawBoats(ctx, w, horizon, time);
  // The strip itself, undrifted so it stays glued under the aircraft.
  drawRunway(ctx, w, h, horizon, 'landing', mission, time);
  drawLandingDock(ctx, w * 0.875, h * 0.775, h * 0.27, time);
  drawLandingSpray(ctx, w * 0.285, h * 0.94, time);
  drawLandingSpray(ctx, w * 0.795, h * 0.96, time + 7);
  drawBirds(ctx, w, h, time);
  drawEdgeAtmosphere(ctx, w, h, horizon, time);
}

function drawNightWorld(ctx, w, h, time, plane, mission, cameraX, cameraY) {
  /* The festival night, and the backdrop the complete panel floats over.
     Aurora silk owns the upper half, the moon lights its own silver path
     on the water, and below, dark island silhouettes carry dense lantern
     villages whose light pools and reflects. Sky lanterns rise from the
     villages to tie the two halves together. */
  const horizon = h * 0.56 + cameraY * 0.1;
  const sky = ctx.createLinearGradient(0, 0, 0, horizon + h * 0.06);
  sky.addColorStop(0, '#070b2c'); sky.addColorStop(0.38, '#16204e');
  sky.addColorStop(0.72, '#2c2c63'); sky.addColorStop(0.92, '#5a4070');
  sky.addColorStop(1, '#a0686d');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, w, horizon + h * 0.08);
  drawStars(ctx, w, h, time, true);
  drawAurora(ctx, w, h, time, true);
  drawMoon(ctx, w * 0.735, h * 0.175, h * 0.082);
  // Far ranges as near-black silhouettes under the glow.
  ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = '#141c3e';
  ctx.beginPath();
  ctx.moveTo(-8, horizon + 6);
  for (let x = -8; x <= w + 8; x += 10) {
    ctx.lineTo(x, horizon - Math.abs(Math.sin(x * 0.0045 + 2)) * h * 0.075
      - Math.sin(x * 0.013) * h * 0.018);
  }
  ctx.lineTo(w + 8, horizon + 6);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(120,240,210,.35)'; ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let x = -8; x <= w + 8; x += 10) {
    const y = horizon - Math.abs(Math.sin(x * 0.0045 + 2)) * h * 0.075
      - Math.sin(x * 0.013) * h * 0.018;
    if (x === -8) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
  drawSea(ctx, w, h, horizon, time, plane, 'night');
  // Islands, then a night wash over them, then the lights on top of the wash.
  ctx.save();
  ctx.translate(cameraX * 0.25, cameraY * 0.2);
  drawIsland(ctx, w * 0.13, horizon + h * 0.17, w * 0.175, h * 0.17, 23, time);
  drawIsland(ctx, w * 0.50, horizon + h * 0.09, w * 0.115, h * 0.11, 49, time);
  drawIsland(ctx, w * 0.84, horizon + h * 0.20, w * 0.19, h * 0.19, 88, time);
  drawLighthouse(ctx, w * 0.645, horizon + h * 0.05, h * 0.17, time);
  ctx.restore();
  const wash = ctx.createLinearGradient(0, horizon - h * 0.06, 0, h);
  wash.addColorStop(0, 'rgba(10,16,48,.30)');
  wash.addColorStop(0.35, 'rgba(9,14,44,.58)');
  wash.addColorStop(1, 'rgba(7,10,34,.66)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, horizon - h * 0.06, w, h - horizon + h * 0.06);
  ctx.save();
  ctx.translate(cameraX * 0.25, cameraY * 0.2);
  drawFestivalVillage(ctx, w * 0.13, horizon + h * 0.10, h * 0.30, time);
  drawFestivalVillage(ctx, w * 0.50, horizon + h * 0.045, h * 0.20, time + 13);
  drawFestivalVillage(ctx, w * 0.84, horizon + h * 0.115, h * 0.36, time + 27);
  ctx.restore();
  drawSkyLanterns(ctx, w, h, horizon, time);
  drawEdgeAtmosphere(ctx, w, h, horizon, time);
}

/* Paper sky lanterns released from the villages, climbing and shrinking
   into the aurora — the festival's answer to the lights overhead. */
function drawSkyLanterns(ctx, w, h, horizon, time) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 42; i++) {
    const t = (hash2(i, 43, 3) + time * 0.008 * (0.6 + hash2(i, 43, 5))) % 1;
    const fromX = [0.13, 0.50, 0.84][i % 3] * w + (hash2(i, 43, 7) - 0.5) * w * 0.14;
    const x = fromX + t * w * 0.10 + Math.sin(time * 0.7 + i * 2.3) * (4 + t * 14);
    const y = horizon + h * 0.10 - t * h * 0.62;
    const s = (1 - t * 0.72) * h * 0.0125 + 1.2;
    const flicker = 0.8 + 0.2 * Math.sin(time * 3.4 + i * 2.9);
    glowDot(ctx, x, y, s * 3.4, `rgba(255,196,115,${0.65 * flicker})`, 'rgba(255,170,90,0)');
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = i % 5 === 4 ? '#a8f0e2' : '#ffcf8a';
    ctx.beginPath();
    ctx.moveTo(x - s * 0.7, y + s * 0.8);
    ctx.quadraticCurveTo(x - s, y - s * 0.4, x, y - s);
    ctx.quadraticCurveTo(x + s, y - s * 0.4, x + s * 0.7, y + s * 0.8);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff3d0';
    ctx.beginPath(); ctx.ellipse(x, y + s * 0.35, s * 0.34, s * 0.42, 0, 0, TAU); ctx.fill();
    ctx.globalCompositeOperation = 'lighter';
  }
  ctx.restore();
}

function drawPeakIsland(ctx, x, y, rx, ry, side, time) {
  ctx.save();
  ctx.fillStyle = side < 0 ? '#233d59' : '#29465a';
  ctx.beginPath();
  ctx.moveTo(x - rx, y + ry * 0.55);
  ctx.lineTo(x - rx * 0.45, y - ry * 0.16);
  ctx.lineTo(x - rx * 0.12, y - ry * 0.74);
  ctx.lineTo(x + rx * 0.2, y - ry * 0.34);
  ctx.lineTo(x + rx, y + ry * 0.55);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(113,210,177,.22)';
  ctx.beginPath(); ctx.moveTo(x - rx * .45, y - ry * .12); ctx.lineTo(x - rx * .12, y - ry * .74); ctx.lineTo(x + rx * .2, y - ry * .34); ctx.lineTo(x + rx * .12, y + ry * .10); ctx.closePath(); ctx.fill();
  for (let i = 0; i < 9; i++) {
    const lx = x + (hash2(i, side, 88) - .5) * rx * 1.3;
    const ly = y + (hash2(i, side, 92) - .35) * ry * .34;
    glowDot(ctx, lx, ly, 7, 'rgba(255,213,123,.8)', 'rgba(255,213,123,0)');
    ctx.fillStyle = '#ffd782'; ctx.fillRect(lx - 1, ly - 1, 2, 2);
  }
  ctx.restore();
}

function drawLanternGuideLine(ctx, x0, y0, x1, y1, time, viaX, viaY) {
  /* The lantern route: a cubic arc from the aircraft's nose, climbing
     through the distant ring halo (viaX, viaY) and settling onto the
     village. Lanterns are real little paper lanterns near the plane and
     shrink to sparks with distance; a bright pulse runs the line so the
     eye follows the journey. Without a via point it falls back to a
     simple rising arc. */
  const vx = viaX ?? (x0 + x1) / 2, vy = viaY ?? Math.min(y0, y1) - 60;
  const c1x = x0 + (vx - x0) * 0.45, c1y = y0 - (y0 - vy) * 0.15;
  const c2x = vx + (x1 - vx) * 0.10, c2y = vy - Math.abs(y1 - vy) * 0.10;
  const at = (t) => {
    const u = 1 - t;
    return [
      u * u * u * x0 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x1,
      u * u * u * y0 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y1,
    ];
  };
  ctx.save();
  // soft underglow, then the dashed thread the lanterns hang from
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = 'rgba(255,190,105,.16)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.bezierCurveTo(c1x, c1y, c2x, c2y, x1, y1); ctx.stroke();
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = 'rgba(255,222,170,.55)'; ctx.lineWidth = 1.4; ctx.setLineDash([2, 7]);
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.bezierCurveTo(c1x, c1y, c2x, c2y, x1, y1); ctx.stroke();
  ctx.setLineDash([]);
  const pulseT = (time * 0.07) % 1;
  for (let i = 0; i < 19; i++) {
    const t = 0.035 + (i / 18) * 0.94;
    const [x, y] = at(t);
    const bob = Math.sin(time * 1.6 + i * 1.3) * 2.2;
    const near = 1 - t;                                   // 1 at the nose
    const s = 2.0 + near * near * 6.5;                    // lantern size
    const hot = Math.max(0, 1 - Math.abs(t - pulseT) * 6); // travelling pulse
    glowDot(ctx, x, y + bob, s * (2.6 + hot * 2),
      `rgba(255,214,135,${0.55 + hot * 0.4})`, 'rgba(255,180,90,0)');
    if (s > 3.4) { // near lanterns get a body, ribs and a tassel
      ctx.save(); ctx.translate(x, y + bob);
      ctx.fillStyle = i % 4 === 3 ? '#7fe8d8' : '#ffd77d';
      ctx.strokeStyle = 'rgba(140,80,55,.8)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(0, 0, s * 0.72, s, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(160,95,60,.55)';
      for (const f of [-0.45, 0, 0.45]) {
        ctx.beginPath(); ctx.ellipse(0, 0, Math.abs(f) * s * 0.72 + 0.6, s, 0, 0, TAU); ctx.stroke();
      }
      ctx.fillStyle = '#fff3c7';
      ctx.beginPath(); ctx.ellipse(-s * 0.2, -s * 0.25, s * 0.22, s * 0.42, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(200,90,70,.9)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(0, s); ctx.lineTo(Math.sin(time * 2 + i) * 2, s * 1.55); ctx.stroke();
      ctx.restore();
    } else {
      ctx.fillStyle = '#ffe9b8';
      ctx.beginPath(); ctx.arc(x, y + bob, s * 0.55, 0, TAU); ctx.fill();
    }
  }
  ctx.restore();
}

function drawLanternRing(ctx, cx, cy, ry, time, w) {
  /* The golden ring as a destination, not a hoop: a bloom of light bursting
     from the centre with slow rays and drifting sparks, a teal inner ring
     for colour contrast against all that gold, then the big paper lanterns
     themselves on a bamboo frame. ry is the vertical radius; the ellipse
     is much rounder than the old squashed version because the chase camera
     looks nearly straight through it. */
  const rx = w ? w * 0.155 : ry * 1.5;
  ctx.save();
  // --- centre burst ------------------------------------------------------
  ctx.globalCompositeOperation = 'lighter';
  const breathe = 0.9 + 0.1 * Math.sin(time * 1.7);
  glowDot(ctx, cx, cy, ry * 2.5 * breathe, 'rgba(255,200,110,.30)', 'rgba(255,180,90,0)');
  glowDot(ctx, cx, cy, ry * 1.35 * breathe, 'rgba(255,222,155,.55)', 'rgba(255,200,120,0)');
  glowDot(ctx, cx, cy, ry * 0.50, 'rgba(255,246,215,.62)', 'rgba(255,230,180,0)');
  // slow god-rays turning behind the lanterns
  for (let i = 0; i < 14; i++) {
    const a = i / 14 * TAU + time * 0.06;
    const len = ry * (1.5 + 0.5 * Math.sin(time * 0.9 + i * 2.4));
    const spread = 0.055 + 0.03 * Math.sin(i * 3.7);
    const g = ctx.createLinearGradient(cx, cy,
      cx + Math.cos(a) * len * 1.4, cy + Math.sin(a) * len);
    g.addColorStop(0, 'rgba(255,226,165,.24)');
    g.addColorStop(1, 'rgba(255,200,120,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a - spread) * len * 1.4, cy + Math.sin(a - spread) * len);
    ctx.lineTo(cx + Math.cos(a + spread) * len * 1.4, cy + Math.sin(a + spread) * len);
    ctx.closePath(); ctx.fill();
  }
  // sparks spiralling out of the mouth of the ring
  for (let i = 0; i < 56; i++) {
    const t = (hash2(i, 51, 3) + time * 0.05) % 1;
    const a = hash2(i, 51, 5) * TAU + t * 1.4;
    const x = cx + Math.cos(a) * rx * t * 1.06;
    const y = cy + Math.sin(a) * ry * t * 1.06;
    const tw = 0.6 + 0.4 * Math.sin(time * 4 + i * 2.7);
    ctx.fillStyle = i % 4 ? `rgba(255,232,180,${(1 - t * 0.5) * tw})`
      : `rgba(150,245,230,${(1 - t * 0.5) * tw})`;
    const s = 1.4 + (1 - t) * 2.2;
    ctx.fillRect(x - s / 2, y - s / 2, s, s);
    if (i % 6 === 0) { // star cross on the brightest sparks
      ctx.fillRect(x - s * 2.4, y - 0.6, s * 4.8, 1.2);
      ctx.fillRect(x - 0.6, y - s * 2.4, 1.2, s * 4.8);
    }
  }
  ctx.globalCompositeOperation = 'source-over';
  // --- teal inner ring: the colour contrast ------------------------------
  ctx.globalCompositeOperation = 'lighter';
  for (const [f, lw, a] of [[0.80, 9, 0.20], [0.80, 3.4, 0.85], [0.80, 1.4, 1]]) {
    ctx.strokeStyle = `rgba(90,240,225,${a})`;
    ctx.lineWidth = lw;
    ctx.beginPath(); ctx.ellipse(cx, cy, rx * f, ry * f, -0.03, 0, TAU); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(190,255,248,.9)'; ctx.lineWidth = 1.2;
  ctx.setLineDash([3, 10]); ctx.lineDashOffset = -time * 26;
  ctx.beginPath(); ctx.ellipse(cx, cy, rx * 0.70, ry * 0.70, -0.03, 0, TAU); ctx.stroke();
  ctx.setLineDash([]);
  for (let i = 0; i < 24; i++) {               // teal orbs chasing round it
    const a = i / 24 * TAU - time * 0.22;
    const x = cx + Math.cos(a) * rx * 0.80, y = cy + Math.sin(a) * ry * 0.80;
    const pulse = 0.7 + 0.3 * Math.sin(time * 3.4 - i * 0.9);
    glowDot(ctx, x, y, 13 * pulse, `rgba(95,245,230,${0.8 * pulse})`, 'rgba(95,245,230,0)');
    ctx.fillStyle = '#c8fff6';
    ctx.beginPath(); ctx.arc(x, y, 2.6 * pulse + 1, 0, TAU); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  // --- bamboo frame + pennant bunting ------------------------------------
  ctx.strokeStyle = 'rgba(120,88,62,.95)'; ctx.lineWidth = 4.5;
  ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, -0.03, 0, TAU); ctx.stroke();
  ctx.strokeStyle = 'rgba(226,190,140,.9)'; ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.ellipse(cx, cy - 2, rx, ry, -0.03, 0, TAU); ctx.stroke();
  const flagCols = ['#e8765a', '#3fc8b8', '#ffd77d', '#b45a7a', '#7a9ae8'];
  for (let i = 0; i < 36; i++) {
    const a = i / 36 * TAU + 0.09;
    if (Math.sin(a) > 0.55) continue;          // keep the mouth's floor clear
    const x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry;
    const flutter = Math.sin(time * 4.2 + i * 1.8) * 4;
    ctx.fillStyle = flagCols[i % flagCols.length];
    ctx.beginPath();
    ctx.moveTo(x - 6, y);
    ctx.lineTo(x + 6, y);
    ctx.lineTo(x + flutter, y + 15 + Math.abs(flutter));
    ctx.closePath(); ctx.fill();
  }
  // --- the lanterns --------------------------------------------------------
  for (let i = 0; i < 30; i++) {
    const a = i / 30 * TAU + time * 0.03;
    const x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry;
    const pulse = 0.82 + 0.18 * Math.sin(time * 3 + i * 1.3);
    const s = ry * 0.105 * (0.88 + 0.12 * Math.sin(i * 2.6));   // ~14px at 480p
    glowDot(ctx, x, y, s * 3.4 * pulse, `rgba(255,196,100,${0.72 * pulse})`, 'rgba(255,160,70,0)');
    ctx.save(); ctx.translate(x, y);
    ctx.rotate(Math.sin(time * 1.6 + i * 1.7) * 0.07);
    const body = ctx.createRadialGradient(-s * 0.25, -s * 0.3, 0, 0, 0, s * 1.2);
    body.addColorStop(0, '#fff3c7');
    body.addColorStop(0.5, '#ffd77d');
    body.addColorStop(1, '#e8975a');
    ctx.fillStyle = body;
    ctx.strokeStyle = 'rgba(140,80,55,.9)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(0, 0, s * 0.76, s, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(170,100,62,.6)'; ctx.lineWidth = 1;
    for (const f of [0.38, 0.72]) {
      ctx.beginPath(); ctx.ellipse(0, 0, s * 0.76 * f, s, 0, 0, TAU); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(0, s); ctx.stroke();
    ctx.fillStyle = '#8c4a3a';                  // caps and tassel
    ctx.fillRect(-s * 0.30, -s * 1.10, s * 0.60, s * 0.16);
    ctx.fillRect(-s * 0.30, s * 0.96, s * 0.60, s * 0.14);
    ctx.strokeStyle = '#c25a4a'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    for (let k = -1; k <= 1; k++) {
      ctx.beginPath();
      ctx.moveTo(k * s * 0.12, s * 1.1);
      ctx.quadraticCurveTo(k * s * 0.2 + Math.sin(time * 3 + i) * 2, s * 1.4,
        k * s * 0.26 + Math.sin(time * 3 + i + k) * 3.4, s * 1.72);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

function drawRingApproachDots(ctx, x0, y0, x1, y1, time) {
  ctx.save(); ctx.strokeStyle = 'rgba(126,234,210,.36)'; ctx.lineWidth = 2; ctx.setLineDash([4, 8]);
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo((x0+x1)/2, y0-35, x1, y1); ctx.stroke(); ctx.setLineDash([]);
  for (let i=0;i<11;i++) { const t=(i+(time*.12%1))/11; const x=x0+(x1-x0)*t; const y=y0-(Math.sin(t*Math.PI)*35); glowDot(ctx,x,y,6,'rgba(118,245,212,.8)','rgba(118,245,212,0)'); ctx.fillStyle='#a4ffe0'; ctx.fillRect(x-1,y-1,2,2); }
  ctx.restore();
}

function drawMoon(ctx, x, y, r) {
  /* A moon that lights the scene instead of hanging grey in it: layered
     halo, bright disc with maria and craters, a lit limb, and thin cloud
     wisps crossing in front so it sits in the sky. */
  glowDot(ctx, x, y, r * 4.6, 'rgba(190,205,255,.22)', 'rgba(190,205,255,0)');
  glowDot(ctx, x, y, r * 2.2, 'rgba(220,230,255,.45)', 'rgba(220,230,255,0)');
  ctx.save();
  ctx.shadowColor = 'rgba(225,235,255,.9)'; ctx.shadowBlur = 30;
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r * 1.15);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.55, '#eef1ff');
  g.addColorStop(0.88, '#c9d2ee');
  g.addColorStop(1, '#a9b4d8');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.clip();
  ctx.fillStyle = 'rgba(150,162,200,.38)';              // maria
  for (const [ox, oy, rx, ry, rot] of [
    [-0.32, -0.28, 0.34, 0.26, 0.5], [0.18, -0.42, 0.26, 0.20, -0.3],
    [0.38, 0.05, 0.30, 0.34, 0.2], [-0.08, 0.18, 0.22, 0.18, 0.8],
    [-0.45, 0.35, 0.20, 0.16, -0.4], [0.30, 0.48, 0.18, 0.14, 0.3],
  ]) {
    ctx.beginPath(); ctx.ellipse(x + ox * r, y + oy * r, rx * r, ry * r, rot, 0, TAU); ctx.fill();
  }
  for (let i = 0; i < 16; i++) {                        // craters, lit rims
    const a = hash2(i, 31, 3) * TAU, d = Math.sqrt(hash2(i, 31, 5)) * r * 0.85;
    const cx = x + Math.cos(a) * d, cy = y + Math.sin(a) * d;
    const cr = r * (0.035 + hash2(i, 31, 7) * 0.07);
    ctx.fillStyle = 'rgba(140,152,195,.5)';
    ctx.beginPath(); ctx.arc(cx, cy, cr, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(cx, cy, cr, Math.PI * 0.9, Math.PI * 1.7); ctx.stroke();
  }
  const limb = ctx.createRadialGradient(x, y, r * 0.72, x, y, r);
  limb.addColorStop(0, 'rgba(120,130,175,0)');
  limb.addColorStop(1, 'rgba(120,130,175,.35)');
  ctx.fillStyle = limb; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.restore();
  // cloud wisps drifting across the disc
  ctx.fillStyle = 'rgba(38,40,78,.28)';
  for (const [oy, len, thick] of [[0.45, 1.7, 0.10], [-0.65, 1.3, 0.07]]) {
    ctx.beginPath();
    ctx.ellipse(x + r * 0.2, y + oy * r, r * len * 0.5, r * thick, 0.03, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(200,215,250,.35)';
  ctx.beginPath();
  ctx.ellipse(x + r * 0.2, y + r * 0.24, r * 1.2, r * 0.07, 0.03, 0, TAU);
  ctx.fill();
}

function drawFestivalVillage(ctx, x, y, size, time) {
  /* A village mid-festival: the houses, then layers of light over them —
     a pooled warm glow, four sagging lantern strings in colour, a scatter
     of window and street lights, a bonfire on the shore, and all of it
     reflected in broken dashes on the water below. */
  glowDot(ctx, x, y, size * 1.15, 'rgba(255,190,105,.34)', 'rgba(255,170,90,0)');
  drawVillage(ctx, x, y, size, time);
  ctx.save();
  const cols = ['255,215,130', '255,160,105', '130,240,220', '255,180,205', '255,235,170'];
  // dense scatter of small lights through the streets
  for (let i = 0; i < 70; i++) {
    const lx = x + (hash2(i, size | 0, 13) - 0.5) * size * 1.9;
    const ly = y + (hash2(i, size | 0, 17) - 0.42) * size * 0.52;
    const tw = 0.7 + 0.3 * Math.sin(time * 2.8 + i * 1.9);
    const c = cols[i % cols.length];
    glowDot(ctx, lx, ly, 7 * tw + 3, `rgba(${c},${0.75 * tw})`, `rgba(${c},0)`);
    ctx.fillStyle = `rgba(${c},1)`;
    ctx.fillRect(lx - 1.2, ly - 1.2, 2.4, 2.4);
  }
  // four lantern strings crossing the village at different heights
  for (let row = 0; row < 4; row++) {
    const x0 = x - size * (0.95 - row * 0.10), x1 = x + size * (0.95 - row * 0.07);
    const y0 = y - size * (0.34 - row * 0.13) + (row % 2) * size * 0.05;
    const sag = size * (0.10 + row * 0.025);
    ctx.strokeStyle = 'rgba(30,28,52,.9)'; ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo((x0 + x1) / 2, y0 + sag * 2, x1, y0 - size * 0.04);
    ctx.stroke();
    const n = 13 - row * 2;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const lx = lerp(x0, x1, t);
      const ly = y0 + 2 * sag * t * (1 - t) - size * 0.04 * t + size * 0.035
        + Math.sin(time * 1.7 + i * 1.3 + row * 2) * 1.6;
      const s = size * 0.040;
      const c = cols[(i + row * 2) % cols.length];
      glowDot(ctx, lx, ly, s * 3.4, `rgba(${c},.8)`, `rgba(${c},0)`);
      ctx.fillStyle = `rgb(${c})`;
      ctx.beginPath(); ctx.ellipse(lx, ly, s * 0.78, s, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff6da';
      ctx.beginPath(); ctx.ellipse(lx - s * 0.18, ly - s * 0.2, s * 0.26, s * 0.48, 0, 0, TAU); ctx.fill();
    }
  }
  // shore bonfire with rising embers
  const bx = x + size * 0.72, by = y + size * 0.30;
  glowDot(ctx, bx, by - size * 0.05, size * 0.30, 'rgba(255,170,85,.65)', 'rgba(255,140,60,0)');
  for (let i = 0; i < 7; i++) {
    const fl = Math.sin(time * 6 + i * 2.2) * size * 0.02;
    ctx.fillStyle = ['#e8763f', '#f59a4a', '#ffd77d'][i % 3];
    ctx.beginPath();
    ctx.moveTo(bx - size * 0.07 + i * size * 0.02, by);
    ctx.quadraticCurveTo(bx - size * 0.05 + i * size * 0.02 + fl, by - size * 0.12,
      bx - size * 0.03 + i * size * 0.018 + fl * 1.6, by - size * (0.16 + (i % 3) * 0.035));
    ctx.quadraticCurveTo(bx + size * 0.01 + i * size * 0.018, by - size * 0.08,
      bx - size * 0.01 + i * size * 0.02, by);
    ctx.closePath(); ctx.fill();
  }
  for (let i = 0; i < 12; i++) {
    const t = (time * 0.16 + hash2(i, 7, 31)) % 1;
    ctx.fillStyle = `rgba(255,${190 - t * 70 | 0},110,${(1 - t) * 0.95})`;
    ctx.fillRect(bx + Math.sin(i * 7 + time * 2) * size * 0.06 + t * size * 0.10,
      by - size * 0.14 - t * size * 0.34, 2, 2);
  }
  // reflections: every light broken into dashes on the swell
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 90; i++) {
    const lx = x + (hash2(i, size | 0, 23) - 0.5) * size * 2.0;
    const depth = Math.pow(hash2(i, size | 0, 29), 1.3);
    const ly = y + size * 0.36 + depth * size * 0.75;
    const c = cols[i % cols.length];
    const shimmer = 0.35 + 0.65 * Math.abs(Math.sin(time * 2.3 + i * 1.61));
    ctx.fillStyle = `rgba(${c},${0.5 * shimmer * (1 - depth * 0.6)})`;
    const len = (4 + depth * size * 0.16) * shimmer;
    ctx.fillRect(lx - len / 2 + Math.sin(time * 1.5 + i) * 3, ly, len, 1.6 + depth * 1.6);
  }
  ctx.restore();
}

function drawLandingDock(ctx, x, y, size, time) {
  /* The welcome-home dock: plank pier on posts, a wall of festival
     lanterns in three sagging rows, crates and moored boats, and a crowd
     of villagers waving the courier in — arms up, one kid on shoulders. */
  ctx.save();
  // Lantern light spilling onto the water first.
  for (let i = 0; i < 14; i++) {
    const rx = x - size * 0.6 + i * size * 0.09 + Math.sin(time * 2.2 + i * 2) * 3;
    ctx.fillStyle = `rgba(255,200,125,${0.30 - (i % 3) * 0.07})`;
    ctx.fillRect(rx, y + size * (0.16 + (i % 4) * 0.07), size * 0.07, 2);
  }
  // Pier deck with plank seams, posts, and a ramp down to the boats.
  ctx.fillStyle = '#7a5c46';
  ctx.beginPath();
  ctx.moveTo(x - size * 0.66, y); ctx.lineTo(x + size * 0.66, y - size * 0.05);
  ctx.lineTo(x + size * 0.72, y + size * 0.06); ctx.lineTo(x - size * 0.60, y + size * 0.11);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(60,42,34,.7)'; ctx.lineWidth = 1.4;
  for (let i = 0; i < 12; i++) {
    const px = x - size * 0.62 + i * size * 0.11;
    ctx.beginPath(); ctx.moveTo(px, y - i * size * 0.004); ctx.lineTo(px + 4, y + size * 0.10); ctx.stroke();
  }
  ctx.fillStyle = '#4c3d34';
  for (let i = -5; i <= 5; i++) ctx.fillRect(x + i * size * 0.125, y + size * 0.06, 4, size * 0.30);
  // Lantern wall: two tall poles, three sagging strings of paper lanterns.
  ctx.strokeStyle = '#4c3d34'; ctx.lineWidth = 3.4;
  for (const px of [x - size * 0.62, x + size * 0.62]) {
    ctx.beginPath(); ctx.moveTo(px, y + size * 0.05); ctx.lineTo(px, y - size * 0.62); ctx.stroke();
  }
  const lanternCols = ['#ffd77d', '#ff9d6e', '#7fe8d8', '#ffb3c8', '#ffe9a8'];
  for (let row = 0; row < 3; row++) {
    const y0 = y - size * (0.60 - row * 0.15), sag = size * 0.13;
    ctx.strokeStyle = 'rgba(40,34,48,.85)'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x - size * 0.62, y0);
    ctx.quadraticCurveTo(x, y0 + sag * 2, x + size * 0.62, y0 - size * 0.03);
    ctx.stroke();
    const n = 9 - row;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const lx = lerp(x - size * 0.62, x + size * 0.62, t);
      const ly = y0 + 2 * sag * t * (1 - t) + size * 0.045
        + Math.sin(time * 1.8 + i * 1.4 + row) * 2;
      const s = size * (0.052 - row * 0.006);
      glowDot(ctx, lx, ly, s * 3.2, 'rgba(255,210,130,.65)', 'rgba(255,170,90,0)');
      ctx.fillStyle = lanternCols[(i + row * 2) % lanternCols.length];
      ctx.strokeStyle = 'rgba(140,80,55,.8)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(lx, ly, s * 0.78, s, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff3c7';
      ctx.beginPath(); ctx.ellipse(lx - s * 0.2, ly - s * 0.25, s * 0.24, s * 0.45, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(200,90,70,.9)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(lx, ly + s); ctx.lineTo(lx + Math.sin(time * 2.4 + i) * 3, ly + s * 1.7); ctx.stroke();
    }
  }
  // Crates, mail sacks and two moored boats bobbing alongside.
  ctx.fillStyle = '#9a7a54';
  ctx.fillRect(x + size * 0.40, y - size * 0.10, size * 0.13, size * 0.11);
  ctx.fillRect(x + size * 0.44, y - size * 0.19, size * 0.10, size * 0.09);
  ctx.fillStyle = '#c9b18a';
  ctx.beginPath(); ctx.ellipse(x - size * 0.50, y - size * 0.02, size * 0.07, size * 0.06, 0, 0, TAU); ctx.fill();
  for (let i = 0; i < 2; i++) {
    const bx = x - size * 0.28 + i * size * 0.52;
    const by = y + size * 0.24 + Math.sin(time * 1.3 + i * 2.2) * 2.4;
    ctx.fillStyle = i ? '#3f7a72' : '#a84c50';
    ctx.beginPath();
    ctx.moveTo(bx - size * 0.16, by); ctx.lineTo(bx + size * 0.17, by);
    ctx.lineTo(bx + size * 0.11, by + size * 0.07); ctx.lineTo(bx - size * 0.10, by + size * 0.07);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#5a4a52'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx, by - size * 0.20); ctx.stroke();
    glowDot(ctx, bx, by - size * 0.22, size * 0.09, 'rgba(255,220,150,.9)', 'rgba(255,220,150,0)');
  }
  /* The crowd: coats in festival colours, heads, arms waving on individual
     phases, a couple holding lanterns, one child up on shoulders. */
  const coats = ['#c25a52', '#3f8a80', '#e8b25a', '#5a6ab0', '#b45a7a', '#4a7a52', '#d97a4a'];
  for (let i = 0; i < 9; i++) {
    const vx = x - size * 0.44 + i * size * 0.105 + (hash2(i, 3, 17) - 0.5) * size * 0.03;
    const vy = y + size * 0.02 + (i % 2) * size * 0.025;
    const s = size * (0.15 + hash2(i, 3, 19) * 0.035);   // person height
    const bounce = Math.abs(Math.sin(time * 2.6 + i * 1.7)) * s * 0.07;
    ctx.fillStyle = 'rgba(14,20,32,.45)';
    ctx.beginPath(); ctx.ellipse(vx, vy + 2, s * 0.22, s * 0.06, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#33304a'; ctx.lineWidth = Math.max(2, s * 0.10); ctx.lineCap = 'round';
    ctx.beginPath();                                    // legs
    ctx.moveTo(vx, vy - s * 0.42 - bounce); ctx.lineTo(vx - s * 0.13, vy);
    ctx.moveTo(vx, vy - s * 0.42 - bounce); ctx.lineTo(vx + s * 0.15, vy - bounce * 0.4);
    ctx.stroke();
    ctx.fillStyle = coats[i % coats.length];            // coat
    ctx.beginPath();
    ctx.moveTo(vx - s * 0.17, vy - s * 0.38 - bounce);
    ctx.quadraticCurveTo(vx - s * 0.20, vy - s * 0.82 - bounce, vx, vy - s * 0.86 - bounce);
    ctx.quadraticCurveTo(vx + s * 0.20, vy - s * 0.82 - bounce, vx + s * 0.17, vy - s * 0.38 - bounce);
    ctx.closePath(); ctx.fill();
    const wave = Math.sin(time * 5.2 + i * 2.1);
    ctx.strokeStyle = coats[i % coats.length]; ctx.lineWidth = Math.max(2.2, s * 0.11);
    ctx.beginPath();                                    // waving arm
    ctx.moveTo(vx + s * 0.14, vy - s * 0.78 - bounce);
    ctx.lineTo(vx + s * (0.34 + wave * 0.10), vy - s * (1.12 + Math.abs(wave) * 0.08) - bounce);
    ctx.moveTo(vx - s * 0.14, vy - s * 0.78 - bounce);  // other arm, some up too
    ctx.lineTo(vx - s * 0.30, vy - s * (i % 3 ? 0.55 : 1.08) - bounce);
    ctx.stroke();
    ctx.fillStyle = '#e8c39a';                          // head + hat
    ctx.beginPath(); ctx.arc(vx, vy - s * 0.96 - bounce, s * 0.13, 0, TAU); ctx.fill();
    ctx.fillStyle = i % 2 ? '#54404a' : '#8c4a4a';
    ctx.beginPath(); ctx.ellipse(vx, vy - s * 1.04 - bounce, s * 0.19, s * 0.07, 0, Math.PI, TAU); ctx.fill();
    if (i === 4) {                                      // child on shoulders
      const cy = vy - s * 1.30 - bounce;
      ctx.fillStyle = '#e8b25a';
      ctx.beginPath(); ctx.ellipse(vx, cy, s * 0.13, s * 0.18, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#e8c39a';
      ctx.beginPath(); ctx.arc(vx, cy - s * 0.26, s * 0.10, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#e8b25a'; ctx.lineWidth = Math.max(2, s * 0.08);
      ctx.beginPath();
      ctx.moveTo(vx, cy - s * 0.08); ctx.lineTo(vx + s * 0.30, cy - s * 0.42 + wave * 3);
      ctx.moveTo(vx, cy - s * 0.08); ctx.lineTo(vx - s * 0.30, cy - s * 0.42 - wave * 3);
      ctx.stroke();
    }
    if (i % 3 === 1) {                                  // hand lantern
      const lx = vx - s * 0.34, ly = vy - s * 0.48 - bounce;
      glowDot(ctx, lx, ly, s * 0.34, 'rgba(255,218,145,.9)', 'rgba(255,180,90,0)');
      ctx.fillStyle = '#ffd77d';
      ctx.beginPath(); ctx.ellipse(lx, ly, s * 0.09, s * 0.12, 0, 0, TAU); ctx.fill();
    }
  }
  ctx.restore();
}

function drawLandingSpray(ctx, x, y, time) {
  /* Surf bursting on the rocks beside the threshold: foam mounds, arcing
     droplet streaks and a mist halo, all pulsing on the swell. */
  ctx.save();
  const swell = 0.7 + 0.3 * Math.sin(time * 1.4);
  glowDot(ctx, x, y - 14, 90 * swell, 'rgba(205,240,235,.20)', 'rgba(205,240,235,0)');
  for (let i = 0; i < 10; i++) {
    const px = x + (hash2(i, 9, 77) - 0.5) * 190;
    const r = (10 + hash2(i, 9, 78) * 20) * swell;
    ctx.fillStyle = `rgba(225,248,242,${0.35 + hash2(i, 9, 79) * 0.3})`;
    ctx.beginPath(); ctx.ellipse(px, y - r * 0.25, r * 1.5, r * 0.5, 0, 0, TAU); ctx.fill();
  }
  ctx.lineCap = 'round';
  for (let i = 0; i < 46; i++) {
    const px = x + (hash2(i, 9, 77) - 0.5) * 200;
    const rise = (14 + hash2(i, 4, 55) * 52) * swell;
    const lean = (hash2(i, 1, 88) - 0.5) * 34;
    ctx.strokeStyle = `rgba(220,250,244,${0.3 + hash2(i, 8, 21) * 0.55})`;
    ctx.lineWidth = 1 + hash2(i, 8, 22) * 1.6;
    ctx.beginPath();
    ctx.moveTo(px, y);
    ctx.quadraticCurveTo(px + lean * 0.3, y - rise, px + lean, y - rise * 0.72);
    ctx.stroke();
    ctx.fillStyle = 'rgba(240,255,250,.9)';
    ctx.beginPath(); ctx.arc(px + lean, y - rise * 0.72, 1.4 + hash2(i, 8, 23) * 1.4, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

/* ===========================================================================
   Sky
   =========================================================================== */
export function drawSky(ctx, w, h, time, season = 'sunset') {
  const c = paletteFor(season);
  ctx.fillStyle = vGrad(ctx, `sky|${season}|${h}`, 0, h * 0.64, [
    [0, c.skyTop], [0.34, c.skyMid], [0.72, '#c96a63'], [1, c.horizon],
  ]);
  ctx.fillRect(0, 0, w, h * 0.66);

  drawStars(ctx, w, h, time);
  drawAurora(ctx, w, h, time);
  drawSun(ctx, w * SUN_X, h * SUN_Y, h * 0.50, time);
  drawCloudBands(ctx, w, h, time);
  drawMountainLayers(ctx, w, h, time);
}

export function drawSun(ctx, x, y, r, time) {
  const breathe = 1 + Math.sin(time * 0.6) * 0.012;
  // Wide warm halo, then a tighter corona.
  glowDot(ctx, x, y, r * 2.1 * breathe, 'rgba(255,196,128,.34)', 'rgba(255,168,123,0)');
  glowDot(ctx, x, y, r * 0.95, 'rgba(255,232,178,.55)', 'rgba(255,190,120,0)');
  // Disc with a vertical gradient — pale gold crown, deep amber base.
  ctx.save();
  ctx.shadowColor = 'rgba(255,214,150,.75)';
  ctx.shadowBlur = 26;
  ctx.fillStyle = vGrad(ctx, `sun|${Math.round(y)}|${Math.round(r)}`, y - r * 0.44, y + r * 0.44, [
    [0, '#fff6d8'], [0.55, '#ffe0a3'], [1, '#ffab6e'],
  ]);
  ctx.beginPath();
  ctx.arc(x, y, r * 0.44 * breathe, 0, TAU);
  ctx.fill();
  ctx.restore();
  // Retro strata slices across the lower disc — the classic dusk-postcard cue.
  ctx.fillStyle = 'rgba(201,106,99,.28)';
  for (let i = 0; i < 4; i++) {
    const yy = y + r * (0.10 + i * 0.09);
    const half = Math.sqrt(Math.max(0, (r * 0.44) ** 2 - (yy - y) ** 2));
    ctx.fillRect(x - half, yy, half * 2, 1.6 + i * 0.9);
  }
}

export function drawCloudBands(ctx, w, h, time) {
  /* Three strata of long, flat dusk clouds. Each cloud is a soft dark body
     with a lit amber underside; the lowest stratum catches the most sun. */
  for (let layer = 0; layer < 3; layer++) {
    const baseY = h * (0.16 + layer * 0.115);
    const speed = 4 + layer * 5;
    const body = ['rgba(90,74,120,', 'rgba(122,84,110,', 'rgba(166,96,96,'][layer];
    const lit = ['rgba(255,178,140,', 'rgba(255,168,120,', 'rgba(255,190,130,'][layer];
    for (let i = 0; i < 7; i++) {
      const span = w + 420;
      const x = ((i * 263 + layer * 137 - time * speed) % span + span) % span - 210;
      const cw = 130 + hash2(i, layer, 8) * 260;          // cloud width
      const cy = baseY + (hash2(i, layer, 9) - 0.5) * h * 0.05
               + Math.sin(time * 0.12 + i * 2.1 + layer) * 3;
      const thick = 4 + layer * 2.5 + hash2(i, layer, 10) * 4;
      // body: three overlapping flattened ellipses, longest in the middle
      ctx.fillStyle = `${body}${0.30 + layer * 0.10})`;
      ellipse(ctx, x, cy, cw * 0.5, thick); ctx.fill();
      ellipse(ctx, x - cw * 0.28, cy + thick * 0.35, cw * 0.30, thick * 0.7); ctx.fill();
      ellipse(ctx, x + cw * 0.30, cy + thick * 0.3, cw * 0.26, thick * 0.62); ctx.fill();
      // sunlit underside
      ctx.fillStyle = `${lit}${0.35 + layer * 0.14})`;
      ellipse(ctx, x, cy + thick * 0.72, cw * 0.42, thick * 0.34, 0, 0, Math.PI); ctx.fill();
      // bright rim where the cloud passes in front of the sun
      const sunDist = Math.abs(x - w * SUN_X);
      if (sunDist < cw * 0.7) {
        ctx.fillStyle = `rgba(255,224,170,${0.30 * (1 - sunDist / (cw * 0.7))})`;
        ellipse(ctx, x, cy + thick * 0.55, cw * 0.36, thick * 0.30, 0, 0, Math.PI); ctx.fill();
      }
    }
  }
}

export function drawAurora(ctx, w, h, time, strong = false) {
  /* Aurora curtains. At sunset they are a rumour; at night (strong) they
     ARE the sky — green, teal and violet silk hanging through the whole
     upper half, each band a gradient sheet with a hot lower rim and dense
     vertical rays, folds travelling slowly along the ribbons. Additive
     blending lets overlapping bands bloom where they cross. */
  const bands = strong ? [
    { y: -0.02, amp: h * 0.028, col: '150,110,235', rim: '200,165,255', alpha: 0.42, depth: h * 0.30 },
    { y: 0.045, amp: h * 0.034, col: '70,235,190', rim: '170,255,225', alpha: 0.62, depth: h * 0.38 },
    { y: 0.13, amp: h * 0.030, col: '60,215,235', rim: '165,245,255', alpha: 0.46, depth: h * 0.30 },
    { y: 0.21, amp: h * 0.024, col: '110,250,170', rim: '200,255,215', alpha: 0.38, depth: h * 0.22 },
  ] : [
    { y: 0.055, amp: 15, col: '83,217,200', rim: '150,240,225', alpha: 0.16, depth: 46 },
    { y: 0.125, amp: 20, col: '110,231,190', rim: '170,245,215', alpha: 0.13, depth: 58 },
    { y: 0.20, amp: 12, col: '162,143,224', rim: '200,185,245', alpha: 0.10, depth: 38 },
  ];
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  bands.forEach((band, b) => {
    const topY = (x) => h * band.y
      + Math.sin(x * 0.0042 + time * 0.20 + b * 1.9) * band.amp
      + Math.sin(x * 0.011 - time * 0.12 + b) * band.amp * 0.4
      + Math.sin(x * 0.028 + time * 0.3 + b * 4) * band.amp * 0.14;
    const depthAt = (x) => band.depth
      * (0.84 + 0.13 * Math.sin(x * 0.0035 + time * 0.35 + b * 2.4)
         + 0.05 * Math.sin(x * 0.021 - time * 0.5));
    // sheet: faint at the top, gathering to the bright lower edge
    const g = ctx.createLinearGradient(0, h * band.y - band.amp, 0, h * band.y + band.depth);
    g.addColorStop(0, `rgba(${band.col},0)`);
    g.addColorStop(0.35, `rgba(${band.col},${band.alpha * 0.45})`);
    g.addColorStop(0.82, `rgba(${band.col},${band.alpha})`);
    g.addColorStop(1, `rgba(${band.col},${band.alpha * 0.25})`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-24, topY(-24));
    for (let x = -24; x <= w + 24; x += 12) ctx.lineTo(x, topY(x));
    for (let x = w + 24; x >= -24; x -= 12) ctx.lineTo(x, topY(x) + depthAt(x));
    ctx.closePath();
    ctx.fill();
    // dense vertical rays, brightness folding along the ribbon
    const step = strong ? 7 : 20;
    for (let x = 2; x < w; x += step) {
      const fold = 0.5 + 0.5 * Math.sin(x * 0.017 + time * 0.7 + b * 3.1)
        * Math.sin(x * 0.005 - time * 0.23 + b);
      const flicker = 0.55 + 0.45 * Math.sin(time * 1.1 + x * 0.09 + b * 5);
      const a = (strong ? 0.07 + fold * 0.22 : 0.04 + fold * 0.07) * flicker;
      const y0 = topY(x), d = depthAt(x);
      const rg = ctx.createLinearGradient(0, y0, 0, y0 + d);
      rg.addColorStop(0, `rgba(${band.col},0)`);
      rg.addColorStop(0.75, `rgba(${band.col},${a})`);
      rg.addColorStop(1, `rgba(${band.rim},${a * 1.2})`);
      ctx.strokeStyle = rg;
      ctx.lineWidth = strong ? 3.2 : 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y0 + d * 0.08);
      ctx.quadraticCurveTo(x + 6, y0 + d * 0.55, x + 12 + fold * 10, y0 + d);
      ctx.stroke();
    }
    // hot lower rim, twice: wide bloom under a bright thread
    for (const [lw, a] of strong ? [[8, 0.16], [2.2, 0.62]] : [[1.6, 0.28]]) {
      ctx.strokeStyle = `rgba(${band.rim},${a})`;
      ctx.lineWidth = lw; ctx.lineCap = 'round';
      ctx.beginPath();
      for (let x = -24; x <= w + 24; x += 12) {
        const y = topY(x) + depthAt(x);
        if (x === -24) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  });
  ctx.restore();
}

export function drawStars(ctx, w, h, time, night = false) {
  if (night) { // milky-way smear behind the aurora, corner to corner
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 260; i++) {
      const t = hash2(i, 21, 3);
      const x = t * w * 1.05 - w * 0.02;
      const y = h * 0.02 + t * h * 0.30 + (hash2(i, 21, 5) + hash2(i, 21, 7) - 1) * h * 0.075;
      ctx.fillStyle = `rgba(205,220,255,${0.10 + hash2(i, 21, 9) * 0.35})`;
      const s = hash2(i, 21, 11) > 0.9 ? 2 : 1.2;
      ctx.fillRect(x, y, s, s);
    }
    ctx.restore();
  }
  for (let i = 0; i < (night ? 340 : 90); i++) {
    const x = hash2(i, 1, 19) * w;
    const y = Math.pow(hash2(i, 3, 44), night ? 1.05 : 1.4) * h * (night ? 0.52 : 0.34);
    // Stars fade out toward the bright horizon and near the sun.
    const horizonFade = 1 - y / (h * (night ? 0.60 : 0.36));
    const twinkle = 0.55 + 0.45 * Math.sin(time * (1 + hash2(i, 7, 3)) + i * 1.7);
    const a = (night ? 0.95 : 0.65) * Math.max(0, horizonFade) * twinkle;
    if (a <= 0.02) continue;
    const s = hash2(i, 5, 21) > 0.88 ? 2 : 1.2;
    ctx.fillStyle = `rgba(255,242,220,${a})`;
    ctx.fillRect(x, y, s, s);
    if (s === 2) { // sparkle cross on the brightest few
      ctx.fillStyle = `rgba(255,242,220,${a * 0.45})`;
      ctx.fillRect(x - 3, y + 0.5, 8, 1);
      ctx.fillRect(x + 0.5, y - 3, 1, 8);
    }
  }
}

export function drawMountainLayers(ctx, w, h, time) {
  /* Far ranges: three parallax ridges, each with a warm rim-light stroke
     along its crest so they read as silhouettes, not flat blobs. */
  const layers = [
    { y: 0.452, amp: 0.030, col: '#6b5578', alpha: 0.38, drift: 1.2, freq: 0.0038 },
    { y: 0.470, amp: 0.042, col: '#52456a', alpha: 0.55, drift: 2.4, freq: 0.0052 },
    { y: 0.488, amp: 0.052, col: '#3a4060', alpha: 0.78, drift: 4.0, freq: 0.0070 },
  ];
  layers.forEach((L, li) => {
    const crest = (x) => {
      const d = time * L.drift;
      return h * L.y
        - Math.abs(Math.sin((x + d) * L.freq + li * 2.3)) * h * L.amp
        - Math.sin((x - d) * L.freq * 2.7) * h * L.amp * 0.28;
    };
    ctx.beginPath();
    ctx.moveTo(-8, h * 0.56);
    for (let x = -8; x <= w + 8; x += 8) ctx.lineTo(x, crest(x));
    ctx.lineTo(w + 8, h * 0.56);
    ctx.closePath();
    ctx.globalAlpha = L.alpha;
    ctx.fillStyle = L.col;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = `rgba(255,190,140,${0.10 + li * 0.07})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let x = -8; x <= w + 8; x += 8) {
      if (x === -8) ctx.moveTo(x, crest(x)); else ctx.lineTo(x, crest(x));
    }
    ctx.stroke();
  });
}

export function drawDistantIslands(ctx, w, h, horizon, time) {
  /* Hazy islets sitting on the horizon line, two depth rows. The nearer
     row gets a pale beach crescent and a couple of palm silhouettes. */
  for (let layer = 0; layer < 2; layer++) {
    for (let i = 0; i < 7; i++) {
      const x = (i / 6) * w + (hash2(i, layer, 15) - 0.5) * w * 0.07
              + Math.sin(time * 0.1 + i) * 4;
      const y = horizon + h * (0.006 + layer * 0.030 + hash2(i, layer, 16) * 0.02);
      const rx = w * (0.035 + hash2(i, layer, 22) * 0.055) * (1 + layer * 0.5);
      const ry = h * (0.010 + hash2(i, layer, 18) * 0.014) * (1 + layer * 0.6);
      ctx.fillStyle = layer === 0 ? 'rgba(74,96,110,.75)' : (i % 2 ? '#33555e' : '#3a5c60');
      ellipse(ctx, x, y, rx, ry, 0, Math.PI, TAU); ctx.fill();
      ctx.fillStyle = layer === 0 ? 'rgba(150,190,165,.20)' : 'rgba(160,205,170,.28)';
      ellipse(ctx, x - rx * 0.18, y - ry * 0.30, rx * 0.45, ry * 0.38, 0, Math.PI, TAU); ctx.fill();
      if (layer === 1 && i % 2 === 0) { // palm silhouettes
        ctx.strokeStyle = 'rgba(24,44,48,.85)';
        ctx.lineWidth = 1.4;
        for (let p = 0; p < 3; p++) {
          const px = x + (p - 1) * rx * 0.34;
          const ph = ry * (1.5 + hash2(i, p, 31) * 0.8);
          ctx.beginPath();
          ctx.moveTo(px, y - ry * 0.5);
          ctx.quadraticCurveTo(px + 3, y - ry * 0.5 - ph * 0.6, px + 6, y - ry * 0.5 - ph);
          ctx.stroke();
          for (let f = 0; f < 5; f++) {
            const a = Math.PI * (0.15 + f * 0.18);
            ctx.beginPath();
            ctx.moveTo(px + 6, y - ry * 0.5 - ph);
            ctx.quadraticCurveTo(
              px + 6 + Math.cos(a) * 7, y - ry * 0.5 - ph - Math.sin(a) * 5,
              px + 6 + Math.cos(a) * 11, y - ry * 0.5 - ph - Math.sin(a) * 3 + 3);
            ctx.stroke();
          }
        }
      }
    }
  }
}

/* ===========================================================================
   Sea
   =========================================================================== */
export function drawSea(ctx, w, h, horizon, time, plane, mode = 'sunset') {
  ctx.fillStyle = mode === 'night'
    ? vGrad(ctx, `seaN|${horizon}|${h}`, horizon, h, [
        [0, '#274a66'], [0.18, '#1a3355'], [0.55, '#122344'], [1, '#0a122c'],
      ])
    : vGrad(ctx, `sea|${horizon}|${h}`, horizon, h, [
        [0, '#4a7d7c'], [0.10, '#2c6470'], [0.38, '#1c4460'],
        [0.72, '#152c4e'], [1, '#101a38'],
      ]);
  ctx.fillRect(0, horizon, w, h - horizon);

  // Perspective depth bands — spacing grows toward the viewer.
  for (let band = 0; band < 9; band++) {
    const t0 = band / 9, t1 = (band + 1) / 9;
    const y0 = horizon + (h - horizon) * t0 * t0;
    const y1 = horizon + (h - horizon) * t1 * t1;
    ctx.fillStyle = band % 2 ? 'rgba(86,212,189,.045)' : 'rgba(8,18,44,.06)';
    ctx.fillRect(0, y0, w, y1 - y0);
  }
  if (mode === 'night') {
    drawNightReflections(ctx, w, h, horizon, time);
  } else {
    // Warm wash under the sun side of the water.
    glowDot(ctx, w * SUN_X, horizon + (h - horizon) * 0.10, w * 0.30,
      'rgba(255,180,110,.16)', 'rgba(255,180,110,0)');
    drawSunGlitter(ctx, w, h, horizon, time);
  }
  drawWaterStrokes(ctx, w, h, horizon, time, plane);
}

/* Night water: a silver moon path under the moon at 0.82w and the aurora
   smeared across the swell in green and violet dashes — the sea has to
   answer a sky that bright or the frame splits in half. */
function drawNightReflections(ctx, w, h, horizon, time) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const cx = w * 0.735;
  const core = ctx.createLinearGradient(0, horizon, 0, h);
  core.addColorStop(0, 'rgba(215,228,255,.20)');
  core.addColorStop(0.5, 'rgba(190,210,250,.12)');
  core.addColorStop(1, 'rgba(180,200,245,.03)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.025, horizon); ctx.lineTo(cx + w * 0.025, horizon);
  ctx.lineTo(cx + w * 0.14, h); ctx.lineTo(cx - w * 0.14, h);
  ctx.closePath(); ctx.fill();
  for (let i = 0; i < 300; i++) {
    const depth = Math.pow(hash2(i, 12, 44), 1.25);
    const y = horizon + depth * (h - horizon);
    const moon = i < 170;
    const spread = moon ? 10 + depth * w * 0.15 : w * 0.55;
    const off = moon
      ? (hash2(i, 12, 33) + hash2(i, 12, 34) - 1) * spread
      : (hash2(i, 12, 33) - 0.62) * spread;
    const x = (moon ? cx : w * 0.42) + off + Math.sin(time * 1.3 + i * 2.1) * (1 + depth * 3);
    const shimmer = 0.35 + 0.65 * Math.abs(Math.sin(time * 2 + i * 1.37));
    const len = (3 + depth * (moon ? 36 : 52)) * shimmer;
    const cols = moon ? '222,234,255' : ['95,240,200', '110,220,235', '175,145,240'][i % 3];
    ctx.fillStyle = `rgba(${cols},${(moon ? 0.42 : 0.20) * shimmer * (0.4 + depth)})`;
    ctx.fillRect(x - len / 2, y, len, 1.2 + depth * 2);
  }
  ctx.restore();
}

export function drawSunGlitter(ctx, w, h, horizon, time) {
  /* The glitter path: hundreds of short gold dashes inside a trapezoid
     widening from the sun's reflection point toward the viewer. Density,
     length and brightness all grow with depth; each dash shimmers on its
     own phase so the path sparkles instead of pulsing as one. */
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const cx = w * SUN_X;
  // Molten core of the reflection: a widening trapezoid of pooled light
  // under the dashes, hottest where it leaves the horizon.
  const core = ctx.createLinearGradient(0, horizon, 0, h);
  core.addColorStop(0, 'rgba(255,214,150,.20)');
  core.addColorStop(0.25, 'rgba(255,190,115,.11)');
  core.addColorStop(0.7, 'rgba(255,170,100,.05)');
  core.addColorStop(1, 'rgba(255,165,95,.05)');
  ctx.fillStyle = core;
  for (const f of [1, 0.72, 0.46, 0.24]) {   // nested = feathered edges
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.040 * f, horizon);
    ctx.lineTo(cx + w * 0.040 * f, horizon);
    ctx.lineTo(cx + w * 0.22 * f, h);
    ctx.lineTo(cx - w * 0.22 * f, h);
    ctx.closePath(); ctx.fill();
  }
  glowDot(ctx, cx, horizon + 4, w * 0.09, 'rgba(255,232,180,.65)', 'rgba(255,200,130,0)');
  for (let i = 0; i < 420; i++) {
    const depth = Math.pow(hash2(i, 8, 44), 1.25);
    const y = horizon + depth * (h - horizon);
    const spread = 12 + depth * w * 0.21;
    // Triangular distribution keeps the path densest on its centre line.
    const off = (hash2(i, 9, 33) + hash2(i, 10, 34) - 1) * spread;
    const x = cx + off + Math.sin(time * 1.4 + i * 2.3) * (1 + depth * 3);
    const shimmer = 0.35 + 0.65 * Math.abs(Math.sin(time * 2.2 + i * 1.31));
    const len = (3 + depth * 42) * shimmer;
    const alpha = (0.22 + depth * 0.5) * shimmer * (1 - Math.abs(off) / (spread + 1) * 0.6);
    ctx.fillStyle = depth > 0.6
      ? `rgba(255,200,130,${alpha})`
      : `rgba(255,232,185,${alpha})`;
    ctx.fillRect(x - len / 2, y, len, 1.2 + depth * 2.2);
    if (i % 7 === 0) { // occasional white-hot sparkle
      ctx.fillStyle = `rgba(255,250,230,${alpha * 0.9})`;
      ctx.fillRect(x - len * 0.18, y, len * 0.36, 1.4 + depth * 1.6);
    }
  }
  ctx.restore();
}

export function drawWaterStrokes(ctx, w, h, horizon, time, plane) {
  /* Ambient wave strokes drifting past; they stretch and quicken with the
     plane's speed so the sea itself sells the velocity. */
  const speed = plane && plane.speed ? plane.speed : 0;
  const rush = clamp(speed / 130, 0, 1);
  ctx.lineCap = 'round';
  for (let i = 0; i < 170; i++) {
    const depth = Math.pow(hash2(i, 5, 31), 1.6);
    const y = horizon + depth * (h - horizon);
    const drift = time * (8 + depth * 90) * (0.6 + rush * 1.1);
    const x = ((hash2(i, 2, 72) * (w + 80) - drift) % (w + 80) + w + 80) % (w + 80) - 40;
    const len = (4 + depth * 30) * (1 + rush * 0.9);
    const bob = Math.sin(time * 1.6 + i * 1.9) * (0.4 + depth);
    ctx.strokeStyle = depth > 0.7
      ? `rgba(130,220,200,${0.10 + depth * 0.16})`
      : `rgba(140,190,200,${0.05 + depth * 0.08})`;
    ctx.lineWidth = 0.7 + depth * 1.5;
    ctx.beginPath();
    ctx.moveTo(x, y + bob);
    ctx.quadraticCurveTo(x + len * 0.5, y + bob - 1 - depth * 1.5, x + len, y + bob);
    ctx.stroke();
  }
}

/* ===========================================================================
   Islands
   =========================================================================== */
export function drawIslandChain(ctx, w, h, horizon, time, mission) {
  /* Four hero islands staged for the 1280x480 frame: a terraced island
     left-centre, a mid island under the bridge, the village island right,
     and a big foreground island bottom-left that the road and harbour sit
     on. Drawn back-to-front. */
  const seaH = h - horizon;
  const islands = [
    { x: 0.300, y: 0.30, rx: 0.175, ry: 0.34, seed: 22 },
    { x: 0.575, y: 0.42, rx: 0.140, ry: 0.26, seed: 71 },
    { x: 0.790, y: 0.34, rx: 0.125, ry: 0.30, seed: 44 },
    { x: 0.335, y: 0.86, rx: 0.215, ry: 0.34, seed: 88 },
  ];
  for (const isl of islands) {
    drawIsland(ctx, w * isl.x, horizon + seaH * isl.y, w * isl.rx, seaH * isl.ry, isl.seed, time);
  }
  drawIslandRoad(ctx, w, h, horizon);
  drawHarbour(ctx, w * 0.475, horizon + seaH * 0.80, time);
}

export function islandPath(ctx, x, y, rx, ry, seed, scale = 1) {
  /* Smooth blobby island outline: 28 seeded radius samples joined with
     quadratic curves through their midpoints, so coasts curve instead of
     faceting. Caller must beginPath() first. */
  const N = 28;
  const pts = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU;
    const rugged = 0.86 + hash2(i, seed, 7) * 0.20
      + Math.sin(a * 3 + seed) * 0.045;
    pts.push([x + Math.cos(a) * rx * scale * rugged,
              y + Math.sin(a) * ry * scale * rugged]);
  }
  ctx.moveTo((pts[0][0] + pts[N - 1][0]) / 2, (pts[0][1] + pts[N - 1][1]) / 2);
  for (let i = 0; i < N; i++) {
    const p = pts[i], q = pts[(i + 1) % N];
    ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
  }
  ctx.closePath();
}

export function drawIsland(ctx, x, y, rx, ry, seed, time) {
  ctx.save();
  // Soft drop shadow / shallow-water shelf under the island.
  ctx.fillStyle = 'rgba(10,26,44,.38)';
  ellipse(ctx, x + rx * 0.05, y + ry * 0.30, rx * 1.10, ry * 0.88, 0.02); ctx.fill();
  ctx.fillStyle = 'rgba(64,160,150,.20)';
  ellipse(ctx, x, y + ry * 0.16, rx * 1.06, ry * 0.86, 0.02); ctx.fill();

  // Two animated foam rings: a bright breaker hugging the coast and a
  // fainter swell breathing outside it, so the island displaces water.
  for (const [grow, a, dash] of [[1.10, 0.22, 0.22], [1.03, 0.55, 0.15]]) {
    ctx.strokeStyle = `rgba(215,244,228,${a + 0.14 * Math.sin(time * 1.3 + seed + grow * 4)})`;
    ctx.lineWidth = Math.max(1.4, ry * 0.11);
    ctx.setLineDash([rx * dash, rx * 0.09]);
    ctx.lineDashOffset = -time * 14 - seed - grow * 30;
    ctx.beginPath();
    islandPath(ctx, x, y + ry * 0.16, rx * grow, ry * 0.92, seed, 1.02);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  /* Cliff skirt — the volume the old flat ellipses lacked. The coast
     outline is extruded down to the waterline as rock, faceted into a
     shadow side and a sunlit side, with vertical striations and a dark
     wet band where the surf hits. */
  const lift = ry * 0.42;                       // how high land sits
  ctx.fillStyle = '#46505f';
  ctx.beginPath(); islandPath(ctx, x, y + lift * 0.55, rx, ry, seed, 1.05); ctx.fill();
  ctx.save();
  ctx.beginPath(); islandPath(ctx, x, y + lift * 0.55, rx, ry, seed, 1.05); ctx.clip();
  ctx.fillStyle = '#2f3a4c';                   // shadow flank
  ctx.fillRect(x - rx * 1.1, y - ry, rx * 1.05, ry * 2.4);
  ctx.fillStyle = 'rgba(214,150,105,.55)';     // sun-struck flank
  ctx.beginPath();
  ctx.moveTo(x + rx * 0.18, y - ry * 0.4);
  ctx.lineTo(x + rx * 1.1, y - ry * 0.1);
  ctx.lineTo(x + rx * 1.1, y + ry * 1.4);
  ctx.lineTo(x + rx * 0.42, y + ry * 1.4);
  ctx.closePath(); ctx.fill();
  // strata + vertical cracks down the face
  for (let i = 0; i < 26; i++) {
    const fx = x + (hash2(i, seed, 81) - 0.5) * rx * 2.0;
    const top = y - ry * 0.1 + hash2(i, seed, 82) * ry * 0.3;
    ctx.strokeStyle = i % 3 ? 'rgba(18,24,38,.45)' : 'rgba(235,190,145,.35)';
    ctx.lineWidth = 1 + hash2(i, seed, 83) * 1.8;
    ctx.beginPath();
    ctx.moveTo(fx, top);
    ctx.lineTo(fx + (hash2(i, seed, 84) - 0.5) * rx * 0.10, top + lift + ry * 0.55);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(20,26,40,.35)';
  ctx.lineWidth = Math.max(1, ry * 0.05);
  for (let sLine = 0; sLine < 3; sLine++) {
    ctx.beginPath();
    ctx.ellipse(x, y + lift * (0.25 + sLine * 0.3), rx * 1.02, ry * 0.95, 0, 0.15, Math.PI - 0.15);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(14,26,38,.55)';        // wet rock at the surf line
  ctx.beginPath();
  ctx.ellipse(x, y + lift * 0.55, rx * 1.06, ry * 1.0, 0, 0.35, Math.PI - 0.35);
  ctx.lineTo(x - rx * 1.06, y + ry * 1.6); ctx.lineTo(x + rx * 1.06, y + ry * 1.6);
  ctx.closePath(); ctx.fill();
  ctx.restore();

  // Pale beach crescent on the sheltered front shore, foam licking it.
  ctx.strokeStyle = '#e3c496';
  ctx.lineWidth = Math.max(2.5, ry * 0.20);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.ellipse(x + rx * 0.06, y + lift * 0.42, rx * 0.98, ry * 0.92, 0, Math.PI * 0.18, Math.PI * 0.72);
  ctx.stroke();
  ctx.strokeStyle = `rgba(230,250,240,${0.65 + 0.25 * Math.sin(time * 1.7 + seed)})`;
  ctx.lineWidth = Math.max(1.2, ry * 0.07);
  ctx.beginPath();
  ctx.ellipse(x + rx * 0.06, y + lift * 0.46, rx * 1.0, ry * 0.95, 0, Math.PI * 0.20, Math.PI * 0.70);
  ctx.stroke();

  // Sand rim, then grass dome with a dusk gradient (lit top, shaded base).
  ctx.fillStyle = '#b39268';
  ctx.beginPath(); islandPath(ctx, x, y - lift * 0.25, rx, ry, seed, 1.04); ctx.fill();
  ctx.fillStyle = vGrad(ctx, `isle|${seed}|${Math.round(y)}|${Math.round(ry)}`,
    y - ry, y + ry, [[0, '#7ba56c'], [0.45, '#4d7a5e'], [1, '#2e554f']]);
  ctx.beginPath(); islandPath(ctx, x, y - ry * 0.10 - lift * 0.25, rx * 0.92, ry * 0.80, seed, 1); ctx.fill();
  // Summit hill rising off the dome, crest catching the last light.
  const hx = x - rx * 0.14, hy = y - ry * 0.30 - lift * 0.25;
  ctx.fillStyle = '#557f5c';
  ctx.beginPath();
  ctx.ellipse(hx, hy, rx * 0.52, ry * 0.62, 0, Math.PI, TAU);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(28,48,52,.38)';
  ctx.beginPath();
  ctx.ellipse(hx - rx * 0.16, hy, rx * 0.38, ry * 0.60, 0, Math.PI, TAU);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,140,.8)';
  ctx.lineWidth = Math.max(1.4, ry * 0.07);
  ctx.beginPath();
  ctx.ellipse(hx, hy, rx * 0.52, ry * 0.62, 0, Math.PI * 1.55, Math.PI * 2.0);
  ctx.stroke();

  // Cliff shadow on the side away from the sun (sun is to the right).
  ctx.fillStyle = 'rgba(28,44,58,.34)';
  ctx.beginPath(); islandPath(ctx, x - rx * 0.30, y + ry * 0.04, rx * 0.62, ry * 0.66, seed, 1); ctx.fill();
  // Warm rim light on the sun-facing coast.
  ctx.strokeStyle = 'rgba(255,196,130,.5)';
  ctx.lineWidth = Math.max(1, ry * 0.07);
  ctx.beginPath();
  ctx.ellipse(x, y - ry * 0.06, rx * 0.94, ry * 0.78, 0, -0.9, 0.75);
  ctx.stroke();

  drawTerraces(ctx, x, y, rx, ry, seed);
  drawIslandTrees(ctx, x, y, rx, ry, seed);

  // Scattered boulders on the shore.
  ctx.fillStyle = '#4c5566';
  for (let i = 0; i < 7; i++) {
    const a = hash2(i, seed, 61) * TAU;
    const bx = x + Math.cos(a) * rx * 0.97;
    const by = y + Math.sin(a) * ry * 0.82 + ry * 0.05;
    const s = 2 + hash2(i, seed, 62) * ry * 0.10;
    ctx.beginPath();
    ctx.moveTo(bx - s, by + s * 0.5);
    ctx.lineTo(bx - s * 0.3, by - s * 0.7);
    ctx.lineTo(bx + s * 0.7, by - s * 0.4);
    ctx.lineTo(bx + s, by + s * 0.5);
    ctx.closePath(); ctx.fill();
  }

  if (ry > 15) drawVillage(ctx, x + rx * 0.14, y - ry * 0.34, Math.min(rx, ry) * 0.62, time);
  ctx.restore();
}

/* Rice terraces: concentric contour bands stepping down the island's sunny
   flank, alternating flooded (sky-reflecting) and green, with pale bund
   lines between them. This is the signature texture of the hero islands. */
function drawTerraces(ctx, x, y, rx, ry, seed) {
  ctx.save();
  ctx.beginPath();
  islandPath(ctx, x, y - ry * 0.10, rx * 0.92, ry * 0.80, seed, 1);
  ctx.clip();
  const steps = 6;
  for (let t = steps - 1; t >= 0; t--) {
    const f = 0.30 + (t / steps) * 0.72;         // band radius factor
    const flooded = (t + seed) % 2 === 0;
    ctx.fillStyle = flooded ? 'rgba(150,205,205,.34)' : 'rgba(140,185,110,.30)';
    ellipse(ctx, x + rx * 0.10, y - ry * 0.16, rx * f, ry * f * 0.82, -0.10);
    ctx.fill();
    ctx.strokeStyle = flooded ? 'rgba(255,214,150,.55)' : 'rgba(38,78,62,.55)';
    ctx.lineWidth = 1.4;
    ellipse(ctx, x + rx * 0.10, y - ry * 0.16, rx * f, ry * f * 0.82, -0.10);
    ctx.stroke();
  }
  // A winding path from shore to summit.
  ctx.strokeStyle = 'rgba(232,205,160,.55)';
  ctx.lineWidth = Math.max(1.4, ry * 0.06);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - rx * 0.72, y + ry * 0.42);
  ctx.bezierCurveTo(x - rx * 0.25, y + ry * 0.30, x + rx * 0.30, y - ry * 0.05,
                    x + rx * 0.08, y - ry * 0.52);
  ctx.stroke();
  ctx.restore();
}

export function drawIslandTrees(ctx, x, y, rx, ry, seed) {
  /* Canopy clusters: three overlapping discs, dark base with a sun-kissed
     highlight offset toward the light (upper right). A few palms with
     fronds break up the round trees near the shore. */
  for (let i = 0; i < 42; i++) {
    const px = x + (hash2(i, seed, 41) - 0.5) * rx * 1.55;
    const py = y - ry * 0.16 + (hash2(i, seed, 43) - 0.5) * ry * 0.95;
    const s = 2.2 + hash2(i, seed, 47) * Math.max(2.5, ry * 0.14);
    ctx.fillStyle = 'rgba(16,38,40,.5)';
    ellipse(ctx, px + s * 0.3, py + s * 0.75, s * 1.25, s * 0.42); ctx.fill();
    ctx.fillStyle = i % 3 ? '#1d4a40' : '#2f6b4e';
    ctx.beginPath();
    ctx.arc(px, py, s * 1.2, 0, TAU);
    ctx.arc(px - s * 0.75, py + s * 0.25, s * 0.85, 0, TAU);
    ctx.arc(px + s * 0.75, py + s * 0.25, s * 0.85, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(214,230,150,.55)';
    ctx.beginPath();
    ctx.arc(px + s * 0.38, py - s * 0.42, s * 0.52, 0, TAU);
    ctx.fill();
  }
  // Palms
  ctx.strokeStyle = '#274d42';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 6; i++) {
    const px = x + (hash2(i, seed, 71) - 0.5) * rx * 1.6;
    const py = y + ry * (0.18 + hash2(i, seed, 72) * 0.35);
    const ph = ry * (0.34 + hash2(i, seed, 73) * 0.22);
    const lean = (hash2(i, seed, 74) - 0.5) * 8;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.quadraticCurveTo(px + lean * 0.4, py - ph * 0.6, px + lean, py - ph);
    ctx.stroke();
    ctx.strokeStyle = '#2f6b4e';
    for (let f = 0; f < 6; f++) {
      const a = Math.PI * (0.05 + f * 0.18);
      ctx.beginPath();
      ctx.moveTo(px + lean, py - ph);
      ctx.quadraticCurveTo(
        px + lean + Math.cos(a) * ph * 0.42, py - ph - Math.sin(a) * ph * 0.30,
        px + lean + Math.cos(a) * ph * 0.62, py - ph - Math.sin(a) * ph * 0.16 + ph * 0.14);
      ctx.stroke();
    }
    ctx.strokeStyle = '#274d42';
  }
}

export function drawIslandFoam(ctx, w, horizon, time) {
  /* Drifting foam flecks and half-submerged reef arcs in open water. */
  ctx.save();
  for (let i = 0; i < 46; i++) {
    const depth = hash2(i, 44, 22);
    const x = ((hash2(i, 44, 19) * (w + 60) + time * (5 + depth * 16)) % (w + 60) + w + 60) % (w + 60) - 30;
    const y = horizon + 26 + depth * depth * 190;
    const rx = 4 + hash2(i, 44, 27) * 20 * (0.4 + depth);
    ctx.strokeStyle = `rgba(205,240,222,${0.06 + hash2(i, 44, 30) * 0.15})`;
    ctx.lineWidth = 1 + depth;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, 1.2 + depth * 2, 0, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
  }
  ctx.restore();
}

/* ===========================================================================
   Village & houses
   =========================================================================== */
export function drawVillage(ctx, x, y, size, time) {
  ctx.save();
  // Warm halo of pooled lamplight so the village glows as one place.
  glowDot(ctx, x, y, size * 0.85, 'rgba(255,196,110,.20)', 'rgba(255,196,110,0)');

  // Back row smaller / dimmer, front row larger — instant depth.
  for (let i = 0; i < 16; i++) {
    const back = i < 7;
    const hx = x + (hash2(i, 8, 22) - 0.5) * size * (back ? 1.5 : 1.25);
    const hy = y + (hash2(i, 3, 42) - 0.5) * size * 0.30 + (back ? -size * 0.10 : size * 0.06);
    const s = size * (back ? 0.045 : 0.068) * (0.8 + hash2(i, 5, 74) * 0.55);
    drawHouse(ctx, hx, hy, s, time, i);
  }
  // Clock tower at the village heart.
  const tw = size * 0.075, th = size * 0.34;
  ctx.fillStyle = '#e6d3ae';
  ctx.fillRect(x - tw / 2, y - th, tw, th);
  ctx.fillStyle = '#8c4a4a';
  ctx.beginPath();
  ctx.moveTo(x - tw * 0.85, y - th);
  ctx.lineTo(x, y - th - size * 0.13);
  ctx.lineTo(x + tw * 0.85, y - th);
  ctx.closePath(); ctx.fill();
  glowDot(ctx, x, y - th * 0.82, size * 0.10, 'rgba(255,224,150,.85)', 'rgba(255,224,150,0)');
  ctx.fillStyle = '#fff0c4';
  ctx.beginPath(); ctx.arc(x, y - th * 0.82, size * 0.032, 0, TAU); ctx.fill();

  // Festoon string lights sagging between two poles across the village.
  for (let strand = 0; strand < 2; strand++) {
    const x0 = x - size * 0.62, x1 = x + size * 0.62;
    const y0 = y - size * (0.16 + strand * 0.10);
    const sag = size * 0.13;
    ctx.strokeStyle = 'rgba(40,36,52,.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(x, y0 + sag * 2, x1, y0);
    ctx.stroke();
    for (let i = 1; i < 12; i++) {
      const t = i / 12;
      const bx = lerp(x0, x1, t);
      const by = lerp(y0, y0, t) + 2 * sag * t * (1 - t) * 2 * 0.5 + sag * 2 * t * (1 - t);
      const flicker = 0.75 + 0.25 * Math.sin(time * 3 + i * 1.7 + strand * 4);
      ctx.fillStyle = `rgba(255,${205 + (i % 3) * 12},120,${0.9 * flicker})`;
      ctx.beginPath(); ctx.arc(bx, by + 2, 1.7, 0, TAU); ctx.fill();
    }
  }
  ctx.restore();
}

export function drawHouse(ctx, x, y, s, time, id) {
  ctx.save();
  // Ground shadow
  ctx.fillStyle = 'rgba(14,26,40,.45)';
  ellipse(ctx, x + s * 0.15, y + s * 0.48, s * 0.85, s * 0.22); ctx.fill();
  // Walls — warm plaster tones, shaded on the left.
  const wall = ['#e8cf9f', '#dfc294', '#eed9b4', '#d9b98c'][id % 4];
  ctx.fillStyle = wall;
  ctx.fillRect(x - s * 0.58, y - s * 0.34, s * 1.16, s * 0.82);
  ctx.fillStyle = 'rgba(90,60,70,.28)';
  ctx.fillRect(x - s * 0.58, y - s * 0.34, s * 0.34, s * 0.82);
  // Roof: terracotta / slate / teal, with a lit right slope.
  const roof = ['#b3554a', '#7a4a56', '#3f6b66', '#a34c4c'][id % 4];
  ctx.fillStyle = roof;
  ctx.beginPath();
  ctx.moveTo(x - s * 0.78, y - s * 0.30);
  ctx.lineTo(x, y - s * 0.92);
  ctx.lineTo(x + s * 0.78, y - s * 0.30);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,190,130,.30)';
  ctx.beginPath();
  ctx.moveTo(x, y - s * 0.92);
  ctx.lineTo(x + s * 0.78, y - s * 0.30);
  ctx.lineTo(x + s * 0.30, y - s * 0.30);
  ctx.closePath(); ctx.fill();
  // Chimney with a lazy smoke curl on some houses.
  if (id % 3 === 0) {
    ctx.fillStyle = '#6b5560';
    ctx.fillRect(x + s * 0.34, y - s * 0.86, s * 0.16, s * 0.34);
    for (let p = 0; p < 3; p++) {
      const t = ((time * 0.14 + p / 3 + id * 0.37) % 1);
      ctx.fillStyle = `rgba(220,215,225,${0.30 * (1 - t)})`;
      ctx.beginPath();
      ctx.arc(x + s * 0.42 + t * s * 0.7, y - s * 0.92 - t * s * 0.9, s * (0.10 + t * 0.22), 0, TAU);
      ctx.fill();
    }
  }
  // Lit windows, each flickering on its own phase; one dark window for life.
  const lit = (wx, phase) => {
    const a = 0.82 + 0.18 * Math.sin(time * 2.4 + phase);
    ctx.fillStyle = `rgba(255,216,130,${a})`;
    ctx.fillRect(wx, y - s * 0.14, s * 0.20, s * 0.26);
    ctx.fillStyle = 'rgba(120,80,50,.8)';
    ctx.fillRect(wx + s * 0.09, y - s * 0.14, 1, s * 0.26);
  };
  lit(x - s * 0.42, id * 2.1);
  if (id % 4 !== 3) lit(x + s * 0.20, id * 3.7);
  else { ctx.fillStyle = '#3c3a52'; ctx.fillRect(x + s * 0.20, y - s * 0.14, s * 0.20, s * 0.26); }
  // Door + porch lantern
  ctx.fillStyle = '#54404a';
  ctx.fillRect(x - s * 0.08, y + s * 0.04, s * 0.18, s * 0.44);
  ctx.fillStyle = `rgba(255,224,150,${0.8 + 0.2 * Math.sin(time * 4 + id)})`;
  ctx.beginPath(); ctx.arc(x + s * 0.20, y - s * 0.02, s * 0.055, 0, TAU); ctx.fill();
  ctx.restore();
}

/* ===========================================================================
   Volcano
   =========================================================================== */
export function drawVolcano(ctx, x, y, size, time) {
  ctx.save();
  const peakY = y - size * 0.62;
  const baseY = y + size * 0.16;
  // Island shelf the cone rises from.
  ctx.fillStyle = 'rgba(12,30,46,.4)';
  ellipse(ctx, x, baseY + size * 0.03, size * 0.46, size * 0.10); ctx.fill();
  ctx.fillStyle = '#3d5c55';
  ellipse(ctx, x, baseY, size * 0.44, size * 0.09, 0, Math.PI, TAU); ctx.fill();

  // Cone in three facets: shadow flank, mid tone, sunlit flank.
  const facet = (pts, col) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath(); ctx.fill();
  };
  facet([[x - size * 0.40, baseY], [x - size * 0.07, peakY], [x - size * 0.01, baseY]], '#33414f');
  facet([[x - size * 0.07, peakY], [x + size * 0.05, peakY - size * 0.015],
         [x + size * 0.16, baseY], [x - size * 0.01, baseY]], '#4a4a58');
  facet([[x + size * 0.05, peakY - size * 0.015], [x + size * 0.42, baseY],
         [x + size * 0.16, baseY]], '#7a5450');
  // Gully streaks running down the flanks.
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const gx = lerp(x - size * 0.05, x + size * 0.08, t);
    ctx.strokeStyle = i % 2 ? 'rgba(20,28,40,.35)' : 'rgba(255,180,130,.16)';
    ctx.beginPath();
    ctx.moveTo(gx, peakY + size * 0.05);
    ctx.quadraticCurveTo(gx + (t - 0.5) * size * 0.22, y - size * 0.18,
                         gx + (t - 0.5) * size * 0.55, baseY - size * 0.01);
    ctx.stroke();
  }
  // Snow / ash cap catching the last light.
  ctx.fillStyle = 'rgba(240,226,214,.85)';
  ctx.beginPath();
  ctx.moveTo(x - size * 0.085, peakY + size * 0.075);
  ctx.lineTo(x - size * 0.07, peakY);
  ctx.quadraticCurveTo(x, peakY - size * 0.035, x + size * 0.055, peakY - size * 0.01);
  ctx.lineTo(x + size * 0.085, peakY + size * 0.07);
  ctx.lineTo(x + size * 0.03, peakY + size * 0.045);
  ctx.lineTo(x - size * 0.02, peakY + size * 0.085);
  ctx.closePath(); ctx.fill();

  // Crater glow + branching lava flows, pulsing slowly.
  const pulse = 0.75 + 0.25 * Math.sin(time * 1.7);
  glowDot(ctx, x, peakY, size * 0.16, `rgba(255,120,60,${0.5 * pulse})`, 'rgba(255,90,40,0)');
  ctx.save();
  ctx.shadowColor = '#ff5b38';
  ctx.shadowBlur = 12;
  ctx.lineCap = 'round';
  const flows = [
    [[0, 0.01], [0.05, 0.16], [0.03, 0.34], [0.09, 0.52]],
    [[-0.02, 0.02], [-0.09, 0.20], [-0.07, 0.38]],
    [[0.03, 0.02], [0.14, 0.18], [0.20, 0.40]],
  ];
  flows.forEach((flow, fi) => {
    ctx.strokeStyle = `rgba(255,${120 + fi * 25},55,${0.85 * pulse})`;
    ctx.lineWidth = size * 0.016;
    ctx.beginPath();
    flow.forEach(([fx, fy], i) => {
      const px = x + fx * size, py = peakY + fy * size;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.strokeStyle = `rgba(255,214,130,${0.8 * pulse})`;
    ctx.lineWidth = size * 0.006;
    ctx.stroke();
  });
  ctx.restore();
  // Ember sparks drifting up from the crater.
  for (let i = 0; i < 14; i++) {
    const t = (time * 0.10 + hash2(i, 3, 91)) % 1;
    const ex = x + (hash2(i, 4, 92) - 0.5) * size * 0.10 + t * size * 0.10;
    const ey = peakY - t * size * 0.34;
    ctx.fillStyle = `rgba(255,${170 - t * 80},80,${(1 - t) * 0.9})`;
    ctx.fillRect(ex, ey, 1.8, 1.8);
  }
  // Smoke plume: puffs that grow, drift with the wind and fade.
  for (let i = 0; i < 11; i++) {
    const t = (time * 0.045 + i / 11) % 1;
    const sx = x + t * t * size * 0.42 + Math.sin(i * 9 + time * 0.3) * size * 0.02;
    const sy = peakY - size * (0.06 + t * 0.52);
    const sr = size * (0.035 + t * 0.115);
    const g = ctx.createRadialGradient(sx - sr * 0.3, sy - sr * 0.3, 0, sx, sy, sr);
    g.addColorStop(0, `rgba(206,196,214,${0.42 * (1 - t)})`);
    g.addColorStop(0.7, `rgba(96,90,118,${0.34 * (1 - t)})`);
    g.addColorStop(1, 'rgba(80,76,104,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(sx, sy, sr, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

/* ===========================================================================
   Lighthouse
   =========================================================================== */
export function drawLighthouse(ctx, x, y, size, time) {
  ctx.save();
  const baseY = y + size * 0.42;
  const lampY = y - size * 0.30;
  const angle = time * 0.55; // slow, stately sweep

  // Twin rotating beams, drawn first so the tower sits over their roots.
  // Beam length foreshortens as it swings toward / away from the viewer.
  for (const dir of [0, Math.PI]) {
    const a = angle + dir;
    const len = size * (2.6 + Math.abs(Math.cos(a)) * 1.5);
    const ex = x + Math.cos(a) * len;
    const ey = lampY + Math.sin(a) * len * 0.34; // beams stay near-horizontal
    const spread = size * 0.30;
    const g = ctx.createLinearGradient(x, lampY, ex, ey);
    g.addColorStop(0, 'rgba(255,236,180,.42)');
    g.addColorStop(0.6, 'rgba(255,224,160,.14)');
    g.addColorStop(1, 'rgba(255,220,152,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x, lampY);
    ctx.lineTo(ex, ey - spread);
    ctx.lineTo(ex, ey + spread);
    ctx.closePath(); ctx.fill();
    // Bright core of the beam.
    const g2 = ctx.createLinearGradient(x, lampY, ex, ey);
    g2.addColorStop(0, 'rgba(255,246,210,.5)');
    g2.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = g2;
    ctx.beginPath();
    ctx.moveTo(x, lampY);
    ctx.lineTo(ex, ey - spread * 0.32);
    ctx.lineTo(ex, ey + spread * 0.32);
    ctx.closePath(); ctx.fill();
  }

  // Rocky islet + foam collar.
  ctx.fillStyle = '#3c4656';
  ctx.beginPath();
  ctx.moveTo(x - size * 0.34, baseY + size * 0.06);
  ctx.lineTo(x - size * 0.20, baseY - size * 0.10);
  ctx.lineTo(x + size * 0.16, baseY - size * 0.12);
  ctx.lineTo(x + size * 0.36, baseY + size * 0.06);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = `rgba(210,240,225,${0.4 + 0.2 * Math.sin(time * 1.6)})`;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(x, baseY + size * 0.07, size * 0.40, size * 0.07, 0, 0.15, Math.PI - 0.15);
  ctx.stroke();

  // Tapered tower with red bands, clipped so bands follow the taper.
  const topW = size * 0.085, botW = size * 0.135;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x - botW, baseY);
  ctx.lineTo(x - topW, lampY + size * 0.06);
  ctx.lineTo(x + topW, lampY + size * 0.06);
  ctx.lineTo(x + botW, baseY);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = '#f2e7cf';
  ctx.fillRect(x - botW, lampY, botW * 2, baseY - lampY);
  ctx.fillStyle = '#b04a4a';
  for (let i = 0; i < 3; i++) {
    ctx.fillRect(x - botW, lampY + size * (0.14 + i * 0.20), botW * 2, size * 0.10);
  }
  ctx.fillStyle = 'rgba(70,50,80,.30)';           // shadow side
  ctx.fillRect(x - botW, lampY, botW * 0.8, baseY - lampY);
  ctx.fillStyle = 'rgba(255,196,130,.35)';        // sun side
  ctx.fillRect(x + botW * 0.45, lampY, botW * 0.55, baseY - lampY);
  ctx.restore();
  // Windows up the tower, keeper's cottage at the foot.
  ctx.fillStyle = 'rgba(255,220,140,.95)';
  for (let i = 0; i < 3; i++) ctx.fillRect(x - 1.5, lampY + size * (0.20 + i * 0.20), 3, 4);
  drawHouse(ctx, x + size * 0.30, baseY - size * 0.05, size * 0.16, time, 5);

  // Gallery, lamp room and cap.
  ctx.fillStyle = '#4a3f52';
  ctx.fillRect(x - size * 0.13, lampY + size * 0.035, size * 0.26, size * 0.035);
  ctx.fillStyle = '#ffe9b0';
  ctx.fillRect(x - size * 0.085, lampY - size * 0.055, size * 0.17, size * 0.09);
  ctx.fillStyle = '#4a3f52';
  for (let i = -1; i <= 1; i++) ctx.fillRect(x + i * size * 0.055 - 1, lampY - size * 0.055, 2, size * 0.09);
  ctx.beginPath();
  ctx.moveTo(x - size * 0.14, lampY - size * 0.05);
  ctx.lineTo(x, lampY - size * 0.19);
  ctx.lineTo(x + size * 0.14, lampY - size * 0.05);
  ctx.closePath(); ctx.fill();
  // Lamp glare, swelling as a beam swings toward the viewer.
  const facing = Math.pow(Math.abs(Math.sin(angle)), 3);
  glowDot(ctx, x, lampY - size * 0.01, size * (0.30 + facing * 0.35),
    `rgba(255,240,195,${0.55 + facing * 0.35})`, 'rgba(255,240,195,0)');
  ctx.restore();
}

/* ===========================================================================
   Wind turbines
   =========================================================================== */
export function drawWindTurbines(ctx, w, horizon, time) {
  /* A row of turbines along a mid-ground ridge island. Blades are tapered
     shapes (not lines), each rotor on its own phase and speed, with a
     blinking red aviation light on every nacelle. */
  const spots = [
    { x: 0.345, y: 26, s: 30 }, { x: 0.415, y: 18, s: 36 },
    { x: 0.490, y: 24, s: 32 }, { x: 0.660, y: 30, s: 26 },
  ];
  // Ridge they stand on.
  ctx.fillStyle = '#2e4f52';
  ctx.beginPath();
  ctx.moveTo(w * 0.30, horizon + 44);
  ctx.quadraticCurveTo(w * 0.44, horizon + 2, w * 0.55, horizon + 40);
  ctx.quadraticCurveTo(w * 0.63, horizon + 18, w * 0.70, horizon + 44);
  ctx.lineTo(w * 0.70, horizon + 52);
  ctx.lineTo(w * 0.30, horizon + 52);
  ctx.closePath(); ctx.fill();

  spots.forEach((spot, i) => {
    const x = w * spot.x;
    const baseY = horizon + spot.y + spot.s * 0.9;
    const hubY = horizon + spot.y;
    const s = spot.s;
    // Tapered mast with a lit edge.
    ctx.fillStyle = '#cfd6cf';
    ctx.beginPath();
    ctx.moveTo(x - 2.2, baseY);
    ctx.lineTo(x - 1.1, hubY);
    ctx.lineTo(x + 1.1, hubY);
    ctx.lineTo(x + 2.2, baseY);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,196,140,.5)';
    ctx.fillRect(x + 0.6, hubY, 1, baseY - hubY);
    // Rotor: three tapered blades.
    const rot = time * (1.5 + i * 0.17) + i * 2.1;
    ctx.fillStyle = '#e8ede6';
    for (let blade = 0; blade < 3; blade++) {
      const a = rot + blade * TAU / 3;
      const tipX = x + Math.cos(a) * s;
      const tipY = hubY + Math.sin(a) * s;
      const px = Math.cos(a + Math.PI / 2), py = Math.sin(a + Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(x + px * 2.4, hubY + py * 2.4);
      ctx.quadraticCurveTo(x + Math.cos(a) * s * 0.55 + px * 2.8,
                           hubY + Math.sin(a) * s * 0.55 + py * 2.8, tipX, tipY);
      ctx.quadraticCurveTo(x + Math.cos(a) * s * 0.55 - px * 1.2,
                           hubY + Math.sin(a) * s * 0.55 - py * 1.2,
                           x - px * 2.4, hubY - py * 2.4);
      ctx.closePath(); ctx.fill();
    }
    // Nacelle + hub + blinking beacon.
    ctx.fillStyle = '#dde3da';
    ellipse(ctx, x, hubY, 5.5, 3.4); ctx.fill();
    ctx.fillStyle = '#f4f6f0';
    ctx.beginPath(); ctx.arc(x, hubY, 2.6, 0, TAU); ctx.fill();
    const blink = Math.sin(time * 2.2 + i * 1.3) > 0.55;
    if (blink) {
      glowDot(ctx, x, hubY - 5, 7, 'rgba(255,90,80,.8)', 'rgba(255,90,80,0)');
      ctx.fillStyle = '#ff6a5e';
      ctx.beginPath(); ctx.arc(x, hubY - 5, 1.6, 0, TAU); ctx.fill();
    }
  });
}

/* ===========================================================================
   Boats, bridge, harbour, road
   =========================================================================== */
export function drawBoats(ctx, w, horizon, time) {
  const boats = [
    { x: 0.24, y: 74, s: 11, sail: '#f7e8c8' },
    { x: 0.47, y: 104, s: 14, sail: '#f2c9a0' },
    { x: 0.68, y: 62, s: 9, sail: '#e8d9f0' },
    { x: 0.86, y: 128, s: 16, sail: '#f7e8c8' },
  ];
  boats.forEach((boat, i) => {
    const bob = Math.sin(time * 1.1 + i * 2.4) * 2;
    const x = w * boat.x + Math.sin(time * 0.16 + i * 1.8) * 14;
    const y = horizon + boat.y + bob;
    const s = boat.s;
    const heel = Math.sin(time * 0.9 + i) * 0.05;
    // Wake: a long V of broken foam trailing behind the stern, dashes
    // fading and spreading with distance, plus a churned patch at the hull.
    ctx.save();
    ctx.lineCap = 'round';
    for (let k = 0; k < 12; k++) {
      const t = k / 11;
      const wx = x - s * 1.2 - t * s * 9.5;
      const spread = s * (0.25 + t * 1.5);
      const a = 0.55 * (1 - t) + 0.06;
      ctx.strokeStyle = `rgba(215,245,230,${a})`;
      ctx.lineWidth = 2.2 - t * 1.1;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(wx, y + s * 0.45 + side * spread * 0.42 + t * s * 0.5);
        ctx.lineTo(wx - s * (0.9 - t * 0.3), y + s * 0.45 + side * spread * 0.48 + t * s * 0.55);
        ctx.stroke();
      }
      if (k % 2 === 0) { // centre churn
        ctx.strokeStyle = `rgba(200,238,225,${a * 0.8})`;
        ctx.beginPath();
        ctx.moveTo(wx, y + s * 0.5 + t * s * 0.5);
        ctx.lineTo(wx - s * 0.7, y + s * 0.52 + t * s * 0.55);
        ctx.stroke();
      }
    }
    ctx.restore();
    ctx.fillStyle = 'rgba(255,205,140,.14)';
    for (let r = 0; r < 4; r++) ctx.fillRect(x - s * 0.5 + (r % 2) * 3, y + s * 0.6 + r * 3, s, 1.2);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(heel);
    // Hull with a painted stripe.
    ctx.fillStyle = '#4a3d52';
    ctx.beginPath();
    ctx.moveTo(-s * 1.25, 0);
    ctx.lineTo(s * 1.35, 0);
    ctx.lineTo(s * 0.85, s * 0.52);
    ctx.lineTo(-s * 0.80, s * 0.52);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = i % 2 ? '#c25a52' : '#3f8a80';
    ctx.fillRect(-s * 1.18, s * 0.08, s * 2.42, s * 0.14);
    // Mast, main + jib sails catching the sunset.
    ctx.strokeStyle = '#5a4a52';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -s * 1.85); ctx.stroke();
    ctx.fillStyle = boat.sail;
    ctx.beginPath();
    ctx.moveTo(s * 0.08, -s * 1.80);
    ctx.quadraticCurveTo(s * 0.95, -s * 0.85, s * 0.85, -s * 0.06);
    ctx.lineTo(s * 0.08, -s * 0.06);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,178,120,.55)';
    ctx.beginPath();
    ctx.moveTo(-s * 0.08, -s * 1.70);
    ctx.quadraticCurveTo(-s * 0.80, -s * 0.80, -s * 0.95, -s * 0.06);
    ctx.lineTo(-s * 0.08, -s * 0.06);
    ctx.closePath(); ctx.fill();
    // Stern lantern.
    glowDot(ctx, -s * 1.1, -s * 0.25, s * 0.55, 'rgba(255,214,140,.75)', 'rgba(255,214,140,0)');
    ctx.restore();
  });
}

export function drawBridge(ctx, x, y, length, time) {
  /* Suspension bridge between the mid islands: two towers, main cables in
     catenary curves, hangers, a deck with a string of lamps and one tiny
     car crossing with headlights. */
  ctx.save();
  const x0 = x - length / 2, x1 = x + length / 2;
  const towerH = length * 0.30;
  const deckY = y;
  const towers = [x - length * 0.26, x + length * 0.26];
  // Water reflection of the lamps.
  ctx.fillStyle = 'rgba(255,205,140,.13)';
  for (let i = 0; i < 9; i++) {
    const lx = lerp(x0 + 6, x1 - 6, i / 8);
    ctx.fillRect(lx - 4 + Math.sin(time * 2 + i) * 2, deckY + 12 + (i % 3) * 4, 9, 1.4);
  }
  // Towers
  ctx.fillStyle = '#5d5468';
  for (const tx of towers) {
    ctx.fillRect(tx - 3, deckY - towerH, 2.6, towerH + 14);
    ctx.fillRect(tx + 0.6, deckY - towerH, 2.6, towerH + 14);
    ctx.fillRect(tx - 3, deckY - towerH * 0.55, 6.2, 2.4);
    ctx.fillStyle = '#ff8a70';
    ctx.beginPath(); ctx.arc(tx, deckY - towerH - 2, 1.7, 0, TAU); ctx.fill();
    ctx.fillStyle = '#5d5468';
  }
  // Main cables: anchor -> tower -> sag -> tower -> anchor.
  ctx.strokeStyle = 'rgba(230,220,205,.85)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x0, deckY - 2);
  ctx.quadraticCurveTo((x0 + towers[0]) / 2, deckY - towerH * 0.45, towers[0], deckY - towerH);
  ctx.quadraticCurveTo(x, deckY - towerH * 0.18, towers[1], deckY - towerH);
  ctx.quadraticCurveTo((x1 + towers[1]) / 2, deckY - towerH * 0.45, x1, deckY - 2);
  ctx.stroke();
  // Hangers down to the deck.
  ctx.strokeStyle = 'rgba(220,210,195,.45)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 16; i++) {
    const t = i / 16;
    const hx = lerp(x0, x1, t);
    // Approximate cable height: parabola between towers, ramps outside.
    let cy;
    if (hx < towers[0]) cy = lerp(deckY - 2, deckY - towerH, (hx - x0) / (towers[0] - x0));
    else if (hx > towers[1]) cy = lerp(deckY - towerH, deckY - 2, (hx - towers[1]) / (x1 - towers[1]));
    else {
      const u = (hx - towers[0]) / (towers[1] - towers[0]);
      cy = deckY - towerH + Math.sin(u * Math.PI) * towerH * 0.82;
    }
    ctx.beginPath(); ctx.moveTo(hx, cy); ctx.lineTo(hx, deckY); ctx.stroke();
  }
  // Deck + lamps.
  ctx.fillStyle = '#463e52';
  ctx.fillRect(x0, deckY, length, 4.5);
  ctx.fillStyle = 'rgba(255,196,140,.5)';
  ctx.fillRect(x0, deckY, length, 1.2);
  for (let i = 0; i < 9; i++) {
    const lx = lerp(x0 + 6, x1 - 6, i / 8);
    glowDot(ctx, lx, deckY - 5, 7, 'rgba(255,214,150,.65)', 'rgba(255,214,150,0)');
    ctx.fillStyle = '#ffe2a8';
    ctx.beginPath(); ctx.arc(lx, deckY - 5, 1.5, 0, TAU); ctx.fill();
  }
  // One car crossing, headlights on.
  const carT = (time * 0.03) % 1;
  const carX = lerp(x0 + 8, x1 - 8, carT);
  ctx.fillStyle = '#e8e2d4';
  ctx.fillRect(carX - 5, deckY - 4.5, 10, 3.4);
  ctx.fillRect(carX - 3, deckY - 7, 6, 2.8);
  glowDot(ctx, carX + 7, deckY - 3, 8, 'rgba(255,240,190,.8)', 'rgba(255,240,190,0)');
  ctx.fillStyle = '#ff7a66';
  ctx.fillRect(carX - 5.6, deckY - 3.6, 1.4, 1.6);
  ctx.restore();
}

export function drawIslandRoad(ctx, w, h, horizon) {
  /* Switchback road climbing the foreground island, with a dashed centre
     line and warm edge reflectors. */
  ctx.save();
  ctx.lineCap = 'round';
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(w * 0.175, h * 1.0);
    ctx.bezierCurveTo(w * 0.30, h * 0.94, w * 0.20, h * 0.88, w * 0.32, h * 0.845);
    ctx.bezierCurveTo(w * 0.42, h * 0.815, w * 0.38, h * 0.78, w * 0.475, horizon + (h - horizon) * 0.78);
  };
  ctx.strokeStyle = 'rgba(30,34,46,.9)';
  ctx.lineWidth = Math.max(5, h * 0.016);
  path(); ctx.stroke();
  ctx.strokeStyle = 'rgba(240,220,170,.75)';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([7, 7]);
  path(); ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

export function drawHarbour(ctx, x, y, time) {
  /* Stone pier with moored fishing boats, crates, a crane silhouette and
     lanterns reflecting in the water. */
  ctx.save();
  ctx.fillStyle = 'rgba(255,205,140,.14)';
  for (let i = 0; i < 5; i++) ctx.fillRect(x - 34 + i * 16 + Math.sin(time * 2 + i * 2) * 2, y + 9 + (i % 2) * 4, 11, 1.4);
  // Pier deck + posts
  ctx.fillStyle = '#6b5847';
  ctx.fillRect(x - 46, y - 3, 92, 5);
  ctx.fillStyle = '#4c3e34';
  for (let i = 0; i < 6; i++) ctx.fillRect(x - 42 + i * 17, y + 2, 3, 9);
  // Crane
  ctx.strokeStyle = '#54465a';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(x + 30, y - 3); ctx.lineTo(x + 30, y - 34);
  ctx.lineTo(x + 2, y - 40);
  ctx.moveTo(x + 30, y - 34); ctx.lineTo(x + 44, y - 26);
  ctx.stroke();
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(x + 8, y - 39); ctx.lineTo(x + 8, y - 22); ctx.stroke();
  ctx.fillStyle = '#8c6a4a';
  ctx.fillRect(x + 3, y - 22, 10, 8);
  // Crates & barrels
  ctx.fillStyle = '#9a7a54';
  ctx.fillRect(x - 40, y - 11, 9, 8);
  ctx.fillRect(x - 30, y - 9, 7, 6);
  ctx.fillStyle = '#7a4a4a';
  ctx.fillRect(x + 36, y - 10, 6, 7);
  // Moored boats bobbing at the pier.
  for (let i = 0; i < 3; i++) {
    const bx = x - 28 + i * 27;
    const by = y + 8 + Math.sin(time * 1.3 + i * 2.2) * 1.6;
    ctx.fillStyle = ['#a84c50', '#d8c49c', '#3f7a72'][i];
    ctx.beginPath();
    ctx.moveTo(bx - 10, by);
    ctx.lineTo(bx + 11, by);
    ctx.lineTo(bx + 7, by + 5);
    ctx.lineTo(bx - 6, by + 5);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#5a4a52';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx, by - 13); ctx.stroke();
    glowDot(ctx, bx, by - 14, 6, 'rgba(255,220,150,.8)', 'rgba(255,220,150,0)');
  }
  // Pier lanterns
  for (const lx of [x - 44, x, x + 44]) {
    ctx.strokeStyle = '#4c3e34';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(lx, y - 3); ctx.lineTo(lx, y - 15); ctx.stroke();
    glowDot(ctx, lx, y - 17, 9, 'rgba(255,220,150,.7)', 'rgba(255,220,150,0)');
    ctx.fillStyle = '#ffe6b0';
    ctx.beginPath(); ctx.arc(lx, y - 17, 2, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

/* ===========================================================================
   Runway
   =========================================================================== */
function drawLandingRunway(ctx, w, h, horizon, time) {
  /* The hero strip. Centreline locked at 0.54w under the aircraft, the
     threshold huge in the immediate foreground (piano keys belong at the
     NEAR end — the old drawing shrank them onto the horizon), edge lights
     converging to a vanishing point, PAPI and windsock at readable size.
     t runs 0 at the far end to 1 below the bottom edge; width grows
     linearly with t, which is true perspective for a flat plane. */
  const cx = w * 0.54;
  const farY = horizon + h * 0.012, nearY = h * 1.05;
  const farW = w * 0.013, nearW = w * 0.265;
  const yAt = (t) => farY + (nearY - farY) * t;
  const wAt = (t) => farW + (nearW - farW) * t;
  const quad = (t0, t1, f0, f1) => {          // strip-relative trapezoid
    ctx.beginPath();
    ctx.moveTo(cx + f0 * wAt(t0), yAt(t0));
    ctx.lineTo(cx + f1 * wAt(t0), yAt(t0));
    ctx.lineTo(cx + f1 * wAt(t1), yAt(t1));
    ctx.lineTo(cx + f0 * wAt(t1), yAt(t1));
    ctx.closePath(); ctx.fill();
  };
  ctx.save();
  // Island the strip sits on: foam shore, sand, then grass with mowing bands.
  for (const [grow, col] of [[1.62, 'rgba(64,160,150,.35)'], [1.50, '#c2a273'], [1.38, '#40685a']]) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(cx - wAt(0) * grow - w * 0.02, farY - h * 0.012);
    ctx.lineTo(cx + wAt(0) * grow + w * 0.02, farY - h * 0.012);
    ctx.lineTo(cx + nearW * grow, nearY);
    ctx.lineTo(cx - nearW * grow, nearY);
    ctx.closePath(); ctx.fill();
  }
  for (let i = 0; i < 8; i++) {                // mowing bands in perspective
    const t0 = Math.pow(i / 8, 1.7), t1 = Math.pow((i + 1) / 8, 1.7);
    if (i % 2) continue;
    ctx.fillStyle = 'rgba(150,195,130,.13)';
    quad(t0, t1, -1.38, 1.38);
  }
  ctx.strokeStyle = `rgba(225,248,238,${0.7 + 0.2 * Math.sin(time * 1.6)})`;
  ctx.lineWidth = 2.4; ctx.setLineDash([14, 9]); ctx.lineDashOffset = -time * 18;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + side * (wAt(0) * 1.56 + w * 0.02), farY);
    ctx.lineTo(cx + side * nearW * 1.56, nearY);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  // Palm and pine clusters lining the strip, shrinking with distance.
  for (let i = 0; i < 16; i++) {
    const t = 0.06 + Math.pow(hash2(i, 5, 61), 1.5) * 0.8;
    const side = i % 2 ? -1 : 1;
    const tx = cx + side * wAt(t) * (1.16 + hash2(i, 5, 62) * 0.16);
    const ty = yAt(t), s = 4 + t * h * 0.075;
    ctx.fillStyle = 'rgba(12,26,34,.5)';
    ctx.beginPath(); ctx.ellipse(tx + s * 0.2, ty + 2, s * 0.8, s * 0.18, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#3a3a3a'; ctx.lineWidth = Math.max(1.4, s * 0.09);
    ctx.beginPath(); ctx.moveTo(tx, ty);
    ctx.quadraticCurveTo(tx + side * s * 0.1, ty - s * 0.6, tx + side * s * 0.22, ty - s);
    ctx.stroke();
    ctx.fillStyle = i % 3 ? '#1f4d40' : '#2c6450';
    for (const [ox, oy, r] of [[0, -1.05, 0.52], [-0.4, -0.85, 0.38], [0.42, -0.88, 0.4]]) {
      ctx.beginPath(); ctx.arc(tx + side * s * 0.22 + ox * s, ty + oy * s, r * s, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,205,140,.55)';
    ctx.beginPath(); ctx.arc(tx + side * s * 0.22 + s * 0.22, ty - s * 1.22, s * 0.24, 0, TAU); ctx.fill();
  }

  // Asphalt with a dusk sheen and the sun smearing down its right side.
  ctx.fillStyle = vGrad(ctx, `lwy|${Math.round(farY)}|${h}`, farY, nearY, [
    [0, '#454b63'], [0.4, '#333950'], [1, '#252a3f'],
  ]);
  quad(0, 1, -1, 1);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - farW, farY); ctx.lineTo(cx + farW, farY);
  ctx.lineTo(cx + nearW, nearY); ctx.lineTo(cx - nearW, nearY);
  ctx.closePath(); ctx.clip();
  const sheen = ctx.createLinearGradient(cx, farY, cx + nearW, nearY);
  sheen.addColorStop(0, 'rgba(255,190,125,0)');
  sheen.addColorStop(0.75, 'rgba(255,190,125,.16)');
  sheen.addColorStop(1, 'rgba(255,205,150,.05)');
  ctx.fillStyle = sheen; ctx.fillRect(cx - nearW, farY, nearW * 2, nearY - farY);
  for (let i = 0; i < 40; i++) {               // cracks and patches
    const t = Math.pow(hash2(i, 9, 71), 1.4);
    const px = cx + (hash2(i, 9, 72) - 0.5) * 1.7 * wAt(t);
    ctx.strokeStyle = 'rgba(14,17,28,.4)'; ctx.lineWidth = 1 + t * 1.4;
    ctx.beginPath(); ctx.moveTo(px, yAt(t));
    ctx.lineTo(px + (hash2(i, 9, 73) - 0.5) * wAt(t) * 0.3, yAt(t) + 4 + t * 16);
    ctx.stroke();
  }
  // Rubber laid down by a hundred landings, darkest in the touchdown zone.
  for (const side of [-1, 1]) {
    ctx.fillStyle = 'rgba(10,12,20,.5)';
    quad(0.30, 0.78, side * 0.16, side * 0.40);
    ctx.fillStyle = 'rgba(10,12,20,.30)';
    quad(0.10, 0.34, side * 0.20, side * 0.36);
  }
  ctx.restore();

  // Threshold piano keys, huge in the foreground, with green threshold lights.
  ctx.fillStyle = '#f8eed4';
  for (let i = 0; i < 8; i++) {
    const f = -0.86 + i * 0.245;
    if (Math.abs(f + 0.07) < 0.10) continue;   // centreline gap
    quad(0.815, 0.985, f, f + 0.135);
  }
  for (let i = 0; i <= 10; i++) {
    const lx = cx + (-1 + i * 0.2) * wAt(0.805);
    glowDot(ctx, lx, yAt(0.805), h * 0.035, 'rgba(90,255,180,.7)', 'rgba(90,255,180,0)');
    ctx.fillStyle = '#7dffc4';
    ctx.beginPath(); ctx.arc(lx, yAt(0.805), 2.6, 0, TAU); ctx.fill();
  }
  // Designator stretched along the strip, then touchdown bars and aiming point.
  ctx.save();
  ctx.translate(cx, yAt(0.765));
  ctx.scale(wAt(0.75) / (h * 0.20), 1.55);
  ctx.fillStyle = '#f8eed4';
  ctx.font = `900 ${h * 0.085}px monospace`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('08', 0, 0);
  ctx.restore();
  ctx.fillStyle = 'rgba(248,238,212,.95)';
  for (const side of [-1, 1]) {
    quad(0.60, 0.685, side * 0.30, side * 0.52);          // aiming point
    for (let i = 0; i < 3; i++) {
      const t = 0.44 + i * 0.055;
      quad(t, t + 0.028, side * 0.24, side * 0.40);       // touchdown bars
      quad(t, t + 0.028, side * 0.50, side * 0.62);
    }
  }
  for (let i = 0; i < 6; i++) {                            // centreline
    const t = 0.035 + Math.pow(i / 6, 1.5) * 0.38;
    quad(t, t + 0.022 + t * 0.05, -0.035, 0.035);
  }
  ctx.fillStyle = 'rgba(248,238,212,.9)';                  // far piano keys
  for (let i = 0; i < 6; i++) quad(0.004, 0.030, -0.8 + i * 0.3, -0.8 + i * 0.3 + 0.16);
  // Edge lines and converging edge lights — amber near, white far, red at the end.
  ctx.strokeStyle = 'rgba(244,234,210,.9)'; ctx.lineWidth = 2.2;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + side * farW * 0.96, farY);
    ctx.lineTo(cx + side * nearW * 0.97, nearY);
    ctx.stroke();
  }
  for (let i = 0; i <= 13; i++) {
    const t = Math.pow(i / 13, 1.85);
    for (const side of [-1, 1]) {
      const lx = cx + side * (wAt(t) + 5 + t * 12), ly = yAt(t);
      const col = i === 0 ? '255,95,80' : t > 0.72 ? '255,205,120' : '255,240,205';
      glowDot(ctx, lx, ly, 6 + t * h * 0.055, `rgba(${col},.75)`, `rgba(${col},0)`);
      ctx.fillStyle = '#3a3f52';
      ctx.fillRect(lx - 1.5 - t * 2, ly, 3 + t * 4, 3 + t * 7);
      ctx.fillStyle = `rgb(${col})`;
      ctx.beginPath(); ctx.arc(lx, ly - 1, 1.6 + t * 3.4, 0, TAU); ctx.fill();
      ctx.fillStyle = `rgba(${col},.35)`;                  // pool on the grass
      ctx.beginPath(); ctx.ellipse(lx, ly + 4 + t * 8, 5 + t * 22, 2 + t * 5, 0, 0, TAU); ctx.fill();
    }
  }

  /* PAPI beside the aiming point: four boxes on posts, two white two red —
     the picture every pilot wants, big enough to read in a thumbnail. */
  const papiT = 0.545, papiY = yAt(papiT);
  for (let i = 0; i < 4; i++) {
    const px = cx - wAt(papiT) - w * 0.018 - i * w * 0.021;
    const s = h * 0.030;
    ctx.strokeStyle = '#2c3040'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(px, papiY + s * 1.1); ctx.lineTo(px, papiY); ctx.stroke();
    ctx.fillStyle = '#1d2130';
    ctx.fillRect(px - s * 0.72, papiY - s * 0.62, s * 1.44, s * 0.95);
    ctx.fillStyle = '#39405a';
    ctx.fillRect(px - s * 0.72, papiY - s * 0.62, s * 1.44, s * 0.22);
    const col = i < 2 ? '255,95,80' : '255,246,225';       // reds inboard
    glowDot(ctx, px, papiY - s * 0.12, s * 2.4, `rgba(${col},.85)`, `rgba(${col},0)`);
    ctx.fillStyle = `rgb(${col})`;
    ctx.beginPath(); ctx.ellipse(px, papiY - s * 0.12, s * 0.46, s * 0.30, 0, 0, TAU); ctx.fill();
  }
  // Windsock in the left foreground, streaming and rippling.
  const wx = cx - wAt(0.78) - w * 0.055, wy = yAt(0.78);
  const poleH = h * 0.21;
  ctx.strokeStyle = '#d5dbd5'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(wx, wy); ctx.lineTo(wx, wy - poleH); ctx.stroke();
  ctx.strokeStyle = 'rgba(90,95,115,.8)'; ctx.lineWidth = 1.4;
  for (const f of [0.25, 0.5, 0.75]) {
    ctx.beginPath(); ctx.moveTo(wx - 7, wy - poleH * f); ctx.lineTo(wx + 7, wy - poleH * f); ctx.stroke();
  }
  glowDot(ctx, wx, wy - poleH - 4, 12, 'rgba(255,110,90,.8)', 'rgba(255,110,90,0)');
  ctx.fillStyle = '#ff7a66';
  ctx.beginPath(); ctx.arc(wx, wy - poleH - 4, 2.6, 0, TAU); ctx.fill();
  for (let i = 0; i < 5; i++) {
    const seg = h * 0.042;
    const sx = wx + 4 + i * seg;
    const sy = wy - poleH + h * 0.012 + Math.sin(time * 3.2 + i * 1.1) * h * 0.008 + i * h * 0.006;
    const r0 = h * (0.030 - i * 0.0045), r1 = h * (0.026 - i * 0.0045);
    ctx.fillStyle = i % 2 ? '#f4ead2' : '#e8765a';
    ctx.beginPath();
    ctx.moveTo(sx, sy - r0); ctx.lineTo(sx + seg, sy - r1 + 2);
    ctx.lineTo(sx + seg, sy + r1 + 2); ctx.lineTo(sx, sy + r0);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(120,70,60,.25)';
    ctx.beginPath();
    ctx.moveTo(sx, sy + r0 * 0.35); ctx.lineTo(sx + seg, sy + r1 * 0.35 + 2);
    ctx.lineTo(sx + seg, sy + r1 + 2); ctx.lineTo(sx, sy + r0);
    ctx.closePath(); ctx.fill();
  }
  // Hangar and a little tower at the far end, beacon sweeping.
  const hx = cx - w * 0.075, hy = farY + h * 0.018;
  ctx.fillStyle = '#5d5468';
  ctx.beginPath();
  ctx.moveTo(hx - w * 0.030, hy + h * 0.030);
  ctx.quadraticCurveTo(hx, hy - h * 0.055, hx + w * 0.030, hy + h * 0.030);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,220,150,.95)';
  ctx.fillRect(hx - w * 0.016, hy + h * 0.006, w * 0.032, h * 0.024);
  const twx = cx + w * 0.068;
  ctx.fillStyle = '#e6d3ae';
  ctx.fillRect(twx - 5, hy - h * 0.075, 10, h * 0.105);
  ctx.fillStyle = '#2c3a4a';
  ctx.fillRect(twx - 10, hy - h * 0.098, 20, h * 0.026);
  ctx.fillStyle = 'rgba(150,235,225,.95)';
  ctx.fillRect(twx - 8, hy - h * 0.094, 16, h * 0.016);
  const beacon = 0.5 + 0.5 * Math.sin(time * 2.6);
  glowDot(ctx, twx, hy - h * 0.108, 10 + beacon * 16,
    `rgba(120,255,190,${0.35 + beacon * 0.5})`, 'rgba(120,255,190,0)');
  ctx.fillStyle = '#8cf0c8';
  ctx.beginPath(); ctx.arc(twx, hy - h * 0.108, 2.4, 0, TAU); ctx.fill();
  ctx.restore();
}

export function drawRunway(ctx, w, h, horizon, scene, mission, time = 0) {
  if (scene === 'landing') { drawLandingRunway(ctx, w, h, horizon, time); return; }
  /* Forced-perspective runway on the right foreground: threshold chevrons,
     piano-key markings, dashed centreline, glowing edge lights, PAPI
     boxes, approach light sequencer, windsock and a small hangar. On the
     landing / title scenes it swings centre-frame and grows. */
  const landing = scene === 'landing';
  const title = scene === 'title';
  const x = w * (landing || title ? 0.56 : 0.715);
  const y = horizon + h * (landing ? 0.03 : title ? 0.10 : 0.20);
  const farW = w * 0.016;
  const nearW = w * (landing ? 0.26 : title ? 0.150 : 0.118);
  const length = h * (landing ? 0.72 : title ? 0.52 : 0.34);
  const widthAt = (t) => farW + (nearW - farW) * t;
  const yAt = (t) => y + length * t;

  ctx.save();
  // Grass apron island the strip sits on.
  ctx.fillStyle = '#3d6656';
  ctx.beginPath();
  ctx.moveTo(x - farW * 3.4, y - 6);
  ctx.lineTo(x + farW * 3.4, y - 6);
  ctx.lineTo(x + nearW * 1.45, y + length + 10);
  ctx.lineTo(x - nearW * 1.45, y + length + 10);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(210,240,220,.5)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Asphalt with a dusk sheen.
  ctx.fillStyle = vGrad(ctx, `rwy|${Math.round(y)}|${Math.round(length)}`, y, y + length, [
    [0, '#3c4258'], [0.5, '#2e3247'], [1, '#23273c'],
  ]);
  ctx.beginPath();
  ctx.moveTo(x - farW, y);
  ctx.lineTo(x + farW, y);
  ctx.lineTo(x + nearW, y + length);
  ctx.lineTo(x - nearW, y + length);
  ctx.closePath(); ctx.fill();

  // Tyre marks in the touchdown zone.
  ctx.fillStyle = 'rgba(12,14,24,.4)';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x + side * farW * 0.30, yAt(0.16));
    ctx.lineTo(x + side * farW * 0.55, yAt(0.16));
    ctx.lineTo(x + side * nearW * 0.34, yAt(0.62));
    ctx.lineTo(x + side * nearW * 0.20, yAt(0.62));
    ctx.closePath(); ctx.fill();
  }

  // Threshold piano keys.
  ctx.fillStyle = '#f7ecd2';
  for (let i = 0; i < 6; i++) {
    const fx = -0.78 + i * 0.31;
    ctx.beginPath();
    ctx.moveTo(x + fx * farW, yAt(0.015));
    ctx.lineTo(x + (fx + 0.17) * farW, yAt(0.015));
    ctx.lineTo(x + (fx + 0.17) * widthAt(0.13), yAt(0.13));
    ctx.lineTo(x + fx * widthAt(0.13), yAt(0.13));
    ctx.closePath(); ctx.fill();
  }
  // Runway designator.
  ctx.fillStyle = '#f7ecd2';
  ctx.font = `bold ${Math.max(9, length * 0.075)}px monospace`;
  ctx.textAlign = 'center';
  ctx.save();
  ctx.translate(x, yAt(0.24));
  ctx.scale(1, 1.7); // stretch along the strip for perspective
  ctx.fillText('08', 0, 0);
  ctx.restore();

  // Centreline dashes, growing toward the viewer.
  ctx.fillStyle = 'rgba(247,236,210,.92)';
  for (let i = 0; i < 7; i++) {
    const t0 = 0.32 + i * 0.095, t1 = t0 + 0.045;
    const w0 = Math.max(1, widthAt(t0) * 0.045);
    const w1 = Math.max(1.4, widthAt(t1) * 0.045);
    ctx.beginPath();
    ctx.moveTo(x - w0, yAt(t0)); ctx.lineTo(x + w0, yAt(t0));
    ctx.lineTo(x + w1, yAt(t1)); ctx.lineTo(x - w1, yAt(t1));
    ctx.closePath(); ctx.fill();
  }
  // Edge lines.
  ctx.strokeStyle = 'rgba(240,230,205,.8)';
  ctx.lineWidth = 1.6;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x + side * farW * 0.94, y);
    ctx.lineTo(x + side * nearW * 0.96, y + length);
    ctx.stroke();
  }
  // Edge lights with halos.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const t = i / 7;
      const lx = x + side * (widthAt(t) + 4 + t * 5);
      const ly = yAt(t);
      glowDot(ctx, lx, ly, 4 + t * 7, 'rgba(255,205,120,.55)', 'rgba(255,205,120,0)');
      ctx.fillStyle = '#ffd98c';
      ctx.beginPath(); ctx.arc(lx, ly, 1.2 + t * 1.6, 0, TAU); ctx.fill();
    }
  }
  // PAPI boxes beside the touchdown zone: two white, two red.
  for (let i = 0; i < 4; i++) {
    const px = x - widthAt(0.20) - 12 - i * 7;
    ctx.fillStyle = i < 2 ? '#fff3d6' : '#ff6a5e';
    ctx.fillRect(px, yAt(0.20), 4.5, 3);
  }
  // Approach sequencer: a flash racing toward the threshold.
  for (let i = 0; i < 7; i++) {
    const t = i / 7;
    const ay = y - 6 - t * length * 0.20;
    const spread = 5 + t * 22;
    const flash = ((performance.now() / 90 | 0) % 7) === i;
    ctx.fillStyle = flash ? '#ffffff' : 'rgba(255,220,160,.75)';
    ctx.fillRect(x - spread, ay, 3.4, 2.2);
    ctx.fillRect(x + spread - 3.4, ay, 3.4, 2.2);
    ctx.fillRect(x - 1.7, ay, 3.4, 2.2);
  }
  // Windsock, streaming with a ripple.
  const wx = x + nearW * 1.18, wy = y + length * 0.42;
  ctx.strokeStyle = '#cfd6cf';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(wx, wy); ctx.lineTo(wx, wy - 26); ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const sx = wx + i * 7;
    const sy = wy - 26 + Math.sin(performance.now() / 280 + i * 1.2) * 1.8 + i * 1.1;
    ctx.fillStyle = i % 2 ? '#f2e7cf' : '#e8765a';
    ctx.beginPath();
    ctx.moveTo(sx, sy - (4.5 - i * 0.8));
    ctx.lineTo(sx + 7, sy - (3.7 - i * 0.8));
    ctx.lineTo(sx + 7, sy + (3.7 - i * 0.8));
    ctx.lineTo(sx, sy + (4.5 - i * 0.8));
    ctx.closePath(); ctx.fill();
  }
  // Hangar + beacon at the far end.
  const hx = x - farW * 4.6, hy = y + length * 0.05;
  ctx.fillStyle = '#5d5468';
  ctx.beginPath();
  ctx.moveTo(hx - 16, hy + 10);
  ctx.quadraticCurveTo(hx, hy - 14, hx + 16, hy + 10);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,220,150,.9)';
  ctx.fillRect(hx - 8, hy + 2, 16, 7);
  const beacon = Math.sin(performance.now() / 450) > 0.2;
  if (beacon) {
    glowDot(ctx, hx, hy - 13, 10, 'rgba(120,255,190,.7)', 'rgba(120,255,190,0)');
    ctx.fillStyle = '#8cf0c8';
    ctx.beginPath(); ctx.arc(hx, hy - 13, 2, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

/* ===========================================================================
   Birds & atmosphere
   =========================================================================== */
export function drawBirds(ctx, w, h, time) {
  /* Two skeins of birds in loose V formation, wings flapping on individual
     phases, drifting slowly across the dusk. */
  ctx.save();
  ctx.strokeStyle = 'rgba(28,34,54,.8)';
  ctx.lineCap = 'round';
  for (let flock = 0; flock < 3; flock++) {
    const speed = 13 + flock * 5;
    const span = w + 320;
    // Offsets keep a skein inside the frame from the first second — the
    // old phasing started every flock off-screen left.
    const leadX = ((time * speed + flock * 470 + 430) % span + span) % span - 160;
    const leadY = h * (0.20 + flock * 0.09) + Math.sin(time * 0.5 + flock * 2) * 8;
    const n = 9 - flock * 2;
    for (let i = 0; i < n; i++) {
      const rank = Math.ceil(i / 2);
      const side = i === 0 ? 0 : (i % 2 ? -1 : 1);
      const bx = leadX - rank * 17;
      const by = leadY + side * rank * 9 + Math.sin(time * 2 + i * 1.4) * 2;
      const s = 4.5 - flock * 0.9 - rank * 0.25;
      const flap = Math.sin(time * 7 + i * 1.9 + flock * 3) * s * 0.75;
      ctx.lineWidth = 1.5 - flock * 0.3;
      ctx.beginPath();
      ctx.moveTo(bx - s, by - flap);
      ctx.quadraticCurveTo(bx - s * 0.3, by + s * 0.25, bx, by);
      ctx.quadraticCurveTo(bx + s * 0.3, by + s * 0.25, bx + s, by - flap);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawEdgeAtmosphere(ctx, w, h, horizon, time) {
  /* Horizon haze band + a gentle vignette to seat the frame. */
  const haze = vGrad(ctx, `haze|${horizon}`, horizon - 14, horizon + 40, [
    [0, 'rgba(255,198,140,0)'],
    [0.45, 'rgba(251,190,140,.20)'],
    [1, 'rgba(251,190,140,0)'],
  ]);
  ctx.fillStyle = haze;
  ctx.fillRect(0, horizon - 14, w, 54);

  const vg = cachedGradient(ctx, `vig|${w}|${h}`, () => {
    const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42,
                                       w / 2, h / 2, Math.max(w, h) * 0.78);
    g.addColorStop(0, 'rgba(10,12,30,0)');
    g.addColorStop(1, 'rgba(10,12,30,.30)');
    return g;
  });
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);
}

/* ===========================================================================
   Queries (kept API-compatible)
   =========================================================================== */
export function terrainHeightAt(x, y) {
  return Math.sin(x * 0.02) * 20 + Math.cos(y * 0.04) * 12
       + Math.sin((x + y) * 0.008) * 8;
}

export function sampleIsland(seed, count = 24) {
  return Array.from({ length: count }, (_, i) => {
    const a = (i / count) * TAU;
    const r = 0.86 + hash2(i, seed, 7) * 0.20 + Math.sin(a * 3 + seed) * 0.045;
    return { x: Math.cos(a) * r, y: Math.sin(a) * r };
  });
}

export function landmarkColor(type) {
  switch (type) {
    case 'village': return COLORS.amber;
    case 'runway': return COLORS.ivory;
    case 'lighthouse': return COLORS.gold;
    case 'volcano': return COLORS.coral;
    default: return COLORS.teal;
  }
}

export function islandDepthScale(depth) {
  return lerp(0.25, 1, clamp(depth, 0, 1));
}
