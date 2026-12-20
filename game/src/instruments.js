/* Round analog instruments: brass bezel, warm glass, luminous ticks, big numbers.
   Every gauge is drawn to be read at a glance in a screenshot: large value,
   glowing needle, coloured arc, and a glass highlight over a deep navy face.

   The limits move now, because the simulation's do. The red band on
   the airspeed ends at the stall speed the wing actually has in this
   bank with this damage, a Vref bug appears when there's an approach
   to fly, and the altimeter confesses height above the ground once
   the ground gets close. Each of those arrives through the optional
   `sim` the HUD passes; without one the gauges draw exactly what they
   always drew, since a brass bezel shouldn't invent aerodynamics.

   This file is the two round gauges, the danger helpers the HUD
   shares with them, and roundRect. The engine bars live in hud.js,
   cut from the same glass as the other HUD cards, and the compass
   belongs to the chart in world.js. */
import { clamp } from './palette.js';

const TAU = Math.PI * 2;

/* Blurred shadows are drawn onto a pooled scratch canvas the size of
   the shape's own bounding box, then composited, so a glowing arc
   never makes the browser blur against the whole frame. Anything
   oversized just draws directly. */
const shadowScratchPool = new Map();
const SHADOW_SCRATCH_POOL_LIMIT = 24;
function shadowLayer(ctx, x, y, w, h, draw) {
  const m = ctx.getTransform();
  const composite = ctx.globalCompositeOperation;
  const corners = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]
    .map(([px, py]) => [m.a * px + m.c * py + m.e, m.b * px + m.d * py + m.f]);
  const dx0 = Math.floor(Math.min(...corners.map((p) => p[0])));
  const dy0 = Math.floor(Math.min(...corners.map((p) => p[1])));
  const dx1 = Math.ceil(Math.max(...corners.map((p) => p[0])));
  const dy1 = Math.ceil(Math.max(...corners.map((p) => p[1])));
  const width = dx1 - dx0, height = dy1 - dy0;
  if (!(width > 0 && height > 0) || width > 4096 || height > 4096
    || width * height > 12000000) return draw(ctx);
  const key = `${width}x${height}`;
  let scratch = shadowScratchPool.get(key);
  if (scratch?.busy) scratch = null;
  if (!scratch && !shadowScratchPool.has(key)
    && shadowScratchPool.size < SHADOW_SCRATCH_POOL_LIMIT) {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    scratch = { canvas, busy: false };
    shadowScratchPool.set(key, scratch);
  }
  if (!scratch) {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    scratch = { canvas, busy: false };
  }
  scratch.busy = true;
  try {
    const layer = scratch.canvas.getContext('2d');
    layer.setTransform(1, 0, 0, 1, 0, 0);
    layer.clearRect(0, 0, width, height);
    layer.setTransform(1, 0, 0, 1, -dx0, -dy0);
    layer.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    for (const key of ['globalAlpha', 'globalCompositeOperation', 'lineCap', 'lineJoin',
      'miterLimit', 'lineDashOffset', 'font', 'textAlign', 'textBaseline',
      'fillStyle', 'strokeStyle', 'lineWidth', 'shadowColor', 'shadowBlur',
      'shadowOffsetX', 'shadowOffsetY']) layer[key] = ctx[key];
    layer.setLineDash(ctx.getLineDash());
    draw(layer);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = composite;
    ctx.shadowBlur = ctx.shadowOffsetX = ctx.shadowOffsetY = 0;
    ctx.drawImage(scratch.canvas, dx0, dy0);
    ctx.restore();
  } finally {
    scratch.busy = false;
  }
}
const START = Math.PI * 0.78;          // gauge sweep start (lower-left)
const SWEEP = Math.PI * 1.44;          // 259 degrees of travel
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const gaugeAngle = (ratio) => START + clamp(ratio, 0, 1) * SWEEP;

/* One danger at a time, and it lights the instrument it's about.
   physics.js already sorts warnings by level, so the first red or
   amber one is the flight's current problem; hud.js gives that one
   the only banner in the sky, and the gauge that owns the reading
   answers with its bezel. A shear that only exists as a sentence at
   the top of the frame doesn't tell the pilot where to look next —
   the amber ring round the airspeed does, because the needle inside
   it is the thing the shear is taking away. Warnings with no gauge
   (the light going, a hurt airframe) light nothing, on purpose:
   a ring round the wrong instrument is worse than no ring. */
