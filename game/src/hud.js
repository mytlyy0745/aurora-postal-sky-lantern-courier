/* Flight deck HUD: mission card, heading tape, chart, target gate, glass toasts.
   Screen-fixed layout with a 14px safe margin on every side: nothing clips,
   ALT / SPD / HDG read at screenshot size, and warning / toast / message each
   own a separate horizontal band so they can never overlap. */
import { COLORS, clamp, formatTime } from './palette.js';
import {
  drawAltimeter, drawAirspeed, drawThrottle, drawFuel, roundRect,
} from './instruments.js';
import { inputHint } from './input.js';

const MARGIN = 14;

export function drawHUD(ctx, w, h, plane, mission, scene = 'flight', state = {}) {
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  // Top row: mission card (left), heading tape (centre), chart (right).
  // Tape width shrinks on narrow canvases so the three panels never collide.
  const tapeW = clamp(Math.min(440, w * 0.36), 220, Math.max(220, w - 2 * 270));
  drawMissionCard(ctx, MARGIN, MARGIN, mission);
  drawHeadingTape(ctx, w / 2, MARGIN, tapeW, plane.heading, state.targetBearing);
  drawMinimap(ctx, w - MARGIN - 196, MARGIN, 196, 116, plane, mission, scene);
  // Centre: flight-path marker + target gate. The ring scene skips the
  // pitch ladder entirely — the plane is threading the gate there, and
  // ladder rungs across the lanterns only muddy the one shot that
  // matters.
  if (scene !== 'ring') drawFlightMarker(ctx, w / 2, h * 0.48, plane);
  if (state.showTargets !== false) drawTargetGate(ctx, w, h, mission, scene);
  if (scene === 'landing') drawLandingGuidance(ctx, w, h);
  // Bottom row: gauges, bars, controls.
  drawReadouts(ctx, w, h, plane);
  drawControls(ctx, w, h);
  // One stack in the clear strip under the heading tape: message, toast,
  // then warning. Nothing transient ever reaches the aircraft.
  drawNotifications(ctx, w, h, mission, plane, { ...state, scene });
  ctx.restore();
}