export const topDanger = (sim) => (Array.isArray(sim?.warnings) ? sim.warnings : [])
  .find((warning) => warning && warning.level >= 2 && warning.label) || null;
export const dangerColor = (level) => (level >= 3 ? '#ff7368' : '#ffb45e');
const litBy = (sim, ids) => {
  const danger = topDanger(sim);
  return danger && ids.includes(danger.id) ? danger : null;
};

/* The bezel ring itself: a dark casing so the colour survives a bright
   sky behind the corner, then the lamp colour with enough glow to
   catch peripheral vision. Thick enough to still be a ring at contact-
   sheet size, where a hairline is just a rumour. */
function bezelAlert(ctx, x, y, r, level) {
  ctx.save();
  ctx.strokeStyle = 'rgba(8,16,34,.75)';
  ctx.lineWidth = 6.5;
  ctx.beginPath(); ctx.arc(x, y, r + 2.5, 0, TAU); ctx.stroke();
  ctx.strokeStyle = dangerColor(level);
  ctx.lineWidth = 3.4;
  ctx.shadowColor = dangerColor(level);
  ctx.shadowBlur = 14;
  shadowLayer(ctx, x - r - 55, y - r - 55, (r + 55) * 2, (r + 55) * 2, (layer) => {
    layer.beginPath(); layer.arc(x, y, r + 2.5, 0, TAU); layer.stroke();
  });
  ctx.restore();
}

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
  /* v45: duller brass, same metal. The bezels were the brightest
     rings in three of the four frames; the cream aeroplane should
     win that contest, and the numerals inside don't need a halo
     of polished gold to read. */
  bezel.addColorStop(0, '#d9b982');
  bezel.addColorStop(0.35, '#7d6238');
  bezel.addColorStop(0.62, '#c8a874');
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
  ctx.beginPath(); ctx.arc(x, y, r - 6, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(140,240,212,.26)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(x, y, r - 6.5, 0, TAU); ctx.stroke();
  /* Screws around the bezel, matching the ones in the corners of the
     glass panels — the gauges and the cards were clearly fitted by the
     same workshop. */
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * TAU + 0.26;
    const sx = x + Math.cos(a) * (r - 3), sy = y + Math.sin(a) * (r - 3);
    ctx.fillStyle = '#5e472a';
    ctx.beginPath(); ctx.arc(sx, sy, 1.9, 0, TAU); ctx.fill();
    ctx.fillStyle = '#cdb088';
    ctx.beginPath(); ctx.arc(sx - 0.5, sy - 0.6, 1.15, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(62,46,26,.9)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(sx - Math.cos(a + 1.2) * 1.3, sy - Math.sin(a + 1.2) * 1.3);
    ctx.lineTo(sx + Math.cos(a + 1.2) * 1.3, sy + Math.sin(a + 1.2) * 1.3);
    ctx.stroke();
  }
  ctx.restore();
}

function glassShine(ctx, x, y, r) {
  // Curved highlight across the upper-left of the glass.
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r - 5, 0, TAU); ctx.clip();
  const shine = ctx.createLinearGradient(x - r, y - r, x + r * 0.4, y + r * 0.5);
  shine.addColorStop(0, 'rgba(255,244,214,.12)');
  shine.addColorStop(0.45, 'rgba(255,244,214,.05)');
  shine.addColorStop(0.7, 'rgba(255,244,214,0)');
  ctx.fillStyle = shine;
  ctx.beginPath();
  ctx.ellipse(x - r * 0.28, y - r * 0.52, r * 0.85, r * 0.42, -0.5, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,236,196,.20)';
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.arc(x, y, r - 7, Math.PI * 1.05, Math.PI * 1.62); ctx.stroke();
  ctx.restore();
}

function drawGauge(ctx, x, y, r, label, value, unit, color, needleRatio) {
  const ratio = clamp(needleRatio, 0, 1);
  ctx.save();
  glassFace(ctx, x, y, r);

  // Track arc + glowing value arc. Kept thin: the needle and the big
  // number carry the reading, the arc only has to say roughly where in
  // the range you are, and a fat glowing band fought the tick ring for
  // the same job.
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(120,180,190,.20)';
  ctx.lineWidth = Math.max(2.4, r * 0.055);
  ctx.beginPath(); ctx.arc(x, y, r - 11, START, START + SWEEP); ctx.stroke();
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 3;
  shadowLayer(ctx, x - r - 36, y - r - 36, (r + 36) * 2, (r + 36) * 2, (layer) => {
    layer.beginPath(); layer.arc(x, y, r - 11, START, START + SWEEP * ratio); layer.stroke();
  });
  ctx.shadowBlur = 0;

  /* Ticks: majors every 10%, and only majors. The minors were
     already a rumour at full size, and once the corner scale and
     the contact sheet had both had a turn the whole ring arrived
     as a picket fence of cream flecks around a number that was
     trying to be read. Eleven quiet ticks still say "dial" from
     across the room and still give the needle something to point
     at up close; the arc carries the in-between, which was its
     job all along. */
  for (let i = 0; i <= 10; i++) {
    const a = START + (i / 10) * SWEEP;
    const inner = r - 19;
    const outer = r - 14;
    ctx.strokeStyle = 'rgba(255,224,170,.50)';
    ctx.lineWidth = 2;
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
  ctx.shadowBlur = 5;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x + nx * (r - 15), y + ny * (r - 15));
  ctx.lineTo(x + px * 3.6 - nx * 6, y + py * 3.6 - ny * 6);
  ctx.lineTo(x - nx * (r * 0.30), y - ny * (r * 0.30));
  ctx.lineTo(x - px * 3.6 - nx * 6, y - py * 3.6 - ny * 6);
  ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  // Hub.
  const hub = ctx.createRadialGradient(x - 2, y - 2, 1, x, y, 7);
  hub.addColorStop(0, '#fff3d6'); hub.addColorStop(1, '#9a7a45');
  ctx.fillStyle = hub;
  ctx.beginPath(); ctx.arc(x, y, 6, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(20,30,50,.6)'; ctx.lineWidth = 1; ctx.stroke();

  /* The nameplate, a small maker's mark on the glass. It used to
     spell ALTITUDE and AIRSPEED in full on a pill two-thirds the
     width of the bezel, and at thumbnail size eight letters became
     eight bright flecks in a dark bar that also swallowed the top
     of the tick ring. The engine panel next door already speaks
     in PWR and FUEL, so the dials answer to ALT and SPD now:
     three letters can afford real size and still leave the dial
     mostly dial. The plate sits on the glass, over the needle,
     on purpose -- I tried it printed underneath first, and a
     mint needle slashing through SPD in every cruise frame was
     exactly the kind of small noise this pass exists to remove.
     The needle's direction still reads from the hub to the plate,
     and the arc shows where it was headed. */
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${Math.max(13, r * 0.26)}px monospace`;
  const labelW = ctx.measureText(label).width + 16;
  ctx.fillStyle = 'rgba(8,18,36,.92)';
  roundRect(ctx, x - labelW / 2, y - r * 0.54 - 9, labelW, 18, 9);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,136,.22)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = 'rgba(206,236,226,.92)';
  ctx.fillText(label, x, y - r * 0.54 + 0.5);

  /* The big figure, untouched in size -- it was never the problem
     -- but with less glow around it, because a five-pixel halo is
     a halo at the desk and a smudge on the contact sheet. */
  ctx.fillStyle = '#fff6e0';
  ctx.shadowColor = 'rgba(255,195,111,.34)';
  ctx.shadowBlur = 3;
  ctx.font = `bold ${Math.max(20, r * 0.52)}px monospace`;
  ctx.fillText(String(Math.round(value)), x, y + r * 0.34);
  ctx.shadowBlur = 0;
  /* The unit stays, demoted to dial printing. FT and KTS are worth
     knowing once, at the desk, where they still read perfectly
     well at half strength; what they aren't worth is full-bright
     colour competing with the figure after two reductions, where
     nobody can read them and everybody can see them. Texture up
     close, silence from across the room. */
  if (unit) {
    ctx.save();
    ctx.globalAlpha *= 0.55;
    ctx.fillStyle = color;
    ctx.font = `bold ${Math.max(11, r * 0.22)}px monospace`;
    ctx.fillText(unit, x, y + r * 0.68);
    ctx.restore();
  }
  glassShine(ctx, x, y, r);
  ctx.restore();
}

export function drawAltimeter(ctx, x, y, plane, sim = null) {
  /* Height above the ground appears only when the ground is a
     participant. At 1,300 ft it's a second altitude to reconcile; in
     the flare, or low over the volcano's shoulder where the terrain
     under the floats isn't sea level, it's the number that matters
     and the big dial is the distraction. It doesn't ride the
     vertical-speed pill any more, though. "▼ 217 FPM · 23 AGL" at
     one size made a pill wider than the bezel, shoved it against the
     left edge of the canvas, and still arrived at the thumbnail as
     nine-pixel shorthand — two readings sharing one housing at the
     size neither of them wanted. The dial already has a clean gap in
     its sweep at the bottom, where "FT" was sitting, and down low
     nobody is wondering what unit the big number is in. So AGL takes
     that seat, in type worth reading, and the pill below goes back
     to one job. */
  const agl = sim?.physics?.aglFt ?? plane.agl;
  const low = finite(agl) && agl < 700;
  drawGauge(ctx, x, y, 50, 'ALT', plane.altitude, low ? '' : 'FT',
    '#ffc573', plane.altitude / 5000);
  // Sinking at the ground is this gauge's emergency — the dial carries
  // the height left and the pill below the sink rate, so the ring
  // points at exactly the two numbers that decide the pull.
  const terrain = litBy(sim, ['terrain']);
  if (terrain) bezelAlert(ctx, x, y, 50, terrain.level);
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  if (low) {
    // Number big, unit small, the same hierarchy the engine bars use.
    // Amber under 250 ft, where the ground stops being scenery; plain
    // cream above that, because a caution that's always amber isn't one.
    /* The split is wider than it was. "250 AGL" used to arrive at
       the contact sheet as six glyphs of roughly equal weight
       squeezed between the big figure and the pill below, and the
       eye couldn't tell the reading from its label. The feet take
       16px and keep their colour; the letters drop to dial
       printing, still there for the pilot who leans in, no longer
       flecks for the one who doesn't. */
    const feet = String(Math.max(0, Math.round(agl)));
    ctx.font = 'bold 16px monospace';
    const feetW = ctx.measureText(feet).width;
    ctx.font = 'bold 10px monospace';
    const unitW = ctx.measureText('AGL').width;
    const ax = x - (feetW + 4 + unitW) / 2;
    ctx.fillStyle = agl < 250 ? '#ffb45e' : 'rgba(214,236,224,.95)';
    ctx.font = 'bold 16px monospace';
    ctx.fillText(feet, ax, y + 35);
    ctx.font = 'bold 10px monospace';
    ctx.fillStyle = agl < 250 ? 'rgba(255,196,120,.55)' : 'rgba(206,240,226,.55)';
    ctx.fillText('AGL', ax + feetW + 4, y + 37);
  }
  /* Vertical-speed pill overlapping the bezel bottom. With the pitch
     tape gone from the chase view this is the climb readout, so it
     keeps its colour — mint going up, coral coming down — and now
     that it's alone in there the figure can be 14px instead of 11,
     which is the difference between a reading and a speck once the
     corner scale and the contact sheet have both had a turn. Rounded
     to tens, the way a real VSI is read: a sink rate flickering
     through single feet per minute is noise wearing precision's
     clothes, and nobody flares differently for 217 against 220. */
  // The simulation climbs in metres per second; 196.85 is the honest
  // way to feet per minute, and the old ×100 flattered every sink rate.
  const fpm = Math.round(plane.verticalSpeed * 196.85 / 10) * 10;
  const up = fpm > 0, level = fpm === 0;
  const figure = String(Math.abs(fpm));
  /* Same bargain as the AGL line above it: the arrow and the rate
     are the reading, so they grow; FPM is the label on the housing,
     so it fades to where the desk can read it and the thumbnail
     can't see it. From across the room the pill is now one arrow
     and one number in one colour, which is all a sink rate has
     ever needed to say. */
  ctx.font = 'bold 16px monospace';
  const figureW = ctx.measureText(figure).width;
  ctx.font = 'bold 10px monospace';
  const unitW = ctx.measureText('FPM').width;
  // A drawn arrow, not ▲ in the string: the glyph was the fallback
  // font's idea of a triangle, at whatever width it pleased.
  const w = 10 + 9 + 6 + figureW + 5 + unitW + 10;
  const px = Math.max(2, x - w / 2);
  const tone = level ? 'rgba(190,214,206,.9)' : up ? '#7df0d2' : '#ffb09a';
  ctx.fillStyle = 'rgba(9,20,38,.94)';
  roundRect(ctx, px, y + 42, w, 22, 11); ctx.fill();
  ctx.strokeStyle = level ? 'rgba(150,190,184,.6)'
    : up ? 'rgba(104,221,196,.8)' : 'rgba(255,150,130,.85)';
  ctx.lineWidth = 1; ctx.stroke();
  const cy = y + 53;
  ctx.fillStyle = tone;
  if (level) {
    roundRect(ctx, px + 10, cy - 1.25, 9, 2.5, 1); ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(px + 14.5, cy + (up ? -5 : 5));
    ctx.lineTo(px + 19, cy + (up ? 4 : -4));
    ctx.lineTo(px + 10, cy + (up ? 4 : -4));
    ctx.closePath(); ctx.fill();
  }
  ctx.font = 'bold 16px monospace';
  ctx.fillText(figure, px + 25, cy + 0.5);
  ctx.font = 'bold 10px monospace';
  ctx.fillStyle = level ? 'rgba(206,232,224,.55)'
    : up ? 'rgba(150,248,222,.55)' : 'rgba(255,196,178,.55)';
  ctx.fillText('FPM', px + 25 + figureW + 5, cy + 2.5);
  ctx.restore();
}

export function drawAirspeed(ctx, x, y, plane, sim = null) {
  /* The stall isn't a speed, it's a speed in this bank with this much
     damage, and physics.js already knows it. The red band ends there
     and moves as the pilot rolls — the single most useful thing this
     dial can teach, because the needle doesn't have to move for the
     margin to vanish. "Danger" follows the same figure instead of a
     fixed 55, which used to panic in a perfectly good flare and stay
     calm in a steep, slow turn that wasn't. */
  const stallKt = finite(sim?.physics?.stallSpeedKt)
    ? sim.physics.stallSpeedKt : null;
  const danger = plane.stall
    || plane.speed < (stallKt === null ? 55 : stallKt + 6);
  drawGauge(ctx, x, y, 50, 'SPD', plane.speed, 'KTS',
    danger ? '#ff7368' : '#67e0c1', plane.speed / 150);
  if (stallKt !== null) {
    ctx.save();
    ctx.lineCap = 'butt';
    ctx.strokeStyle = 'rgba(224,86,76,.92)';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(x, y, 39, START, gaugeAngle(stallKt / 150));
    ctx.stroke();
    // The end of the band gets a proper tick across the track, so the
    // margin can be read against the needle rather than estimated.
    const a = gaugeAngle(stallKt / 150);
    ctx.strokeStyle = '#ff9a8a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * 33, y + Math.sin(a) * 33);
    ctx.lineTo(x + Math.cos(a) * 45, y + Math.sin(a) * 45);
    ctx.stroke();
    /* Vref bug, only while there's an approach to fly it on. A bug
       that's always there becomes part of the dial furniture; one that
       appears on final is an instruction. */
    const approach = sim.approach;
    if (approach && (approach.phase === 'final' || approach.phase === 'flare'
      || approach.phase === 'joining') && finite(approach.vRefKt)) {
      const b = gaugeAngle(approach.vRefKt / 150);
      const bx = Math.cos(b), by = Math.sin(b);
      ctx.fillStyle = '#ffd77f';
      ctx.shadowColor = 'rgba(255,196,94,.8)';
      ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.moveTo(x + bx * 36, y + by * 36);
      ctx.lineTo(x + bx * 46 - by * 4.5, y + by * 46 + bx * 4.5);
      ctx.lineTo(x + bx * 46 + by * 4.5, y + by * 46 - bx * 4.5);
      ctx.closePath(); ctx.fill();
      ctx.shadowBlur = 0;
    }
    ctx.restore();
  }
  /* Speed emergencies light this bezel in the banner's own colour:
     red once the wing has let go, amber for the buffet, the shear
     that's stealing the headwind, and the overspeed. The needle's
     own margin can still call red on its own — a speed inside six
     knots of the stall is red whatever the warning list is busy
     with, and the louder of the two wins the ring. */
  const lit = litBy(sim, ['stall', 'buffet', 'shear', 'vne']);
  if (danger || lit) bezelAlert(ctx, x, y, 50, danger ? 3 : lit.level);
}

/* The width of the engine panel beside the airspeed. hud.js draws
   that panel itself, in the same glass as every other HUD card, and
   imports the width from here so the panel and the notice line under
   it can't drift apart. 166 is what the readings need: at 128 the
   corner scale shrank the type until it was decoration pretending to
   be data, and the sea behind the corner can spare the pixels. */
export const ENGINE_CLUSTER_W = 166;