export function glassPanel(ctx, x, y, w, h, alpha = 0.75) {
  ctx.save();
  ctx.shadowColor = 'rgba(4,10,24,.5)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, `rgba(28,48,80,${alpha})`);
  grad.addColorStop(0.5, `rgba(14,28,52,${alpha})`);
  grad.addColorStop(1, `rgba(9,20,38,${alpha})`);
  ctx.fillStyle = grad;
  roundRect(ctx, x, y, w, h, 10);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.strokeStyle = 'rgba(140,240,212,.42)';
  ctx.lineWidth = 1;
  ctx.stroke();
  // Warm top edge + soft glass sheen.
  ctx.strokeStyle = 'rgba(255,205,136,.55)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x + 11, y + 1);
  ctx.lineTo(x + w - 11, y + 1);
  ctx.stroke();
  ctx.save();
  roundRect(ctx, x, y, w, h, 10);
  ctx.clip();
  const sheen = ctx.createLinearGradient(x, y, x + w * 0.7, y + h);
  sheen.addColorStop(0, 'rgba(255,244,214,.10)');
  sheen.addColorStop(0.5, 'rgba(255,244,214,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
  ctx.restore();
}

export function drawMissionCard(ctx, x, y, mission) {
  const w = 252, h = 96;
  const total = Math.max(1, mission.route.deliveries.length);
  const done = clamp(mission.deliveries, 0, total);
  ctx.save();
  glassPanel(ctx, x, y, w, h, 0.84);
  // Lantern dot + eyebrow.
  ctx.fillStyle = '#ffc86e';
  ctx.shadowColor = '#ffc86e';
  ctx.shadowBlur = 9;
  ctx.beginPath(); ctx.arc(x + 15, y + 16, 4, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffc875';
  ctx.font = 'bold 10px monospace';
  ctx.fillText('AURORA POSTAL · COURIER FLIGHT', x + 26, y + 19);
  // Route name, big.
  ctx.fillStyle = '#fff3d6';
  ctx.shadowColor = 'rgba(255,195,111,.45)';
  ctx.shadowBlur = 7;
  ctx.font = 'bold 19px monospace';
  ctx.fillText(mission.route.name, x + 13, y + 44);
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(183,226,212,.92)';
  ctx.font = '11px monospace';
  ctx.fillText(mission.route.subtitle, x + 13, y + 60);
  // Mail / score / clock row.
  ctx.font = 'bold 13px monospace';
  ctx.fillStyle = '#7df0d2';
  ctx.fillText(`✉ ${done}/${total}`, x + 13, y + 80);
  ctx.fillStyle = '#ffd17d';
  ctx.fillText(`SCORE ${String(mission.score).padStart(5, '0')}`, x + 82, y + 80);
  ctx.fillStyle = '#fff0d4';
  ctx.textAlign = 'right';
  ctx.fillText(formatTime(mission.elapsed), x + w - 13, y + 80);
  ctx.textAlign = 'left';
  // Delivery progress: one glowing segment per parcel.
  const segW = (w - 26 - (total - 1) * 4) / total;
  for (let i = 0; i < total; i++) {
    ctx.fillStyle = i < done ? '#61e6c4' : 'rgba(255,255,255,.14)';
    if (i < done) { ctx.shadowColor = '#61e6c4'; ctx.shadowBlur = 6; }
    roundRect(ctx, x + 13 + i * (segW + 4), y + 87, segW, 4, 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  ctx.restore();
}

export function drawHeadingTape(ctx, cx, y, width, heading, targetBearing) {
  const h = 52;
  const x = cx - width / 2;
  ctx.save();
  glassPanel(ctx, x, y, width, h, 0.8);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 8, y + 4, width - 16, h - 8);
  ctx.clip();
  // Ticks every 5 degrees, labels every 10, cardinals highlighted.
  const pxPerDeg = width / 120; // 120 degrees visible across the tape
  const first = Math.ceil((heading - 62) / 5) * 5;
  for (let deg = first; deg <= heading + 62; deg += 5) {
    const tx = cx + (deg - heading) * pxPerDeg;
    const card = ((deg % 360) + 360) % 360;
    const major = card % 10 === 0;
    const cardinal = card % 90 === 0;
    ctx.strokeStyle = cardinal
      ? 'rgba(255,200,110,.95)'
      : major ? 'rgba(244,230,202,.85)' : 'rgba(150,205,200,.5)';
    ctx.lineWidth = cardinal ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(tx, y + 6);
    ctx.lineTo(tx, y + (cardinal ? 20 : major ? 16 : 11));
    ctx.stroke();
    if (major) {
      ctx.fillStyle = cardinal ? '#ffd77f' : 'rgba(238,230,210,.92)';
      ctx.font = cardinal ? 'bold 14px monospace' : 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        card === 0 ? 'N' : card === 90 ? 'E' : card === 180 ? 'S'
          : card === 270 ? 'W' : String(card / 10).padStart(2, '0'),
        tx, y + 33);
    }
  }
  // Target bearing diamond riding the tape.
  if (Number.isFinite(targetBearing)) {
    const delta = ((targetBearing - heading + 540) % 360) - 180;
    const tx = cx + clamp(delta, -58, 58) * pxPerDeg;
    ctx.fillStyle = '#ffc86e';
    ctx.shadowColor = '#ffc86e';
    ctx.shadowBlur = 9;
    ctx.beginPath();
    ctx.moveTo(tx, y + 38); ctx.lineTo(tx + 6, y + 45);
    ctx.lineTo(tx, y + 52); ctx.lineTo(tx - 6, y + 45);
    ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
  }
  ctx.restore();
  // Centre lubber + big HDG readout box overlapping the tape bottom.
  ctx.fillStyle = '#ffe1a6';
  ctx.shadowColor = '#ffc86e';
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.moveTo(cx, y + 3); ctx.lineTo(cx - 6, y + 12); ctx.lineTo(cx + 6, y + 12);
  ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,225,166,.75)';
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(cx, y + 12); ctx.lineTo(cx, y + 36); ctx.stroke();
  const label = `HDG ${String(Math.round(((heading % 360) + 360) % 360)).padStart(3, '0')}°`;
  ctx.font = 'bold 15px monospace';
  const bw = ctx.measureText(label).width + 22;
  ctx.fillStyle = 'rgba(9,20,38,.95)';
  roundRect(ctx, cx - bw / 2, y + h - 13, bw, 24, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,136,.8)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = '#fff3d6';
  ctx.textAlign = 'center';
  ctx.fillText(label, cx, y + h + 4);
  ctx.restore();
}

export function drawMinimap(ctx, x, y, w, h, plane, mission, scene) {
  ctx.save();
  glassPanel(ctx, x, y, w, h, 0.84);
  ctx.fillStyle = '#f5d294';
  ctx.font = 'bold 10px monospace';
  ctx.textAlign = 'left';
  ctx.fillText('ARCHIPELAGO CHART', x + 11, y + 16);
  ctx.fillStyle = 'rgba(168,216,205,.9)';
  ctx.textAlign = 'right';
  ctx.fillText(scene === 'landing' ? 'FINAL' : 'EN ROUTE', x + w - 11, y + 16);
  ctx.textAlign = 'left';
  const map = { x: x + 9, y: y + 23, w: w - 18, h: h - 32 };
  ctx.save();
  roundRect(ctx, map.x, map.y, map.w, map.h, 6);
  ctx.clip();
  const sea = ctx.createLinearGradient(map.x, map.y, map.x, map.y + map.h);
  sea.addColorStop(0, 'rgba(35,84,104,.95)');
  sea.addColorStop(1, 'rgba(18,48,76,.95)');
  ctx.fillStyle = sea;
  ctx.fillRect(map.x, map.y, map.w, map.h);
  // Lat/long graticule.
  ctx.strokeStyle = 'rgba(160,220,215,.16)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 5; i++) {
    ctx.beginPath();
    ctx.moveTo(map.x + (map.w * i) / 5, map.y);
    ctx.lineTo(map.x + (map.w * i) / 5, map.y + map.h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(map.x, map.y + (map.h * i) / 4);
    ctx.lineTo(map.x + map.w, map.y + (map.h * i) / 4);
    ctx.stroke();
  }
  // Islands with pale shallows halo.
  const isles = [
    [.14, .72, 15, 8], [.30, .42, 11, 6], [.44, .66, 9, 5], [.55, .30, 13, 7],
    [.68, .56, 10, 6], [.82, .24, 14, 8], [.90, .62, 8, 5], [.24, .18, 8, 4],
  ];
  for (const [fx, fy, rx, ry] of isles) {
    const ix = map.x + map.w * fx, iy = map.y + map.h * fy;
    ctx.fillStyle = 'rgba(86,212,189,.30)';
    ctx.beginPath(); ctx.ellipse(ix, iy, rx + 4, ry + 3, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#6d9277';
    ctx.beginPath(); ctx.ellipse(ix, iy, rx, ry, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,227,160,.5)';
    ctx.beginPath(); ctx.ellipse(ix - rx * 0.25, iy - ry * 0.3, rx * 0.45, ry * 0.45, 0.3, 0, Math.PI * 2); ctx.fill();
  }
  // Dashed mail route, origin to destination.
  const ox = map.x + map.w * 0.14, oy = map.y + map.h * 0.72;
  const dx = map.x + map.w * 0.82, dy = map.y + map.h * 0.24;
  ctx.strokeStyle = 'rgba(255,205,120,.9)';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([5, 4]);
  ctx.lineDashOffset = -mission.elapsed * 14;
  ctx.beginPath();
  ctx.moveTo(ox, oy);
  ctx.quadraticCurveTo(map.x + map.w * 0.48, map.y + map.h * 0.34, dx, dy);
  ctx.stroke();
  ctx.setLineDash([]);
  // Origin + pulsing destination lantern.
  ctx.fillStyle = '#7df0d2';
  ctx.beginPath(); ctx.arc(ox, oy, 3.5, 0, Math.PI * 2); ctx.fill();
  const pulse = 1 + 0.35 * Math.sin(mission.elapsed * 4);
  ctx.fillStyle = 'rgba(255,200,110,.35)';
  ctx.beginPath(); ctx.arc(dx, dy, 9 * pulse, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffd77f';
  ctx.shadowColor = '#ffc86e'; ctx.shadowBlur = 9;
  ctx.beginPath(); ctx.arc(dx, dy, 4.5, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;
  // Aircraft symbol travelling the route, rotated to heading.
  const t = clamp(mission.deliveries / Math.max(1, mission.route.deliveries.length), 0, 1);
  const ax = map.x + map.w * (0.14 + 0.68 * Math.max(t, 0.18));
  const ay = map.y + map.h * (0.72 - 0.48 * Math.max(t, 0.18));
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate((plane.heading - 90) * Math.PI / 180);
  ctx.fillStyle = '#fff6e0';
  ctx.shadowColor = 'rgba(255,227,160,.9)'; ctx.shadowBlur = 7;
  ctx.beginPath();
  ctx.moveTo(9, 0); ctx.lineTo(-6, -4.5); ctx.lineTo(-3, 0); ctx.lineTo(-6, 4.5);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.restore();
  // North arrow.
  ctx.fillStyle = '#ffd77f';
  ctx.font = 'bold 10px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('N↑', x + w - 18, y + h - 4);
  ctx.restore();
}

export function drawFlightMarker(ctx, x, y, plane) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-plane.bank * Math.PI / 180);
  // Pitch ladder, offset by pitch, labels on the outer rungs. Kept
  // quiet: it is a reference, not a second subject in the frame.
  ctx.font = 'bold 10px monospace';
  for (let i = -2; i <= 2; i++) {
    if (i === 0) continue;
    const yy = i * 26 + plane.pitch * 2.2;
    const len = 44 - Math.abs(i) * 7;
    ctx.strokeStyle = 'rgba(255,234,192,.42)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-len - 16, yy); ctx.lineTo(-16, yy);
    ctx.moveTo(16, yy); ctx.lineTo(len + 16, yy);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,234,192,.75)';
    ctx.textAlign = 'right';
    ctx.fillText(String(Math.abs(i) * 10), -len - 20, yy + 3);
    ctx.textAlign = 'left';
    ctx.fillText(String(Math.abs(i) * 10), len + 20, yy + 3);
  }
  ctx.restore();
  // Fixed flight-path marker: glowing circle + wings + tail tick.
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = '#ffe3a0';
  ctx.lineWidth = 2.2;
  ctx.shadowColor = '#ffc36f';
  ctx.shadowBlur = 10;
  ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-30, 0); ctx.lineTo(-9, 0);
  ctx.moveTo(9, 0); ctx.lineTo(30, 0);
  ctx.moveTo(0, -9); ctx.lineTo(0, -17);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fff6e0';
  ctx.beginPath(); ctx.arc(0, 0, 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/* The one label chip every target uses: glass panel, gold top rule, a
   lit lantern dot, cream name and a mint distance. Keeping gate,
   runway and guidance tags on this single shape is what makes the HUD
   read as one instrument instead of a pile of stickers. */
function gateChip(ctx, cx, cy, label, dist = '') {
  ctx.save();
  ctx.font = 'bold 11px monospace';
  const labelW = ctx.measureText(label).width;
  const distW = dist ? ctx.measureText(dist).width + 16 : 0;
  const pw = labelW + distW + 42;
  const ph = 28;
  const px = cx - pw / 2;
  const py = cy - ph / 2;
  glassPanel(ctx, px, py, pw, ph, 0.84);
  ctx.fillStyle = '#ffc86e';
  ctx.shadowColor = '#ffc86e';
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.arc(px + 15, cy, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffe2a5';
  ctx.fillText(label, px + 26, cy + 4);
  if (dist) {
    ctx.fillStyle = 'rgba(255,205,136,.6)';
    ctx.fillRect(px + 26 + labelW + 7, py + 7, 1, ph - 14);
    ctx.fillStyle = '#9fe8d4';
    ctx.fillText(dist, px + 26 + labelW + 16, cy + 4);
  }
  ctx.restore();
  return { x: px, y: py, w: pw, h: ph };
}

function leaderTick(ctx, x0, y0, x1, y1) {
  // Short gold stem ending in a lit dot, so a chip is visibly pinned to
  // the thing it names rather than floating near it.
  ctx.save();
  ctx.strokeStyle = 'rgba(255,214,150,.85)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.fillStyle = '#ffe1a6';
  ctx.shadowColor = '#ffc45e';
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.arc(x1, y1, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawTargetGate(ctx, w, h, mission, scene) {
  // The world already paints every gate — the distant halo on the
  // horizon, the giant ring, the lit runway — so the HUD never draws a
  // second circle of its own. It only pins one small chip to the
  // painted target, which keeps the label honest and the sky clean.
  const dist = `${Math.max(0.4, 3 + Math.sin(mission.elapsed * 0.3)).toFixed(1)} NM`;

  if (scene === 'landing') {
    // The runway lights do the guiding; the chip sits clear of both the
    // aircraft and the threshold.
    gateChip(ctx, clamp(w * 0.70, MARGIN + 90, w - MARGIN - 90), 146, 'RUNWAY 08', 'FINAL');
    return;
  }

  if (scene === 'ring') {
    // terrain.js locks the ring at 0.55w / 0.40h, a 0.155w x 0.275h
    // lantern ellipse with no camera drift. The chip pins to the right
    // rim at shoulder height: clear of the toast stack above, the chart
    // in the corner, and the plane threading the lower third.
    const rimX = w * 0.55 + w * 0.155 * 0.95;
    const rimY = h * 0.40 - h * 0.275 * 0.31;
    leaderTick(ctx, rimX + 16, rimY, rimX, rimY);
    gateChip(ctx, clamp(rimX + 74, MARGIN + 95, w - MARGIN - 95), rimY, 'LANTERN GATE', '1.2 NM');
    return;
  }

  if (scene === 'dusk') {
    // No painted halo at night, so no circle either: just the chip,
    // low over the festival village it is steering toward, with a stem
    // dropping toward the lights.
    const cx = w * 0.66;
    const cy = h * 0.40;
    leaderTick(ctx, cx, cy + 14, cx, cy + 34);
    gateChip(ctx, cx, cy, 'LANTERN GATE', dist);
    return;
  }

  // Cruise: the chip sits directly on top of the distant ring halo that
  // terrain.js paints at 0.665w, just above the 0.43h horizon, pinned
  // to the top lantern of the halo by a short stem.
  const haloX = w * 0.665;
  const haloY = h * 0.43 - h * 0.055;
  const haloRy = h * 0.075 * 0.92;
  const chipY = haloY - haloRy - 22;
  leaderTick(ctx, haloX, chipY + 14, haloX, haloY - haloRy + 2);
  gateChip(ctx, clamp(haloX, MARGIN + 95, w - MARGIN - 95), chipY, 'LANTERN GATE', dist);
}

export function drawReadouts(ctx, w, h, plane) {
  // Gauges (r=54) plus the altimeter V/S pill stay inside the 14px margin.
  drawAltimeter(ctx, MARGIN + 54, h - MARGIN - 66, plane);
  drawAirspeed(ctx, w - MARGIN - 54, h - MARGIN - 66, plane);
  // Throttle / fuel stack left of the airspeed gauge.
  const bx = w - MARGIN - 54 * 2 - 14 - 126;
  drawFuel(ctx, bx, h - MARGIN - 80, plane);
  drawThrottle(ctx, bx, h - MARGIN - 38, plane);
  // HDG / BANK pill above the altimeter.
  ctx.save();
  const hdg = String(Math.round(((plane.heading % 360) + 360) % 360)).padStart(3, '0');
  const label = `HDG ${hdg}°   BANK ${Math.round(plane.bank)}°`;
  ctx.font = 'bold 12px monospace';
  const pw = ctx.measureText(label).width + 24;
  glassPanel(ctx, MARGIN, h - MARGIN - 162, pw, 26, 0.85);
  ctx.fillStyle = '#e8f4e4';
  ctx.textAlign = 'center';
  ctx.fillText(label, MARGIN + pw / 2, h - MARGIN - 144);
  ctx.restore();
}

export function drawNotifications(ctx, w, h, mission, plane, state) {
  // All transient text lives in the clear strip beneath the heading tape.
  let nextY = 92;
  if (state.message) {
    ctx.save(); ctx.font='bold 11px monospace';
    const pw=ctx.measureText(state.message).width+30, px=clamp(w/2-pw/2,MARGIN,w-MARGIN-pw);
    glassPanel(ctx,px,nextY,pw,26,.88); ctx.fillStyle='#7df0d2'; ctx.textAlign='center'; ctx.fillText(state.message,px+pw/2,nextY+17); ctx.restore();
    nextY += 31;
  }
  // A ring score can persist into approach; suppress that stale callout when
  // the landing scene becomes the active objective.
  const staleRing = state.scene === 'landing' && /GOLDEN RING|LANTERN RING/i.test(mission.toast || '');
  if (mission.toastTimer > 0 && mission.toast && !staleRing) {
    const alpha=clamp(mission.toastTimer,0,1);
    ctx.save(); ctx.globalAlpha=alpha; ctx.font='bold 13px monospace';
    const pw=Math.min(w-2*MARGIN,ctx.measureText(mission.toast).width+38), px=w/2-pw/2;
    glassPanel(ctx,px,nextY,pw,31,.9); ctx.fillStyle='#ffd77f'; ctx.shadowColor='#ffc86e'; ctx.shadowBlur=8; ctx.textAlign='center'; ctx.fillText(mission.toast,w/2,nextY+20); ctx.restore();
    nextY += 36;
  }
  // The warning joins the same stack instead of owning a band across
  // the middle of the frame, where it used to sit on the aircraft.
  if (plane.stall) drawWarning(ctx, w, h, 'STALL WARNING', nextY);
  else if (plane.fuel < 0.16) drawWarning(ctx, w, h, 'FUEL LOW', nextY);
}

export function drawControls(ctx, w, h) {
  ctx.save();
  ctx.font = 'bold 10px monospace';
  const text = inputHint();
  const pw = Math.max(200, Math.min(w - 2 * MARGIN - 300, ctx.measureText(text).width + 36));
  const px = w / 2 - pw / 2;
  const py = h - MARGIN - 24;
  glassPanel(ctx, px, py, pw, 24, 0.78);
  ctx.fillStyle = 'rgba(222,238,226,.92)';
  ctx.textAlign = 'center';
  ctx.fillText(text, w / 2, py + 16);
  ctx.restore();
}

export function drawWarning(ctx, w, h, label, top = 92) {
  // Same upper stack as the toast, so a warning can never cover the
  // plane or the gate it is flying through.
  ctx.save();
  ctx.font = 'bold 15px monospace';
  const pw = ctx.measureText(label).width + 64;
  const px = w / 2 - pw / 2;
  const py = top;
  ctx.shadowColor = 'rgba(220,80,70,.8)';
  ctx.shadowBlur = 16;
  const grad = ctx.createLinearGradient(px, py, px, py + 34);
  grad.addColorStop(0, 'rgba(190,64,64,.96)');
  grad.addColorStop(1, 'rgba(130,38,46,.96)');
  ctx.fillStyle = grad;
  roundRect(ctx, px, py, pw, 34, 9);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,190,160,.85)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = '#fff3d6';
  ctx.textAlign = 'center';
  ctx.fillText(`▲ ${label} ▲`, w / 2, py + 23);
  ctx.restore();
}

export function drawToast(ctx, w, h, text, color = '#ffe0a1') {
  ctx.save();
  ctx.font = 'bold 15px monospace';
  const pw = Math.min(w - 2 * MARGIN, ctx.measureText(text).width + 52);
  const px = w / 2 - pw / 2;
  // Upper band under the heading tape, like every other transient.
  const py = 92;
  glassPanel(ctx, px, py, pw, 38, 0.92);
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 9;
  ctx.textAlign = 'center';
  ctx.fillText(text, w / 2, py + 25);
  ctx.restore();
}

export function drawTargetBearing(ctx, x, y, bearing, heading) {
  const delta = ((bearing - heading + 540) % 360) - 180;
  ctx.save();
  ctx.translate(x, y);
  // Arrow pointing toward the target relative to the nose.
  ctx.save();
  ctx.rotate(delta * Math.PI / 180);
  ctx.fillStyle = '#ffd077';
  ctx.shadowColor = '#ffc86e';
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.moveTo(0, -16); ctx.lineTo(6, -4); ctx.lineTo(0, -7); ctx.lineTo(-6, -4);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#ffe9b8';
  ctx.font = 'bold 13px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`${delta > 0 ? '+' : ''}${Math.round(delta)}°`, 0, 16);
  ctx.restore();
}

export function drawLandingGuidance(ctx, w, h) {
  const x = clamp(w * 0.78, MARGIN + 70, w - MARGIN - 70);
  const y = 178;
  ctx.save();
  glassPanel(ctx, x - 70, y, 140, 48, 0.88);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f5d28d';
  ctx.font = 'bold 11px monospace';
  ctx.fillText('PAPI  ▪ ▪ ▫ ▫', x, y + 19);
  ctx.fillStyle = '#9fe8d4';
  ctx.font = 'bold 11px monospace';
  ctx.fillText('GLIDE PATH  3°', x, y + 37);
  ctx.restore();
}
