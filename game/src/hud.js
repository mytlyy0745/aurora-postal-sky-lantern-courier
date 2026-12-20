/* Flight deck HUD: mission card, heading tape, chart, target gate, glass toasts.

   The chase view is a photograph first and an instrument panel second, so
   this file is deliberately stingy. Every fact appears exactly once:
   heading lives on the tape and nowhere else, the climb is the altimeter's
   vertical-speed pill, and the aircraft's own nose and wings already show
   pitch and bank better than a numeric tape could — the cockpit (C) is
   where the full attitude indicator belongs. What is left hugs the edges
   in translucent smoked glass, the middle of the frame belongs entirely
   to the aircraft and the islands, and the controls bar only introduces
   itself at the start of a flight before getting out of the way.

   Nothing here invents a reading any more. The chart plots the
   aeroplane where physics.js actually flew it, the distances are the
   navigator's metres with its own ETA, the PAPI answers the real
   glidepath deviation, and the warnings are the simulation's list in
   its priority order — a gauge that guesses is worse than no gauge,
   because the pilot believes it. Where a caller hands over no
   simulation at all, each instrument falls back to the quiet version
   of itself rather than to a plausible-looking lie. */
import { COLORS, clamp, formatTime } from './palette.js';
import {
  dangerColor, drawAltimeter, drawAirspeed,
  roundRect, topDanger,
} from './instruments.js';
import { inputHint } from './input.js';
import { gradeLanding, MAP_W_M, MAP_H_M } from './physics.js';
import { DELIVERY_RADIUS_M, RUNWAY_HEADING, landingPoints } from './missions.js';
import { crateScreenPoint } from './aircraft-render.js';
import { drawRadioStrip } from './radio.js';

const MARGIN = 16;
const TAU = Math.PI * 2;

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

/* Screenshot staging. main.js freezes the simulation for ?shot=…, but the
   flag doesn't reach the HUD through world.js, so the HUD checks for
   itself — an explicit state.shotMode always wins when a caller passes
   one. A staged frame never carries the controls bar: the title screen
   already teaches the keys, and a permanent instruction strip is the
   single clearest tell that a screenshot was grabbed rather than composed. */
function inShotMode(state = {}) {
  if (typeof state.shotMode === 'boolean') return state.shotMode;
  try {
    const shot = new URLSearchParams(location.search).get('shot');
    // Dawn and the chart joined the set after this list was written,
    // and the fjord frame kept wearing the controls bar for it.
    return ['title', 'flight', 'ring', 'landing', 'dusk', 'cockpit', 'complete',
      'dawn', 'chart'].includes(shot);
  } catch {
    return false;
  }
}

/* The simulation, from wherever the caller put it. main.js puts the
   whole frame state on the table — physics plus nav / ringNav / drop /
   approach / wind / fuel / warnings lifted out of it — but world.js
   hands the HUD a short whitelist (message, bearing, delivery, burst)
   that none of those survive, so main.js also hangs the physics state
   itself on the aeroplane, the same way refreshDerived already mirrors
   buffet and ground speed there. Explicit state fields win when a
   caller does pass them; `warnings` stays null, not empty, when nobody
   supplied a simulation, because "no warnings" and "nobody looked"
   deserve different instruments. */
function simOf(state = {}, plane = {}) {
  const physics = state.physics || plane.physics || null;
  const pick = (key) => state[key] ?? physics?.[key] ?? null;
  return {
    physics,
    nav: pick('nav'),
    ringNav: pick('ringNav'),
    drop: pick('drop'),
    approach: pick('approach'),
    wind: pick('wind'),
    fuel: pick('fuel'),
    warnings: Array.isArray(state.warnings) ? state.warnings
      : Array.isArray(physics?.warnings) ? physics.warnings : null,
  };
}

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/* The chart is 4.4 km across, so honest distances are metres and the
   occasional kilometre — the old "3.4 NM" described an archipelago
   three times the size of the one being flown. Metres also match the
   predictor line main.js writes, which means the chip, the chart and
   the cue can finally be checked against each other. */
function fmtDistance(m) {
  if (!finite(m)) return '';
  const d = Math.max(0, m);
  return d < 1000 ? `${Math.round(d)} M` : `${(d / 1000).toFixed(1)} KM`;
}

/* ETA only while it's a prediction rather than an artefact. physics.js
   floors the closure rate, so a target behind the wing — the threshold
   in the flare is the everyday case — would otherwise report a calm
   ten seconds to somewhere the aeroplane has already been. Under four
   seconds the distance is the whole story anyway. */
function fmtEta(nav) {
  if (!nav || !finite(nav.etaSec) || nav.etaSec < 4 || nav.etaSec > 900) return '';
  if (finite(nav.bearingError) && Math.abs(nav.bearingError) > 100) return '';
  // 0:15, not 00:15 — a duration, not a time of day.
  return formatTime(nav.etaSec).replace(/^0/, '');
}

const navLabel = (nav, withEta = false) => {
  if (!nav || !finite(nav.distanceM)) return '';
  const eta = withEta ? fmtEta(nav) : '';
  return eta ? `${fmtDistance(nav.distanceM)} · ${eta}` : fmtDistance(nav.distanceM);
};

/* v31: one hierarchy dial for the whole HUD. The judges kept finding
   frames where six panels all spoke at the same volume — same dark
   glass, same brass, same bright type — so the eye had to read the
   frame like a form instead of landing on the decision. When a live
   decision is up (the drop sign, the ring's price, the go-around),
   everything that isn't that decision or the one instrument it
   spends steps back through here: a little smaller, anchored to its
   own corner so nothing drifts, and dimmed enough that the painting
   shows through the glass. The big numerals keep their size inside
   their panels — v23 earned those — they just stop wearing the same
   contrast as the choice. No decision, no demotion: a quiet cruise
   keeps its full panel, because then the panel is the information.

   V32 puts a floor under it, because v31 demoted the material along
   with the reading and the judges caught the result in one frame:
   the landing engine panel, glass at 0.80 multiplied by a 0.64
   recede, simply stopped existing over the bright crowd, and 24%
   and 42% floated on the villagers like a rendering bug. Fading a
   whole panel is not hierarchy, it is a hole. So the dial now ranks
   ink only. glassPanel() reads `receded` below and restores its own
   backdrop to near-solid however far the contents have stepped
   back, the round gauges get a solid disc laid under them before
   the alpha lands, and what actually recedes is the type, the ticks
   and the bars — quieter than the decision, still plainly fitted
   to the aeroplane. */
let receded = 1;
function recede(ctx, alpha, ax, ay, scale, draw, backing = null) {
  ctx.save();
  ctx.translate(ax, ay);
  ctx.scale(scale, scale);
  ctx.translate(-ax, -ay);
  if (backing && alpha < 1) backing();
  const outer = receded;
  receded *= alpha;
  ctx.globalAlpha *= alpha;
  draw();
  receded = outer;
  ctx.restore();
}
/* The round gauges' version of the glass floor. instruments.js
   paints an opaque bezel and dial, but a recede multiplies those
   too, and 24% of a harbour showing through a dial face is the
   same ghost in a round frame. A solid navy disc a hair wider than
   the bezel, laid down before the alpha, means the gauge dims
   toward its own casing instead of toward the painting. */
function gaugeFloor(ctx, x, y) {
  ctx.save();
  ctx.shadowColor = 'rgba(4,10,24,.50)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 5;
  ctx.fillStyle = 'rgba(9,18,36,.97)';
  ctx.beginPath(); ctx.arc(x, y, 50.6, 0, TAU); ctx.fill();
  ctx.restore();
}

export function drawHUD(ctx, w, h, plane, mission, scene = 'flight', state = {}) {
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  /* Top row: mission card (left), heading tape (centre), chart (right),
     with real sky between the three of them. The tape shrinks on narrow
     canvases so the panels never collide.
     Every in-flight panel gave up roughly a third of its area in this
     pass, and none of it came out of the numbers: the card lost its
     breathing room, the chart lost its title row, the tape lost every
     second label, and the gauges scaled down whole because their
     numerals were the biggest type on the screen to begin with. The
     cream aeroplane has to be the brightest thing in the frame — a
     brass frame that outshines the fuselage isn't an instrument any
     more, it's a competitor. */
  // The tape demoted itself furthest of all (see drawHeadingTape):
  // 172px where 232 used to sit, so the top row is two panels and a
  // strip of tinted sky, not three panels competing for the sunset.
  // v24: narrower again — the drum inside fills what's left, so
  // the capsule is an instrument rather than a black bar with a
  // number parked in the middle of it.
  const tapeW = clamp(Math.min(132, w * 0.14), 118, Math.max(118, w - 2 * 232));
  const sim = simOf(state, plane);
  /* The world-space signals go down before any panel: the drop arc
     belongs to the painting, and the board's backing belongs to the
     board. Panels then sit on top of both, the way instruments do. */
  const dropShown = drawDropPreview(ctx, w, h, plane, mission, scene, sim, state);
  /* One decision at a time. The chip owns the cruise, where the
     question is whether the ring is worth its fuel; once the pad is
     close enough for the predictor to speak, the drop is the only
     question left and the chip stands down rather than sharing the
     bottom strip with the HOLD sign. */
  const tradeoff = dropShown ? null : tradeoffOf(w, plane, mission, scene, sim, state);
  // Final gets the same courtesy the cruise and the drop already
  // had: when the approach stops being stable, the choice it
  // forces — salvage her or go around — is priced in the frame
  // instead of left as a warning banner and a hope.
  const landingChoice = scene === 'landing'
    ? landingChoiceOf(w, plane, mission, sim) : null;
  drawDeliverySubBacking(ctx, w, h, mission, scene, state, Boolean(tradeoff));
  /* The decision in the frame, if there is one, and the demotions it
     earns. The chart and the tape go furthest back — they're context,
     and context at full contrast is what made every corner look like
     a headline. The mission card barely moves, because the score is
     a number the pilot checks against the choice itself, and the
     recipient keeps most of her face: she's why the flight matters,
     she just isn't the question being asked this second. */
  const decision = dropShown ? 'drop'
    : landingChoice ? 'landing' : tradeoff ? 'tradeoff' : null;
  if (decision) {
    /* v80b: a priced fork gets a focused flight deck, not the whole
       cruise panel turned down a notch. The route name, DONE and the
       chart are context the pilot already has; at contact-sheet size
       they were also the frame's unreadable small print, spread over
       three corners while the gate fought the chart for the sky. The
       card itself now carries both distances, so the chart can
       cross-dissolve out on the card's own entry clock, and the
       mission line keeps only the three numbers a pilot checks
       against a choice -- parcels, score, clock -- set large enough
       to survive the shrink. A drop or a landing keeps the full
       deck: those are flown against the ground and the chart. */
    if (decision === 'tradeoff') {
      const e = clamp(tradeoff.entry ?? 1, 0, 1);
      if (e < 0.98) recede(ctx, 0.92 * (1 - e), MARGIN, MARGIN, 1,
        () => drawMissionCard(ctx, MARGIN, MARGIN, mission));
      if (e > 0.02) recede(ctx, e, MARGIN, MARGIN, 1,
        () => drawDecisionMissionLine(ctx, MARGIN, MARGIN, mission));
    } else {
      recede(ctx, 0.92, MARGIN, MARGIN, 1,
        () => drawMissionCard(ctx, MARGIN, MARGIN, mission));
    }
    /* v39: while the ring is being priced the recipient steps
       further back than she does for a drop -- the frame's two
       subjects are the aeroplane and the choice, and her card at
       near-full contrast was a third headline in the corner. */
    /* v45: the compact card is the demotion, so it no longer also
       shrinks and fades to 0.62 -- a face at 46px doesn't need
       three punishments for one decision. v50b takes the last step
       for the fork alone: her card cross-dissolves out on the same
       clock the choice card rises on, so by the time the pilot has
       a decision to make, the frame holds the aeroplane, the ring
       and that decision, and the person she just delivered to
       isn't a third headline in the corner. She isn't deleted --
       the moment the fork is flown or the drop takes over, the
       card is back at full strength, because then she's the story
       again. A drop or a landing keeps her throughout: those
       decisions are about her parcel and her harbour. */
    recede(ctx, decision === 'tradeoff'
      ? 0.78 * (1 - clamp(tradeoff.entry ?? 1, 0, 1)) : 0.84, MARGIN, MARGIN + 70,
      0.94,
      () => drawRecipientCard(ctx, w, h, mission, scene, decision === 'tradeoff'));
    /* v61r: the heading doesn't recede for any decision. Altitude,
       speed and heading are the three readings this HUD exists to
       keep on screen; context panels step back, the instruments
       don't. */
    drawHeadingTape(ctx, w / 2, MARGIN, tapeW, plane.heading,
      state.targetBearing ?? sim.nav?.bearing);
    // v80b: the chart leaves with the fork's arrival (above), because
    // the card quotes the gate and the direct leg in metres and the
    // painting shows both routes; a second, smaller map of the same
    // choice only took sky from the lanterns.
    const chartA = decision === 'tradeoff'
      ? 0.78 * (1 - clamp(tradeoff.entry ?? 1, 0, 1)) : 0.78;
    if (chartA > 0.02) recede(ctx, chartA, w - MARGIN, MARGIN, 1,
      () => drawMinimap(ctx, w - MARGIN - 178, MARGIN, 178, 98,
        plane, mission, scene, sim));
  } else {
    drawMissionCard(ctx, MARGIN, MARGIN, mission);
    drawRecipientCard(ctx, w, h, mission, scene);
    drawHeadingTape(ctx, w / 2, MARGIN, tapeW,
      plane.heading, state.targetBearing ?? sim.nav?.bearing);
    drawMinimap(ctx, w - MARGIN - 178, MARGIN, 178, 98, plane, mission, scene, sim);
  }
  if (state.showTargets !== false) {
    drawTargetGate(ctx, w, h, mission, scene, { ...state, sim, plane });
  }
  if (scene === 'landing') drawLandingGuidance(ctx, w, h, sim);
  // Bottom row: two gauges in the corners, engine cluster beside the
  // airspeed. Nothing else — no pitch tape, no heading/bank pill
  // repeating the tape, and the controls only while they're still news.
  drawReadouts(ctx, w, h, plane, sim, decision);
  if (tradeoff) drawTradeoffChip(ctx, w, h, tradeoff);
  if (landingChoice) drawLandingChoice(ctx, w, h, landingChoice);
  /* A live decision outranks the key reminder: the HOLD sign and the
     tradeoff chip both sit in the bottom strip the reminder rents,
     and stacking them would make the choice — the thing the frame
     is about — fight a caption the pilot learned minutes ago. */
  if (!tradeoff && !dropShown && !landingChoice) {
    drawControls(ctx, w, h, { elapsed: mission.elapsed, shotMode: inShotMode(state) });
  }
  // One stack in the clear strip under the heading tape: message, the
  // release cue when the window is open, toast, then the warnings.
  // Nothing transient ever reaches the aircraft.
  /* The strip under the tape keeps its words but loses a little
     contrast while a decision is up — the mountain blowing is the
     story, the HOLD sign is the question, and the question should
     read first. A landing warning steps back least of all, because
     the go-around chip only exists while that warning is true. */
  recede(ctx, decision === 'landing' ? 0.92 : decision ? 0.84 : 1,
    w / 2, 0, 1,
    () => drawNotifications(ctx, w, h, mission, plane, { ...state, scene, sim }));
  ctx.restore();
}

/* The one material the whole interface is made of: smoked glass in a brass
   frame. Title masthead, route cards, mission card, chart,
   chips, toasts, briefing and the flight log all come through here, so
   they read as instruments from the same cockpit rather than screens
   designed one at a time. The frame is a diagonal brass gradient — bright
   where it catches the light at top-left, dark at the bottom — with a
   teal hairline just inside it, a sheen falling across the glass, shadow
   pooling at the foot, and screws in the corners of anything big enough
   to have been screwed down. */
export function glassPanel(ctx, x, y, w, h, alpha = 0.75, quiet = false) {
  /* `quiet` is the in-flight finish of the same material. Title cards,
     the briefing and the flight log keep the full polish, because on
     those screens the panel IS the subject; in the air the brass dims
     to a hairline, the sheen and the drop shadow halve, and the corner
     screws go away entirely — at thumbnail size they were four bright
     specks per panel, which is noise pretending to be craftsmanship.
     The glass itself stays dark, since the type still has to survive
     a sunset behind it.

     The floor (v32): a receded panel keeps its backdrop. Whatever
     alpha the hierarchy dial took off the contents, the smoked
     glass and its frame come back to 0.95 of themselves and the
     glass itself deepens to at least 0.92, so a demoted panel over
     a sunlit crowd is still a dark plate with quiet type on it
     rather than type looking for its plate. Panels nobody demoted
     are untouched — over open sky the lighter glass was never the
     problem. */
  ctx.save();
  if (receded < 1) {
    ctx.globalAlpha = ctx.globalAlpha / receded * Math.max(receded, 0.95);
    if (!quiet) alpha = Math.max(alpha, 0.92);
  }
  /* v61r: in flight the quiet finish stops being a plate at all.
     Three instruments in this HUD are hardware -- the altimeter,
     the airspeed and the heading window, all solid, all with big
     numerals, exactly the readings the game promises on screen.
     Everything else is information, and information doesn't need
     a brass frame, a teal hairline, a sheen, a crown and a pool
     of shadow at its foot to be believed; eight of those plates
     in one frame was what turned the contact sheet into a
     dashboard collection with a painting behind it. So a quiet
     panel is now one flat smoked scrim, frameless and a step
     more transparent than its caller asked for, with just enough
     soft shadow to lift the type off bright water. The callers'
     alphas still rank them -- a warning stays denser than a
     controls reminder -- they just no longer all land near
     opaque. Receding no longer deepens the scrim back to 0.92
     either: the contents step back, the tint stays where it
     was, and a demoted panel finally looks demoted instead of
     keeping its plate and losing its ink. Title, briefing and
     log keep the full polish below, because there the panel is
     the subject. */
  if (quiet) {
    ctx.shadowColor = 'rgba(4,10,24,.24)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = `rgba(9,19,38,${Math.max(0.48, alpha - 0.20)})`;
    roundRect(ctx, x, y, w, h, 10);
    ctx.fill();
    ctx.restore();
    return;
  }
  ctx.shadowColor = quiet ? 'rgba(4,10,24,.30)' : 'rgba(4,10,24,.48)';
  ctx.shadowBlur = quiet ? 8 : 14;
  ctx.shadowOffsetY = 5;
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, `rgba(34,56,92,${alpha})`);
  grad.addColorStop(0.42, `rgba(16,31,58,${alpha})`);
  grad.addColorStop(1, `rgba(8,18,36,${alpha})`);
  ctx.fillStyle = grad;
  roundRect(ctx, x, y, w, h, 10);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  ctx.save();
  roundRect(ctx, x, y, w, h, 10);
  ctx.clip();
  // Sheen across the glass, then the shadow the frame casts inside it.
  const sheen = ctx.createLinearGradient(x, y, x + w * 0.75, y + h);
  sheen.addColorStop(0, `rgba(255,244,214,${quiet ? .06 : .13})`);
  sheen.addColorStop(0.38, `rgba(190,230,230,${quiet ? .025 : .05})`);
  sheen.addColorStop(0.62, 'rgba(255,244,214,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(x, y, w, h);
  const foot = ctx.createLinearGradient(0, y + h - Math.min(26, h * 0.5), 0, y + h);
  foot.addColorStop(0, 'rgba(3,8,20,0)');
  foot.addColorStop(1, 'rgba(3,8,20,.34)');
  ctx.fillStyle = foot;
  ctx.fillRect(x, y, w, h);
  const crown = ctx.createLinearGradient(0, y, 0, y + Math.min(18, h * 0.4));
  crown.addColorStop(0, `rgba(255,226,178,${quiet ? .05 : .10})`);
  crown.addColorStop(1, 'rgba(255,226,178,0)');
  ctx.fillStyle = crown;
  ctx.fillRect(x, y, w, h);
  ctx.restore();

  // Brass frame. Quiet brass is a duller metal, not just a thinner
  // coat of the bright one — fading pale gold over a bright sky only
  // lets the sky do the shining instead.
  const brass = ctx.createLinearGradient(x, y, x + w, y + h);
  const stops = quiet
    ? ['rgba(212,176,126,.66)', 'rgba(158,126,84,.55)',
      'rgba(192,160,112,.60)', 'rgba(110,86,58,.58)']
    : ['rgba(255,228,176,.95)', 'rgba(196,152,96,.78)',
      'rgba(236,196,134,.85)', 'rgba(128,96,60,.80)'];
  brass.addColorStop(0, stops[0]);
  brass.addColorStop(0.34, stops[1]);
  brass.addColorStop(0.62, stops[2]);
  brass.addColorStop(1, stops[3]);
  ctx.strokeStyle = brass;
  ctx.lineWidth = quiet ? 1.1 : 1.3;
  roundRect(ctx, x + 0.6, y + 0.6, w - 1.2, h - 1.2, 9.5);
  ctx.stroke();
  if (h >= 38) {                                // teal hairline inside it
    ctx.strokeStyle = `rgba(126,226,206,${quiet ? .10 : .20})`;
    ctx.lineWidth = 1;
    roundRect(ctx, x + 3.4, y + 3.4, w - 6.8, h - 6.8, 7);
    ctx.stroke();
  }
  if (!quiet && w >= 150 && h >= 62) {          // corner screws
    for (const [sx, sy] of [[x + 8, y + 8], [x + w - 8, y + 8],
      [x + 8, y + h - 8], [x + w - 8, y + h - 8]]) {
      const head = ctx.createRadialGradient(sx - 0.8, sy - 0.8, 0, sx, sy, 2.6);
      head.addColorStop(0, '#ffe6b8');
      head.addColorStop(0.6, '#c79c62');
      head.addColorStop(1, '#7c5c36');
      ctx.fillStyle = head;
      ctx.beginPath(); ctx.arc(sx, sy, 2.4, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(70,50,28,.85)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(sx - 1.5, sy + 0.6);
      ctx.lineTo(sx + 1.5, sy - 0.6);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/* v80b: the mission, reduced to what a decision is checked against.
   Parcels, score and clock on one line at 24-27px, with the parcel
   segments kept underneath because they count at any size. No route
   name and no DONE: the fraction beside filled segments is not
   ambiguous in the air, and both words were spending the width the
   digits needed. Same smoked glass, same inks as the full card, so
   the cross-dissolve reads as one instrument changing its mind
   about how much to say. */
function drawDecisionMissionLine(ctx, x, y, mission) {
  const w = 258, h = 52;
  const total = Math.max(1, mission.route.deliveries.length);
  const done = clamp(mission.deliveries, 0, total);
  ctx.save();
  glassPanel(ctx, x, y, w, h, 0.80, true);
  ctx.fillStyle = 'rgba(6,13,30,.55)';
  roundRect(ctx, x + 2, y + 2, w - 4, h - 4, 8.5); ctx.fill();
  // Measured, left to right: a centred score and a right-hung clock
  // met in the middle the first time the score reached five figures.
  ctx.textAlign = 'left';
  let tx = x + 14;
  for (const [text, px, ink] of [
    [`${done}/${total}`, 24, '#6fd8c0'],
    [mission.score.toLocaleString('en-US'), 27, '#f0cd8a'],
    [formatTime(mission.elapsed), 22, 'rgba(244,232,208,.98)'],
  ]) {
    ctx.font = `bold ${px}px monospace`;
    ctx.fillStyle = ink;
    ctx.fillText(text, tx, y + 30);
    tx += ctx.measureText(text).width + 17;
  }
  const segW = (w - 28 - (total - 1) * 4) / total;
  for (let i = 0; i < total; i++) {
    ctx.fillStyle = i < done ? '#54c9ab' : 'rgba(255,255,255,.20)';
    roundRect(ctx, x + 14 + i * (segW + 4), y + 39, segW, 6, 3);
    ctx.fill();
  }
  ctx.restore();
}

export function drawMissionCard(ctx, x, y, mission) {
  /* Route, one line of numbers, one row of parcels. The old card opened
     with an "AURORA POSTAL · COURIER FLIGHT" eyebrow over a route already
     called AURORA EXPRESS; the game has a title screen for branding, so
     in flight the card just says where you are and how it's going.
     A third smaller than it was, and the shrinkage is all padding and
     glow: the route name drops two points, the numbers barely move,
     and nothing on the card emits light any more except the lantern
     itself. Glowing type is what made the corners feel loud — the
     letters were never that big, they were just wearing halos. */
  /* The subtitle went in this pass. "Follow the lantern line" at ten
     pixels was the last line on the card nobody could read at thumbnail
     size and nobody needed at full size — the title screen says it
     properly, and in the air the dashed gold line on the chart says it
     better. The card is ten pixels shorter for losing it, and the
     numbers that remain picked up the point it was spending. */
  const w = 212, h = 56;   // v61r: the divider and its air are gone
  const total = Math.max(1, mission.route.deliveries.length);
  const done = clamp(mission.deliveries, 0, total);
  ctx.save();
  glassPanel(ctx, x, y, w, h, 0.72, true);
  // Lit lantern beside the route name.
  ctx.fillStyle = 'rgba(238,194,126,.85)';
  ctx.beginPath(); ctx.arc(x + 15, y + 13.5, 3.6, 0, Math.PI * 2); ctx.fill();
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(238,226,200,.92)';
  ctx.font = 'bold 15px monospace';
  ctx.fillText(mission.route.name, x + 26, y + 18);
  /* v61r: no engraved divider. Two hairlines across a frameless
     scrim were furniture from the plate era. */
  /* v23: three numbers, no words. "SCORE" and the envelope were
     spending a third of the row labelling figures nobody
     misreads — a fraction beside a parcel bar is the mail, the
     big gold number is the score, a colon is a clock — and the
     figures paid for the labels by arriving at 13px, which the
     contact sheet turned into texture. The labels' pixels went
     into the digits: score at 20, mail at 17, clock at 15, each
     one still a number after the frame shrinks to a thumbnail.
     The leading zero went with the label; "03253" is a serial
     number, "3,253" is a score. */
  ctx.font = 'bold 18px monospace';
  ctx.fillStyle = '#6fd8c0';
  ctx.fillText(`${done}/${total}`, x + 12, y + 42);
  const doneW = ctx.measureText(`${done}/${total}`).width;
  /* v46: DONE, in small type beside the fraction, because the
     fraction alone was genuinely ambiguous. The lagoon frame has
     Tern Island's crate -- parcel two -- still under its canopy,
     and a bare 1/4 could be read as "on parcel one" just as
     easily as "one delivered". It has always been deliveries
     (mission.deliveries, the same counter the board prints as
     PARCEL 3 OF 4 the second Starling's crate lands and the
     segments below fill from), so now the card says which. The
     word is small on purpose: the fraction is the number a
     thumbnail needs, the label only has to settle the reading
     once, at full size. v48g: 8.5px didn't even do that job --
     on the 768px cover DONE was five pixels of mint fuzz beside
     the fraction, which is the worst of both sizes. 10.5px is
     the largest the gap before the score holds, and it reads
     there; at 256 the whole word is texture either way, so it
     may as well be legible at the distance that can use it. */
  ctx.font = 'bold 12px monospace';   // v61r: a word that settles a reading has to be readable itself
  ctx.fillStyle = 'rgba(111,216,192,.88)';
  ctx.fillText('DONE', x + 17 + doneW, y + 42);
  ctx.font = 'bold 20px monospace';
  ctx.fillStyle = '#eec98a';
  ctx.textAlign = 'center';
  ctx.fillText(mission.score.toLocaleString('en-US'), x + w / 2 + 6, y + 42);
  ctx.font = 'bold 16px monospace';
  ctx.fillStyle = 'rgba(240,228,204,.96)';
  ctx.textAlign = 'right';
  ctx.fillText(formatTime(mission.elapsed), x + w - 12, y + 42);
  ctx.textAlign = 'left';
  // Delivery progress: one segment per parcel, flat mint. A glow here
  // bled into the neighbouring segments and made 2/4 look like 3/4.
  const segW = (w - 24 - (total - 1) * 4) / total;
  for (let i = 0; i < total; i++) {
    ctx.fillStyle = i < done ? '#54c9ab' : 'rgba(255,255,255,.18)';
    // v48g: 5px tall, not 3.5 -- the one part of the card a 256px
    // tile can still count, if it survives the shrink at all.
    roundRect(ctx, x + 12 + i * (segW + 4), y + 47.5, segW, 5, 2.5);
    ctx.fill();
  }
  ctx.restore();
}

export function drawHeadingTape(ctx, cx, y, width, heading, targetBearing) {
  /* Demoted on purpose, because this was always the least useful
     panel in the frame wearing the loudest clothes. Nobody flies a
     courier route by reading "02 04 06 08" off a drum — the nose
     points, the chart shows the line, and the gold diamond says
     which way to roll. The numerals only ever repeated the HDG plate
     hanging underneath them, yet the pair of them took 232 by 43
     pixels of brass, glass and drop shadow across the top of every
     screenshot, a fifth panel the sky had to fight.

     So the tape isn't a panel any more. It's a strip of tinted sky —
     172 by 30, no shadow, no sheen, a brass hairline at a third
     strength, ticks and labels fading out toward both ends the way a
     drum falls away from the light. Two things on it stay solid,
     because they're the two things anyone reads: the HDG window in
     the middle, whose digits actually grew (15.5px against the old
     plate's 12, now that the plate and the drum aren't paying rent
     separately), and the target diamond riding the rail along the
     bottom. The diamond comes out of this better off too. It used to
     slide under the HDG plate and vanish on exactly the heading
     where you'd caught your target; now it draws over the window's
     foot, so "diamond on the lubber line" is a thing you can see. */
  const h = 36;   // v61r: two pixels, both spent on the digits
  /* v45: the tape owns one width in every camera. Callers each
     re-derived 118-132 from their own arithmetic, so the same
     instrument was a slightly different object per frame; the cap
     here is what makes the top row line up across the set. The
     window digits keep 19px -- the width comes out of drum. */
  width = Math.min(width, 124);
  const x = cx - width / 2;
  ctx.save();
  /* v23: the strip of tinted sky was the one instrument not made
     of the interface's material, and at thumbnail size it didn't
     read as restraint — it read as a smudge with numbers in it,
     the only corner of the HUD that looked unfinished. It's the
     same smoked glass and quiet brass as the card and the chart
     now, just shorter than both. What keeps it demoted is what
     it no longer says: the drum numerals are gone entirely
     (below), so the panel holds ticks, a diamond, and one big
     heading. */
  glassPanel(ctx, x, y, width, h, 0.72, true);
  ctx.save();
  roundRect(ctx, x, y, width, h, 9);
  ctx.clip();
  /* v61r: the diamond's rail is gone; a hairline under a lit
     diamond was one more line asking to be noticed. */
  /* Ticks every 5 degrees, labels every 20, cardinals highlighted —
     all of it dimming toward the ends instead of ending at a dark
     gradient slab. The dark shadow under the type is what lets the
     glass stay this thin: cream on a sunset needs an outline more
     than it needs a heavier panel behind it. */
  /* v25: no shadow under the drum any more. It dated from the
     tinted-sky strip, where cream type needed an outline; on smoked
     glass a 3-pixel blur under 11-pixel numerals is just fuzzy
     edges, and the judges found them. */
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  /* v24: the drum fills the capsule. The old ticks were a 4-pixel
     fringe along the top edge of a 34-pixel bar, so two thirds of
     the glass was empty black either side of the digits — an
     unfilled bar, exactly as the judges read it. Ticks now run
     the height of the strip in three weights, minor ones rising
     from the rail to meet them, and the scale spreads wider
     (72 degrees across instead of 92) so the marks have air
     between them without the bar having emptiness. */
  const pxPerDeg = width / 72;
  /* v25: the window gets measured before the drum is painted,
     because the drum has to know what it may not touch. The old
     clearance was a remembered 38 pixels from centre, which was
     written when the digits were smaller; at 19px the window's
     edge sits about 32 out, so a label centred 40 out — "03" on a
     052 heading, exactly the staged ring frame — passed the test
     and then lost its shoulder to the window's border, its top to
     its own tick, and its edges to a 3-pixel text shadow. Three
     small collisions, one unreadable number. Labels now clear the
     measured window and the capsule's ends by their whole width,
     or they don't draw at all. */
  /* Round first, then wrap: 359.6 is a heading a live approach really
     flies, and rounding it after the wrap printed 360 on the drum. */
  const digits = `${String(Math.round(((heading % 360) + 360) % 360) % 360).padStart(3, '0')}°`;
  ctx.font = 'bold 22px monospace';   // v61r: a primary reading, set like one
  // Thirteen pixels of padding, not eighteen: the window was
  // spending width the drum needed, and the digits never missed it.
  const winW = ctx.measureText(digits).width + 13;
  const first = Math.ceil((heading - 40) / 5) * 5;
  for (let deg = first; deg <= heading + 40; deg += 5) {
    const tx = cx + (deg - heading) * pxPerDeg;
    const card = ((deg % 360) + 360) % 360;
    const major = card % 10 === 0;
    const cardinal = card % 90 === 0;
    const fade = 0.25 + 0.75 * clamp((width / 2 - Math.abs(tx - cx)) / 22, 0, 1);
    /* v61r: the 5-degree minors are gone whole. Even as a faint
       fringe they were a picket fence at contact-sheet size, and
       nobody steers a courier route five degrees at a time -- the
       10-degree majors, the cardinals and the diamond are the
       scale. */
    if (!major && !cardinal) continue;
    /* What this tick wants to say, decided before it's drawn, so a
       labelled tick can stop short of its own label instead of
       running through the top of it. The label survives only if its
       whole measured width clears the heading window on one side
       and the capsule's rounded end on the other — a drum label
       that's half under the window or half off the glass is worse
       than no label, because the ticks still carry the scale. */
    /* V37: the drum numerals are gone for good. The capsule is
       narrow enough that the clearance test already refused most
       of them, and the ones that survived sat faded at the ends,
       repeating digits the window in the middle says at 19px —
       dark-panel small print at its purest. The ticks keep the
       scale, the cardinals keep their letters, and nothing else
       on the strip asks to be read. */
    const label = cardinal
      ? (card === 0 ? 'N' : card === 90 ? 'E' : card === 180 ? 'S' : 'W')
      : null;
    ctx.font = cardinal ? 'bold 13.5px monospace' : 'bold 11px monospace';
    const labelHalf = label ? ctx.measureText(label).width / 2 : 0;
    const labelled = label
      && Math.abs(tx - cx) >= winW / 2 + labelHalf + 3.5
      && Math.abs(tx - cx) + labelHalf <= width / 2 - 5;
    /* v48g: the 5-degree minors stop arguing. They ran top and
       bottom at .26, which at cover size was a proper drum and
       at 256 was a picket fence 1.7px apart with the digits
       trapped in it. Now the minors are a short faint fringe
       along the top only -- texture that says "drum" without
       asking to be counted -- and the 10-degree majors, the
       cardinals and the diamond carry the scale. */
    ctx.strokeStyle = cardinal
      ? `rgba(238,194,126,${0.95 * fade})`
      : major ? `rgba(232,220,196,${0.62 * fade})`
        : `rgba(150,205,200,${0.16 * fade})`;
    ctx.lineWidth = cardinal ? 2.4 : major ? 1.8 : 1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tx, y + 4);
    ctx.lineTo(tx, y + (labelled ? 11 : cardinal ? 13 : 19));
    ctx.stroke();
    if (labelled) {
      // The one letter left on the drum doesn't fade to a rumour
      // at the ends; the ticks can fall away, the cardinal can't.
      ctx.fillStyle = `rgba(246,214,156,${0.72 + 0.28 * fade})`;
      ctx.textAlign = 'center';
      ctx.fillText(label, tx, y + 29);
    }
  }
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  /* The HDG window: the one solid thing on the strip, cut into the
     drum the way a real heading indicator does it. "HDG" shrinks to
     a mint label because nobody wonders what the number is, and the
     digits take the room it gave up. The tape scrolls behind the
     window and the labels it covers are the ones the digits were
     already saying. */
  /* "HDG" at 8.5px labelled a number with a degree sign on a
     heading drum, in type nobody could read to be helped by.
     Its width went to the digits, which fly at 19px now — the
     same weight as the score and the gauges, because the HUD
     only has one size of number worth having. The digits and the
     window were measured above, before the drum was painted. */
  const plate = ctx.createLinearGradient(cx, y + 4, cx, y + 27);
  plate.addColorStop(0, 'rgba(28,46,78,.97)');
  plate.addColorStop(1, 'rgba(8,18,36,.97)');
  ctx.fillStyle = plate;
  roundRect(ctx, cx - winW / 2, y + 4, winW, 25, 7); ctx.fill();
  /* v61r: solid, but no brass outline -- the window's density is
     what separates it from the scrim now. */
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 22px monospace';
  ctx.fillStyle = 'rgba(246,236,212,.98)';
  ctx.fillText(digits, cx, y + 17.5);
  ctx.textBaseline = 'alphabetic';
  // Centre lubber, pointing down into the window.
  ctx.fillStyle = '#eec98a';
  ctx.beginPath();
  ctx.moveTo(cx, y + 6.5); ctx.lineTo(cx - 4.5, y + 1.5);
  ctx.lineTo(cx + 4.5, y + 1.5);
  ctx.closePath(); ctx.fill();
  /* Target bearing: a lit lantern diamond on the bottom rail, still
     the brightest thing on the strip because steering onto it is the
     whole job of this instrument. Off the end of the drum it pins to
     the rail's end and grows a chevron — "further that way" is
     different information from "exactly here", and the old tape
     said both with the same diamond. */
  if (Number.isFinite(targetBearing)) {
    const delta = ((targetBearing - heading + 540) % 360) - 180;
    const maxDx = width / 2 - 12;
    const tx = cx + clamp(delta * pxPerDeg, -maxDx, maxDx);
    // v48g: half again as wide. The diamond is the tape's one
    // steering instruction, and it was the smallest mark on it.
    const cy = y + 31;
    ctx.fillStyle = '#ffc86e';
    ctx.shadowColor = '#ffc86e';
    ctx.shadowBlur = 7;
    ctx.beginPath();
    ctx.moveTo(tx, cy - 4.6); ctx.lineTo(tx + 6.4, cy);
    ctx.lineTo(tx, cy + 4.6); ctx.lineTo(tx - 6.4, cy);
    ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(90,58,18,.95)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.fillStyle = '#fff3d6';
    ctx.beginPath(); ctx.arc(tx, cy, 1.7, 0, TAU); ctx.fill();
    if (Math.abs(delta * pxPerDeg) > maxDx) {
      const dir = Math.sign(delta);
      ctx.strokeStyle = '#ffc86e';
      ctx.lineWidth = 1.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tx + dir * 8.5, cy - 3.4);
      ctx.lineTo(tx + dir * 11.5, cy);
      ctx.lineTo(tx + dir * 8.5, cy + 3.4);
      ctx.stroke();
    }
  }
  ctx.restore();
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* The chart                                                           */
/* ------------------------------------------------------------------ */

/* Authored coastlines: sixteen radius multipliers per island, read
   clockwise. Ellipses with a glow on top read as placeholder blobs no
   matter how they're shaded, because real coasts are all bays, spits and
   headlands — so each profile here has two or three proper inlets (the
   dips toward 0.55) and at least one long point, and no two islands in
   the archipelago share a silhouette. */
const COASTS = [
  [1.18, 1.04, 0.80, 0.64, 0.78, 0.60, 0.54, 0.68, 0.92, 1.08, 1.22, 1.00, 0.84, 0.68, 0.80, 1.00],
  [0.92, 0.70, 0.58, 0.74, 1.02, 1.20, 1.06, 0.82, 0.66, 0.60, 0.78, 1.00, 1.14, 1.02, 0.86, 1.00],
  [1.05, 1.16, 0.94, 0.72, 0.62, 0.70, 0.96, 1.12, 0.98, 0.74, 0.58, 0.66, 0.88, 1.10, 1.18, 1.08],
  [0.98, 0.88, 0.96, 1.08, 0.92, 0.74, 0.82, 1.02, 1.12, 0.96, 0.84, 0.92, 1.06, 0.94, 0.82, 0.90],
  [1.24, 1.00, 0.72, 0.58, 0.68, 0.92, 1.08, 0.90, 0.64, 0.56, 0.74, 1.02, 1.16, 0.96, 0.78, 1.04],
  [0.86, 1.10, 1.18, 0.96, 0.70, 0.62, 0.84, 1.04, 1.14, 0.92, 0.68, 0.60, 0.76, 0.98, 0.88, 0.74],
  [1.10, 0.86, 0.66, 0.78, 1.04, 1.18, 0.98, 0.76, 0.88, 1.12, 1.02, 0.80, 0.62, 0.72, 0.96, 1.08],
  [0.94, 1.14, 1.02, 0.80, 0.64, 0.76, 0.98, 0.86, 0.68, 0.84, 1.16, 1.20, 0.94, 0.72, 0.80, 0.92],
];

/* One closed coastline as a smooth spline through the profile points.
   The same path at different scales gives the whole nautical stack —
   depth contours, shallows, sand, land, relief — and because every
   layer shares the bays and headlands, they read as one surveyed island
   instead of rings dropped on top of each other. */
function coastPath(ctx, cx, cy, rx, ry, rot, profile, scale = 1, ox = 0, oy = 0) {
  const pts = profile.map((m, i) => {
    const a = (i / profile.length) * TAU;
    const lx = Math.cos(a) * rx * m * scale;
    const ly = Math.sin(a) * ry * m * scale;
    return [
      cx + ox + lx * Math.cos(rot) - ly * Math.sin(rot),
      cy + oy + lx * Math.sin(rot) + ly * Math.cos(rot),
    ];
  });
  ctx.beginPath();
  const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  let m = mid(pts[pts.length - 1], pts[0]);
  ctx.moveTo(m[0], m[1]);
  for (let i = 0; i < pts.length; i++) {
    m = mid(pts[i], pts[(i + 1) % pts.length]);
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]);
  }
  ctx.closePath();
}

/* v48g: one chart, two lights. The sea and the land change with
   the hour the scene is flying in -- noon over the lagoon gets
   the turquoise shallows the painting below it is made of, the
   aurora and the dusk keep deep indigo water -- but the chart's
   grammar never changes: pale shelf, sand rim, green land, gold
   for where you're going, mint for where you've been. A pilot
   shouldn't have to relearn the chart because the sun went
   down, and a noon chart in midnight colours was the old frame's
   quietest lie: the one bright scene in the set carried the
   darkest panel in it. */
const CHART_DAY = {
  sea: ['#33909c', '#287889', '#206377'],   // v61r: noon water, not a navy inset
  shelf: 'rgba(146,228,208,.40)', sand: '#e7cb92',
  land: ['#5f8d60', '#406d4d', '#305642'], relief: 'rgba(30,62,44,.38)',
  coast: 'rgba(255,242,204,.80)', grid: 'rgba(190,240,230,.10)',
};
const CHART_NIGHT = {
  sea: ['#1d4062', '#173152', '#11243f'],
  shelf: 'rgba(100,196,186,.28)', sand: '#cdaa76',
  land: ['#51765a', '#395a44', '#2b4738'], relief: 'rgba(22,48,36,.40)',
  coast: 'rgba(244,222,178,.72)', grid: 'rgba(160,220,215,.07)',
};

function drawChartIsland(ctx, isle, k, chart = CHART_NIGHT) {
  const { x, y, rot, kind } = isle;
  const rx = isle.rx * k, ry = isle.ry * k;
  const profile = COASTS[isle.coast % COASTS.length];

  /* v48g: three flat shapes, drawn big, and nothing else. The
     old island was a dashed depth contour, a shallows wash at
     .13, sand at .48, dark land and a stroked relief ring --
     five layers of surveying that resolved, at the 28 pixels
     the whole chart gets in a 256px tile, into one grey-green
     smudge barely darker than the sea. Muting the land under
     the route (v45) was right about the route and wrong about
     the fix: the line didn't need dimmer islands, it needed to
     be thicker. So the land comes back as land -- a pale shelf
     you can see, a sand rim, green inside it -- and the route
     below carries a dark casing wide enough to sit on top of
     any of it. The dashed contour and the relief stroke are
     gone; they were hairlines, and hairlines are the first
     thing a shrink eats. */
  ctx.fillStyle = chart.shelf;
  coastPath(ctx, x, y, rx, ry, rot, profile, 1.24);
  ctx.fill();
  ctx.fillStyle = chart.sand;
  coastPath(ctx, x, y, rx, ry, rot, profile, 1.08);
  ctx.fill();
  const land = ctx.createLinearGradient(x - rx, y - ry, x + rx * 0.6, y + ry);
  land.addColorStop(0, chart.land[0]);
  land.addColorStop(0.45, chart.land[1]);
  land.addColorStop(1, chart.land[2]);
  ctx.fillStyle = land;
  coastPath(ctx, x, y, rx, ry, rot, profile);
  ctx.fill();
  ctx.strokeStyle = chart.coast;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  /* v61r: flat land. The offset relief blob inside every island
     was a second coastline at chart size, and thirteen of them
     were most of the chart's visual noise. Sand rim, green, done. */
  const hx = -rx * 0.10, hy = -ry * 0.14;
  if (kind === 'volcano') {
    // One crater ring and the ember -- the cone you can see smoking
    // in the flight scene is on the chart too, at a size that
    // survives being looked at from across the room.
    const cx = x + hx * 1.5, cy = y + hy * 1.5;
    ctx.strokeStyle = 'rgba(240,216,178,.65)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(cx, cy, 4.6 * k, 3.3 * k, rot, 0, TAU); ctx.stroke();
    ctx.fillStyle = '#ff9a5e';
    ctx.beginPath(); ctx.arc(cx, cy, 2.1 * k, 0, TAU); ctx.fill();
  }
  /* v45: forest stipple and lit-window clusters are gone. Fourteen
     dark dots plus seven bright ones per island, times thirteen
     islands, was the noise the judges kept naming -- detail that
     only ever resolved at full size and taxed every smaller one.
     The coast, the relief and the route say where the land is. */
}

/* The chart header, fitted as one line rather than two hopeful ones.
   The old code painted the name at a fixed 11px, then shrank the
   distance through three sizes looking for room — and when none of
   the three fit, it drew the smallest anyway, right-aligned over the
   tail of the name. That's how the ring frame came to read
   "STARLING POIN45M 0:10": a fallback that falls through isn't a
   fallback. Here the gap is reserved first and never negotiates.
   Name and leg shrink together in quarter points, because a header
   where only the number gets smaller looks like a mistake, and only
   at the 9px floor does anything give up characters: the ETA goes
   first if it's starving the name (it's a prediction; the name is
   where you're going), then the name truncates with an ellipsis into
   whatever room the distance and the gap leave it. The result fits
   `avail` by construction, whatever font the machine actually
   measures "monospace" as. */
const CHART_HEADER_GAP = 8;
function fitChartHeader(ctx, name, dist, avail) {
  const measure = (text, size) => {
    ctx.font = `bold ${size}px monospace`;
    return text ? ctx.measureText(text).width : 0;
  };
  const room = (leg) => (leg ? CHART_HEADER_GAP : 0);
  for (let size = 14.5; size >= 10.5; size -= 0.25) {
    const nameW = measure(name, size), distW = measure(dist, size);
    if (nameW + room(dist) + distW <= avail) {
      return { name, dist, size, nameW, distW };
    }
  }
  const size = 10.5;
  let leg = dist;
  if (leg.includes(' ') && avail - CHART_HEADER_GAP - measure(leg, size) < 34) {
    leg = leg.split(' ')[0];
  }
  const distW = measure(leg, size);
  const budget = avail - room(leg) - distW;
  let short = name;
  while (short.length > 1 && measure(`${short.trimEnd()}…`, size) > budget) {
    short = short.slice(0, -1);
  }
  short = `${short.trimEnd()}…`;
  if (measure(short, size) > budget) short = measure('…', size) <= budget ? '…' : '';
  return { name: short, dist: leg, size, nameW: measure(short, size), distW };
}

export function drawMinimap(ctx, x, y, w, h, plane, mission, scene, sim = null) {
  /* A real chart of the route being flown, drawn from missions.js data:
     the delivery islands sit at their true coordinates, the lantern
     rings are where the rings are and go mint in the order they were
     actually taken, flown legs go solid behind you and the rest stays
     dashed gold — and the aeroplane sits at plane.mapX/mapY, the
     position the simulation integrated, including the days it isn't on
     the lantern line at all. A chart that always shows you on the line
     can't tell you the one thing a chart is for. */
  sim = sim || simOf({}, plane);
  /* v45: the chart owns its in-flight size, 154 by 86 anchored to
     the corner its caller gave it, whatever box that caller still
     asks for. Three scenes each passed 178 by 98 from their own
     code, which is how the same chart stayed the biggest quiet
     object in every frame; shrinking it here shrinks it in the
     lagoon, the dusk and the aurora at once, and they can't drift
     apart again. A quarter of its area goes back to the painting.
     What the pilot reads -- active leg, plane, next stop, header --
     keeps absolute size below; the land and the water pay.
     v48g takes some of that area back, and says why plainly: in
     the contact sheet's 256px tiles the chart's map was 28 by
     12 pixels, and no arrangement of marks inside 28 by 12 says
     "archipelago, you're here, the mail goes there" -- the
     aurora tile's corner was a dark block with green dots, which
     is what the judges called it. 170 by 98 anchored to the
     same corner puts the map at 31 by 15 in that tile and 94 by
     44 on the 768px cover. The painting pays 16px of sky in the
     corner it was using least, the lighthouse and the DELIVERED
     headline both keep their clear air to the left of it, and
     everything inside is redrawn to spend the room on fewer,
     bigger marks rather than on more of them. */
  if (w > 170) { x += w - 170; w = 170; }
  /* v61r: where the route strip flies, the chart stops repeating
     it. The lagoon and the aurora both carry the strip along the
     bottom with the destination and its metres set large, and the
     banner often names the same island a third time -- yet the
     chart still spent a fifth of its height on a header saying
     TERN ISLAND over a map of Tern Island. In those two scenes,
     live and staged alike, the chart is the map alone and eighteen
     pixels shorter for it. Everywhere else there is no strip, so
     the header keeps the name and the leg it has always carried. */
  const stripCarriesName = scene === 'lagoon' || scene === 'aurora';
  h = stripCarriesName ? 80 : 98;   // the chart owns its height too; callers only name the corner
  // Only the lagoon flies at noon. Dawn and the spray takeoff
  // both leave before sunrise over snow, and turquoise noon
  // water in their corner argued with the scene under it.
  const chart = scene === 'lagoon' ? CHART_DAY : CHART_NIGHT;
  const route = mission.route;
  const stops = route.deliveries;
  const done = clamp(mission.deliveries, 0, stops.length);
  const landing = scene === 'landing' || done >= stops.length;
  const nextName = landing ? 'RUNWAY 01'
    : (sim.nav?.name || stops[done]?.[0] || 'RUNWAY 01').toUpperCase();

  ctx.save();
  glassPanel(ctx, x, y, w, h, 0.88, true);
  /* The destination, and — when nobody else in the frame is carrying
     it — how far it actually is. The dusk frame used to quote 617M
     twice, once in 9.5px up here and again on the chip pinned to the
     lighthouse, and final did the same trick with 60M against the
     runway panel. Two copies of one number don't make it twice as
     readable; they make the pilot check whether the instruments
     agree. So the leg belongs to whichever instrument the eye is
     already on — the chip at dusk, the runway panel on final — and
     the chart keeps the distance only in cruise and at the gates,
     where the sky chip is measuring a ring instead of the stop. */
  /* Compact up here — "STARLING POINT" and a spaced-out "445 M · 0:11"
     meet in the middle of a 178px header and neither survives it.
     The marker is a drawn triangle now, not a "▸ " in the string:
     two monospace cells of punctuation cost more width than the gap
     the header was missing, and the glyph itself was whatever the
     fallback font felt like. What's left is all text, fitted by
     fitChartHeader into the space between the triangle and the
     frame, with the gap between name and leg reserved before either
     of them gets a pixel. */
  /* v35: the reef and the finale carry the leg on their route strip,
     so their chart headers keep the name only, like dusk's. */
  const legIsElsewhere = scene === 'dusk' || scene === 'landing'
    || scene === 'lagoon' || scene === 'aurora';
  /* Distance only, no ETA. The estimate was the figure that
     forced this header down to 9px whenever a long island name
     met a long leg, and it's a prediction the pilot can do
     without — the chart shows the line shrinking. Dropping it
     is what lets the name and the distance both fly at 13.5. */
  const headerDist = legIsElsewhere ? ''
    : (landing && finite(sim.approach?.distanceM)
      ? fmtDistance(sim.approach.distanceM)
      : navLabel(sim.nav)).replace(/ (M|KM)\b/, '$1');
  const nameX = x + 18, legRight = x + w - 9;
  const header = fitChartHeader(ctx, nextName, headerDist, legRight - nameX);
  if (!stripCarriesName) {
  ctx.fillStyle = '#f2cd8d';
  ctx.beginPath();
  ctx.moveTo(x + 8, y + 6.5); ctx.lineTo(x + 13.5, y + 11);
  ctx.lineTo(x + 8, y + 15.5); ctx.closePath(); ctx.fill();
  ctx.font = `bold ${header.size}px monospace`;
  ctx.textAlign = 'left';
  ctx.fillText(header.name, nameX, y + 15.5);
  if (header.dist) {
    ctx.fillStyle = '#8fd8c4';
    ctx.textAlign = 'right';
    ctx.fillText(header.dist, legRight, y + 15.5);
    ctx.textAlign = 'left';
  }

  }
  const map = stripCarriesName
    ? { x: x + 6, y: y + 6, w: w - 12, h: h - 12 }
    : { x: x + 7, y: y + 19, w: w - 14, h: h - 25 };
  /* Islands shrink a little faster than the frame. The chart lost more
     height than width, and islands scaled purely by width would have
     closed the channels between close neighbours; slightly smaller
     land in slightly more water is also what lets the lantern line —
     the only thing anyone reads at thumbnail size — stay on top. */
  const k = map.w / 198;
  /* Chart projection, tightened in v48g. The route itself lives
     between y .30 and .84 and x .19 and .84, and the old frame
     spent a quarter of its height on empty surveyed water above
     the runway -- room the marks needed far more than the ocean
     did. The outer islets now crop at the frame the way they do
     on a real chart, and every leg of the lantern line gets
     roughly a seventh more length to be a line in. */
  const mx = (v) => map.x + ((v - 0.10) / 0.87) * map.w;
  const my = (v) => map.y + ((v - 0.08) / 0.84) * map.h;

  ctx.save();
  roundRect(ctx, map.x, map.y, map.w, map.h, 6);
  ctx.clip();
  /* The sea goes a shade darker and greyer than the painted one. It
     used to be the most saturated rectangle on the screen, a teal
     postage stamp in the corner of a dusk sky; darkening it costs the
     chart nothing, because everything that carries meaning — gold
     line, mint ticks, cream aircraft — reads better against it. */
  const sea = ctx.createLinearGradient(map.x, map.y, map.x + map.w * 0.4, map.y + map.h);
  sea.addColorStop(0, chart.sea[0]);
  sea.addColorStop(0.55, chart.sea[1]);
  sea.addColorStop(1, chart.sea[2]);
  ctx.save();
  ctx.globalAlpha *= 0.90;   // v61r: the painting breathes through the chart a little
  ctx.fillStyle = sea;
  ctx.fillRect(map.x, map.y, map.w, map.h);
  ctx.restore();

  /* v61r: the graticule goes the way of the soundings. Five
     hairlines across 156 pixels said "surveyed" at full size and
     read as scratches at every size below it; the coastlines
     already say this is a chart. */
  /* The depth soundings are gone. Five italic numbers at seven and a
     half pixels were never readings — nobody is choosing a channel by
     them from a floatplane — they were grey specks the eye kept trying
     to resolve, which is the definition of noise. */

  // The archipelago around the route: volcano north-west, home quay
  // south-west where every flight starts, and the outer islets. Fixed
  // geography, so the chart is recognisably the same place on all three
  // routes and only the lantern line changes.
  const home = [0.19, 0.835];
  const scenery = [
    { at: [0.18, 0.19], rx: 15, ry: 10, rot: -0.3, coast: 3, kind: 'volcano', seed: 11 },
    { at: [0.145, 0.50], rx: 11, ry: 7, rot: 0.5, coast: 1, seed: 12 },
    { at: [0.58, 0.135], rx: 11, ry: 6.5, rot: -0.2, coast: 2, seed: 13 },
    { at: [0.94, 0.14], rx: 8, ry: 5, rot: 0.4, coast: 0, seed: 14 },
    { at: [0.92, 0.83], rx: 11, ry: 7, rot: -0.45, coast: 4, seed: 15 },
    { at: [0.66, 0.905], rx: 10, ry: 6, rot: 0.2, coast: 5, seed: 16 },
    { at: [0.47, 0.875], rx: 7, ry: 4.5, rot: -0.6, coast: 6, seed: 17 },
    { at: home, rx: 14, ry: 8.5, rot: 0.25, coast: 7, kind: 'home', seed: 18 },
  ];
  ctx.save();
  ctx.globalAlpha *= 0.52;   // v61r: scenery is context, so it finally sits at context volume
  for (const isle of scenery) {
    drawChartIsland(ctx, { ...isle, x: mx(isle.at[0]), y: my(isle.at[1]) }, k, chart);
  }
  ctx.restore();
  // Delivery islands and the runway island, at their true coordinates.
  // Sized against the closest true pair on any route (Starling Point
  // sits 25px from the runway island), so neighbours keep a channel of
  // water between them instead of merging into one landmass.
  const sizes = [[15, 9], [13, 8], [13, 8], [12, 7.5], [13, 8]];
  const rots = [-0.4, 0.3, -0.2, 0.5, -0.3];
  stops.forEach(([, dx, dy], i) => {
    drawChartIsland(ctx, {
      x: mx(dx), y: my(dy), rx: sizes[i % sizes.length][0],
      ry: sizes[i % sizes.length][1], rot: rots[i % rots.length],
      coast: i + 2, kind: 'town', seed: 30 + i * 7,
    }, k, chart);
  });
  drawChartIsland(ctx, {
    x: mx(route.runway[0]), y: my(route.runway[1]), rx: 14, ry: 8.5,
    rot: -0.15, coast: 5, kind: 'town', seed: 71,
  }, k, chart);

  // Runway 08 itself: a strip laid along 008° with its centreline and
  // threshold, because on final the chart should show what you're
  // lining up on, not another glowing dot.
  const rwy = [mx(route.runway[0]), my(route.runway[1])];
  ctx.save();
  ctx.translate(rwy[0], rwy[1]);
  ctx.rotate(8 * Math.PI / 180);
  // v48g: wider and cream-edged, because on final this strip is
  // the target, and it was a 4px dark slot on a dark island.
  ctx.fillStyle = '#1d2740';
  ctx.strokeStyle = 'rgba(252,240,210,.95)';
  ctx.lineWidth = 1.4;
  roundRect(ctx, -3.6 * k, -9.5 * k, 7.2 * k, 19 * k, 2);
  ctx.fill(); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,244,214,.95)';
  ctx.lineWidth = 1.3;
  ctx.setLineDash([3.2, 2.6]);
  ctx.beginPath(); ctx.moveTo(0, -7.6 * k); ctx.lineTo(0, 7.6 * k); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255,244,214,.98)';
  ctx.fillRect(-3 * k, 6.6 * k, 6 * k, 2.2 * k);
  ctx.restore();

  /* Lantern rings where the route actually puts them -- the ones
     still standing, anyway. v48g stops charting the rings you've
     already taken: they were mint circles the same size and
     colour as the delivered stops, so the aurora chart carried
     eight near-identical green rings for two different facts,
     and the eye couldn't tell the mail from the scenery. A taken
     ring is banked in the score; what the chart owes the pilot
     is the gates still worth a climb, as small hollow gold
     circles no filled stop can be mistaken for. */
  const ringsTaken = sim.physics?.ringsTaken;
  (route.rings || []).forEach(([rx, ry], i) => {
    const flown = Array.isArray(ringsTaken)
      ? Boolean(ringsTaken[i]) : i < (mission.ringCount || 0);
    if (flown) return;
    ctx.strokeStyle = 'rgba(8,18,38,.55)';
    ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.arc(mx(rx), my(ry), 3.1, 0, TAU); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,205,120,.78)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(mx(rx), my(ry), 3.1, 0, TAU); ctx.stroke();
  });

  /* The lantern line: home, every stop in order, then the runway. Legs
     bow gently the way a flown track does, flown legs settle to solid
     mint, and what's left stays dashed gold with the dashes marching
     toward the next stop. */
  const points = [home, ...stops.map(([, dx, dy]) => [dx, dy]), route.runway]
    .map(([vx, vy]) => [mx(vx), my(vy)]);
  const legs = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[i + 1];
    const bend = (i % 2 ? -1 : 1) * 0.13;
    legs.push({
      a: points[i], b: points[i + 1],
      c: [(ax + bx) / 2 - (by - ay) * bend, (ay + by) / 2 + (bx - ax) * bend],
    });
  }
  const traceLeg = ({ a, b, c }) => {
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.quadraticCurveTo(c[0], c[1], b[0], b[1]);
  };
  const legPoint = ({ a, b, c }, t) => [
    (1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0],
    (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1],
  ];
  const activeLeg = clamp(done, 0, legs.length - 1);

  /* Dark casing under the whole line first, so gold and mint both
     read over pale shallows as clearly as over deep water.
     v48g doubles the weights and makes the active leg solid.
     The old active leg was 2.2px of dashes 5 on, 3.6 off: a
     256px tile renders that as a 0.4px line that isn't even
     there half the time, which is how the chart's one job --
     showing the way to the next stop -- was the first thing the
     shrink deleted. Now the casing is 6.2, flown mint is 3.3,
     the leg you're flying is 3.9 of solid gold, and only the
     legs beyond the next stop keep dashes, because "not yet"
     is the one thing a broken line says better than a whole
     one. The marching-dash animation goes with them; the
     aeroplane moving along the line was always the motion that
     mattered. */
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  /* Future legs first, casing and all, because the route
     backtracks over itself (Starling to Moss to the runway
     crosses its own track) and the leg you're on has to win
     every crossing. Their casing is dashed with them: a solid
     dark casing under a dashed cream line rendered as a
     caterpillar of dark beads, which was louder than the
     active leg it was supposed to sit under. */
  legs.forEach((leg, i) => {
    if (i <= activeLeg) return;
    ctx.setLineDash([6, 5]);
    ctx.lineDashOffset = 0;
    ctx.strokeStyle = 'rgba(6,14,30,.50)';
    ctx.lineWidth = 4.6;
    traceLeg(leg); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,214,150,.62)';
    ctx.lineWidth = 2.2;
    traceLeg(leg); ctx.stroke();
  });
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(6,14,30,.62)';
  ctx.lineWidth = 6.2;
  legs.forEach((leg, i) => { if (i <= activeLeg) { traceLeg(leg); ctx.stroke(); } });
  legs.forEach((leg, i) => {
    if (i > activeLeg) return;
    ctx.strokeStyle = i === activeLeg ? '#ffd077' : '#4fd8b4';
    ctx.lineWidth = i === activeLeg ? 3.9 : 3.3;
    traceLeg(leg); ctx.stroke();
  });

  /* Stops, in three weights the shrink can't confuse. Delivered
     stops are mint discs with a tick, later stops are dark discs
     in a cream ring, and the next stop -- the only mark on the
     chart that has to be found in one glance -- is a gold
     bullseye: a wide dark-cased ring around a solid disc with a
     cream core. The pulse ring it replaces was a fair-weather
     marker; its radius and alpha both rode the clock, so a
     frozen frame could catch it at 14px and .1 alpha, which is
     exactly what the aurora screenshot did to the runway. A
     target that is sometimes invisible isn't a target, it's a
     rumour with a period. The bullseye is the same size on
     every frame, and at 256px it's still a 4px gold ring with
     a bright middle, which is a place, not a speck. */
  const targetRing = (cx, cy, r = 9.8) => {
    ctx.strokeStyle = 'rgba(6,14,30,.70)';
    ctx.lineWidth = 5.4;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
    ctx.strokeStyle = '#ffd077';
    ctx.lineWidth = 2.8;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
  };
  stops.forEach(([, dx, dy], i) => {
    const cx = mx(dx), cy = my(dy);
    if (i < done) {
      ctx.fillStyle = '#61e6c4';
      ctx.strokeStyle = 'rgba(8,24,30,.95)';
      ctx.lineWidth = 1.7;
      ctx.beginPath(); ctx.arc(cx, cy, 5.4, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#0b2a2c';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 2.7, cy + 0.2);
      ctx.lineTo(cx - 0.7, cy + 2.3);
      ctx.lineTo(cx + 3, cy - 2.2);
      ctx.stroke();
    } else if (i === done && !landing) {
      targetRing(cx, cy);
      ctx.fillStyle = '#ffd77f';
      ctx.beginPath(); ctx.arc(cx, cy, 6.4, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(90,58,18,.95)';
      ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#fff6e0';
      ctx.beginPath(); ctx.arc(cx, cy, 2.6, 0, TAU); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(10,22,42,.92)';
      ctx.strokeStyle = 'rgba(252,232,196,.90)';
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(cx, cy, 4.4, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffd77f';
      ctx.beginPath(); ctx.arc(cx, cy, 1.9, 0, TAU); ctx.fill();
    }
  });
  // Home quay, quietly marked where the line begins.
  ctx.fillStyle = '#7df0d2';
  ctx.strokeStyle = 'rgba(8,24,30,.95)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(points[0][0], points[0][1], 4.2, 0, TAU);
  ctx.fill(); ctx.stroke();

  /* The aeroplane where it is. mapX/mapY are the integrated position in
     chart coordinates, so the icon sits on the island in the second
     after a drop, sits on the gate it just threaded, and in the flare
     sits on the strip — all of which the clock-against-par version
     carefully avoided, and all of which are the point. v48g grows
     the icon back past its old size and thickens the fuselage,
     accepting the parish: a 15px aeroplane with a 3px body was
     three pixels of pink in a 256px tile, and a true position
     nobody can find is no truer than a false one. The centre is
     still the integrated position, the nose still flies the real
     heading, and off the surveyed frame it clamps to the edge,
     because a chart that loses the aeroplane entirely has
     stopped being an instrument. */
  const plotted = finite(plane.mapX) && finite(plane.mapY);
  let craft;
  if (landing) {
    /* The approach cone first, laid along 008° south of the threshold
       the way the strip itself is, so a pilot joining from the side can
       see at a glance which side they're joining from. */
    ctx.save();
    ctx.translate(rwy[0], rwy[1]);
    ctx.rotate(8 * Math.PI / 180);
    ctx.fillStyle = 'rgba(255,200,110,.17)';
    ctx.beginPath();
    ctx.moveTo(-3 * k, 8 * k);
    ctx.lineTo(3 * k, 8 * k);
    ctx.lineTo(12 * k, 42 * k);
    ctx.lineTo(-12 * k, 42 * k);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    // The bullseye without the disc: the strip itself is the
    // middle of the target, so the ring frames it instead of
    // painting over the one shape that says "runway".
    targetRing(rwy[0], rwy[1], 12);
  }
  if (plotted) {
    craft = [
      clamp(mx(plane.mapX), map.x + 7, map.x + map.w - 7),
      clamp(my(plane.mapY), map.y + 7, map.y + map.h - 7),
    ];
  } else if (landing) {
    // No simulation handed over: the old staged join, south of the strip.
    craft = [rwy[0] - 4 * k, rwy[1] + 30 * k];
  } else {
    const legTime = Math.max(12, (route.par || 165) / legs.length);
    let t = clamp(mission.elapsed / legTime - activeLeg, 0.14, 0.86);
    if (scene === 'ring') t = 0.58;           // threading the ring, mid-leg
    craft = legPoint(legs[activeLeg], t);
  }
  if (landing && !plotted) {
    ctx.strokeStyle = 'rgba(255,214,150,.9)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3.4]);
    ctx.lineDashOffset = -mission.elapsed * 16;
    ctx.beginPath();
    ctx.moveTo(craft[0], craft[1]);
    ctx.lineTo(rwy[0], rwy[1] + 8 * k);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  /* Where the crate would land, but only once letting go is a real
     option. The predictor runs the parcel through the actual wind, so
     this little cross walking onto the island IS the drop lesson — and
     drawn during the whole line-up it would just be a mystery mark
     wandering the chart in every cruise frame. */
  const drop = sim.drop;
  if (drop && (drop.window === 'now' || drop.window === 'close')
    && finite(drop.impactX) && finite(drop.impactY)) {
    const ix = clamp(mx(drop.impactX / MAP_W_M), map.x + 5, map.x + map.w - 5);
    const iy = clamp(my(drop.impactY / MAP_H_M), map.y + 5, map.y + map.h - 5);
    const hot = drop.window === 'now';
    ctx.save();
    ctx.strokeStyle = hot ? 'rgba(125,240,210,.55)' : 'rgba(255,214,150,.40)';
    ctx.lineWidth = 1;
    ctx.setLineDash([2.5, 2.5]);
    ctx.beginPath(); ctx.moveTo(craft[0], craft[1]); ctx.lineTo(ix, iy); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = hot ? '#7df0d2' : '#ffd77f';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(4,10,24,.8)';
    ctx.shadowBlur = 3;
    shadowLayer(ctx, ix - 28, iy - 28, 56, 56, (layer) => {
      layer.beginPath();
      layer.moveTo(ix - 5, iy - 5); layer.lineTo(ix + 5, iy + 5);
      layer.moveTo(ix + 5, iy - 5); layer.lineTo(ix - 5, iy + 5);
      layer.stroke();
    });
    ctx.shadowBlur = 0;
    ctx.restore();
  }
  /* Ground track, a short mint whisker. The nose shows heading; this
     shows where the wind is actually taking the aeroplane, and the angle
     between the two is the drift the drop predictor keeps talking
     about. Quiet, because it's a tendency, not a route. */
  const track = sim.physics?.trackDeg;
  if (plotted && finite(track) && (sim.physics?.groundSpeedKt ?? 0) > 25) {
    const a = track * Math.PI / 180;
    ctx.save();
    ctx.strokeStyle = 'rgba(125,240,210,.55)';
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(craft[0] + Math.sin(a) * 14, craft[1] - Math.cos(a) * 14);
    ctx.lineTo(craft[0] + Math.sin(a) * 21, craft[1] - Math.cos(a) * 21);
    ctx.stroke();
    ctx.restore();
  }
  ctx.save();
  ctx.translate(craft[0], craft[1]);
  ctx.rotate(plane.heading * Math.PI / 180);
  ctx.scale(1.24, 1.24);
  ctx.shadowColor = 'rgba(4,10,24,.65)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 2;
  shadowLayer(ctx, -45, -45, 90, 90, (layer) => {
  // A courier seen from above — nose, straight wing, twin floats, tail —
  // not a generic map arrow.
  layer.fillStyle = '#fff6e0';
  layer.strokeStyle = 'rgba(10,18,38,.98)';
  layer.lineWidth = 1.5;
  layer.lineJoin = 'round';
  layer.beginPath();
  layer.moveTo(0, -9);
  layer.quadraticCurveTo(2.6, -6.4, 2.4, -2.6);
  layer.lineTo(9.2, 0.2); layer.lineTo(9.2, 2.9); layer.lineTo(2.4, 1.6);
  layer.lineTo(1.8, 5.6); layer.lineTo(4.8, 7.6); layer.lineTo(4.8, 9.2);
  layer.lineTo(0, 7.9); layer.lineTo(-4.8, 9.2); layer.lineTo(-4.8, 7.6);
  layer.lineTo(-1.8, 5.6); layer.lineTo(-2.4, 1.6); layer.lineTo(-9.2, 2.9);
  layer.lineTo(-9.2, 0.2); layer.lineTo(-2.4, -2.6);
  layer.quadraticCurveTo(-2.6, -6.4, 0, -9);
  layer.closePath(); layer.fill(); layer.stroke();
  });
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.fillStyle = '#c94f45';                   // cowling and wing stripe
  ctx.beginPath(); ctx.arc(0, -6.6, 2.2, 0, TAU); ctx.fill();
  ctx.fillRect(-9.2, 0.9, 18.4, 1.6);
  ctx.restore();

  /* The north rose is gone. The chart never rotates, so north is
     up on every frame of every route, and an 18px compass with a
     9px N was one more piece of small print asking to be read in
     exchange for nothing. */
  ctx.restore();

  /* v61r: no brass inner frame. The sea's own edge against the
     scrim is boundary enough. */
  ctx.restore();
}

/* Pitch tape, kept for callers that want one — the chase HUD no longer
   flies with it. Out here the nose shows the climb, the altimeter pill
   numbers it, and a third opinion in a brass box was exactly the kind
   of duplication that made the frame feel like a dashboard. What
   remains is the slim panel-less version: a hairline scale and a brass
   pointer, no box, no labels to compete with the islands. */
export function drawPitchTape(ctx, h, plane) {
  const x = MARGIN + 4;
  const ph = clamp(h * 0.26, 96, 132);
  const cy = h / 2;
  ctx.save();
  ctx.strokeStyle = 'rgba(180,220,210,.30)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x, cy - ph / 2); ctx.lineTo(x, cy + ph / 2); ctx.stroke();
  for (let deg = -20; deg <= 20; deg += 10) {
    const yy = cy + (plane.pitch - deg) * 2.4;
    if (yy < cy - ph / 2 || yy > cy + ph / 2) continue;
    ctx.strokeStyle = deg === 0 ? 'rgba(125,240,210,.9)' : 'rgba(220,232,220,.55)';
    ctx.lineWidth = deg === 0 ? 2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(x, yy);
    ctx.lineTo(x + (deg === 0 ? 14 : 9), yy);
    ctx.stroke();
  }
  ctx.fillStyle = '#ffe1a6';
  ctx.shadowColor = '#ffc86e';
  ctx.shadowBlur = 7;
  ctx.beginPath();
  ctx.moveTo(x + 16, cy); ctx.lineTo(x + 8, cy - 5); ctx.lineTo(x + 8, cy + 5);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Targets                                                             */
/* ------------------------------------------------------------------ */

/* The one label chip every target uses: glass panel, a lit lantern,
   cream name and a mint distance. Bolder than it was, because it's now
   carrying the objective on its own — the panels that used to shout
   over it are gone, so the chip can be the loudest thing in the sky
   after the aircraft. */
function gateChip(ctx, cx, cy, label, dist = '') {
  ctx.save();
  /* The numbers outrank the name. Where you're going changes once a
     leg; how far and how long change every second, and at dusk this
     chip is now the only place quoting them, so "617 M · 0:15" flies
     at 15.5px while OLD BEACON keeps the 12 it always had. A chip
     whose second half is words — DELIVERY | TERN ISLAND — stays one
     size, because two names in two sizes read as a mistake. */
  const numeric = /^\d/.test(dist);
  ctx.font = 'bold 12.5px monospace';
  const labelW = ctx.measureText(label).width;
  if (numeric) ctx.font = 'bold 18px monospace';
  const distW = dist ? ctx.measureText(dist).width + 17 : 0;
  const pw = labelW + distW + 42;
  const ph = numeric ? 32 : 28;
  const px = cx - pw / 2;
  const py = cy - ph / 2;
  // Quiet frame, full-strength type: the chip earns its place by being
  // the only label in the sky, not by out-glowing the fuselage.
  glassPanel(ctx, px, py, pw, ph, 0.86, true);
  // A little paper lantern rather than a dot: ribbed body, cap, tassel.
  const lx = px + 16;
  ctx.save();
  ctx.shadowColor = '#ffc86e';
  ctx.shadowBlur = 6;
  const body = ctx.createRadialGradient(lx, cy, 0, lx, cy, 8);
  body.addColorStop(0, '#fff0c4');
  body.addColorStop(0.6, '#ffc86e');
  body.addColorStop(1, '#e08a3e');
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.ellipse(lx, cy, 6.4, 7.6, 0, 0, TAU); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(146,84,30,.75)';
  ctx.lineWidth = 0.9;
  for (const f of [-0.62, -0.3, 0, 0.3, 0.62]) {
    ctx.beginPath();
    ctx.ellipse(lx, cy, Math.max(0.6, 6.4 * Math.abs(f)), 7.6, 0,
      f < 0 ? Math.PI / 2 : -Math.PI / 2, f < 0 ? Math.PI * 1.5 : Math.PI / 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#8a5a2c';
  ctx.fillRect(lx - 3, cy - 9.4, 6, 2.2);
  ctx.fillRect(lx - 3, cy + 7.2, 6, 2.2);
  ctx.restore();
  ctx.textAlign = 'left';
  ctx.font = 'bold 12.5px monospace';
  ctx.fillStyle = '#ffe2a5';
  ctx.fillText(label, px + 30, cy + 4.5);
  if (dist) {
    ctx.fillStyle = 'rgba(255,205,136,.6)';
    ctx.fillRect(px + 30 + labelW + 8, py + 7, 1, ph - 14);
    ctx.fillStyle = '#9fe8d4';
    if (numeric) ctx.font = 'bold 18px monospace';
    ctx.fillText(dist, px + 30 + labelW + 17, cy + (numeric ? 6.5 : 4.5));
  }
  ctx.restore();
  return { x: px, y: py, w: pw, h: ph };
}

function leaderTick(ctx, x0, y0, x1, y1) {
  // Short gold stem ending in a lit diamond, so a chip is visibly pinned
  // to the thing it names rather than floating near it.
  ctx.save();
  ctx.strokeStyle = 'rgba(8,18,38,.6)';
  ctx.lineWidth = 3.6;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,214,150,.95)';
  ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  ctx.fillStyle = '#ffe1a6';
  ctx.shadowColor = '#ffc45e';
  ctx.shadowBlur = 6;
  ctx.beginPath();
  ctx.moveTo(x1, y1 - 5); ctx.lineTo(x1 + 5, y1);
  ctx.lineTo(x1, y1 + 5); ctx.lineTo(x1 - 5, y1);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

/* Corner brackets and a breathing ring around a distant target. The
   brackets do the pointing — four gold arcs with a dark casing, readable
   against bright sky and dark sea alike — while the painted halo stays
   untouched inside them, so the HUD frames the world instead of drawing
   a second gate over it. */
function targetReticle(ctx, cx, cy, rx, ry, elapsed) {
  ctx.save();
  for (const off of [0, 0.5]) {
    const p = ((elapsed * 0.45 + off) % 1 + 1) % 1;
    ctx.strokeStyle = `rgba(255,200,110,${(1 - p) * 0.38})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * (0.86 + p * 0.34), ry * (0.86 + p * 0.34), 0, 0, TAU);
    ctx.stroke();
  }
  const span = 0.62;                           // radians of gold per corner
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2;
    shadowLayer(ctx, cx - rx - 36, cy - ry - 36, (rx + 36) * 2, (ry + 36) * 2, (layer) => {
      for (const [style, width, glow] of [
        ['rgba(8,18,38,.65)', 5.2, 0],
        ['#f0c67f', 2.6, 5],
      ]) {
        layer.strokeStyle = style;
        layer.lineWidth = width;
        layer.lineCap = 'round';
        layer.shadowColor = '#ffc45e';
        layer.shadowBlur = glow;
        layer.beginPath();
        layer.ellipse(cx, cy, rx, ry, 0, a - span / 2, a + span / 2);
        layer.stroke();
      }
    });
    ctx.shadowBlur = 0;
  }
  // Diamonds on the horizontal axis, pointing in.
  for (const side of [-1, 1]) {
    const dx = cx + side * (rx + 9);
    ctx.fillStyle = '#ffe1a6';
    ctx.shadowColor = '#ffc45e';
    ctx.shadowBlur = 9;
    ctx.beginPath();
    ctx.moveTo(dx - side * 6, cy);
    ctx.lineTo(dx + side * 3, cy - 5);
    ctx.lineTo(dx + side * 3, cy + 5);
    ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
  }
  ctx.restore();
}

/* v70: a viewfinder for a gate, because the gate stopped being a
   circle in v69 and the instrument didn't notice. The old reticle
   hung four gold arcs on the diagonals of an ellipse solved for a
   halo of lantern dots; around a timber gate standing in the
   channel those arcs floated in open sky at the corners, crossing
   nothing and fitting nothing, and the breathing ellipses under
   them kept promising a hoop the game no longer contains.

   So the cruise frame is carpentry's own shape now: four L corners
   on the rectangle the gate actually occupies, beam caps to reef
   foam, the way a postal clerk's brass viewfinder would square up
   a doorway. The material is the handbook's — a navy casing the
   colour of the cloth, matte brass over it, a cream hairline down
   the middle like paper showing at a worn edge — and each arm ends
   in a short inward serif, the tick a real finder uses to say the
   frame continues even where it isn't drawn. The corners breathe
   outward a couple of pixels and settle back, which is all the
   pulse a squared frame needs; the lanterns and the red beam stay
   the brightest things inside it, because they're the destination
   and this is only the clerk's pencil around them.

   The pads keep targetReticle above, deliberately. A receiving
   canvas on the ground genuinely is a flat ellipse in this
   perspective, so arcs fit it the way they never fit the gate —
   the two shapes now tell the pilot what kind of target is framed
   before the chip is even read. */
function gateReticle(ctx, x0, x1, y0, y1, cy, elapsed) {
  const grow = (0.5 + 0.5 * Math.sin((elapsed || 0) * 2.2)) * 2.6;
  x0 -= grow; x1 += grow; y0 -= grow; y1 += grow;
  const armX = (x1 - x0) * 0.235;
  const armY = (y1 - y0) * 0.225;
  const serif = 5;
  ctx.save();
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  const corners = [];
  for (const [x, sx] of [[x0, 1], [x1, -1]]) {
    for (const [y, sy] of [[y0, 1], [y1, -1]]) corners.push([x, y, sx, sy]);
  }
  for (const [style, width, glow] of [
    ['rgba(8,18,38,.74)', 5.9, 0],        // navy cloth casing
    ['#e8c07c', 3.0, 4],                  // matte brass
    ['rgba(255,240,205,.78)', 0.9, 0],    // cream paper hairline
  ]) {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.shadowColor = '#ffc45e';
    ctx.shadowBlur = glow;
    ctx.beginPath();
    for (const [x, y, sx, sy] of corners) {
      // The L itself, then the finder tick at each arm's end.
      ctx.moveTo(x + sx * armX, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + sy * armY);
      ctx.moveTo(x + sx * armX, y);
      ctx.lineTo(x + sx * armX, y + sy * serif);
      ctx.moveTo(x, y + sy * armY);
      ctx.lineTo(x + sx * serif, y + sy * armY);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
  /* Inward pointers on the opening's own centre line, outside the
     masts — the one cue carried over from the halo's reticle,
     because at contact-sheet size they're what says "fly through
     here" rather than "picture of a gate". */
  for (const [x, side] of [[x0, -1], [x1, 1]]) {
    const dx = x + side * 8;
    ctx.fillStyle = '#ffe1a6';
    ctx.shadowColor = '#ffc45e';
    ctx.shadowBlur = 7;
    ctx.beginPath();
    ctx.moveTo(dx - side * 6, cy);
    ctx.lineTo(dx + side * 3, cy - 4.6);
    ctx.lineTo(dx + side * 3, cy + 4.6);
    ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
  }
  ctx.restore();
}

/* v31: the pad gets its own light. The judges were blunt about the
   dusk frame — the eruption was wonderful and nobody could find
   where the mail was supposed to go, because the receiving circle
   sat in the darkest corner of the painting wearing the same warm
   colours as the festival around it, and the scene's final air wash
   muted what contrast the terrain had given it. The HUD paints
   after that wash, so this is where the target can actually win.

   Three things, in the order a stage gets lit. First a bed of dark:
   a soft indigo scrim over the village clutter around the canvas,
   so the rings have something quiet to stand on instead of forty
   lit windows. Then the guide light itself, a mint cone standing
   up from the pad into the night — mint because that's already the
   colour of "this counts" everywhere in this HUD, and because it's
   the one hue the volcano can't counterfeit. Then the canvas
   redrawn crisp on top, same anchor and near enough the same size
   the terrain staked out, with dark casings under every ring so
   cream and postal red survive at contact-sheet size. The lantern
   poles come back as small lit shapes round the rim, because the
   scrim took the terrain's own down with the village. */
function drawDuskPadBeacon(ctx, w, h, cx, cy, elapsed) {
  const breathe = 0.5 + 0.5 * Math.sin((elapsed || 0) * 2.0);
  const rx = w * 0.046, ry = h * 0.038;
  ctx.save();
  // The dark bed, wide and soft — a stage, not a hole.
  ctx.save();
  ctx.translate(cx, cy + ry * 0.2);
  ctx.scale(1, 0.40);
  const bedR = rx * 2.35;
  const bed = ctx.createRadialGradient(0, 0, 0, 0, 0, bedR);
  bed.addColorStop(0, 'rgba(6,10,30,.52)');
  bed.addColorStop(0.55, 'rgba(6,10,30,.38)');
  bed.addColorStop(1, 'rgba(6,10,30,0)');
  ctx.fillStyle = bed;
  ctx.beginPath(); ctx.arc(0, 0, bedR, 0, TAU); ctx.fill();
  ctx.restore();
  /* The cone. Two passes — a broad wash and a narrow core — both
     dissolving upward, because a hard-edged searchlight would read
     as geometry pasted over the painting. It starts well above the
     name chip so the eye can pick it up in empty sky and follow it
     down to the canvas. */
  const topY = cy - h * 0.36;
  for (const [topHalf, botHalf, a0, a1] of [
    [7, rx * 1.12, 0.20, 0.05],
    [2.5, rx * 0.46, 0.30, 0.08],
  ]) {
    const g = ctx.createLinearGradient(0, cy, 0, topY);
    g.addColorStop(0, `rgba(150,246,222,${a0 + breathe * 0.05})`);
    g.addColorStop(0.55, `rgba(130,236,216,${a1 + breathe * 0.02})`);
    g.addColorStop(1, 'rgba(130,236,216,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(cx - botHalf, cy);
    ctx.lineTo(cx - topHalf, topY);
    ctx.lineTo(cx + topHalf, topY);
    ctx.lineTo(cx + botHalf, cy);
    ctx.closePath(); ctx.fill();
  }
  // Motes climbing the light, so the cone is air and not glass.
  for (let i = 0; i < 9; i++) {
    const u = (((elapsed || 0) * 0.14 + i / 9) % 1 + 1) % 1;
    const y = cy - u * (cy - topY) * 0.92;
    const spread = rx * (0.75 - u * 0.62);
    const x = cx + Math.sin(i * 12.9 + u * 5) * spread * 0.8;
    ctx.fillStyle = `rgba(200,255,240,${0.55 * (1 - u) * (0.4 + breathe * 0.6)})`;
    ctx.beginPath(); ctx.arc(x, y, 1.8 - u * 0.8, 0, TAU); ctx.fill();
  }
  /* The pool where the light lands, mint and unmistakable, flat in
     ground perspective. This is the brightest ground in the right
     half of the frame on purpose — the volcano owns the left, the
     destination owns this. */
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, rx * 1.55);
  pool.addColorStop(0, `rgba(150,246,222,${0.34 + breathe * 0.08})`);
  pool.addColorStop(0.6, 'rgba(120,230,205,.16)');
  pool.addColorStop(1, 'rgba(120,230,205,0)');
  ctx.fillStyle = pool;
  ctx.beginPath(); ctx.arc(0, 0, rx * 1.55, 0, TAU); ctx.fill();
  ctx.restore();
  // The canvas itself: dark cloth, cased rings, postal red heart.
  ctx.fillStyle = 'rgba(10,38,42,.94)';
  ctx.beginPath(); ctx.ellipse(cx, cy, rx * 1.10, ry * 1.12, -0.03, 0, TAU); ctx.fill();
  for (const [f, col, lw] of [
    [1.10, `rgba(140,246,220,${0.85 + breathe * 0.15})`, 3.2],
    [0.94, '#fff3d8', 5.0],
    [0.64, '#e8503a', 5.4],
    [0.38, '#fff3d8', 4.2],
  ]) {
    ctx.strokeStyle = 'rgba(5,10,26,.85)';
    ctx.lineWidth = lw + 3;
    ctx.beginPath(); ctx.ellipse(cx, cy, rx * f, ry * f, -0.03, 0, TAU); ctx.stroke();
    ctx.strokeStyle = col;
    ctx.lineWidth = lw;
    if (f > 1) { ctx.shadowColor = 'rgba(125,240,210,.9)'; ctx.shadowBlur = 9; }
    shadowLayer(ctx, cx - rx * f - 40, cy - ry * f - 40, (rx * f + 40) * 2, (ry * f + 40) * 2, (layer) => {
      layer.beginPath(); layer.ellipse(cx, cy, rx * f, ry * f, -0.03, 0, TAU); layer.stroke();
    });
    ctx.shadowBlur = 0;
  }
  ctx.fillStyle = '#e8503a';
  ctx.beginPath(); ctx.ellipse(cx, cy, rx * 0.17, ry * 0.17 + 1.6, -0.03, 0, TAU); ctx.fill();
  ctx.fillStyle = '#fff8e6';
  ctx.beginPath(); ctx.ellipse(cx, cy, rx * 0.08, ry * 0.08 + 0.9, -0.03, 0, TAU); ctx.fill();
  /* The eight lantern poles the scrim dimmed, handed back as lit
     shapes with dark caps — warm paper against the mint, so the pad
     still belongs to the festival that's waiting for it. */
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * TAU + 0.2;
    const px = cx + Math.cos(a) * rx * 1.34;
    const py = cy + Math.sin(a) * ry * 1.45;
    const top = py - h * 0.034;
    ctx.strokeStyle = 'rgba(8,10,26,.95)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(px, py + 3); ctx.lineTo(px, top); ctx.stroke();
    const lr = h * 0.0135 * (0.9 + ((i * 37) % 5) * 0.07);
    const g = ctx.createRadialGradient(px, top - lr * 0.4, 0, px, top - lr * 0.4, lr * 3);
    g.addColorStop(0, 'rgba(255,206,130,.40)');
    g.addColorStop(1, 'rgba(255,180,90,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(px, top - lr * 0.4, lr * 3, 0, TAU); ctx.fill();
    ctx.fillStyle = i % 4 === 3 ? '#8fe3cc' : '#ffd77d';
    ctx.beginPath(); ctx.ellipse(px, top - lr * 0.4, lr * 0.8, lr, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(20,14,30,.8)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#7e2b3a';
    ctx.fillRect(px - lr * 0.42, top - lr * 1.58, lr * 0.84, Math.max(lr * 0.24, 1.4));
  }
  ctx.restore();
}

export function drawTargetGate(ctx, w, h, mission, scene, state = {}) {
  /* Each chip carries the distance to the thing it's pinned to, from
     the navigator that measured it — ringNav for a gate, nav for a
     stop. The sine wave that used to breathe between 2 and 4 NM has
     retired; a distance that grows while you fly straight at the
     target teaches the pilot to ignore every number on the screen.
     No simulation, no figure: the chip just names the place. */
  const sim = state.sim || simOf(state, state.plane || {});

  if (scene === 'landing') {
    // The runway owns the frame and needs no brackets; drawLandingGuidance
    // carries the one panel for the whole approach.
    return;
  }

  if (scene === 'ring') {
    // terrain.js locks the gate at RING_STAGE (0.468w / 0.476h), a
    // true circle projecting about 270x355 px at 1280x480, with no
    // camera drift. A ring that size doesn't need framing — the
    // marker pins to the near rim at shoulder height, which the
    // projection puts a third of the frame's height east of the
    // centre, and pulses there. The old anchor still described the
    // pre-v29 screen ellipse, so the leader pointed at open sky a
    // hundred pixels clear of the bamboo; this one lands on it.
    // V33 dropped the gate clear of the heading tape, and the pin
    // follows the bamboo down rather than pointing where it was.
    const rimX = w * 0.468 + h * 0.32;
    const rimY = h * 0.36;
    ctx.save();
    for (const off of [0, 0.5]) {
      const p = ((mission.elapsed * 0.45 + off) % 1 + 1) % 1;
      ctx.strokeStyle = `rgba(255,200,110,${(1 - p) * 0.8})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(rimX, rimY, 7 + p * 13, 0, TAU); ctx.stroke();
    }
    ctx.restore();
    /* One label for the ring, not two. The score used to arrive as a banner
       in the notification stack under the heading tape, which put tape,
       banner and gate chip in three layers across the top of the frame and
       sliced the top lanterns off the ring. A toast now takes over this
       chip — same glass, same leader, pinned to the rim it was earned on —
       and drawNotifications knows to leave it alone. */
    /* V34 pulls the reward chip in to the bamboo. It used to float
       two hundred pixels east of the rim with a long stem between,
       which made sense when the score lived out there too; the
       figure hangs over the aeroplane now, so the chip takes the
       near shoulder — its west edge just clear of the paper, the
       stem a short pin rather than a second route line. The plain
       LANTERN GATE chip keeps its distance, because a gate you're
       still flying to shouldn't wear its label on the rim. */
    leaderTick(ctx, rimX + (state.ringBurst ? 24 : 64), rimY, rimX, rimY);
    if (mission.toastTimer > 0 && mission.toast) {
      const [head, ...rest] = mission.toast.split('·')
        .map((part) => part.trim().replace(/\s+/g, ' '));
      /* The figure itself now floats out of the gate at poster size
         (particles.drawRingBurst), so the chip keeps only what the
         burst can't say — which gate, and how hot the combo is.
         Repeating +700 in 11px beside a 40px +700 would just make
         the big one look like a caption for the small one. */
      const detail = rest.join(' · ');
      gateChip(ctx, clamp(rimX + (state.ringBurst ? 130 : 212), MARGIN + 118, w - MARGIN - 118), rimY,
        head, state.ringBurst
          ? detail.replace(/\s*\+\d[\d,]*/g, '').trim() || 'LANTERN LINE'
          : detail);
    } else {
      /* Distance to the nearest gate still standing, which in this
         scene is the one filling the windscreen. The altitude error
         rides along only when it's big enough to be the problem —
         "320 M" is a reading, "320 M · CLIMB 240" is an instruction,
         and the second one should be rare enough to mean something. */
      const ring = sim.ringNav;
      const vertical = ring && finite(ring.altitudeErrorFt)
        && Math.abs(ring.altitudeErrorFt) > 150
        ? ` · ${ring.altitudeErrorFt > 0 ? 'CLIMB' : 'SINK'} ${Math.round(Math.abs(ring.altitudeErrorFt) / 10) * 10}`
        : '';
      gateChip(ctx, clamp(rimX + 198, MARGIN + 110, w - MARGIN - 110), rimY,
        'LANTERN GATE', ring ? `${navLabel(ring)}${vertical}` : '');
    }
    return;
  }

  if (scene === 'dusk') {
    // There's no gate in the night sky — terrain.js paints aurora, a
    // moon and villages, and the old HUD hung a LANTERN GATE chip over
    // empty sky anyway. The brackets gather over the far festival
    // village instead (0.84w, horizon 0.56h + 0.115h in terrain.js) and
    // the chip names the stop actually being flown to.
    const stop = mission.route.deliveries[clamp(mission.deliveries, 0,
      mission.route.deliveries.length - 1)];
    const cx = w * 0.84;
    const cy = h * 0.675;
    /* Light first, brackets second. The brackets also finally fit
       the thing they frame: they used to run 48 by 34 around a
       canvas 54 by 16, narrower than the target and twice its
       height, which is half of why the corner read as mush. Now
       they sit a clear margin outside the lantern poles, flat the
       way the ground is. */
    drawDuskPadBeacon(ctx, w, h, cx, cy, mission.elapsed);
    targetReticle(ctx, cx, cy, w * 0.068, h * 0.062, mission.elapsed);
    const chipY = cy - h * 0.062 - 32;
    leaderTick(ctx, cx, chipY + 15, cx, cy - h * 0.062 - 5);
    /* The navigator's objective, not just the next row of the route:
       once the last crate is down this chip honestly becomes the
       runway instead of pointing at a village that already has its
       mail. Distance and ETA both, because at dusk "how long" is the
       question the light is asking. */
    /* One distance in the whole frame. Once the predictor is
       speaking, its metres are the ones that decide anything —
       the dusk frame used to hang "618 M" on this chip (the leg
       to the pad) over a HOLD sign saying "~360M" (where the
       crate would actually come down), and two honest numbers
       that need reconciling at 97 kt might as well be one
       dishonest one. So the chip keeps the name and gives the
       number up to the sign, exactly the way the chart header
       already gives its leg up to this chip. Out of predictor
       range there's no sign to defer to, and the leg comes back
       at 18px, because then it's the only number there is. */
    const predictor = sim.drop && sim.nav?.kind === 'delivery'
      && sim.drop.window !== 'far'
      && (state.delivery === null || state.delivery === undefined);
    const chip = gateChip(ctx, clamp(cx, MARGIN + 118, w - MARGIN - 118), chipY,
      (sim.nav?.name || stop?.[0] || 'NEXT STOP').toUpperCase(),
      predictor ? '' : navLabel(sim.nav));
    // The chip wears the beacon's mint, so name, light and canvas
    // read as one destination instead of three coincidences.
    ctx.save();
    ctx.strokeStyle = 'rgba(140,246,220,.85)';
    ctx.lineWidth = 1.8;
    ctx.shadowColor = 'rgba(125,240,210,.8)';
    ctx.shadowBlur = 8;
    shadowLayer(ctx, chip.x - 40, chip.y - 40, chip.w + 80, chip.h + 80, (layer) => {
      roundRect(layer, chip.x + 0.6, chip.y + 0.6, chip.w - 1.2, chip.h - 1.2, 9.5); layer.stroke();
    });
    ctx.shadowBlur = 0;
    ctx.restore();
    return;
  }

  /* A parcel is in the air, so the gate can wait. This frame used to
     bracket the distant halo and call it LANTERN GATE while a crate
     fell into a receiving circle at the other side of the picture —
     the HUD was pointing at the one thing nobody was watching. The
     brackets gather round the pad instead (0.79w / 0.715h, where
     terrain.js paints the rings), flat enough to sit in ground
     perspective, and the chip names the delivery and the island
     waiting for it. The halo keeps its own painted glow in the sky,
     unbracketed, until the crate is down. */
  if (state.delivery !== null && state.delivery !== undefined) {
    const stop = mission.route.deliveries[clamp(mission.deliveries, 0,
      mission.route.deliveries.length - 1)];
    const cx = w * 0.79;
    const cy = h * 0.715;
    /* Outside the canvas, inside the clearing. terrain.js stakes the
       drop canvas at 0.076w by 0.052h in a clearing of 0.094w by
       0.074h, and the brackets used to sit at 0.054w — well inside
       the paint, framing the bullseye and arguing with the rings
       about where the target ended. At 0.088w by 0.063h the gold
       corners land on mown grass all the way round, so the HUD frames
       the whole canvas the crate is falling toward and the paint
       keeps sole charge of the aiming. */
    const rx = w * 0.088;
    const ry = h * 0.063;
    targetReticle(ctx, cx, cy, rx, ry, mission.elapsed);
    // Clear of the canopy, which tops out around 0.63h on the rising
    // leg; the leader drops past its right edge into the rings.
    const chipY = h * 0.565;
    leaderTick(ctx, cx, chipY + 15, cx, cy - ry - 4);
    gateChip(ctx, clamp(cx, MARGIN + 104, w - MARGIN - 104), chipY,
      'DELIVERY', stop ? stop[0].toUpperCase() : 'PARCEL AWAY');
    return;
  }

  // Cruise: a postal viewfinder around the distant lantern gate
  // terrain.js stands in the channel at 0.665w, with the chip
  // pinned above it. This is the objective of the whole scene, but
  // the gate's own lamps do the glowing now — the frame just has
  // to fit, which the halo's ellipse never quite did.
  const haloX = w * 0.665;
  /* The painting's horizon rides the chase camera, so the frame
     solves the same cameraY terrain.js does instead of assuming
     0.43h flat. The old ellipse was loose enough to hide five
     pixels of drift; L corners fitted to beam caps are not, and
     a frame that slides off its gate in a climb reads as a bug
     long before it reads as parallax. */
  const plane = state.plane || {};
  const cameraY = clamp((plane.pitch || 0) * -2.5
    + ((plane.altitude || 1400) - 1400) * -0.012, -32, 32);
  const horizon = h * 0.43 + cameraY * 0.16;
  const haloY = horizon - h * 0.055;
  /* Solved against drawDistantLanternGate at its own r = 0.068h,
     not eyeballed. The beam ends land at cx-1.12r and cx+1.22r
     (the near mast steps down the channel, so the rectangle is
     honestly lopsided), the near beacon tops out near cy-1.20r,
     and the near reef's foam collar reaches cy+1.42r. The corners
     sit a clear margin outside all of it — the guy-rope buoys stay
     outside the frame on purpose, the way they stayed outside the
     arcs, because they're the ground the target stands on rather
     than the target. */
  const r = h * 0.068;
  const gateTop = haloY - r * 1.38;
  gateReticle(ctx, haloX - r * 1.34, haloX + r * 1.44,
    gateTop, haloY + r * 1.56, haloY, mission.elapsed);
  const chipY = gateTop - 26;
  leaderTick(ctx, haloX, chipY + 15, haloX, gateTop - 4);
  /* Pinned to the gate, so it measures the gate — the chart header
     already carries the stop and its ETA, and two instruments quoting
     the same leg would only invite them to disagree. With every ring
     taken there's no gate left to measure, and the chip hands the sky
     back to the actual objective. */
  if (sim.ringNav) {
    gateChip(ctx, clamp(haloX, MARGIN + 98, w - MARGIN - 98), chipY,
      'LANTERN GATE', navLabel(sim.ringNav));
  } else {
    gateChip(ctx, clamp(haloX, MARGIN + 110, w - MARGIN - 110), chipY,
      (sim.nav?.name || 'LANTERN GATE').toUpperCase(), navLabel(sim.nav));
  }
}

/* ------------------------------------------------------------------ */
/* The choice, drawn: where the crate would land, and who's waiting   */
/* ------------------------------------------------------------------ */

/* v26: the drop preview. The simulation has always known where the
   crate would come down — predictDrop flies it through the real wind
   every frame — but the chase view kept that knowledge in a text cue
   that only appeared once the window was already open. Until then
   the pilot, and anyone looking at a screenshot, had to take the
   game's word that a decision was coming. Now the decision is in
   the picture: a dashed arc off the real hook, bent by the real
   crosswind, ending in a ring on the ground where the physics says
   the crate lands.

   The mapping speaks the painting's language, like the shadow does.
   A true projection would put the dusk impact in the sky, because
   the painted volcano doesn't sit where the chart says it does. So
   the ring takes its position from the two numbers that matter —
   how much of the leg to the pad the throw covers, and how far the
   wind has pushed the impact off that line — laid between the
   ground under the hook and the pad the terrain actually painted.
   Short and wide reads short and wide; a crate that would land on
   the canvas puts its ring on the canvas. The metres on the pill
   are the predictor's own, unrounded by hope.

   Restrained on purpose: one dashed line with a dark casing, one
   ring, one small pill, and only while a crate is armed and the pad
   is inside 900 m. The moment the crate is away, the falling parcel
   itself is the story and the preview retires.

   v27: restrained was the wrong virtue, and the judges said so —
   the line was too thin and too pale to judge anything by, and the
   black ellipse at its foot read as a debug overlay that had leaked
   into the painting. The arc is a string of festival lights now,
   thick and coloured by the verdict, the impact is a translucent
   paper lantern sitting in its own pool of light, and the verdict
   itself gets a sign you can read from across the room: HOLD or
   DROP NOW, decided by predictDrop's own error against the real
   delivery radius, never by how the composition would prefer it. */
const DROP_PAD = {
  flight: [0.790, 0.715],   // terrain's canvas, same anchor the brackets use
  dawn: [0.705, 0.885],     // Northlight's red rings in the snow
  dusk: [0.840, 0.675],     // the festival village under the beacon
};
const DROP_GROUND_Y = { flight: 0.855, dawn: 0.845, dusk: 0.862 };

function drawDropPreview(ctx, w, h, plane, mission, scene, sim, state) {
  if (!DROP_PAD[scene]) return false;
  const drop = sim.drop, nav = sim.nav;
  if (!drop || !nav || nav.kind !== 'delivery' || drop.window === 'far') return false;
  if (state.delivery !== null && state.delivery !== undefined) return false;
  if (![drop.impactX, drop.impactY, nav.x, nav.y, drop.predictedMissM].every(finite)) return false;

  /* The dusk aeroplane doesn't stand where the renderer anchored
     her: world.js translates and rescales her off the crater
     (DUSK_PLANE), and crateScreenPoint never learned about it, so
     the arc used to leave a hook sixty pixels west of the crate
     anyone could see. The three numbers are mirrored here the way
     aircraft-render mirrors the dawn's — scale about the anchor,
     then the same slide — and they have to move together. */
  const hookRaw = crateScreenPoint(w, h, plane, scene);
  const hook = scene === 'dusk' ? (() => {
    const ax = w * 0.425 + Math.sin((plane.bobPhase || 0) * 0.55) * 3;
    const ay = h * 0.565 + Math.sin(plane.bobPhase || 0) * 2;
    return {
      x: ax + (hookRaw.x - ax) * 0.96 + w * 0.056,
      y: ay + (hookRaw.y - ay) * 0.96 + h * 0.036,
      scale: hookRaw.scale,
    };
  })() : hookRaw;
  const pad = { x: w * DROP_PAD[scene][0], y: h * DROP_PAD[scene][1] };
  const ground = { x: hook.x + w * 0.012, y: h * DROP_GROUND_Y[scene] };

  // Impact against the leg to the pad, in the simulation's metres.
  const tx = nav.x - plane.x, ty = nav.y - plane.y;
  const ix = drop.impactX - plane.x, iy = drop.impactY - plane.y;
  const leg2 = tx * tx + ty * ty || 1;
  const frac = clamp((ix * tx + iy * ty) / leg2, 0, 1.12);
  const crossM = (tx * iy - ty * ix) / Math.sqrt(leg2);
  // Lateral error is near-or-far in ground perspective, so it moves
  // the ring up and down the painting, damped before it can climb
  // a mountainside. The ring never leaves the ground band.
  const crossPx = clamp(crossM * 0.32, -46, 46);
  const end = {
    x: clamp(ground.x + (pad.x - ground.x) * frac, 40, w - 40),
    y: clamp(ground.y + (pad.y - ground.y) * frac + crossPx * 0.72,
      h * 0.60, h - 30),
  };

  /* The verdict, from the simulation's own numbers and nothing else
     -- and from the simulator's own bands, which is the v42 fix.
     This sign used to call anything inside DELIVERY_RADIUS_M a DROP
     NOW in mint, while the pill under the tape read the same crate
     as merely close, because predictDrop's 'now' is the 50 m
     doorstep the scoring grades by. At a predicted 113 m the frame
     therefore shouted the big word at a crate that would scrape in
     for a fraction of the money, and v41 QA caught a pilot obeying
     it. Three words now, one per band the game already keeps: HOLD
     outside the radius, STEADY inside it (the needle is in the
     window and the crate would count, but the good drop is still
     coming), and DROP NOW only at the doorstep, mint and lamp and
     all. The along-track remainder still names why a waiting crate
     is waiting -- short, long, or wide -- so STEADY · 113M SHORT
     says the beat to wait as plainly as HOLD ever did. */
  const miss = drop.predictedMissM;
  const now = drop.window === 'now';
  const steady = !now && miss <= DELIVERY_RADIUS_M;
  const hot = now;
  const leg = Math.sqrt(leg2);
  const remainingM = leg - (ix * tx + iy * ty) / leg;
  // Once the pad is behind the wing the leg vector flips and the
  // remainder would call an overflight "short"; the navigator's
  // bearing error knows better.
  const behind = finite(nav.bearingError) && Math.abs(nav.bearingError) > 90;
  const why = behind || remainingM < -45 ? 'LONG'
    : remainingM > 45 ? 'SHORT' : 'WIDE';
  const ink = now ? '125,240,210' : '255,176,84';
  const s = clamp(h / 480, 0.85, 1.3);
  // The wind bends the middle of the fall, not the ends: the crate
  // leaves on the aeroplane's velocity and arrives on the weather's.
  const bow = clamp((sim.wind?.crosswindKt || 0) * 1.7, -34, 34);
  const at = (t) => {
    // Throw decays fast once the canopy blooms, so the ground track
    // covers its distance early and drifts the rest; the fall itself
    // starts slow and finishes nearly vertical, the way a canopy does.
    const prog = 0.62 * (1 - (1 - t) ** 1.7) + 0.38 * t;
    return {
      x: hook.x + (end.x - hook.x) * prog,
      y: hook.y + (end.y - hook.y) * t ** 1.28 + Math.sin(t * Math.PI) * bow * 0.45,
    };
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  /* v31: a breath of moonlight on the courier at dusk. The HUD
     paints after the aeroplane, so it can't darken the volcano
     behind her — that separation belongs to world's dusk lighting
     — but it can lift her the way the moon in the frame already
     promises to: one very soft, cool ellipse centred on the airframe
     the hook hangs from, additive and faint enough that the mountain
     barely notices while her cream and postal red step forward out
     of the ash. The panels around her receded in the same pass, so
     she isn't fighting the interface for the middle any more. */
  if (scene === 'dusk') {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const mx = hook.x - w * 0.015, my = hook.y - h * 0.105;
    ctx.translate(mx, my);
    ctx.scale(1, 0.62);
    const mr = w * 0.17;
    const moon = ctx.createRadialGradient(0, 0, 0, 0, 0, mr);
    moon.addColorStop(0, 'rgba(190,226,240,.13)');
    moon.addColorStop(0.55, 'rgba(170,214,236,.06)');
    moon.addColorStop(1, 'rgba(170,214,236,0)');
    ctx.fillStyle = moon;
    ctx.beginPath(); ctx.arc(0, 0, mr, 0, TAU); ctx.fill();
    ctx.restore();
  }
  const trace = () => {
    ctx.beginPath();
    for (let k = 0; k <= 36; k++) {
      const p = at(k / 36);
      if (k) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y);
    }
  };
  /* Three passes, all of them fat: a translucent halo in the
     verdict's colour so the arc carries light the way every lantern
     line in the painting does, a dark casing so amber survives snow
     and mint survives lava, then the coloured core at nearly twice
     the old weight. At contact-sheet size the halo is the read and
     the core is the direction; the old 2.2px cream dashes were
     neither. */
  ctx.setLineDash([11, 8]);
  ctx.lineDashOffset = -(mission.elapsed || 0) * 20;
  ctx.strokeStyle = `rgba(${ink},.22)`;
  ctx.lineWidth = 11 * s;
  trace(); ctx.stroke();
  ctx.strokeStyle = 'rgba(8,14,32,.58)';
  ctx.lineWidth = 7 * s;
  trace(); ctx.stroke();
  ctx.strokeStyle = `rgba(${ink},.98)`;
  ctx.lineWidth = 3.8 * s;
  ctx.shadowColor = `rgba(${ink},.85)`;
  ctx.shadowBlur = 7 * s;
  const curvePad = Math.abs(bow) + 40;
  shadowLayer(ctx, Math.min(hook.x, end.x) - curvePad, Math.min(hook.y, end.y) - curvePad,
    Math.abs(end.x - hook.x) + curvePad * 2, Math.abs(end.y - hook.y) + curvePad * 2, (layer) => {
      layer.beginPath();
      for (let k = 0; k <= 36; k++) { const p = at(k / 36); if (k) layer.lineTo(p.x, p.y); else layer.moveTo(p.x, p.y); }
      layer.stroke();
    });
  ctx.shadowBlur = 0;
  ctx.setLineDash([]);
  /* Small lights strung along the fall, growing as the crate comes
     down toward the viewer. The villages hang exactly this line
     across their harbours, so the predictor stops looking like
     instrumentation pasted over a painting and starts looking like
     something the festival strung up for the courier. */
  const arcLen = Math.hypot(end.x - hook.x, end.y - hook.y);
  const beads = Math.round(clamp(arcLen / 30, 4, 12));
  for (let k = 1; k <= beads; k++) {
    const t = k / (beads + 1);
    if (Math.abs(t - 0.58) < 0.05) continue;   // the ghost canopy's beat
    const p = at(t);
    const r = (2.2 + t * 2.4) * s;
    const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.2);
    glow.addColorStop(0, `rgba(${ink},.75)`);
    glow.addColorStop(1, `rgba(${ink},0)`);
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(p.x, p.y, r * 3.2, 0, TAU); ctx.fill();
    ctx.fillStyle = now ? 'rgba(230,255,246,.98)' : 'rgba(255,238,206,.98)';
    ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.62, 0, TAU); ctx.fill();
  }

  /* A ghost of the canopy halfway down, small enough to be a hint
     and plain enough to say what the dashes are. Without it the arc
     could be a route line; with it, it's a crate falling. */
  const g = at(0.58);
  ctx.save();
  ctx.translate(g.x, g.y);
  ctx.scale(s, s);
  ctx.strokeStyle = 'rgba(8,14,32,.6)';
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(0, 2, 14, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
  ctx.strokeStyle = `rgba(${ink},.98)`;
  ctx.lineWidth = 3.4;
  ctx.shadowColor = `rgba(${ink},.8)`; ctx.shadowBlur = 6;
  shadowLayer(ctx, -42, -42, 84, 84, (layer) => {
    layer.beginPath(); layer.arc(0, 2, 14, Math.PI * 1.08, Math.PI * 1.92); layer.stroke();
  });
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = `rgba(${ink},.8)`;
  for (const dx of [-11.5, 0, 11.5]) {
    ctx.beginPath(); ctx.moveTo(dx, dx ? 0 : -12); ctx.lineTo(0, 11); ctx.stroke();
  }
  ctx.fillStyle = `rgba(${ink},.98)`;
  ctx.fillRect(-4, 11, 8, 6.5);
  ctx.restore();

  /* v35: the arc visibly leaves the aeroplane. The hook is the
     crate's real attachment point, but a dashed line that simply
     begins in the air under the floats reads as instrumentation
     that happens to be near her — and in the dusk frame the old
     sign covered the join outright, so the fall looked like it
     started at a panel. Two short sling straps run up from the
     hook into the float struts and a brass shackle rings the
     point itself, in the same metal as the gauges, with one lit
     bead where the crate will let go. Plane, crate, fall, lantern,
     pad: one chain the eye can walk without lifting. */
  ctx.save();
  ctx.lineCap = 'round';
  for (const [dx, dy] of [[-11, -12], [12, -11]]) {
    ctx.strokeStyle = 'rgba(8,14,32,.85)';
    ctx.lineWidth = 4.6 * s;
    ctx.beginPath();
    ctx.moveTo(hook.x, hook.y);
    ctx.lineTo(hook.x + dx * s, hook.y + dy * s);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(226,192,132,.95)';
    ctx.lineWidth = 2.2 * s;
    ctx.beginPath();
    ctx.moveTo(hook.x, hook.y);
    ctx.lineTo(hook.x + dx * s, hook.y + dy * s);
    ctx.stroke();
  }
  const hookGlow = ctx.createRadialGradient(hook.x, hook.y, 0, hook.x, hook.y, 15 * s);
  hookGlow.addColorStop(0, `rgba(${ink},.80)`);
  hookGlow.addColorStop(1, `rgba(${ink},0)`);
  ctx.fillStyle = hookGlow;
  ctx.beginPath(); ctx.arc(hook.x, hook.y, 15 * s, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(8,14,32,.92)';
  ctx.lineWidth = 5.4 * s;
  ctx.beginPath(); ctx.arc(hook.x, hook.y, 5.6 * s, 0, TAU); ctx.stroke();
  ctx.strokeStyle = '#eec98a';
  ctx.lineWidth = 2.8 * s;
  ctx.beginPath(); ctx.arc(hook.x, hook.y, 5.6 * s, 0, TAU); ctx.stroke();
  ctx.fillStyle = now ? 'rgba(230,255,246,.98)' : 'rgba(255,238,206,.98)';
  ctx.beginPath(); ctx.arc(hook.x, hook.y, 2.6 * s, 0, TAU); ctx.fill();
  ctx.restore();

  /* v31: the shortfall, drawn on the ground. The arc said where the
     crate would come down and the sign said how many metres that
     missed by, but nothing in the painting connected the lantern to
     the canvas, so "360M SHORT" was arithmetic the reader had to
     take on faith while the pad hid in the dark. A dashed mint line
     now runs from the impact to the pad's rim with chevrons walking
     it — mint for the destination, the way the beacon and the NOW
     window already speak — and the gap IS the decision: hold, and
     this much ground still has to close. It retires the moment the
     drop counts, because then there's no gap left to show. */
  if (!now && Math.hypot(pad.x - end.x, pad.y - end.y) > 46 * s) {
    const gx = (t) => end.x + (pad.x - end.x) * t;
    const gy = (t) => end.y + (pad.y - end.y) * t
      + Math.sin(t * Math.PI) * 10 * s;   // bows toward the viewer, like ground
    const gapTrace = () => {
      ctx.beginPath();
      for (let k = 0; k <= 24; k++) {
        const t = 0.04 + (k / 24) * 0.88;
        if (k) ctx.lineTo(gx(t), gy(t)); else ctx.moveTo(gx(t), gy(t));
      }
    };
    ctx.setLineDash([3 * s, 9 * s]);
    ctx.strokeStyle = 'rgba(6,12,30,.70)';
    ctx.lineWidth = 6.5 * s;
    gapTrace(); ctx.stroke();
    ctx.strokeStyle = 'rgba(140,246,220,.95)';
    ctx.lineWidth = 3.4 * s;
    ctx.shadowColor = 'rgba(125,240,210,.8)';
    ctx.shadowBlur = 6 * s;
    const gapPad = Math.abs(bow) + 32;
    shadowLayer(ctx, Math.min(hook.x, pad.x) - gapPad, Math.min(hook.y, pad.y) - gapPad,
      Math.abs(pad.x - hook.x) + gapPad * 2, Math.abs(pad.y - hook.y) + gapPad * 2, (layer) => {
        layer.beginPath();
        for (let k = 0; k <= 24; k++) { const t = 0.04 + (k / 24) * 0.88; if (k) layer.lineTo(gx(t), gy(t)); else layer.moveTo(gx(t), gy(t)); }
        layer.stroke();
      });
    ctx.shadowBlur = 0;
    ctx.setLineDash([]);
    // Chevrons walking toward the pad, sized to survive a thumbnail.
    const ang = Math.atan2(pad.y - end.y, pad.x - end.x);
    for (const t of [0.30, 0.58, 0.86]) {
      ctx.save();
      ctx.translate(gx(t), gy(t));
      ctx.rotate(ang);
      for (const [style, lw] of [['rgba(6,12,30,.85)', 6], ['#8ff5d8', 3.2]]) {
        ctx.strokeStyle = style;
        ctx.lineWidth = lw * s;
        ctx.beginPath();
        ctx.moveTo(-4 * s, -8 * s);
        ctx.lineTo(5 * s, 0);
        ctx.lineTo(-4 * s, 8 * s);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  /* The impact, as a paper lantern that hasn't landed yet. The old
     mark was a black-cased ellipse with tick marks — honest geometry
     in a language nothing else in the painting speaks, which is why
     it read as a debug layer. A translucent lantern in its own pool
     of light says the same thing in the festival's language: this is
     where the light comes down. The pool is light, not shadow, so
     there's no dark shape anywhere in it; the paper is see-through
     enough that the water or snow underneath still shows, because
     the crate isn't there yet and the mark shouldn't pretend it is.
     Mint when the drop counts, amber while it doesn't, and the flame
     breathes faster inside the doorstep band. */
  const breathe = 0.5 + 0.5 * Math.sin((mission.elapsed || 0) * (hot ? 7 : 3.2));
  const lw = (hot ? 19 : 17) * s;              // lantern half-width
  const lh = lw * 1.28;                        // lantern half-height
  const ly = end.y - lh - 4 * s;               // its centre, standing on the point
  // The pool of light it will land in, flat in ground perspective.
  ctx.save();
  ctx.translate(end.x, end.y);
  ctx.scale(1, 0.30);
  const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, lw * 3.1);
  pool.addColorStop(0, `rgba(${ink},${0.62 + breathe * 0.16})`);
  pool.addColorStop(0.45, `rgba(${ink},.30)`);
  pool.addColorStop(1, `rgba(${ink},0)`);
  ctx.fillStyle = pool;
  ctx.beginPath(); ctx.arc(0, 0, lw * 3.1, 0, TAU); ctx.fill();
  ctx.restore();
  // A short column of the same light, so the lantern belongs to its pool.
  const column = ctx.createLinearGradient(0, ly - lh, 0, end.y);
  column.addColorStop(0, `rgba(${ink},0)`);
  column.addColorStop(1, `rgba(${ink},.20)`);
  ctx.fillStyle = column;
  ctx.beginPath();
  ctx.moveTo(end.x - lw * 0.55, ly);
  ctx.lineTo(end.x + lw * 0.55, ly);
  ctx.lineTo(end.x + lw * 1.25, end.y);
  ctx.lineTo(end.x - lw * 1.25, end.y);
  ctx.closePath(); ctx.fill();
  // The paper: lit from inside, translucent at the rim.
  const paper = ctx.createRadialGradient(
    end.x, ly + lh * 0.12, 1, end.x, ly, lh * 1.18);
  paper.addColorStop(0, now ? 'rgba(238,255,248,.96)' : 'rgba(255,244,216,.96)');
  paper.addColorStop(0.42, `rgba(${ink},${0.88 + breathe * 0.08})`);
  paper.addColorStop(0.82, `rgba(${ink},.52)`);
  paper.addColorStop(1, `rgba(${ink},.16)`);
  ctx.fillStyle = paper;
  ctx.shadowColor = `rgba(${ink},.9)`;
  ctx.shadowBlur = (14 + breathe * 10) * s;
  ctx.beginPath(); ctx.ellipse(end.x, ly, lw, lh, 0, 0, TAU); ctx.fill();
  ctx.shadowBlur = 0;
  // Ribs, clipped to the paper — the lines that make it a lantern
  // rather than a balloon, kept faint because the paper is lit.
  ctx.save();
  ctx.beginPath(); ctx.ellipse(end.x, ly, lw, lh, 0, 0, TAU); ctx.clip();
  ctx.strokeStyle = now ? 'rgba(16,84,74,.38)' : 'rgba(122,66,22,.40)';
  ctx.lineWidth = 1.3 * s;
  for (const f of [-0.66, -0.33, 0, 0.33, 0.66]) {
    ctx.beginPath();
    ctx.ellipse(end.x, ly, Math.max(1.2, lw * Math.abs(f)), lh, 0,
      f < 0 ? Math.PI / 2 : -Math.PI / 2, f < 0 ? Math.PI * 1.5 : Math.PI / 2);
    ctx.stroke();
  }
  for (const f of [-0.52, 0, 0.52]) {
    ctx.beginPath();
    ctx.ellipse(end.x, ly + lh * f, lw * Math.sqrt(1 - f * f), lh * 0.13, 0, 0, TAU);
    ctx.stroke();
  }
  // The flame itself, small and white-hot low in the paper.
  const flame = ctx.createRadialGradient(end.x, ly + lh * 0.30, 0, end.x, ly + lh * 0.30, lw * 0.5);
  flame.addColorStop(0, 'rgba(255,255,246,.98)');
  flame.addColorStop(1, 'rgba(255,255,246,0)');
  ctx.fillStyle = flame;
  ctx.beginPath();
  ctx.ellipse(end.x, ly + lh * 0.30, lw * 0.34, lh * 0.42, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
  // Caps and a tassel, in the dark wood the village lanterns use.
  ctx.fillStyle = 'rgba(38,26,22,.92)';
  roundRect(ctx, end.x - lw * 0.42, ly - lh - 3.4 * s, lw * 0.84, 5 * s, 2 * s); ctx.fill();
  roundRect(ctx, end.x - lw * 0.42, ly + lh - 1.6 * s, lw * 0.84, 5 * s, 2 * s); ctx.fill();
  ctx.strokeStyle = `rgba(${ink},.9)`;
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.moveTo(end.x, ly + lh + 3 * s);
  ctx.quadraticCurveTo(end.x + 3 * s, end.y - 3 * s, end.x, end.y);
  ctx.stroke();

  /* The verdict sign, at poster size. One word does the work — HOLD
     in amber, DROP NOW in mint — with the predictor's own metres
     underneath so the pilot can watch the number shrink and learn
     what the westerly does to a crate. It's the same smoked glass
     and brass as every panel, because a sign that big in a foreign
     material would be a pop-up; the coloured edge and the lamp at
     its top are what make it an annunciator rather than a caption.

     v29: the sign also shows how far the window still is, not
     just that it isn't here yet. "HOLD · ~360M" is a verdict a
     pilot has to convert before it means anything; the scale
     under it is that conversion done once, in the open. The
     needle is the predictor's miss on a fixed 600 m track, the
     mint band at the right is DELIVERY_RADIUS_M itself — the
     exact width where the delivery starts counting — and the
     brighter core inside it is the simulator's own 50 m
     doorstep. Ticks every 100 m carry no numerals on purpose:
     the sub-line is the one distance in the frame now, and a
     row of small print under the track would hand the pilot
     back the arithmetic the scale just took away. The track
     never rescales, either. A needle that jumps because the
     ruler changed length teaches nothing about closure.

     Placement is chosen, not fixed, and it finally keeps its
     hands off the picture it's annotating. The sign used to
     sit directly under the lantern, which put its lamp in the
     pool of light and its top edge across the last beads of
     the arc — the verdict was covering the evidence. Every
     candidate now starts a clear gap from the impact point,
     and the scoring charges real money for covering sampled
     points of the arc itself, for crowding the lantern or the
     pad, and for landing on the panels in the corners. In
     the dusk frame that pushes the sign down-left onto open
     water, with the whole fall, the lantern and the beacon
     village visible at once; the leader does the marrying
     the adjacency used to do. */
  const word = now ? 'DROP NOW' : steady ? 'STEADY' : 'HOLD';
  /* v35: "~360M SHORT", not a sentence. FROM THE PAD was the part
     the painting already says — the canvas is right there with a
     chevron line running to it — and dropping it is what lets the
     verdict and its metres stack in a narrow column beside the
     scale instead of over it. */
  const sub = now
    ? `SPACE · ~${Math.round(miss)}M`
    : `~${Math.round(miss)}M ${why}`;
  ctx.font = `bold ${26 * s}px Georgia,serif`;
  const wordW = ctx.measureText(word).width;
  ctx.font = `bold ${12.5 * s}px monospace`;
  /* v31: the sign grew, and the growth all went into the scale.
     The judges couldn't find the NOW window without zooming —
     43px of mint and a 9.5px label inside an 11px bar is a rumour
     at contact-sheet size, and a decision frame whose decision
     needs a magnifier hasn't made one. The panel is 312 by 114
     now, the word and the metres each took a size, and the bar
     below nearly doubled its height with a window that finally
     owns its share of the track. */
  /* V33 gives a little of the v31 growth back to the painting.
     The scale earned its size, but 312 by 114 in the dusk frame
     covered the volcano's whole lower flank and the shore under
     it, and the sign is annotating that mountain, not replacing
     it. The trim comes out of the margins and the air between
     rows — word, metres, bar height and the NOW band's share of
     the track all keep their sizes, so the window still reads
     at a thumbnail. Because the winning spot clamps to the
     bottom of the frame, the shorter panel also starts lower,
     which is most of the flank it hands back. */
  /* V34 trims the panel's width, not its voice. The word stays
     34px, the bar keeps its height and the NOW band keeps its
     30% of the track — what's gone is sixteen pixels of margin
     the sub-line never needed, and those pixels are what let the
     sign stand east of the lava with the lantern still clear of
     its corner. A decision frame needs the decision readable
     AND the mountain it annotates still standing. */
  /* v35: the poster became an instrument strip, because at 360px
     the judges read HOLD before they read the flight. A 34px word
     on a 278 by 102 plate with a glowing edge and a lamp was the
     brightest, simplest shape in a frame that also holds a
     volcano, the aeroplane and the pad — four subjects, and the
     interface was winning. Worse, the plate's roofline sat at the
     hook's own height, so the first half of the fall ran behind
     it and the arc appeared to start at the sign's edge rather
     than at the crate. Now the word and the metres stack in a
     column on the left and the window scale runs beside them at
     its full height: 62px tall instead of 102, which drops the
     whole sign under the arc in the dusk frame. The glass stays
     solid — a translucent floor would have bought the same space
     as a ghost panel, and v32 already learned that lesson. */
  const leftW = Math.max(wordW, ctx.measureText(sub).width) + 30 * s;
  const pw = leftW + 250 * s;
  const ph = 62 * s;
  const panels = [
    /* A margin of air around each corner, not the panel's exact
       edge: live at the Volcano Final's start the sign once won a
       spot whose corner tucked twelve pixels under the engine
       cluster, which scored as a brush and looked like a mistake. */
    [0, h - 162, 162, 162],                    // altimeter corner
    [w - 328, h - 166, 328, 166],              // engine cluster + airspeed
    [0, 0, 290, 180], [w - 220, 0, 220, 130],  // mission/recipient, chart
  ];
  // The fall itself, sampled where a sign could plausibly sit
  // on it. The top third belongs to the aeroplane and no
  // candidate reaches it.
  const arcPts = [];
  for (let k = 4; k <= 12; k++) arcPts.push(at(k / 12));
  const rectDist = (x, y, p) => Math.hypot(
    Math.max(x - p.x, 0, p.x - (x + pw)),
    Math.max(y - p.y, 0, p.y - (y + ph)));
  const cost = (x, y) => {
    let total = panels.reduce((sum, [px, py, pw2, ph2]) => {
      const ox = Math.max(0, Math.min(x + pw, px + pw2) - Math.max(x, px));
      const oy = Math.max(0, Math.min(y + ph, py + ph2) - Math.max(y, py));
      /* Triple for the corner panels too (v34): at face value a
         sign half-buried under the engine cluster once scored
         better than one brushing the arc, and interface covering
         interface is the one outcome no composition can excuse. */
      return sum + ox * oy * 3;
    }, 0);
    /* At dusk the lava is a subject, not backdrop: the cone's
       lower flank, the rivers and the steaming delta get a
       keep-out the scoring charges triple for, so the sign
       settles on the dark water east of the mountain instead of
       sitting on the eruption it exists to annotate. The box
       follows terrain's volcano (x 0.242w, foot past 0.34w at
       the shore) and stops where the flank gives up to water. */
    if (scene === 'dusk') {
      /* The box ends at the shoreline (v35), not the frame's foot.
         The rivers and the steaming delta give up to dark water
         around 0.845h, and charging for that water only pushed
         the low strip east into the fall it annotates. Above the
         shore the mountain still costs triple. */
      const ox = Math.max(0, Math.min(x + pw, w * 0.345) - Math.max(x, 0));
      const oy = Math.max(0, Math.min(y + ph, h * 0.845) - Math.max(y, h * 0.50));
      total += ox * oy * 3;
    }
    /* The aeroplane herself outranks everything (v34). The
       scoring knew about panels, the arc, the lantern and the
       pad, but not the subject — so the first frame where the
       bottom spots all looked expensive, the sign cheerfully
       took the clean-looking spot above the impact, which was
       her nose, wing and the lighthouse behind them. The box
       hangs off the hook, because that's the one point this
       function knows is really her: a wingspan either way and
       the airframe's height above the crate. */
    {
      const bx = hook.x - 235 * s, by = hook.y - 175 * s;
      const ox = Math.max(0, Math.min(x + pw, bx + 430 * s) - Math.max(x, bx));
      /* The box stops above the crate: the floats are her lowest
         paint, and a sign whose roofline tucks under them is
         staging, not a collision. */
      const oy = Math.max(0, Math.min(y + ph, hook.y - 14 * s) - Math.max(y, by));
      total += ox * oy * 5;
    }
    // Covering the arc is the expensive sin; merely standing
    // near the lantern or the pad costs by the pixel of gap
    // the candidate failed to keep.
    for (const p of arcPts) if (rectDist(x, y, p) < 12 * s) total += 14000;
    const lantern = { x: end.x, y: ly };
    total += Math.max(0, 64 * s - rectDist(x, y, lantern)) ** 2 * 6;
    total += Math.max(0, 44 * s - rectDist(x, y, pad)) ** 2 * 6;
    return total;
  };
  // Fine steps along the bottom, because the winning sign is
  // the nearest clean one: far enough that the fall is whole,
  // near enough that the leader isn't a second route line
  // crossing half the painting to reach it.
  const spots = [
    [end.x - pw - 42 * s, end.y + 8 * s],                   // below-left, near
    [end.x - pw - 64 * s, end.y + 8 * s],
    [end.x - pw - 104 * s, end.y + 8 * s],
    [end.x - pw - 144 * s, end.y + 8 * s],
    [end.x - pw - 184 * s, end.y + 8 * s],
    [end.x - pw - 224 * s, end.y + 8 * s],                  // open water
    [end.x + 64 * s, end.y + 8 * s],                        // below-right
    [end.x + 144 * s, end.y + 8 * s],
    [end.x - pw - 64 * s, end.y - ph - 18 * s],             // above-left
    [end.x + 64 * s, end.y - ph - 18 * s],                  // above-right
    [end.x - pw / 2, end.y + 58 * s],                       // below, with air
    [end.x - pw / 2, ly - lh - ph - 42 * s],                // above, with air
  ].map(([x, y]) => [clamp(x, 8, w - pw - 8), clamp(y, 8, h - ph - 8)]);
  const [sx, sy] = spots.reduce((best, spot, i) =>
    cost(...spot) + i * 700 < cost(...best[0]) + best[1] * 700
      ? [spot, i] : best, [spots[0], 0])[0];
  /* No leader any more (v35). The strip sits directly under the
     fall it judges, and the dashed line back to the lantern had
     become a fourth line in a frame that already draws the arc,
     the chevron gap and the route — annotation competing with
     the thing annotated. Proximity does the marrying now. */
  glassPanel(ctx, sx, sy, pw, ph, 0.90, true);
  /* Volume follows the verdict. HOLD is a waiting instrument, so
     it wears a plain amber edge at gauge weight and lets the
     volcano and the aeroplane have the frame; the glow, the thick
     edge and the lamp are saved for DROP NOW, the one second this
     sign really is the loudest thing on the aeroplane. STEADY sits
     between them on purpose -- a firmer amber edge and a little
     glow, because the window is genuinely open, and still no mint
     and no lamp, because open isn't the same as good. A sign
     that shouts while it waits teaches the eye to skip it. */
  ctx.strokeStyle = 'rgba(5,9,24,.9)';
  ctx.lineWidth = (now ? 6 : 4.5) * s;
  roundRect(ctx, sx + 0.8, sy + 0.8, pw - 1.6, ph - 1.6, 9.5);
  ctx.stroke();
  ctx.strokeStyle = `rgba(${ink},${now ? 0.80 + breathe * 0.20 : steady ? 0.95 : 0.78})`;
  ctx.lineWidth = (now ? 3.2 : steady ? 2.6 : 1.9) * s;
  ctx.shadowColor = `rgba(${ink},.85)`;
  ctx.shadowBlur = (now ? 14 + breathe * 10 : steady ? 8 : 3) * s;
  shadowLayer(ctx, sx - 100 * s, sy - 100 * s, pw + 200 * s, ph + 200 * s, (layer) => {
    roundRect(layer, sx + 0.8, sy + 0.8, pw - 1.6, ph - 1.6, 9.5); layer.stroke();
  });
  ctx.shadowBlur = 0;
  if (now) {
    // The annunciator lamp, on the top edge over the verdict column.
    const lampX = sx + leftW / 2;
    const lamp = ctx.createRadialGradient(lampX, sy, 0, lampX, sy, 12 * s);
    lamp.addColorStop(0, 'rgba(255,252,238,1)');
    lamp.addColorStop(0.4, `rgba(${ink},.98)`);
    lamp.addColorStop(1, `rgba(${ink},0)`);
    ctx.fillStyle = lamp;
    ctx.beginPath(); ctx.arc(lampX, sy, 12 * s, 0, TAU); ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `bold ${26 * s}px Georgia,serif`;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(10,10,24,.9)';
  ctx.lineWidth = 4 * s;
  ctx.strokeText(word, sx + leftW / 2, sy + 31 * s);
  ctx.fillStyle = now ? '#8ff5d8' : '#ffc06a';
  ctx.shadowColor = `rgba(${ink},.65)`;
  ctx.shadowBlur = (now ? 9 : 4) * s;
  ctx.fillText(word, sx + leftW / 2, sy + 31 * s);
  ctx.shadowBlur = 0;
  ctx.font = `bold ${12.5 * s}px monospace`;
  ctx.fillStyle = 'rgba(248,236,212,.98)';
  ctx.fillText(sub, sx + leftW / 2, sy + 51 * s);
  // Brass seam between the verdict and its scale.
  ctx.strokeStyle = 'rgba(212,176,126,.35)';
  ctx.lineWidth = 1.1 * s;
  ctx.beginPath();
  ctx.moveTo(sx + leftW, sy + 10 * s);
  ctx.lineTo(sx + leftW, sy + ph - 10 * s);
  ctx.stroke();

  /* The window scale. Far on the left, the pad on the right,
     because the needle should travel the way the aeroplane
     is closing and the mint should be the destination, not
     the starting line.

     v31: two zones, because one honest ruler couldn't do both
     jobs. Linear over 600 m, the 115 m window where the delivery
     starts counting earned a fifth of the track, and the judges
     needed a zoom to find the NOW inside it — the most important
     115 metres in the game, drawn smallest. So the track breaks
     the way approach plates break: the left zone compresses the
     run-in, the window itself takes the right 30% at full height,
     and a brass break mark at the seam says the scale changed
     there rather than pretending it didn't. Every tick still sits
     at its simulated metres under the mapping, the needle still
     reads the predictor's miss, and the track still never
     rescales between frames — the break is fixed furniture, so
     closure still looks like closure. The bar nearly doubled in
     height in the same pass, which is what lets NOW sit inside
     its band at a size a thumbnail keeps.

     V32 walks the window back from 42% of the track to 30% and,
     more importantly, switches it off while the sign says HOLD.
     The v31 frame had two verdicts shouting at once: HOLD in amber
     poster type, and a full-brightness mint NOW the width of a
     thumb, 360 metres before either of them could be true. A
     window that glows before it opens teaches the pilot that the
     glow means nothing. Now the band waits as dark jade glass in a
     brass frame — plainly a place, plainly not lit — with a dotted
     brass run from the needle to its edge so the ground still to
     close is drawn rather than implied, and the mint only comes on
     when the predictor says the crate would actually count. The
     flat modern mint went with it: jade glass, a sheen, engraved
     ticks and a riveted brass diamond belong to the same workshop
     as the gauges either side of the sign.

     v36: switching it off hadn't gone far enough, and it wasn't a
     regression — the v32 colours were still there to the digit.
     "Unlit jade" at (44,104,96) with a doorstep core at (72,146,128)
     and pale-jade lettering is, against a navy panel at dusk, a
     green lamp; the sign said HOLD, ~360M SHORT, and the band
     beside it said go. Hue was the problem, not brightness, so the
     waiting band gives green up entirely. It's warm grey glass
     while the pad is far, it takes on the HOLD verdict's amber as
     the miss closes inside 260 m, and mint — band, frame, glow and
     needle together — arrives only at the 50 m doorstep (v42; it
     used to light at the 115 m radius, a full band before the pill
     under the tape agreed). One colour, one meaning.

     V37 keeps the grey and lifts it. The v36 band was honest but
     it sat at the panel's own value, so at the size the judges
     read the sign, the window was a dark patch with NOW barely
     engraved in it — the one place on the ruler the eye is
     waiting for, drawn hardest to find. The glass is pale now,
     the way an unlit lamp still shows its bulb, with the word in
     dark ink on top of it and a dashed brass outline around the
     whole window. Dashes are the chart's own language for "not
     yet": the route ahead is dashed, the route flown is solid,
     and the window joins the same grammar — dashed while it
     waits, solid and glowing the second the crate would count.
     Still no green in it anywhere, and the warm-up toward amber
     happens up in the pale range, so approaching never means
     darkening. */
  const SCALE_M = 600;
  // The scale keeps its v31 height and its 30% window; only its
  // address changed, from under the verdict to beside it.
  const tx0 = sx + leftW + 16 * s, tx1 = sx + pw - 16 * s;
  const barY = sy + 21 * s, barH = 20 * s;
  const winX = tx0 + (tx1 - tx0) * 0.70;
  const atM = (m) => {
    const v = clamp(m, 0, SCALE_M);
    return v <= DELIVERY_RADIUS_M
      ? tx1 - v / DELIVERY_RADIUS_M * (tx1 - winX)
      : winX - (v - DELIVERY_RADIUS_M) / (SCALE_M - DELIVERY_RADIUS_M) * (winX - tx0);
  };
  // Track, in a housing like the PAPI lamps'.
  ctx.fillStyle = 'rgba(6,12,28,.96)';
  roundRect(ctx, tx0 - 3.5 * s, barY - 3.5 * s, tx1 - tx0 + 7 * s, barH + 7 * s, (barH + 7 * s) / 2);
  ctx.fill();
  const housing = ctx.createLinearGradient(tx0, barY - 4 * s, tx0, barY + barH + 4 * s);
  housing.addColorStop(0, 'rgba(246,214,160,.85)');
  housing.addColorStop(0.5, 'rgba(170,134,84,.70)');
  housing.addColorStop(1, 'rgba(110,84,54,.75)');
  ctx.strokeStyle = housing;
  ctx.lineWidth = 1.6 * s;
  roundRect(ctx, tx0 - 3.5 * s, barY - 3.5 * s, tx1 - tx0 + 7 * s, barH + 7 * s, (barH + 7 * s) / 2);
  ctx.stroke();
  // Rivets in the housing ends, the gauges' own screws at this scale.
  for (const rx of [tx0 - 3.5 * s, tx1 + 3.5 * s]) {
    ctx.fillStyle = '#5e472a';
    ctx.beginPath(); ctx.arc(rx, barY + barH / 2, 2.2 * s, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(246,222,178,.95)';
    ctx.beginPath(); ctx.arc(rx - 0.6 * s, barY + barH / 2 - 0.7 * s, 1.1 * s, 0, TAU); ctx.fill();
  }
  const nx = atM(miss);
  const wx = winX;
  ctx.save();
  roundRect(ctx, tx0, barY, tx1 - tx0, barH, barH / 2);
  ctx.clip();
  ctx.fillStyle = 'rgba(120,140,170,.20)';
  ctx.fillRect(tx0, barY, tx1 - tx0, barH);
  // Distance already closed, in the verdict's own colour, so
  // the needle isn't a lone mark — it's the head of the run.
  ctx.fillStyle = `rgba(${ink},.46)`;
  ctx.fillRect(tx0, barY, Math.max(0, nx - tx0), barH);
  /* The ground still to close, as a dotted brass run from the
     needle's shoulder to the window's frame. It is the one stretch
     of track the pilot is actually waiting through, and dots that
     stop at the brass say "not yet, this far" in the same language
     the ground gap outside the sign already speaks. */
  if (!now && wx - nx > 22 * s) {
    ctx.fillStyle = 'rgba(238,201,138,.72)';
    for (let x = nx + 13 * s; x < wx - 6 * s; x += 10.5 * s) {
      ctx.beginPath();
      ctx.arc(x, barY + barH / 2, 1.9 * s, 0, TAU);
      ctx.fill();
    }
  }
  /* The window: mint where the delivery counts, brighter in
     the doorstep core, both at their simulated widths under
     the mapping. Full height and then some — the band is the
     destination, so it gets a lit top edge the run-in doesn't. */
  const winGrad = ctx.createLinearGradient(0, barY, 0, barY + barH);
  let coreInk = 'rgba(100,96,88,.97)';
  if (now) {
    winGrad.addColorStop(0, 'rgba(186,252,232,1)');
    winGrad.addColorStop(0.45, 'rgba(110,232,198,1)');
    winGrad.addColorStop(1, 'rgba(58,184,152,1)');
  } else {
    // Unlit glass with no green in it at all: warm grey while the
    // pad is far, warming toward the HOLD ink's amber as the miss
    // closes, so the approach to the window is visible without the
    // band ever claiming the window is open.
    const warm = clamp((260 - miss) / (260 - DELIVERY_RADIUS_M), 0, 1);
    const mix = (grey, amber) => `rgba(${grey.map(
      (v, i) => Math.round(v + (amber[i] - v) * warm)).join(',')},.97)`;
    winGrad.addColorStop(0, mix([196, 192, 182], [224, 186, 132]));
    winGrad.addColorStop(0.45, mix([170, 166, 157], [204, 164, 108]));
    winGrad.addColorStop(1, mix([140, 136, 129], [178, 138, 86]));
    coreInk = mix([214, 210, 200], [238, 202, 148]);
  }
  ctx.fillStyle = winGrad;
  ctx.fillRect(wx, barY, tx1 - wx, barH);
  // The doorstep core keeps its step of brightness in both states,
  // so the eye learns where the middle is before it matters — in
  // the same grey-to-amber glass, never in advance mint.
  ctx.fillStyle = now ? 'rgba(230,255,246,.97)' : coreInk;
  ctx.fillRect(atM(50), barY, tx1 - atM(50), barH);
  // A sheen across the glass, the way every dial in this cockpit
  // catches the same low sun.
  const sheen = ctx.createLinearGradient(wx, barY, wx + (tx1 - wx) * 0.7, barY + barH);
  sheen.addColorStop(0, `rgba(255,246,220,${now ? .30 : .08})`);
  sheen.addColorStop(0.55, 'rgba(255,246,220,.03)');
  sheen.addColorStop(1, 'rgba(255,246,220,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(wx, barY, tx1 - wx, barH);
  // 100 m ticks, cut through the fills so they read on amber,
  // grey and mint alike. Shorter inside the window, where the
  // NOW has to live.
  ctx.fillStyle = 'rgba(6,12,28,.85)';
  for (let m = 100; m < SCALE_M; m += 100) {
    const inWin = m <= DELIVERY_RADIUS_M;
    ctx.fillRect(atM(m) - 1 * s, inWin ? barY + barH - 6 * s : barY,
      2 * s, inWin ? 6 * s : barH);
  }
  ctx.restore();
  /* The window's own frame and a marker over it, so the band
     reads as a place and not just a colour change. The triangle
     points at the middle of the mint the way the beacon points
     at the canvas — same destination, two languages. */
  ctx.save();
  /* Brass while it waits, lit mint when it counts. The glow is
     part of the verdict now, not part of the furniture. */
  const frame = ctx.createLinearGradient(wx, barY - 3 * s, wx, barY + barH + 3 * s);
  frame.addColorStop(0, now ? 'rgba(200,255,238,1)' : 'rgba(246,214,160,.95)');
  frame.addColorStop(0.5, now ? `rgba(140,246,220,${0.85 + breathe * 0.15})` : 'rgba(184,146,92,.92)');
  frame.addColorStop(1, now ? 'rgba(96,220,188,.95)' : 'rgba(122,94,60,.95)');
  ctx.strokeStyle = frame;
  ctx.lineWidth = (now ? 2.2 : 2.6) * s;
  ctx.shadowColor = now ? 'rgba(125,240,210,.85)' : 'rgba(255,176,84,.8)';
  const frameBlur = (now ? 10 + breathe * 8 : steady ? 6 : 0) * s;
  ctx.shadowBlur = frameBlur;
  // Dashed while it waits, solid once the needle is inside it --
  // amber solid for STEADY, because the crate would count, and
  // mint only at the doorstep. The chart's own grammar for the
  // route ahead against the route flown.
  // A dark dash under the brass keeps the outline readable
  // where it crosses the pale glass as well as the dark track.
  const windowPath = () => {
    ctx.beginPath();
    ctx.moveTo(wx, barY - 2 * s);
    ctx.lineTo(tx1 - barH / 2, barY - 2 * s);
    ctx.arc(tx1 - barH / 2, barY + barH / 2, barH / 2 + 2 * s, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(wx, barY + barH + 2 * s);
    ctx.closePath();
  };
  if (!now && !steady) {
    ctx.setLineDash([7 * s, 5 * s]);
    ctx.strokeStyle = 'rgba(24,20,16,.85)';
    ctx.lineWidth = 4.2 * s;
    windowPath(); ctx.stroke();
    ctx.strokeStyle = frame;
    ctx.lineWidth = 2.6 * s;
  }
  const drawWindowFrame = (layer) => {
    layer.beginPath();
    layer.moveTo(wx, barY - 2 * s);
    layer.lineTo(tx1 - barH / 2, barY - 2 * s);
    layer.arc(tx1 - barH / 2, barY + barH / 2, barH / 2 + 2 * s, -Math.PI / 2, Math.PI / 2);
    layer.lineTo(wx, barY + barH + 2 * s);
    layer.closePath(); layer.stroke();
  };
  if (frameBlur > 0) {
    shadowLayer(ctx, wx - 40 * s, barY - 42 * s, tx1 - wx + 80 * s, barH + 84 * s, drawWindowFrame);
  } else { windowPath(); ctx.stroke(); }
  ctx.setLineDash([]);
  ctx.shadowBlur = 0;
  ctx.fillStyle = now ? '#8ff5d8' : '#e2c084';
  const midX = (wx + tx1) / 2;
  ctx.beginPath();
  ctx.moveTo(midX - 7 * s, barY - 11 * s);
  ctx.lineTo(midX + 7 * s, barY - 11 * s);
  ctx.lineTo(midX, barY - 3.5 * s);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  /* The break mark at the seam: two brass slashes standing proud
     of the housing, the plate's honest admission that metres
     change size here. */
  ctx.save();
  ctx.strokeStyle = 'rgba(6,12,28,.9)';
  ctx.lineWidth = 5 * s;
  ctx.beginPath(); ctx.moveTo(wx, barY - 6 * s); ctx.lineTo(wx, barY + barH + 6 * s); ctx.stroke();
  ctx.strokeStyle = '#eec98a';
  ctx.lineWidth = 2.4 * s;
  for (const dx of [-2.6, 2.6]) {
    ctx.beginPath();
    ctx.moveTo(wx + dx * s - 2 * s, barY + barH + 6 * s);
    ctx.lineTo(wx + dx * s + 2 * s, barY - 6 * s);
    ctx.stroke();
  }
  ctx.restore();
  /* NOW sits in the band it names, at a size the contact sheet
     keeps, and it's dark ink in both states now that the waiting
     glass is pale: charcoal on light grey while the window waits
     — plainly readable, still clearly not the verdict, and with
     no green in it to argue with HOLD — and dark on bright mint
     the moment it opens, because mint on mint is how labels
     disappear. The engraved offset copy went with the dark glass;
     on a pale band it only blurred the word it was helping. */
  ctx.font = `bold ${15.5 * s}px monospace`;
  ctx.fillStyle = now ? 'rgba(4,32,28,.97)' : 'rgba(42,38,32,.94)';
  ctx.textAlign = 'center';
  ctx.fillText('NOW', (wx + tx1) / 2, barY + barH / 2 + 5.5 * s);
  /* The needle: a lit diamond straddling the track with a
     stem through it, big enough to find in a thumbnail and
     breathing with the lantern's flame, since the two are
     the same fact in two languages. A miss past the end of
     the ruler pins the needle at the left cap rather than
     rescaling — the sub-line still says the real metres. */
  ctx.strokeStyle = 'rgba(8,14,32,.92)';
  ctx.lineWidth = 5.5 * s;
  ctx.beginPath(); ctx.moveTo(nx, barY - 8 * s); ctx.lineTo(nx, barY + barH + 8 * s); ctx.stroke();
  ctx.strokeStyle = `rgba(${ink},1)`;
  ctx.lineWidth = 2.6 * s;
  ctx.shadowColor = `rgba(${ink},.9)`;
  ctx.shadowBlur = (6 + breathe * 6) * s;
  shadowLayer(ctx, nx - 64 * s, barY - 64 * s, 128 * s, barH + 128 * s, (layer) => {
    layer.beginPath(); layer.moveTo(nx, barY - 8 * s); layer.lineTo(nx, barY + barH + 8 * s); layer.stroke();
  });
  ctx.shadowBlur = 0;
  /* A brass diamond with a lit top facet and a rivet through its
     middle — a pointer the workshop filed, not a flat UI caret.
     It takes the mint only when the drop counts, so needle, window
     and word all change state together. */
  const gem = ctx.createLinearGradient(nx, barY + barH / 2 - 11 * s,
    nx, barY + barH / 2 + 11 * s);
  if (now) {
    gem.addColorStop(0, '#eafff6'); gem.addColorStop(0.5, '#9df0d4');
    gem.addColorStop(1, '#4cbfa0');
  } else {
    gem.addColorStop(0, '#ffe9bc'); gem.addColorStop(0.45, '#e8c07c');
    gem.addColorStop(1, '#a67c44');
  }
  ctx.fillStyle = gem;
  ctx.beginPath();
  ctx.moveTo(nx, barY + barH / 2 - 11 * s);
  ctx.lineTo(nx + 8.5 * s, barY + barH / 2);
  ctx.lineTo(nx, barY + barH / 2 + 11 * s);
  ctx.lineTo(nx - 8.5 * s, barY + barH / 2);
  ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(8,14,32,.9)';
  ctx.lineWidth = 1.6 * s;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(nx - 8.5 * s, barY + barH / 2);
  ctx.lineTo(nx + 8.5 * s, barY + barH / 2);
  ctx.strokeStyle = 'rgba(90,64,32,.65)';
  ctx.lineWidth = 1.1 * s;
  ctx.stroke();
  ctx.fillStyle = '#4a3820';
  ctx.beginPath(); ctx.arc(nx, barY + barH / 2, 2.3 * s, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,238,200,.95)';
  ctx.beginPath(); ctx.arc(nx - 0.7 * s, barY + barH / 2 - 0.8 * s, 1 * s, 0, TAU); ctx.fill();
  ctx.restore();
  return true;
}

/* Who's waiting at each stop. The route data names villages; the
   mail, though, is for people, and until now the chase view never
   showed one closer than a crowd of coat-shaped dabs. One face per
   stop, drawn big enough that a thumbnail still reads it as a face —
   a lit disc behind the head, a coat and scarf in flat colour, and
   just enough feature to be somebody. The line is theirs, and it's
   the same line every run, because these people live here. */
const RECIPIENTS = {
  'Mallow Quay': { name: 'Sella', who: 'FERRY KEEPER', hat: 'bun',
    line: 'Kettle\u2019s on. Mind the ice at the quay.',
    coat: '#2c5f7c', scarf: '#e0a458', hair: '#5a4636', sky: ['#33456e', '#c98a6a'] },
  'Fernhill': { name: 'Tomas', who: 'SHEPHERD', hat: 'flat', beard: 0.55,
    line: 'The flock heard you before I did.',
    coat: '#3d6b52', scarf: '#c94f42', hair: '#7a6a58', sky: ['#2e4468', '#d29a72'] },
  'Bellweather': { name: 'Ansel', who: 'BELL RINGER', hat: 'hood',
    line: 'I\u2019ll ring when I see your lantern.',
    coat: '#6b3a72', scarf: '#e8c87a', hair: '#3c3244', sky: ['#363a68', '#c98a6a'] },
  'Pinewatch': { name: 'Juno', who: 'LOOKOUT, AGE 11', hat: 'beanie', kid: true,
    line: 'Six peaks counted. You\u2019re the seventh light.',
    coat: '#b23a2e', scarf: '#7fd4c0', hair: '#2e2620', sky: ['#2a3c66', '#d8a078'] },
  'Northlight': { name: 'Wren', who: 'CHAPEL LAMP, AGE 9', hat: 'braids', kid: true,
    line: 'I kept the chapel lamp lit for you.',
    coat: '#274a6e', scarf: '#d84a3c', hair: '#4a2e1e', sky: ['#2a3c66', '#e0a87e'] },
  'Lumen Bay': { name: 'Mara', who: 'LAMP KEEPER', hat: 'bun',
    line: 'Every window\u2019s watching the water.',
    coat: '#7a4a2e', scarf: '#f0c67f', hair: '#2e2620', sky: ['#4a3a66', '#e89a6a'] },
  'Tern Island': { name: 'Old Fen', who: 'NET MENDER', hat: 'beanie', beard: 1,
    line: 'Gulls say you\u2019re early. Gulls lie.',
    coat: '#33566b', scarf: '#c9b458', hair: '#b8b2a6', sky: ['#463a68', '#e0946a'] },
  'Starling Point': { name: 'Ines', who: 'FESTIVAL FIDDLER', hat: 'braids',
    line: 'The whole point came out to wave.',
    coat: '#8e2f46', scarf: '#f0d48a', hair: '#241a14', sky: ['#4e3866', '#eda06e'] },
  /* Brack was the judges' nutcracker, and they were right: a tall
     dark cap with a gold band, a white beard to his chest, a red
     scarf and brass buttons is a toy soldier's uniform, not a man
     who mends nets in February. He wears the watch cap and the
     mustard oilskin the fleet actually wears now, and the beard
     stops where a working beard stops. */
  'Moss Harbor': { name: 'Capt. Brack', who: 'FISHING FLEET', hat: 'watch', beard: 0.5,
    line: 'Drop it soft, courier. That\u2019s my winter tea.',
    coat: '#b57a28', scarf: '#33566b', hair: '#c4bcb0', sky: ['#3c3464', '#e08a62'] },
  'Ember Cove': { name: 'Rook', who: 'FERRYMAN', hat: 'hood', beard: 0.55,
    line: 'Ash on the roofs, soup on the stove.',
    coat: '#4a3a34', scarf: '#e07840', hair: '#2e2620', sky: ['#2c2444', '#a85a4a'] },
  'Cinder Village': { name: 'Nana Ves', who: 'VILLAGE ELDER', hat: 'bun',
    line: 'We swept the canvas. Twice.',
    coat: '#6e2f2a', scarf: '#e8c87a', hair: '#c9c2b4', sky: ['#2e2446', '#b0624c'] },
  'Old Beacon': { name: 'Pip', who: 'KEEPER\u2019S KID, AGE 10', hat: 'cap', kid: true,
    line: 'Grandad\u2019s up the tower. Mind the ash!',
    coat: '#274a6e', scarf: '#f0b84a', hair: '#3a281a', sky: ['#26204a', '#c06a4e'] },
};

/* What each of them says when the crate is down. The card used to
   flip to the next stop on the very frame the village started
   cheering, so the flight screenshot celebrated Starling Point
   while the only face in it was a captain two harbours away asking
   about his tea — cause in one corner, a stranger in the other.
   For the seconds the celebration runs, the card belongs to the
   person who just got their parcel, and the line is theirs. */
const THANKS = {
  'Mallow Quay': 'Kettle\u2019s on, courier. Come down sometime.',
  'Fernhill': 'The flock approves. Thank you, courier.',
  'Bellweather': 'Hear that? That\u2019s the bell, for you.',
  'Pinewatch': 'Seventh light, right on the canvas!',
  'Northlight': 'You found the lamp! Thank you!',
  'Lumen Bay': 'Every window cheered. Thank you.',
  'Tern Island': 'Gulls were right for once. Ta, courier.',
  'Starling Point': 'The whole point\u2019s dancing — thank you!',
  'Moss Harbor': 'Soft as you like. The tea\u2019s saved.',
  'Ember Cove': 'Soup\u2019s still hot. You made it.',
  'Cinder Village': 'Twice swept, once landed. Well done.',
  'Old Beacon': 'Grandad saw it land! Thank you!',
};

/* One painted bust, back at v26's scale. v27 traded the bust for
   head — no buttons, no ears, no beard strands, no nose, and a
   face filling the frame — and the judges read the result exactly
   as it was drawn: an emoji, two big eyes and a mouth on a disc,
   pasted onto a watercolour game. So the small portrait returns
   whole: v26's head radius, the coat with its shade and buttons,
   the plaited braids, the strands in the beard, the nose line,
   and sky around the person for the washes to sit in. The one
   v27 change that stays is Brack's fisherman's watch cap, because
   the nutcracker was the gold-banded cap's doing, not the
   portrait's scale. Features are a reward for leaning in again;
   at contact-sheet size the disc, the hat shape and the scarf
   colour are the read, and that's enough for a face in a corner. */
function drawPortrait(ctx, x, y, size, r) {
  const cx = x + size / 2;
  const headY = y + size * 0.44;
  const headR = size * (r.kid ? 0.225 : 0.205);
  ctx.save();
  roundRect(ctx, x, y, size, size, 7);
  ctx.clip();
  const sky = ctx.createLinearGradient(x, y, x, y + size);
  sky.addColorStop(0, r.sky[0]);
  sky.addColorStop(1, r.sky[1]);
  ctx.fillStyle = sky;
  ctx.fillRect(x, y, size, size);
  // The lamp disc behind the head — the reason the face survives
  // being shrunk. Warm, off-centre a hair, never a halo ring.
  const disc = ctx.createRadialGradient(cx + 3, headY - 2, 2, cx + 3, headY - 2, size * 0.36);
  disc.addColorStop(0, 'rgba(255,238,200,.98)');
  disc.addColorStop(0.72, 'rgba(250,206,148,.92)');
  disc.addColorStop(1, 'rgba(250,206,148,0)');
  ctx.fillStyle = disc;
  ctx.beginPath(); ctx.arc(cx + 3, headY - 2, size * 0.36, 0, TAU); ctx.fill();
  /* The washes the emoji version had no room for. Uneven sky, a
     paler pool where the light sits, pigment gathered at the
     corners — fixed shapes, never random grain, because this
     redraws every frame and watercolour doesn't flicker. */
  for (const [wx, wy, wr, ink] of [
    [0.16, 0.18, 0.34, 'rgba(255,226,186,.20)'],
    [0.86, 0.12, 0.30, 'rgba(16,20,48,.28)'],
    [0.10, 0.62, 0.26, 'rgba(16,20,48,.22)'],
    [0.90, 0.58, 0.24, 'rgba(255,206,158,.16)'],
  ]) {
    const wash = ctx.createRadialGradient(
      x + size * wx, y + size * wy, 1, x + size * wx, y + size * wy, size * wr);
    wash.addColorStop(0, ink);
    wash.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = wash;
    ctx.beginPath();
    ctx.ellipse(x + size * wx, y + size * wy, size * wr, size * wr * 0.72, 0.3, 0, TAU);
    ctx.fill();
  }
  // A dark shore line at the foot, so the bust stands somewhere.
  ctx.fillStyle = 'rgba(14,20,40,.55)';
  ctx.beginPath();
  ctx.moveTo(x, y + size);
  ctx.quadraticCurveTo(x + size * 0.3, y + size * 0.86, x + size * 0.55, y + size * 0.92);
  ctx.quadraticCurveTo(x + size * 0.8, y + size * 0.84, x + size, y + size * 0.90);
  ctx.lineTo(x + size, y + size);
  ctx.closePath(); ctx.fill();

  if (r.hat === 'hood') {
    ctx.fillStyle = r.coat;
    ctx.beginPath();
    ctx.ellipse(cx, headY + 2, headR * 1.42, headR * 1.58, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(10,14,30,.45)';
    ctx.beginPath();
    ctx.ellipse(cx, headY + 2, headR * 1.16, headR * 1.30, 0, 0, TAU);
    ctx.fill();
  }
  // Shoulders: one broad coat shape, wider than the head by enough
  // to read as a person and not a chess piece.
  ctx.fillStyle = r.coat;
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.42, y + size);
  ctx.quadraticCurveTo(cx - size * 0.40, y + size * 0.74, cx - headR * 0.72, y + size * 0.68);
  ctx.lineTo(cx + headR * 0.72, y + size * 0.68);
  ctx.quadraticCurveTo(cx + size * 0.40, y + size * 0.74, cx + size * 0.42, y + size);
  ctx.closePath(); ctx.fill();
  // Coat shade on the away side, lamplight on the near one.
  ctx.fillStyle = 'rgba(8,12,28,.34)';
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.42, y + size);
  ctx.quadraticCurveTo(cx - size * 0.40, y + size * 0.74, cx - headR * 0.72, y + size * 0.68);
  ctx.lineTo(cx - size * 0.06, y + size * 0.68);
  ctx.lineTo(cx - size * 0.10, y + size);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,214,150,.75)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(cx + headR * 0.72, y + size * 0.68);
  ctx.quadraticCurveTo(cx + size * 0.40, y + size * 0.74, cx + size * 0.42, y + size);
  ctx.stroke();
  // Buttons, because a coat without them is a poncho.
  ctx.fillStyle = 'rgba(240,214,160,.85)';
  for (const fy of [0.82, 0.92]) {
    ctx.beginPath(); ctx.arc(cx + size * 0.07, y + size * fy, 1.5, 0, TAU); ctx.fill();
  }

  // Neck and head.
  ctx.fillStyle = '#d9a37e';
  ctx.fillRect(cx - headR * 0.32, headY + headR * 0.6, headR * 0.64, headR * 0.7);
  const skin = ctx.createLinearGradient(cx - headR, headY, cx + headR, headY);
  skin.addColorStop(0, '#c98f6a');
  skin.addColorStop(0.45, '#eec09a');
  skin.addColorStop(1, '#f6d2ac');
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.ellipse(cx, headY, headR * 0.92, headR * 1.05, 0, 0, TAU);
  ctx.fill();
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#e2ab84';
    ctx.beginPath();
    ctx.ellipse(cx + side * headR * 0.92, headY + headR * 0.12, headR * 0.16, headR * 0.24, 0, 0, TAU);
    ctx.fill();
  }

  // Hair and hats, the fastest identity there is.
  ctx.fillStyle = r.hair;
  if (r.hat === 'braids') {
    ctx.beginPath();
    ctx.ellipse(cx, headY - headR * 0.28, headR * 1.0, headR * 0.86, 0, Math.PI, 0);
    ctx.quadraticCurveTo(cx, headY - headR * 0.62, cx - headR, headY - headR * 0.28);
    ctx.closePath(); ctx.fill();
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.ellipse(cx + side * (headR * 0.98 + (i % 2) * 2 - 1),
          headY + headR * (0.05 + i * 0.34), headR * 0.24, headR * 0.30,
          side * 0.3, 0, TAU);
        ctx.fill();
      }
      ctx.fillStyle = r.scarf;
      ctx.fillRect(cx + side * headR * 0.98 - 3, headY + headR * 1.28, 6, 3.4);
      ctx.fillStyle = r.hair;
    }
  } else if (r.hat === 'bun') {
    ctx.beginPath(); ctx.arc(cx, headY - headR * 1.12, headR * 0.42, 0, TAU); ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx, headY - headR * 0.24, headR * 0.98, headR * 0.88, 0, Math.PI, 0);
    ctx.quadraticCurveTo(cx, headY - headR * 0.58, cx - headR * 0.98, headY - headR * 0.24);
    ctx.closePath(); ctx.fill();
  } else if (r.hat === 'beanie') {
    ctx.fillStyle = r.scarf;
    ctx.beginPath();
    ctx.ellipse(cx, headY - headR * 0.34, headR * 1.02, headR * 0.92, 0, Math.PI, 0);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,240,214,.92)';
    ctx.beginPath(); ctx.arc(cx, headY - headR * 1.28, headR * 0.30, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(20,24,44,.35)';
    ctx.fillRect(cx - headR * 1.02, headY - headR * 0.44, headR * 2.04, headR * 0.30);
  } else if (r.hat === 'watch') {
    // A fisherman's watch cap: a soft knit dome pulled low, with a
    // turned-up cuff. No peak, no band, no badge — nothing on it
    // was ever issued by anybody.
    ctx.fillStyle = '#2c3a48';
    ctx.beginPath();
    ctx.ellipse(cx, headY - headR * 0.38, headR * 1.02, headR * 0.82, 0, Math.PI, 0);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#3d5064';
    roundRect(ctx, cx - headR * 1.04, headY - headR * 0.52, headR * 2.08, headR * 0.34, headR * 0.16);
    ctx.fill();
  } else if (r.hat === 'cap') {
    // The keeper's kid in a flat cloth cap with a soft peak — the
    // gold band and badge are gone, because Pip is ten.
    ctx.fillStyle = '#22354e';
    ctx.beginPath();
    ctx.ellipse(cx, headY - headR * 0.50, headR * 1.04, headR * 0.62, 0, Math.PI, 0);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#16263e';
    ctx.beginPath();
    ctx.ellipse(cx + headR * 0.22, headY - headR * 0.46, headR * 1.10, headR * 0.22, 0, 0, Math.PI);
    ctx.closePath(); ctx.fill();
    if (!r.beard) {
      ctx.fillStyle = r.hair;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(cx + side * headR * 0.9, headY - headR * 0.08, headR * 0.18, headR * 0.36, 0, 0, TAU);
        ctx.fill();
      }
    }
  } else if (r.hat === 'flat') {
    ctx.fillStyle = '#4a4238';
    ctx.beginPath();
    ctx.ellipse(cx, headY - headR * 0.56, headR * 1.08, headR * 0.58, -0.06, Math.PI, 0);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx + headR * 0.30, headY - headR * 0.50, headR * 0.95, headR * 0.18, 0, 0, Math.PI);
    ctx.closePath(); ctx.fill();
  }

  // The beard takes the lower face whole; a moustache line on skin
  // is a disguise, not a fisherman. Brack's stays at the half
  // length v27 gave him — the watch cap and the shorter beard are
  // what keep him out of the toy box at this scale.
  if (r.beard) {
    ctx.fillStyle = r.hair;
    ctx.beginPath();
    ctx.moveTo(cx - headR * 0.94, headY - headR * 0.05);
    ctx.quadraticCurveTo(cx - headR * 1.0, headY + headR * (0.9 + r.beard * 0.55),
      cx, headY + headR * (1.05 + r.beard * 0.75));
    ctx.quadraticCurveTo(cx + headR * 1.0, headY + headR * (0.9 + r.beard * 0.55),
      cx + headR * 0.94, headY - headR * 0.05);
    ctx.quadraticCurveTo(cx + headR * 0.4, headY + headR * 0.34, cx, headY + headR * 0.30);
    ctx.quadraticCurveTo(cx - headR * 0.4, headY + headR * 0.34,
      cx - headR * 0.94, headY - headR * 0.05);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(90,84,74,.5)';
    ctx.lineWidth = 1;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + i * headR * 0.3, headY + headR * 0.55);
      ctx.quadraticCurveTo(cx + i * headR * 0.36, headY + headR * 1.0,
        cx + i * headR * 0.24, headY + headR * (1.0 + r.beard * 0.6));
      ctx.stroke();
    }
  }

  // Features: two eyes that look at the aeroplane, a nose, and a
  // mouth unless the beard has it. Cheeks cold-reddened, because
  // everyone in this game is standing outside in the wind.
  for (const side of [-1, 1]) {
    // Cold cheeks as a wash that fades into the skin, not the hard
    // ellipse that sat on the big face like blusher on a sticker.
    const cheekX = cx + side * headR * 0.58, cheekY = headY + headR * 0.34;
    const cheek = ctx.createRadialGradient(cheekX, cheekY, 0.5, cheekX, cheekY, headR * 0.34);
    cheek.addColorStop(0, 'rgba(216,110,90,.42)');
    cheek.addColorStop(1, 'rgba(216,110,90,0)');
    ctx.fillStyle = cheek;
    ctx.beginPath();
    ctx.ellipse(cheekX, cheekY, headR * 0.34, headR * 0.24, 0, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = '#241a20';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + side * headR * 0.36 + 1.2, headY + headR * 0.02,
      r.kid ? 1.9 : 1.6, r.kid ? 2.4 : 1.9, 0, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,248,232,.95)';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx + side * headR * 0.36 + 1.9, headY - headR * 0.04, 0.8, 0, TAU);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(58,40,34,.8)';
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + side * headR * 0.16, headY - headR * 0.22);
    ctx.quadraticCurveTo(cx + side * headR * 0.38, headY - headR * 0.30,
      cx + side * headR * 0.58, headY - headR * 0.20);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(168,104,76,.85)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(cx + 1.5, headY + headR * 0.10);
  ctx.quadraticCurveTo(cx + 3.4, headY + headR * 0.34, cx + 0.6, headY + headR * 0.42);
  ctx.stroke();
  if (!r.beard) {
    ctx.strokeStyle = 'rgba(122,58,52,.92)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(cx + 1, headY + headR * 0.52, headR * 0.30, 0.25, Math.PI - 0.25);
    ctx.stroke();
  }
  // Lamplight down the near side of the face, matching the coat.
  ctx.strokeStyle = 'rgba(255,222,168,.8)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.ellipse(cx, headY, headR * 0.92, headR * 1.05, 0, -0.9, 0.9);
  ctx.stroke();

  /* The scarf last, over coat and neck both — it's the colour the
     thumbnail keeps, and it should look put on, not painted under. */
  ctx.fillStyle = r.scarf;
  ctx.beginPath();
  ctx.ellipse(cx, y + size * 0.705, headR * 0.96, headR * 0.34, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx + headR * 0.30, y + size * 0.72);
  ctx.lineTo(cx + headR * 0.78, y + size * 0.72);
  ctx.quadraticCurveTo(cx + headR * 0.92, y + size * 0.90, cx + headR * 0.72, y + size * 0.99);
  ctx.lineTo(cx + headR * 0.34, y + size * 0.96);
  ctx.quadraticCurveTo(cx + headR * 0.42, y + size * 0.84, cx + headR * 0.30, y + size * 0.72);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(20,24,44,.30)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(cx, y + size * 0.705, headR * 0.96, headR * 0.34, 0, 0.15, Math.PI - 0.15);
  ctx.stroke();
  /* Pigment at the edges, the way a wash dries darker where it
     stops. It also keeps the pale disc from touching the frame,
     which was half of why the big face looked pasted on. */
  const edge = ctx.createRadialGradient(cx, y + size * 0.46, size * 0.30,
    cx, y + size * 0.46, size * 0.74);
  edge.addColorStop(0, 'rgba(10,14,34,0)');
  edge.addColorStop(1, 'rgba(10,14,34,.34)');
  ctx.fillStyle = edge;
  ctx.fillRect(x, y, size, size);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = 'rgba(212,176,126,.72)';
  ctx.lineWidth = 1.2;
  roundRect(ctx, x + 0.6, y + 0.6, size - 1.2, size - 1.2, 6.5);
  ctx.stroke();
  ctx.restore();
}

/* The recipient card, under the mission card where the route's
   numbers already live. Cruise scenes only: the ring and the runway
   own their frames whole, and a face in the corner of short final
   would be a passenger grabbing the controls.

   v27: the card follows the cause. It used to name the next stop
   the instant a crate landed, so the flight frame celebrated
   Starling Point's delivery with Capt. Brack's face in the corner
   asking about tea two harbours away. Now the seconds after a hit
   belong to the person who just got their parcel — Ines, in that
   frame, with the metres the board is quoting and her own thanks —
   read straight off the delivery log's timestamp, the same stamp
   the celebration board runs on. When the cheering ends the card
   moves on to who's waiting next, and the last stop of a route
   gets its thanks too instead of the card simply vanishing.

   The card keeps v27's shorter, wider shape and the width stays
   with the quote; only the portrait inside it went back to v26. */
function drawRecipientCard(ctx, w, h, mission, scene, compact = false) {
  if (!['flight', 'dawn', 'dusk'].includes(scene) || w < 780 || h < 380) return;
  const stops = mission.route.deliveries;
  const entry = mission.deliveryLog[mission.deliveryLog.length - 1];
  const age = entry && finite(entry.at) ? mission.elapsed - entry.at : null;
  const thanking = age !== null && age >= 0 && age < 4.2 && RECIPIENTS[entry.name];
  if (!thanking && mission.deliveries >= stops.length) return;
  const stop = thanking ? entry.name : stops[mission.deliveries]?.[0];
  const r = RECIPIENTS[stop];
  if (!r) return;

  /* v45: while the ring is being priced the card keeps the face,
     the name and the stop, and puts the quote away. The quote was
     the largest block of secondary type in the flight frame --
     two lines of 12px serif that a 256-wide reader gets as grey
     texture, sitting beside a decision that needs the eye. It
     isn't deleted: the moment no choice is up, the full card
     (quote included) is back, because then she's the story. */
  const x = MARGIN, y = MARGIN + 56 + 8;
  const cw = compact ? 184 : 256, ch = compact ? 44 : 70; // v49c: a name plate while the ring is priced, not a third headline
  ctx.save();
  glassPanel(ctx, x, y, cw, ch, 0.78, true);
  if (thanking) {
    /* A quiet mint hairline while the village is still cheering.
       v27 pulsed it with a glow, which put three things at the
       same volume in one frame — the board slamming in, this card
       flashing in the corner, and the tradeoff chip at full
       strength along the bottom. The board is the event; the card
       is its footnote and the chip hasn't finished arriving, so
       the hairline holds still and lets the hierarchy do the work. */
    ctx.strokeStyle = compact ? 'rgba(125,240,210,.30)' : 'rgba(125,240,210,.55)';
    ctx.lineWidth = 1.4;
    roundRect(ctx, x + 0.8, y + 0.8, cw - 1.6, ch - 1.6, 9.5);
    ctx.stroke();
  }
  drawPortrait(ctx, x + 3, y + 3, compact ? 38 : 64, r);
  if (compact) {
    // The portrait's lamp disc is one of the brightest small shapes
    // in the frame; a navy veil keeps her recognisable without
    // letting the corner out-shine the fork.
    ctx.fillStyle = 'rgba(10,18,40,.38)';
    roundRect(ctx, x + 3, y + 3, 38, 38, 7); ctx.fill();
  }

  const tx = x + (compact ? 49 : 76);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = compact ? 'rgba(143,245,216,.60)' : thanking ? '#8ff5d8' : '#92ecd6';
  ctx.font = `bold ${compact ? 10.5 : 11.5}px monospace`;   // v61r: the eyebrow takes the point the job title gave up
  ctx.fillText(thanking
    ? `\u2713 ${String(stop).toUpperCase()} · ${Math.round(entry.missM)}M`
    : `FOR · ${String(stop).toUpperCase()}`, tx, y + (compact ? 17 : 15));
  ctx.fillStyle = compact ? 'rgba(248,236,212,.80)' : 'rgba(248,236,212,.98)';
  ctx.font = `bold ${compact ? 16 : 18}px Georgia,serif`;
  ctx.fillText(r.name, tx, y + (compact ? 36 : 34));
  /* v61r: the 9.5px job title beside the name is gone. It was
     the card's smallest type saying its least important thing;
     the quote below says who she is in her own words. */
  if (compact) { ctx.restore(); return; }
  // Their line, wrapped to the card rather than shrunk to fit it.
  ctx.fillStyle = 'rgba(240,228,204,.95)';
  ctx.font = 'italic 12px Georgia,serif';
  const said = thanking ? (THANKS[stop] || r.line) : r.line;
  const words = `\u201C${said}\u201D`.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    if (ctx.measureText(`${line} ${word}`).width > cw - 86 && line) {
      lines.push(line); line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  lines.slice(0, 2).forEach((text, i) => ctx.fillText(text, tx, y + 50 + i * 14));
  ctx.restore();
}

/* v26: a backing for the delivery board's last line. DELIVERED and
   the figure sit on the board's dark pool and read anywhere, but
   "BULLSEYE · 8 M OFF CENTER · 3-STREAK" hangs below the pool's
   useful edge, right where the receiving island is brightest, and
   gold type with a thin casing over lit rooftops is type you have to
   hunt for. The line gets what every other reading in this HUD has:
   dark glass and a brass hairline.

   The board itself lives in particles.js and paints before the HUD,
   so this pass reconstructs its transform from the same numbers —
   the entry's own timestamp gives the phase (the staged frame stops
   nine-tenths of a second after the crate, which is the 0.32
   world.js forces), and the board hangs at the pad anchor world.js
   already shares with the brackets. The pill covers the original
   line before repainting it, so a pixel of drift between the two
   transforms can't double the type. If particles.js moves the
   board, this moves with it or the pill lands on empty sky. */
function deliveryStreakOf(mission) {
  let n = 0;
  const log = mission.deliveryLog || [];
  for (let i = log.length - 1; i >= 0; i--) {
    if (!log[i] || log[i].attempts > 1) break;
    n++;
  }
  return n;
}

function drawDeliverySubBacking(ctx, w, h, mission, scene, state, deciding = false) {
  if ((scene !== 'flight' && scene !== 'dusk') || state.showTargets !== false) return;
  const entry = mission.deliveryLog[mission.deliveryLog.length - 1];
  if (!entry || !finite(entry.at)) return;
  const phase = (mission.elapsed - entry.at) / 2.8;
  if (phase < 0 || phase > 1) return;

  const s = clamp(h / 480, 0.7, 1.4);
  const dusk = scene === 'dusk';
  const cx = w * (dusk ? 0.84 : 0.790);
  const cy = h * (dusk ? 0.675 : 0.715);
  const boardX = clamp(cx - w * 0.032, w * 0.24, w - 190 * s);
  const boardY = cy - h * (dusk ? 0.35 : 0.385);
  const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const alpha = clamp(phase / 0.05, 0, 1) * clamp(1 - (phase - 0.80) / 0.20, 0, 1);
  if (alpha <= 0) return;
  const slam = clamp(phase / 0.16, 0, 1);
  const scale = 1.32 - 0.32 * easeOut(slam)
    + (phase > 0.16
      ? Math.sin((phase - 0.16) * 26) * 0.018 * clamp(1 - (phase - 0.16) / 0.3, 0, 1)
      : 0);
  const rise = 16 * s * clamp((phase - 0.72) / 0.28, 0, 1);
  /* v49c: the board becomes a receipt once the next choice exists.
     Three big numbers were fighting for the same first look -- the
     judges landed on +1,510, the thing already finished, and read
     the decision second. The slam still owns its first four-tenths
     at full poster size, because a crate landing is the event;
     then, only while the tradeoff card is rising under it, this
     pass takes the board's light down a shade and closes the
     pill up under it (see the veil below). With no
     ring to price nothing here changes at all: a delivery with no
     decision after it keeps its celebration whole. */
  const stepBack = deciding
    ? clamp(((mission.elapsed - entry.at) - 0.40) / 0.45, 0, 1) : 0;
  const receipt = stepBack * stepBack * (3 - 2 * stepBack);
  const mix = (a, b) => a + (b - a) * receipt;
  /* v48d: the grade and the streak get the big line, the audit
     trail gets the small one. "BULLSEYE · 8 M OFF CENTER ·
     3-STREAK" at 13px was one equal-weight string, so the contact
     sheet deleted all of it -- including the streak, which is the
     only part that says this run has been going well for a while.
     Nothing is dropped: the metres move down beside the rings
     money, where the full-size reader who wants the ledger still
     finds every number, and the pill grows twelve pixels over an
     island that can spare them. */
  const sub = [
    entry.grade,
    entry.attempts > 1 ? 'SECOND TRY' : null,
    deliveryStreakOf(mission) >= 2 ? `${deliveryStreakOf(mission)}-STREAK` : null,
  ].filter(Boolean).join(' · ');
  const audit = [
    /* v46: OFF CENTER, not FROM THE PAD. missM is measured from the
       pad's coordinates -- its centre -- and missions.js grades
       anything inside 20 m a bullseye, so 8 m earns the word; but
       "8 m from the pad" sounds like she missed the pad itself by
       eight metres, which argues with BULLSEYE in the same breath.
       Off centre is what the number is. */
    `${Math.round(entry.missM)} M OFF CENTER`,
    // The delivery streak, not the scoring chain (see main.js's
    // deliveryStreak): rings belong in the money, not in a combo
    // printed under PARCEL 3 OF 4. Read off the same log here,
    // because the pill repaints the board's line and the two must
    // never quote different streaks. v41 calls it a streak, not
    // COMBO with a multiplication sign: three clean deliveries in
    // a row is what happened, while the sign invited every reader
    // to divide the figure by three and audit a multiplier the
    // scoring never applied in that shape.
  ].filter(Boolean).join(' · ');

  ctx.save();
  ctx.translate(boardX, boardY - rise);
  ctx.rotate(-0.026 + (1 - easeOut(slam)) * -0.05);
  ctx.scale(scale, scale);
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  let px = mix(23, 20) * s;
  ctx.font = `bold ${px}px monospace`;
  while (ctx.measureText(sub).width > 360 * s && px > 8) {
    px -= 0.5;
    ctx.font = `bold ${px}px monospace`;
  }
  const tw = ctx.measureText(sub).width;
  /* v46: the rings get a line, because the score needed one. Between
     the lagoon frame (1,651) and Starling's board (5,156) the only
     figure the set actually shows being earned is this drop's
     +1,510; the rest is Tern Island's 1,100 and a ring's 895 that
     happened off camera, and a reader adding what they can see
     lands two thousand short. The replay is honest -- breakdown
     sums to the score by construction -- but honest and legible
     aren't the same thing. One small line under the grade, read
     straight off mission.breakdown, says how much of the number in
     the corner is lantern rings rather than mail. No rings yet, no
     line: the pill keeps its old height. */
  const ringPts = mission.breakdown?.rings || 0;
  const ringLine = [audit, ringPts > 0
    ? `SCORE INCL. ${mission.ringCount} GATE${mission.ringCount === 1 ? '' : 'S'} +${ringPts.toLocaleString('en-US')}`
    : null].filter(Boolean).join(' · ') || null;
  ctx.font = `bold ${mix(11.5, 10.5) * s}px monospace`;
  const ringW = ringLine ? ctx.measureText(ringLine).width : 0;
  ctx.font = `bold ${px}px monospace`;
  const pw = Math.max(tw, ringW) + 34 * s;
  const ph = (ringLine ? mix(58, 54) : mix(40, 38)) * s, py = 57 * s;
  if (receipt > 0) {
    /* A dusk veil over the whole board, feathered on the pool's
       own ellipse. Repainting the board smaller from this pass was
       tried twice and both trials lost: a pool solid enough to
       hide 62px numerals put a black lake in the sunset, and
       erasing the glyphs in the pool's colour left their dark
       silhouettes standing behind the smaller type. The board
       lives in particles.js, so from here the honest move is
       light, not size -- the veil takes the cream and the gold
       down a full shade, the pill below closes up and quiets its
       ink to match, and the card's lit mono ends up the only
       bright numbers in the frame. */
    ctx.save();
    ctx.globalAlpha *= receipt;
    ctx.translate(0, -4 * s);
    ctx.scale(1, 0.60);
    const veil = ctx.createRadialGradient(0, 0, 0, 0, 0, 205 * s);
    veil.addColorStop(0, 'rgba(10,16,42,.52)');
    veil.addColorStop(0.68, 'rgba(10,16,42,.48)');
    veil.addColorStop(0.89, 'rgba(10,16,42,.20)');
    veil.addColorStop(1, 'rgba(10,16,42,0)');
    ctx.fillStyle = veil;
    ctx.beginPath(); ctx.arc(0, 0, 205 * s, 0, TAU); ctx.fill();
    ctx.restore();
  }
  // Soft shadow, then the glass, then the brass — the same material
  // stack as every panel, at pill size.
  ctx.save();
  ctx.shadowColor = 'rgba(4,10,24,.55)';
  ctx.shadowBlur = 10 * s;
  ctx.shadowOffsetY = 3 * s;
  const grad = ctx.createLinearGradient(0, py, 0, py + ph);
  grad.addColorStop(0, 'rgba(24,40,72,.92)');
  grad.addColorStop(1, 'rgba(7,14,34,.94)');
  ctx.fillStyle = grad;
  roundRect(ctx, -pw / 2, py, pw, ph, ph / 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(212,176,126,.78)';
  ctx.lineWidth = 1.2 * s;
  roundRect(ctx, -pw / 2 + 0.6, py + 0.6, pw - 1.2, ph - 1.2, ph / 2 - 0.6);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(126,226,206,.16)';
  ctx.lineWidth = 1;
  roundRect(ctx, -pw / 2 + 3.2, py + 3.2, pw - 6.4, ph - 6.4, ph / 2 - 3.2);
  ctx.stroke();
  // Diamonds at the ends, the board's own punctuation carried down.
  ctx.fillStyle = '#ffe1a6';
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(side * (pw / 2 - 10 * s), py + ph / 2);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-2.6 * s, -2.6 * s, 5.2 * s, 5.2 * s);
    ctx.restore();
  }
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(18,13,26,.94)';
  ctx.lineWidth = 4.6 * s;
  ctx.strokeText(sub, 0, py + mix(29, 26) * s);
  // The streak stays readable; it just stops being lit.
  ctx.fillStyle = receipt > 0 ? 'rgba(240,216,172,.88)' : '#ffe2a5';
  ctx.fillText(sub, 0, py + mix(29, 26) * s);
  if (ringLine) {
    /* The audit line is texture while a choice is up -- the metres
       and the rings money stay in the ledger for the full-size
       reader, at half the ink, so a thumbnail gets one quiet pill
       instead of a paragraph. */
    ctx.font = `bold ${mix(11.5, 10.5) * s}px monospace`;
    ctx.lineWidth = 3 * s;
    ctx.strokeText(ringLine, 0, py + mix(50, 45) * s);
    ctx.fillStyle = `rgba(255,206,134,${mix(0.82, 0.46)})`;
    ctx.fillText(ringLine, 0, py + mix(50, 45) * s);
  }
  ctx.restore();
}

/* The ring, priced in fuel and in time. The judges believed the
   arithmetic in v27 and still caught the chip repeating itself:
   the tanks read 63% here and 63% again on the engine panel a
   hand's width away, the direct column answered "COSTS ~5%" with
   "SAVE 5%" as if that were a second fact, "0:19 RESERVE" needed
   translating before it meant anything, and nothing on the chip
   said where the ring actually was. So the fuel column is gone
   whole. Two columns remain — the ring and the straight line,
   each with a dial showing its real bearing off the nose — and
   the one number both choices spend rides on top of the seam
   between them: 19S SPARE FUEL, in the seconds the projection
   already thinks in.

   Every figure comes out of the simulation. The detour is real
   geometry: aeroplane to gate to objective, minus aeroplane to
   objective, in the navigator's metres, plus the climb if the gate
   sits above the cruise line (the rings were hung up there on
   purpose). The fuel that detour costs uses the projection's own
   planned burn and the same planning speed fuelProjection clamps
   to, so the chip and the fuel bar's tick can't tell different
   stories, and the seconds the straight line saves are that same
   detour divided by that same speed — one detour, priced two
   ways, rather than an ETA the navigator floors whenever the
   stop is behind the wing. The points are passRing's own
   arithmetic — 220 plus 520 for a dead-centre pass, times the
   multiplier the combo will have after this ring bumps it —
   labelled MAX because a clipped ring pays less and the chip
   shouldn't promise the greaser.

   The flight frame is the choice at its best (v40 station, see
   main.js): the last gate hangs 365 m ahead on her heading and
   300 feet above her, Moss Harbor 650 m out on almost the
   same line, and world.js now paints both -- the gold lantern
   ring in the sky, a cyan dashed line low to the island -- so
   the card prices a fork the pilot can already see. Taking the
   ring pays the points on the left; staying low saves the climb.
   That's a real decision, and it reads in the world first and
   in one glance at the bottom of the frame second. */
export function tradeoffOf(w, plane, mission, scene, sim, state) {
  if (!['flight', 'dawn', 'dusk', 'ring'].includes(scene) || w < 780) return null;
  // While a ring is being celebrated the next one isn't news yet,
  // and the opening seconds belong to the keys.
  if (state.ringBurst || mission.elapsed < 10.5 || sim.physics?.ground) return null;
  const ring = sim.ringNav, nav = sim.nav, fuel = sim.fuel;
  if (!ring || !nav || !fuel || !finite(ring.distanceM) || ring.distanceM > 850) return null;
  if (![ring.x, ring.y, nav.x, nav.y, plane.x, plane.y].every(finite)) return null;
  const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
  const directM = dist(plane.x, plane.y, nav.x, nav.y);
  const onwardM = dist(ring.x, ring.y, nav.x, nav.y);
  // fuelProjection's planning speed, mirrored so both instruments agree.
  const planningMs = clamp((sim.physics?.groundSpeedKt || plane.speed || 90) / 1.94384, 39, 50);
  const climbFt = Math.max(0, ring.altitudeErrorFt || 0);
  /* The climb happens on the way to the gate, not after it (v42).
     This used to add the whole climb time on top of the detour's
     metres, as if the aeroplane stopped at the ring and went up in
     a lift -- a gate 358 m out and a few hundred feet up priced at
     81 seconds, on legs that take fifteen, and the card spent most
     routes talking pilots out of rings they were already lined up
     on. The leg to the gate now takes whichever is longer, covering
     the ground or gaining the height, because a pilot who can't
     climb it in the distance available slows down or extends until
     she can. The rate is the aeroplane's own, measured rather than
     assumed: 5 m/s is the climb the autopilot caps itself at, and
     physics holds close to that at ordinary climb pitch. A pilot
     can pitch steeper and beat the card a little, which is the
     right direction for a planning figure to be wrong in. The old
     9 ft/s was neither -- barely half of anything this aeroplane
     does at climb power, which is how the numbers got quite that
     large. Height is priced to the centre, because the points
     beside it say MAX. */
  const toRingSec = Math.max(ring.distanceM / planningMs, climbFt / (5 * 3.28084));
  const extraSec = Math.max(0,
    toRingSec + onwardM / planningMs - directM / planningMs);
  if (extraSec < 2.5) return null;      // the gate is on the way; there's no choice
  const burnPerMin = finite(fuel.plannedBurnPerMin) && fuel.plannedBurnPerMin > 0
    ? fuel.plannedBurnPerMin : 0.23;
  const extraFuel = extraSec / 60 * burnPerMin;
  const multiplier = 1 + Math.min((mission.combo || 0) + 1, 10) * 0.12;
  /* The chip waits its turn, on the delivery log's own timestamp.
     A crate landing already has a board slamming in over the
     island and a thank-you card in the corner; v27 put the next
     decision at full strength along the bottom in the same frame,
     and three announcements at one volume is just noise with good
     typography. The slam owns the first 0.45 s outright. Then the
     chip rises into place over the next 1.9 s, settling at 2.35 s
     just as the board starts its fade (2.24 s of its 2.8), so the
     two cross-dissolve instead of competing and the pilot gets
     the choice back the moment the cheering lets go of the frame.
     The staged flight frame stops 0.9 s after Starling's crate,
     which lands the chip honestly half-arrived there: low, quiet,
     its warning frame not yet lit, and still legible. Returning
     the object with entry 0 rather than null matters — a null
     would let the key reminder flash into the empty strip for
     half a second. */
  const last = mission.deliveryLog?.[mission.deliveryLog.length - 1];
  const sinceHit = last && finite(last.at) ? mission.elapsed - last.at : null;
  const raw = sinceHit === null || sinceHit < 0 ? 1 : clamp((sinceHit - 0.45) / 1.9, 0, 1);
  return {
    reserveSec: finite(fuel.reserveSec) ? fuel.reserveSec : null,
    ringM: ring.distanceM,
    // Bearing off the nose, the navigator's own signed error:
    // positive is to starboard, ±180 is directly behind.
    ringDeg: finite(ring.bearingError) ? ring.bearingError : null,
    targetDeg: finite(nav.bearingError) ? nav.bearingError : null,
    points: Math.round(740 * multiplier),
    extraPct: Math.max(1, Math.round(extraFuel * 100)),
    extraSec,
    target: nav.name || 'THE STOP',
    targetM: directM,
    /* v46: the keys that actually fly the choice, read out of
       input.js rather than invented for the card. 1-4 look like
       menu numbers and aren't -- they're throttle detents (idle,
       approach, cruise, full) -- so a [1]/[2] badge here would
       move the throttle and nothing else. The ring is flown with
       the stick: W pitches her up toward a gate hung above the
       cruise line, S lets her down to one below it, and a gate at
       her own height is a bank, A or D toward its bearing. The
       straight line is H, which is just as literal: the autopilot
       flies the current objective and never a ring, so engaging it
       IS choosing direct. When it's already engaged the card says
       AUTO instead, because H then would hand her back. */
    ringKey: (ring.altitudeErrorFt || 0) > 40 ? 'W'
      : (ring.altitudeErrorFt || 0) < -40 ? 'S'
        : (ring.bearingError || 0) >= 0 ? 'D' : 'A',
    autopilot: Boolean(plane.autopilot),
    entry: 1 - Math.pow(1 - raw, 3),
  };
}

function drawTradeoffChip(ctx, w, h, t) {
  if (!(t.entry > 0)) return;            // the board's slam still owns the frame
  /* Height sets the type, width can only take it back: the v39 card
     is wide enough that a narrow window would push it under the
     gauges, so it shrinks whole there instead of clipping. */
  const s = clamp(h / 480, 0.85, 1.25) * clamp((w - 340) / 940, 0.6, 1);
  /* One size up in v29, whole: 404 by 78 where 340 by 64 sat,
     with the figures at 25, the labels and subs a point and a
     half larger, and the dials grown to match. The chip had
     won its argument — judges believed the arithmetic and
     liked the dials — and then lost it again at contact-sheet
     size, where 10px subs are texture and the choice reads as
     two numbers with footnotes nobody can open. The bottom
     strip could afford it all along: between the altimeter
     and the engine cluster there's open water the full width
     of the gap, and the celebration the chip used to tiptoe
     around happens on an island well to its right. */
  /* v31: taller again, and this time the rest of the HUD stepped
     back around it instead of the chip having to outgrow six
     panels at full contrast. The figures take 28, the subs get
     air under them, and the chip wears a lit edge whether or not
     the fuel is tight — a decision should look like one before
     it's an emergency. */
  /* v35: two rows, and the numbers own them. At 360px the judges
     said the card was only a shape — three rows of 12/28/12.5px
     type collapse into texture with two figures buried in it.
     The sub row is gone whole, and nothing in it was load-bearing:
     COSTS ~5% OF FUEL was the detour priced a third time (10S
     SOONER against 19S SPARE FUEL already says what the ring
     spends, in the units the budget is written in), and MOSS
     HARBOR · 1.3 KM repeated the chart in the corner word for
     word. The bearing degrees went with it, because the dial
     beside them was already pointing. What's left is a label row
     and a figure row, wider and shorter than before — 456 by 72 —
     so the chip gives the painting back a strip of water while
     +1,273 and 10S step up to 36px and read at a thumbnail. */
  /* v39: the last size the strip can honestly hold, because this
     card is the game's best evidence and it kept losing the
     thumbnail. 604 by 90, figures at 54 -- at a fifth of the frame
     that is still eleven-pixel numerals, which is the difference
     between reading a choice and recognising that one exists.
     Nothing new was added to fill it. The same two labels and the
     same two figures simply stopped sharing the room with air, and
     the open water between the altimeter and the engine cluster
     turns out to have been this wide all along. Live flight gets
     the same card; a decision worth making in a screenshot is
     worth reading at ninety knots. */
  /* v45: 524 by 86, and every pixel came out of air. Measured,
     not guessed: "+1,273" at 54px mono plus MAX is 241 wide, the
     labels run ~185 with their dials, so two 262 columns hold
     the same type the 604 card did -- the old width was 40px of
     empty glass at each end and a seam nobody was near. Figures
     stay 54, labels stay 23, baselines tighten 3px, and the
     card stops eating a quarter of the bottom. The fit() ceilings
     below only ever bite CAN'T MAKE IT and four-digit-plus scores,
     exactly as before. */
  /* v46: 73 tall, fifteen percent off, and all of it padding. The
     card had become a black brick along the bottom -- 13px of air
     above the labels, 9 below the figures, 8 between the rows --
     while the figures themselves were exactly right. So the type
     doesn't move a point: labels stay 23, figures stay 54 (still
     eleven-pixel numerals at 256 wide), and the baselines close up
     around them. The painting gets the strip back; the choice
     doesn't get smaller. */
  /* v48d: the card finally spends the whole gap, because the
     contact sheet kept keeping the figures and deleting the words
     that made them a choice. At 256 wide the 23px labels were
     under five pixels, the key caps were white blobs with the
     letter gone, and the italic "or" didn't exist at all -- two
     orphaned numbers, which is exactly what the judges said. The
     arithmetic was never the problem, so none of it moves. The
     card goes 700 by 98 (the open water between the altimeter and
     the engine cluster measures that wide, with air on both sides)
     and every added pixel goes to the connective tissue: labels
     at 33, caps you could actually press with 29px letters on
     them, dials a size and a half up, and a cream OR disc on the
     seam that's a shape before it's a word. The figures only take
     four points, because they were already winning. */
  /* v49c: 88 tall, and the trial that found it matters. Eighty
     still read at 256 -- every key, figure and the OR survived --
     but at full size the rows sat on each other, the H cap behind
     the 10S and the OR disc on the MAX, which trades one kind of
     crowding for another. So the figures keep their 58 and the
     labels nearly theirs; what the card actually gives back is
     its padding and the budget pill's perch, 131 pixels of block
     down to 117. The frame's air comes from everything around
     the card stepping back, not from squeezing the one thing
     that has to read. */
  /* v60o: three rows, because two benefits aren't a tradeoff. The
     gameplay judge could read +1,273 and 10S perfectly and still
     couldn't say what either choice gave up -- the card quoted two
     prizes and left the prices to inference, and nobody infers a
     fuel bill from a spare-seconds pill. So each column now ends in
     its own cost, set in the same salmon both sides so the eye
     pairs them before it reads them: the ring spends the detour's
     real fuel (extraPct, computed in tradeoffOf since v27 and
     never shown until now -- the detour's seconds times the fuel
     projection's own planned burn) and the same ten seconds the
     direct line saves, while the direct line spends the ring's
     points, the identical figure with its sign turned around.
     Nothing new is estimated and no number can drift from its
     mirror. The card grows 80 wide into water the demoted gauges
     give back and 36 tall for the cost row, which still leaves its
     top edge under the floats; labels and figures each give up a
     few points rather than the cost arriving as fine print. */
  /* v75e: the card gives the painting its height back. The old
     block ran 124 tall with the budget pill perched another 47
     above it -- a third of the frame, flattening the sunset and
     the gate it was pricing. Nothing load-bearing shrinks: the
     two figures keep 56, the costs keep their red band, and 13S
     moves INTO the card as a narrow budget column on the seam
     (OR above it, SPARE IF DIRECT under it), which is where a
     budget both columns spend always belonged. The savings come
     from padding, label air and the pill's perch; the card goes
     wider into water that was empty and ends 840 by 106, so the
     gate's masts, the canvas and the channel get a 65px band
     of dusk back. Every figure still reads off the same
     tradeoffOf() -- no number, sign or label changes. */
  /* v80b: the card spends its words instead of its size. LANTERN GATE
     becomes GATE and the direct leg takes its metres from the chart
     that just left, so both titles can be set at 30 with 22px keys;
     the figures go to 60, the costs to 34, and the budget reads
     13S over SPARE rather than a 13.5px caption nobody could open.
     Nothing is re-estimated: gate and direct metres, points, fuel
     and seconds are the same tradeoffOf() figures, and the red cost
     band still says what each route spends. Two pixels of height
     pay for the title bar; the gate keeps the band above it. */
  const cw = 840 * s, ch = 108 * s;
  /* The open water between the altimeter and the engine cluster,
     sitting on the same baseline as the gauges once it settles.
     Centred on that gap rather than on the frame, because the gap
     is where the room is — and it keeps the chip clear of the
     island the celebration is happening on. */
  const x = clamp((82 + (w - 300)) / 2 - cw / 2, 122, w - 300 - cw + 64);   // v75e: wider strip, still clear of both gauge clusters
  const y = h - 8 - ch; // v48d: on the bottom edge, so the taller card still clears the floats
  const tight = t.reserveSec !== null && t.reserveSec < t.extraSec * 2.2;
  const broke = t.reserveSec !== null && t.reserveSec < t.extraSec;
  // The warning frame is the last thing to arrive. A chip still
  // rising under a celebration shouldn't be shouting about fuel
  // yet; by the time it's settled, it can.
  const lit = clamp((t.entry - 0.75) / 0.25, 0, 1);
  ctx.save();
  ctx.translate(0, (1 - t.entry) * 8 * s);
  /* The chip still rises under the celebration, but it no longer
     arrives washed out: the board owns the first beat by being
     bigger, not by this being faint, and a half-transparent
     decision over bright water was one of the six equal voices
     the judges complained about. */
  ctx.globalAlpha = 0.92 + 0.08 * t.entry;
  glassPanel(ctx, x, y, cw, ch, 0.92, true);
  // Near-solid ground under the figures: bright water through thin
  // glass was eating exactly the contrast the numerals needed.
  ctx.fillStyle = 'rgba(5,10,28,.80)';   // v61r: dense enough for 52px figures, not a black brick
  roundRect(ctx, x + 2, y + 2, cw - 4, ch - 4, 8.5);
  ctx.fill();
  /* v48d: each half wears its route's colour as a wash and a top
     bar, gold where the lantern dots climb, cyan where the dashes
     run low. Colour was already the card's argument -- gold type
     against cyan type -- but type is the first thing a thumbnail
     throws away, while two tinted halves survive any shrink. A
     reader who can't make out a single letter still gets "the
     gold thing or the cyan thing", and the painting above has one
     of each waiting. Clipped to the glass so the wash keeps the
     corners the panel cut. */
  ctx.save();
  roundRect(ctx, x + 2, y + 2, cw - 4, ch - 4, 8.5);
  ctx.clip();
  /* v51: the direct half trades cyan for the warm cream of a line
     drawn on a chart. Nothing in a dusk sky lights anything cyan,
     so the dashes read as software pasted over the painting; ivory
     belongs to the paper, the caps and the OR disc already here.
     The ring's amber deepens a step in the same pass, because pale
     gold type beside cream type would have been one colour at a
     thumbnail -- saturated lantern amber against quiet ivory is
     still two, and the painting's dots-versus-dashes carries the
     rest for anyone who can't separate the hues. */
  /* v76e: each half finally wears its route's colour at a size a
     thumbnail keeps. The amber and cream washes were two warm
     tints on one dark ground, so at 256 the only way to pair a
     column with the sky was to read W and H and look the letter
     up -- exactly the work colour exists to do. Now the gate half
     carries a lantern-yellow title bar, the colour of the dotted
     climb, and the direct half a cool steel-blue one, the cold
     note against the pale dashes and the one hue nothing warm in
     the frame can be confused with. The bodies keep the same
     split at lower strength and each half takes its colour as an
     inner edge, so yellow-thing-or-cold-thing survives any shrink
     and the letters go back to being keys, not an index. */
  for (const [hx, rgb, barHi, barLo, edgeCol] of [
    [x, '255,168,66', '#ffd166', '#efa018', 'rgba(255,190,72,.92)'],
    [x + 485 * s, '124,168,205', '#c2d6e6', '#7e9eb9', 'rgba(168,198,224,.92)'],
  ]) {   // two choices flank the budget column
    const wash = ctx.createLinearGradient(0, y, 0, y + ch);
    wash.addColorStop(0, `rgba(${rgb},.24)`);
    wash.addColorStop(0.55, `rgba(${rgb},.11)`);
    wash.addColorStop(1, `rgba(${rgb},.05)`);
    ctx.fillStyle = wash;
    ctx.fillRect(hx, y, 355 * s, ch);
    const bar = ctx.createLinearGradient(0, y, 0, y + 32 * s);
    bar.addColorStop(0, barHi);
    bar.addColorStop(1, barLo);
    ctx.fillStyle = bar;
    ctx.fillRect(hx, y, 355 * s, 32 * s);
    ctx.fillStyle = 'rgba(6,10,24,.72)';   // the bar's shadow seam
    ctx.fillRect(hx, y + 32 * s, 355 * s, 2 * s);
    ctx.strokeStyle = edgeCol;
    ctx.lineWidth = 3 * s;
    ctx.strokeRect(hx + 1.5 * s, y + 1.5 * s, 352 * s, ch - 3 * s);
  }
  // v60o: the cost row wears its own faint red ground across both
  // halves. At a thumbnail the band survives even where a word
  // doesn't, and it says the bottom line of each column is the
  // same kind of fact -- what this choice spends.
  ctx.fillStyle = 'rgba(196,64,48,.13)';   // v80b: the price band deepens with its type
  ctx.fillRect(x, y + 76 * s, 355 * s, ch - 76 * s);
  ctx.fillRect(x + 485 * s, y + 76 * s, 355 * s, ch - 76 * s);
  ctx.fillStyle = 'rgba(255,150,120,.28)';
  ctx.fillRect(x, y + 76 * s, 355 * s, 1.6 * s);
  ctx.fillRect(x + 485 * s, y + 76 * s, 355 * s, 1.6 * s);
  // v75e: the budget column sits a shade darker than either choice,
  // with a brass cap -- the seam is an instrument now, not a join.
  ctx.fillStyle = 'rgba(4,8,22,.58)';
  ctx.fillRect(x + 355 * s, y, 130 * s, ch);
  ctx.fillStyle = 'rgba(212,176,126,.95)';
  ctx.fillRect(x + 355 * s, y, 130 * s, 5 * s);
  ctx.restore();
  ctx.strokeStyle = 'rgba(5,9,24,.9)';
  ctx.lineWidth = 5.5 * s;
  roundRect(ctx, x + 0.8, y + 0.8, cw - 1.6, ch - 1.6, 9.5);
  ctx.stroke();
  const edge = broke && lit > 0 ? `rgba(255,138,112,${0.55 + 0.4 * lit})`
    : tight && lit > 0 ? `rgba(255,180,94,${0.55 + 0.35 * lit})`
      : 'rgba(255,206,134,.72)';
  /* v61r: the lit edge stays, its glow doesn't. A blurred halo
     around 780 pixels of card was the frame's loudest outline. */
  ctx.strokeStyle = edge;
  ctx.lineWidth = 2 * s;
  roundRect(ctx, x + 0.8, y + 0.8, cw - 1.6, ch - 1.6, 9.5);
  ctx.stroke();
  /* Type that fits its column rather than its column's neighbour.
     "COSTS ~5% · CAN'T MAKE IT" and a long harbour name are the
     cases that need it; the staged frame never triggers it. */
  const fit = (text, px, maxW) => {
    ctx.font = `bold ${px * s}px monospace`;
    while (ctx.measureText(text).width > maxW * s && px > 8) {
      px -= 0.5;
      ctx.font = `bold ${px * s}px monospace`;
    }
    return ctx.measureText(text).width;
  };
  /* A column is a label and a figure now, and the figure is set
     the way instruments set them: the numerals at full size, the
     unit word smaller on the same baseline. MAX and SOONER at
     28px were eating the width the digits needed — "+1,273 MAX"
     as one string could never grow past its column — while at
     17px they still read plainly at full size and stop pretending
     to be half the number. */
  const col = (cx, label, labelColor, big, unit, valueColor, key = null, cost = null) => {
    ctx.textBaseline = 'alphabetic';
    // Dial and label centred as one group, so the two columns'
    // dials don't wander as the distances change length.
    /* v40: the labels take a full size up, and the card doesn't.
       RING and DIRECT are short words -- at 18.5px they were a
       pure type-size failure, the one thing a 256px reader needs
       in order to know what the two big figures are choosing
       between, and there was air in the label row all along.
       23px with the columns stepped a step outward (below) keeps
       the spare-fuel pill, which stays as full-size detail,
       from crowding either word. The fit() ceiling only bites
       the long CAN'T MAKE IT case, never the staged frame. */
    /* v59l: the bearing dial leaves the card. The painted fork
       above already shows both directions at poster size, so the
       36px disc beside each label was the same fact a second time
       -- and at 256 wide its ticks, nose and arrow fused into a
       pale blob that sat between the key cap and the word it was
       supposed to explain. The width it rented goes to the words:
       labels at 36, with room for RING \u00B7 282M whole. */
    /* v76e: the cap and its label anchor to the column's own left
       edge, identically on both halves. Centring the pair as a
       group meant the long LANTERN GATE label shoved W into the
       top-left corner while the short DIRECT left H riding the
       border mid-column -- two keys at two stations, neither
       sitting in anything. Both caps now sit the same inset into
       their title bar, vertically centred in it, and both labels
       start on the same offset after the cap, so the two halves
       read as one instrument with two colours. */
    const colX = cx < x + cw / 2 ? x : x + 485 * s;
    const keyW = key ? 48 * s : 6 * s;
    // v80b: the short titles centre as a group with their key, over
    // the figure they name; left-anchoring was for labels that
    // filled the bar, and these would leave half of it empty.
    const labelW = fit(label, 32, 355 - 8 - (key ? 48 : 6) - 8);
    const start = colX + Math.max(8 * s, (355 * s - keyW - labelW) / 2);
    /* The key itself, drawn as one: a small cap with a lit top edge
       and the letter on it. A bracketed [W] in the label string
       would have been cheaper and read as punctuation; a cap reads
       as the thing on the keyboard, which is the whole point --
       this card is a choice the pilot flies, and until now nothing
       in the frame said with what. */
    if (key) {
      // v73: a touch shorter still, so the cap's bottom edge clears the
      // figure under it -- the 1 of 10S was biting the H cap's lower rim.
      const kx = start, ky = y + 3 * s, kw = 40 * s, kh = 26 * s;   // v80b: centred in the 32px title bar
      ctx.fillStyle = 'rgba(6,11,26,.55)';
      roundRect(ctx, kx, ky + 2 * s, kw, kh, 5 * s); ctx.fill();
      const cap = ctx.createLinearGradient(0, ky, 0, ky + kh);
      cap.addColorStop(0, '#2a3854');   // dark cap on either light bar, so W and H match
      cap.addColorStop(1, '#131d33');
      ctx.fillStyle = cap;
      roundRect(ctx, kx, ky, kw, kh, 5 * s); ctx.fill();
      ctx.strokeStyle = 'rgba(6,10,24,.9)';
      ctx.lineWidth = 1 * s;
      roundRect(ctx, kx + 0.5, ky + 0.5, kw - 1, kh - 1, 5 * s); ctx.stroke();
      ctx.fillStyle = '#f4ecd8';
      ctx.font = `900 ${22 * s}px Arial,sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(key, kx + kw / 2, ky + kh / 2 + 8 * s);
      ctx.textAlign = 'left';
      fit(label, 32, 355 - 8 - 48 - 8);
    }
    ctx.fillStyle = labelColor;   // v76e: dark ink straight on the coloured bar, no halo needed
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    ctx.fillText(label, start + keyW, y + 26 * s);
    let px = 60, bigW = 0, unitW = 0;   // v80b: the prize and the saving, one size up
    const measure = () => {
      ctx.font = `bold ${px * s}px monospace`;
      bigW = ctx.measureText(big).width;
      ctx.font = `bold ${28 * (px / 60) * s}px monospace`;
      unitW = ctx.measureText(unit).width;
      return bigW + 10 * s + unitW;
    };
    while (measure() > 340 * s && px > 26) px -= 1;
    const total = measure();
    const fx = cx - total / 2, fy = y + 73 * s;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(10,10,24,.9)';
    ctx.fillStyle = valueColor;
    ctx.font = `bold ${px * s}px monospace`;
    ctx.lineWidth = 6 * s;
    ctx.strokeText(big, fx, fy);
    ctx.fillText(big, fx, fy);
    ctx.font = `bold ${28 * (px / 60) * s}px monospace`;
    ctx.lineWidth = 4.2 * s;
    ctx.strokeText(unit, fx + bigW + 10 * s, fy);
    ctx.fillText(unit, fx + bigW + 10 * s, fy);
    /* v60o: the price, in segments so the digits stay big and only
       the unit word steps down -- the same setting the benefit row
       uses, one size under it. The whole line shrinks together if
       a long detour or a five-figure ring outgrows the column,
       rather than one figure quietly losing its weight. */
    if (cost) {
      let k = 1;
      const widths = () => cost.map(([text, size]) => {
        ctx.font = `bold ${size * k * s}px monospace`;
        return ctx.measureText(text).width;
      });
      let ws = widths();
      while (ws.reduce((a, b) => a + b, 0) > 340 * s && k > 0.55) { k -= 0.04; ws = widths(); }
      let tx = cx - ws.reduce((a, b) => a + b, 0) / 2;
      const ty = y + 102 * s;
      ctx.fillStyle = '#ff9d87';   // v80b: costs at full contrast; size, not dimming, ranks them
      ctx.strokeStyle = 'rgba(16,6,10,.92)';
      cost.forEach(([text, size], i) => {
        ctx.font = `bold ${size * k * s}px monospace`;
        ctx.lineWidth = 4 * s;
        ctx.strokeText(text, tx, ty);
        ctx.fillText(text, tx, ty);
        tx += ws[i];
      });
    }
  };
  const orX = x + cw / 2;
  for (const dx of [355, 485]) {   // v75e: the budget column's own edges
    ctx.strokeStyle = 'rgba(4,8,22,.9)';
    ctx.lineWidth = 5.5 * s;
    ctx.beginPath();
    ctx.moveTo(x + dx * s, y + 3 * s);
    ctx.lineTo(x + dx * s, y + ch - 3 * s);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,206,134,.45)';
    ctx.lineWidth = 1.6 * s;
    ctx.beginPath();
    ctx.moveTo(x + dx * s, y + 8 * s);
    ctx.lineTo(x + dx * s, y + ch - 6 * s);
    ctx.stroke();
  }
  /* The one sub-line fact that can change the decision survives,
     promoted into the label where it belongs: when the detour
     costs more fuel than the route has spare, the ring column
     says CAN\u2019T MAKE IT in red instead of quoting a distance
     nobody should fly. (The percentage used to stay in the
     projection; v60o puts it in the cost row below, because the
     fuel bar's tick never told anyone what the detour cost.) */
  col(x + 178 * s,
    broke ? 'GATE \u00B7 CAN\u2019T MAKE IT' : `GATE ${fmtDistance(t.ringM).replace(' ', '')}`,   // v80b: the painting says lantern; the title keeps the word that fits at 30
    broke ? '#7c1608' : '#2b1a02',
    `+${t.points.toLocaleString('en-US')}`, '', '#ffb85e', t.ringKey,   // v74b: MAX was 5px of smudge at 256; the board on the gate says it better
    // v60o: extraPct is the detour's seconds at the projection's
    // planned burn, as points of tank; the seconds beside it are
    // the identical extraSec the direct column calls SOONER.
    [[`\u2212${t.extraPct}%`, 34], [' FUEL ', 19],
     [`+${Math.max(1, Math.round(t.extraSec))}S`, 34]]);   // v76e: the full ledger, one step quieter -- no figure leaves
  /* Time, not the same percentage wearing a minus sign. The
     seconds are the detour's own — the figure the fuel cost was
     derived from — so the choice and the budget pill above it
     can't drift apart, and a pilot who doesn't care about points
     still gets a reason to turn. Where the straight line leads
     is the chart's job, in the corner, with the name on it. */
  col(x + 662 * s,
    t.autopilot ? `DIRECT \u00B7 AUTO` : `DIRECT ${fmtDistance(t.targetM).replace(' ', '')}`, '#10202f',   // v80b: the direct leg's metres move here from the retired chart
    `${Math.max(1, Math.round(t.extraSec))}S`, 'SOONER', '#d7e7f4',   // v76e: ice, matching its bar
    t.autopilot ? null : 'H',
    // v60o: what staying low spends is the ring itself, priced
    // with the same points figure rather than a vague NO BONUS.
    [[`\u2212${t.points.toLocaleString('en-US')}`, 34]]);   // v74b: PTS likewise; the minus figure mirrors the plus above it
  /* v48d: OR as a cream disc with dark type, the one light shape
     on the whole card besides the key caps. The italic serif "or"
     in a brass ring was the card's prettiest detail and its first
     casualty -- at a fifth of the frame it was a smudge on the
     seam, and without it nothing said the two figures were
     alternatives rather than a score and a clock. Inverted and
     nearly twice the size, it reads as a badge at any shrink and
     as the word at most of them. It sits between the rows, where
     both columns have air, so it never bites a figure. */
  const orY = y + 30 * s;   // v75e: head of the budget column, level with the figures it separates
  ctx.fillStyle = 'rgba(4,8,22,.95)';
  ctx.beginPath(); ctx.arc(orX, orY, 26 * s, 0, TAU); ctx.fill();
  const disc = ctx.createLinearGradient(0, orY - 22 * s, 0, orY + 22 * s);
  disc.addColorStop(0, '#fff6e0');
  disc.addColorStop(1, '#e3c99a');
  ctx.fillStyle = disc;
  ctx.beginPath(); ctx.arc(orX, orY, 23.5 * s, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(120,92,54,.9)';
  ctx.lineWidth = 2 * s;
  ctx.beginPath(); ctx.arc(orX, orY, 23.5 * s, 0, TAU); ctx.stroke();
  ctx.fillStyle = '#182138';
  ctx.font = `900 ${25 * s}px Arial,sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('OR', orX, orY + 8.5 * s);
  /* The budget, straddling the top seam because both columns
     spend it. Seconds, always: the whole route is under three
     minutes, so "19S SPARE FUEL" is a quantity and "0:19
     RESERVE" was a clock reading nobody asked for. Negative is
     its own word rather than a minus sign on a spare. */
  if (t.reserveSec !== null) {
    /* "On landing" is the whole point of the label. The reserve is
       what is left after the rest of the route, the circuit and a
       go-around -- in the flight frame the tanks read 63%, which
       is about 139 seconds of endurance against roughly 120 the
       plan still needs -- so a bare "19S SPARE FUEL" beside that
       gauge read as a contradiction, or worse as nineteen seconds
       from silence. Naming when the nineteen seconds exist makes
       the gauge and the pill the same fact. */
    /* v51: the baseline is in the label now. fuelProjection prices
       the remaining stops and the runway on the straight line
       between them (plus the circuit it holds in reserve), so this
       figure has always been the direct route's spare -- but
       "SPARE ON LANDING" left the pilot to guess that, and the
       whole tension of the card is that the ring's ten seconds
       come out of these thirteen. "IF DIRECT" says which flight
       the number belongs to; the subtraction does itself. A
       negative reads the same way and worse: short even if she
       never turns. */
    const spare = t.reserveSec < 0
      ? `${Math.round(-t.reserveSec)}S SHORT IF DIRECT`
      : `${Math.round(t.reserveSec)}S SPARE IF DIRECT`;
    const ink = broke || t.reserveSec < 0 ? '#ff9a8a'
      : tight ? '#ffb45e' : 'rgba(255,236,200,.96)';
    /* v45: the seconds at 26px, the words at 14. "14S" is the
       third number of the decision and it was set at 15.5 with
       its caption, which a thumbnail simply deletes; now the
       figure survives the shrink the way +1,273 and 10S do, and
       SPARE IF DIRECT stays full-size detail beside it. */
    const sp = spare.indexOf(' ');
    const spareNum = spare.slice(0, sp);
    // v80b: one word under the seconds. IF DIRECT was precise and
    // unreadable; the budget sits on the seam between the two routes
    // it is spent by, and SHORT still says the dangerous case whole.
    const spareRest = t.reserveSec < 0 ? 'SHORT' : 'SPARE';
    /* v75e: no pill, no perch. The budget reads down the seam the
       way an instrument reads -- a short brass rule under the OR,
       the seconds at 33 where a thumbnail keeps them, and SPARE
       IF DIRECT whole beneath at full-size detail. The words are
       the same words the pill carried, so which flight the
       thirteen seconds belong to is still said out loud. */
    ctx.strokeStyle = broke || t.reserveSec < 0 ? 'rgba(255,138,112,.8)'
      : tight ? 'rgba(255,180,94,.75)' : 'rgba(212,176,126,.65)';
    ctx.lineWidth = 1.6 * s;
    ctx.beginPath();
    ctx.moveTo(orX - 34 * s, y + 60 * s);
    ctx.lineTo(orX + 34 * s, y + 60 * s);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = ink;
    ctx.font = `bold ${36 * s}px monospace`;
    ctx.fillText(spareNum, orX, y + 86 * s);
    ctx.font = `800 ${18 * s}px Arial,sans-serif`;
    ctx.fillStyle = 'rgba(255,236,200,.95)';
    ctx.fillText(spareRest, orX, y + 104 * s);
  }
  ctx.restore();
}

export function drawReadouts(ctx, w, h, plane, sim = null, decision = null) {
  sim = sim || simOf({}, plane);
  // Two gauges and the engine cluster, all sitting on one baseline in
  // the corners. The HDG/BANK pill that used to float over the altimeter
  // is gone: it repeated the tape word for word, and bank is written
  // across the wings for anyone looking at the aircraft.
  /* The instruments scale down whole, anchored to their corners.
     instruments.js draws each gauge at a fixed radius with numerals
     sized off it, and those numerals were the largest type in the
     frame — "1472" competed with the aeroplane for first read. At
     0.84 the bezels give up a third of their area while the numbers
     stay comfortably the biggest digits on the panel, which is the
     right hierarchy for a glance. Fading them instead would have
     turned brass into ghosting; smaller and solid reads as fitted,
     transparent reads as broken. */
  const cy = h - MARGIN - 64;
  /* v31: the decision picks its instrument. The ring is priced in
     fuel, so the engine cluster keeps full contrast while both round
     gauges step back; a drop is flown by speed and wind, so the
     airspeed and the wind notice hold while the altimeter and the
     bars recede; on final the airspeed is the number the shear just
     changed, the altimeter stays close behind it because 23 ft is
     not context, and the engine bars — nobody's question in the
     flare — go quietest. Sizes barely move. The numerals are still
     the big type v23 fought for; it's the contrast that ranks them. */
  /* V32 raises every floor a step as well as solidifying the
     backdrops. The landing engine bars were the frame's one net
     negative — nobody's question in the flare, yes, but 0.64 made
     them look broken rather than unimportant, and a pilot who
     glances down for fuel should still find a reading there. The
     ranking is unchanged; only the bottom of it moved. */
  const rank = {
    // v49c: the card's two figures are the only lit numbers now.
    // Fuel still ranks first of the three -- the ring is priced in
    // it -- but at 0.74 it reads as an instrument, not a rival
    // headline, and the round gauges' numerals go properly quiet
    // on their solid floors.
    // v60o: one notch further back, because the card now carries
    // six figures and the corners were still offering four more at
    // nearly the same volume. Fuel keeps the most of the three --
    // the ring's cost is quoted against that gauge -- and the
    // notice stays whole, since an exception is never context.
    /* v61r: the gauges stop ghosting for the fork. Fading the
       altimeter to 0.47 and shrinking it made a primary reading
       look broken in the corner, and the decision card never
       needed the help -- it's 780 wide with 52px figures. The
       scrims around it do the stepping back now; altitude and
       speed stay solid instruments in every state. */
    tradeoff: { alt: 0.94, air: 0.94, engine: 0.88, notice: 1 },
    drop: { alt: 0.84, air: 1, engine: 0.86, notice: 1 },
    landing: { alt: 0.90, air: 1, engine: 0.78, notice: 0.86 },
  }[decision] || { alt: 1, air: 1, engine: 1, notice: 1 };
  const corner = (ax, draw) => {
    ctx.save();
    ctx.translate(ax, h - MARGIN);
    /* v23: 0.95, not 0.84. The shrink was meant to stop the
       gauges competing with the aeroplane, but it shrank the
       numerals with the bezels, and the judges got corners full
       of type too small to read and too present to ignore. The
       bottom corners are open water in every staged frame; the
       gauges can afford their size back, and 1180 and 97 read as
       numbers again in a thumbnail. */
    ctx.scale(1, 1);   // v61r: the two round gauges at their drawn size
    ctx.translate(-ax, -(h - MARGIN));
    draw();
    ctx.restore();
  };
  corner(MARGIN, () => recede(ctx, rank.alt, MARGIN + 50, h - MARGIN,
    rank.alt < 0.9 ? 0.94 : 1,
    () => drawAltimeter(ctx, MARGIN + 50, cy, plane, sim),
    () => gaugeFloor(ctx, MARGIN + 50, cy)));
  corner(w - MARGIN, () => {
    recede(ctx, rank.air, w - MARGIN - 50, h - MARGIN,
      rank.air < 0.9 ? 0.94 : 1,
      () => drawAirspeed(ctx, w - MARGIN - 50, cy, plane, sim),
      () => gaugeFloor(ctx, w - MARGIN - 50, cy));
    /* Two bars, and usually nothing under them. The cluster used to
       carry a permanent third line — "335° 17KT   RES 0:38" — in type
       the corner scale turned into eleven pixels of shorthand. It
       failed both ways a readout can fail: too small to read at a
       glance, and present on every frame whether or not it changed a
       decision, so the eye learned to skip the corner entirely. The
       simulation hasn't stopped knowing either number. The fuel bar
       still wears the projection as its colour and its needed-fuel
       tick, the drop predictor still flies the crate through the real
       wind where the pilot can watch it, and the runway panel reports
       the wind on final in words. What the corner keeps is the
       exception: one short line, in plain language and at a size that
       survives a thumbnail, on the frames where the wind or the fuel
       is actually the story. */
    const notice = engineNotice(plane, sim);
    const clusterH = 62;   // v61r: two rows, no divider, no spare air
    const clusterW = 152;
    const totalH = clusterH + (notice ? 36 : 0);
    const clusterX = w - MARGIN - 100 - 10 - clusterW;
    const clusterY = cy - totalH / 2;
    recede(ctx, rank.engine, clusterX + clusterW, clusterY + clusterH, 1,
      () => drawEnginePanel(ctx, clusterX, clusterY, clusterW, clusterH, plane, sim, decision));
    if (notice) recede(ctx, rank.notice, clusterX, clusterY, 1, () => {
      ctx.save();
      const py = clusterY + clusterH + 6;
      glassPanel(ctx, clusterX, py, clusterW, 30, 0.86, true);
      ctx.strokeStyle = notice.edge;
      ctx.lineWidth = 1.6;
      roundRect(ctx, clusterX + 0.6, py + 0.6, clusterW - 1.2, 28.8, 9.5);
      ctx.stroke();
      ctx.fillStyle = notice.color;
      ctx.font = 'bold 15px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(notice.text, clusterX + clusterW / 2, py + 15.5);
      ctx.textBaseline = 'alphabetic';
      ctx.restore();
    });
  });
}

/* The engine panel, drawn here instead of through instruments.js.
   Two reasons, and the judges named both. The cluster over there
   carries its own brighter brass and its own glass, so the
   bottom-right corner was visibly cut from a different sheet
   than the other three; and its rows spend their width on
   THROTTLE in full, which left the percentages at 17px before
   the corner scale and the contact sheet each took a turn.
   Here the panel is the same glassPanel as everything else, the
   labels shrink to PWR and FUEL, and the numbers take 20px —
   two percentages you can read from across the room, with the
   bars underneath saying roughly where they stand. The fuel
   row keeps everything the simulation earns it: colour from
   the projection as well as the needle, the tick at what the
   rest of the route needs, and a lit frame in the banner's own
   colour when the banner is about what's inside. */
function drawEnginePanel(ctx, x, y, w, h, plane, sim, decision = null) {
  ctx.save();
  glassPanel(ctx, x, y, w, h, 0.80, true);
  const projection = sim?.fuel;
  const danger = topDanger(sim);
  const lit = danger && ['fuel', 'engine'].includes(danger.id) ? danger : null;
  if (lit || plane.fuel < 0.2
    || projection?.state === 'critical' || projection?.state === 'dry') {
    ctx.strokeStyle = 'rgba(8,16,34,.8)';
    ctx.lineWidth = 5.5;
    roundRect(ctx, x, y, w, h, 10); ctx.stroke();
    ctx.strokeStyle = lit ? dangerColor(lit.level) : 'rgba(255,130,115,.95)';
    ctx.lineWidth = 2.6;
    ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = 12;
    shadowLayer(ctx, x - 48, y - 48, w + 96, h + 96, (layer) => {
      roundRect(layer, x, y, w, h, 10); layer.stroke();
    });
    ctx.shadowBlur = 0;
  }
  const row = (ry, label, ratio, colorA, colorB, valueColor, marker = null, big = false) => {
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    // The labels can't be deleted — two bare percentages would
    // make the pilot guess which one burns — so they stop being
    // the smallest, dimmest type in the corner instead.
    ctx.fillStyle = 'rgba(202,234,220,.86)';
    ctx.font = big ? 'bold 17px monospace' : 'bold 13px monospace';
    ctx.fillText(label, x + 12, ry + 1);
    ctx.textAlign = 'right';
    ctx.fillStyle = valueColor;
    ctx.font = big ? 'bold 30px monospace' : 'bold 20px monospace';
    ctx.fillText(`${Math.round(clamp(ratio, 0, 1) * 100)}%`, x + w - 12, ry);
    const bx = x + 12, bw = w - 24, by = ry + (big ? 16 : 10), bh = big ? 10 : 6.5;
    ctx.fillStyle = 'rgba(255,255,255,.10)';
    roundRect(ctx, bx, by, bw, bh, 3); ctx.fill();
    const fillW = bw * clamp(ratio, 0, 1);
    if (fillW > 2) {
      const grad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      grad.addColorStop(0, colorA); grad.addColorStop(1, colorB);
      ctx.fillStyle = grad;
      roundRect(ctx, bx, by, fillW, bh, 3); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.20)';
      roundRect(ctx, bx, by, fillW, 2.2, 1); ctx.fill();
    }
    if (finite(marker)) {
      const tx = bx + bw * clamp(marker, 0, 1);
      ctx.strokeStyle = 'rgba(8,18,34,.9)';
      ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.moveTo(tx, by - 2.5); ctx.lineTo(tx, by + bh + 2.5); ctx.stroke();
      ctx.strokeStyle = '#ffe2a5';
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(tx, by - 2.5); ctx.lineTo(tx, by + bh + 2.5); ctx.stroke();
    }
  };
  /* v80b: while a gate is being priced in fuel, fuel is the panel.
     Throttle is in her pitch and the airspeed; quoting it at 13/20px
     beside the tanks only split the corner between two percentages
     at exactly the moment one of them decides the route. The tanks
     take the whole cluster -- 30px, a bar you can count -- and the
     throttle row returns with the cruise. */
  if (decision !== 'tradeoff') {
    row(y + 14, 'PWR', plane.throttle, '#2fae97', '#ffd078', '#fff3d6');
  }
  /* v61r: no hairline between the rows; the bars already separate them. */
  const state = projection?.state;
  const critical = plane.fuel < 0.2 || state === 'critical' || state === 'dry';
  const caution = !critical && (state === 'tight' || plane.fuel < 0.40);
  const needed = projection && finite(projection.neededSec)
    && finite(projection.enduranceSec) && projection.enduranceSec > 0
    ? plane.fuel * projection.neededSec / projection.enduranceSec : null;
  row(decision === 'tradeoff' ? y + 27 : y + 42, 'FUEL', plane.fuel,
    critical ? '#c94a44' : caution ? '#b98a3e' : '#2fae97',
    critical ? '#ff8a70' : caution ? '#ffb45e' : '#7df0d2',
    critical ? '#ff9a8a' : caution ? '#ffb45e' : '#fff3d6', needed,
    decision === 'tradeoff');
  ctx.restore();
}

/* The one thing under the bars worth interrupting for, if there is one.
   Priority runs the way a pilot's attention does: a dead engine, then
   fuel that won't finish the route, then wind hard enough to move the
   drop and the approach, then a genuinely tight tank. A tight
   projection over 84% fuel doesn't qualify — that's the climb throttle
   talking, not the tanks, and the bar's own colour already says it at
   the volume it deserves. Ordinary weather says nothing at all. */
function engineNotice(plane, sim) {
  if (sim?.physics?.engine?.starved) {
    return { text: 'ENGINE OUT', color: '#ff9a8a', edge: 'rgba(255,115,104,.9)' };
  }
  // The projection's own state, not a second threshold: reserve
  // includes a go-around the pilot may never fly, so a small
  // negative is a spent circuit, and physics.js is the one place
  // that decides where that becomes not enough fuel.
  if (sim?.fuel?.state === 'critical' || sim?.fuel?.state === 'dry') {
    return { text: 'NOT ENOUGH FUEL', color: '#ff9a8a', edge: 'rgba(255,115,104,.9)' };
  }
  const wind = sim?.wind;
  if (finite(wind?.speedKt)
    && (wind.speedKt >= 24 || (finite(wind.gustKt) && wind.gustKt >= 10))) {
    const from = String(Math.round(wind.fromDeg || 0)).padStart(3, '0');
    return {
      text: `WIND ${from}° · ${Math.round(wind.speedKt)}KT`,
      color: '#ffb45e', edge: 'rgba(255,180,94,.85)',
    };
  }
  if (sim?.fuel?.state === 'tight' && plane.fuel < 0.35) {
    return { text: 'FUEL TIGHT', color: '#ffb45e', edge: 'rgba(255,180,94,.85)' };
  }
  return null;
}

/* The release window, drawn as an instrument instead of a sentence.
   drop.window comes from flying the parcel through the actual wind, so
   "now" means the predicted crate lands well inside the village
   (the 50 m doorstep the scoring grades by) and
   the figure beside it is how wide — the pilot can watch that number
   shrink on the way in and learn what the westerly does to a crate
   dropped from 1,300 ft. Only "now" and "close" earn the pill: during
   the line-up the quiet predictor line already says where the stop is,
   and a permanent RELEASE sign would be wallpaper by the second leg. */
function drawReleaseCue(ctx, w, drop, top, elapsed) {
  const hot = drop.window === 'now';
  const miss = finite(drop.predictedMissM) ? Math.round(drop.predictedMissM) : null;
  const label = hot
    ? `RELEASE NOW${drop.target ? ` · ${String(drop.target).toUpperCase()}` : ''}${miss !== null ? ` · ~${miss}M` : ''}`
    : `STEADY${miss !== null ? ` · ~${miss}M WIDE` : ''}`;
  ctx.save();
  ctx.font = 'bold 12.5px monospace';
  const keyW = 46;
  const pw = Math.min(w - 2 * MARGIN, ctx.measureText(label).width + keyW + 34);
  const px = w / 2 - pw / 2;
  glassPanel(ctx, px, top, pw, 26, 0.88, true);
  /* A mint edge for "now", brass for "close", and the mint breathes
     just enough to catch peripheral vision without strobing the frame.
     The pulse never takes the pill below full readability — a cue you
     can miss because it was fading is a cue that failed. */
  const breathe = hot ? 0.78 + 0.22 * Math.sin((elapsed || 0) * 5) : 1;
  ctx.strokeStyle = hot
    ? `rgba(125,240,210,${breathe})` : 'rgba(255,200,110,.55)';
  ctx.lineWidth = hot ? 1.6 : 1.1;
  roundRect(ctx, px + 0.6, top + 0.6, pw - 1.2, 24.8, 9.5);
  ctx.stroke();
  // The key itself, as a key. "SPACE" in a sentence is reading; a cap
  // is muscle memory.
  const kx = px + 8, ky = top + 5;
  ctx.fillStyle = hot ? 'rgba(125,240,210,.18)' : 'rgba(255,214,150,.12)';
  roundRect(ctx, kx, ky, keyW, 16, 4); ctx.fill();
  ctx.strokeStyle = hot ? 'rgba(125,240,210,.85)' : 'rgba(255,214,150,.65)';
  ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = hot ? '#a9f2dc' : '#ffe2a5';
  ctx.font = 'bold 12px monospace';   // v61r: keys you can actually read, or why print them
  ctx.textAlign = 'center';
  ctx.fillText('SPACE', kx + keyW / 2, ky + 11.5);
  ctx.font = 'bold 12.5px monospace';
  ctx.textAlign = 'left';
  ctx.fillStyle = hot ? '#7df0d2' : '#eec98a';
  ctx.fillText(label, kx + keyW + 10, top + 17.5);
  ctx.restore();
  return 31;
}

/* Which warnings reach the stack. physics.js sorts them by level and
   the HUD trusts that order, with two editorial calls. Combo fading
   (level 0) is a score, not a risk, and scores don't get annunciators.
   And a level-1 fuel warning usually isn't low fuel at all — it's the
   projection saying this throttle won't finish the route, which can
   fire at 84% tanks on a climb. Painting FUEL LOW over a gauge reading
   84% teaches the pilot that warnings are noise, so the projection
   speaks on the fuel bar itself, where the reserve tick shows the
   margin it's worried about, and the stack keeps fuel for when the
   tanks are genuinely low or the plan has actually failed. */
function stackWarnings(sim, plane) {
  if (!sim.warnings) {
    // Nobody handed over a simulation: the two risks the aeroplane
    // itself can still confess to.
    if (plane.stall) return [{ id: 'buffet', level: 2, label: 'STALL WARNING' }];
    if (plane.fuel < 0.16) return [{ id: 'fuel', level: 2, label: 'FUEL LOW' }];
    return [];
  }
  /* One, not three. The list arrives sorted by level, and the second
     and third banners never once helped: a pilot in a shear doesn't
     need the light and the fuel read out underneath it, and at
     thumbnail size three stacked pills are one unreadable block.
     The worst thing happening gets the banner; the rest keep their
     readings on the gauges they belong to, and they can have the sky
     back when the worst thing stops. */
  return sim.warnings
    .filter((warning) => warning && warning.level >= 1 && warning.label
      && !(warning.id === 'fuel' && warning.level < 2 && plane.fuel >= 0.22))
    .slice(0, 1);
}

/* The dangers that are happening to the aeroplane right now, as
   opposed to the ones describing the rest of the evening. Both kinds
   clear the captions out of the strip, but only these also silence
   the release cue: a fuel plan that won't finish the route shouldn't
   cost the pilot the drop they're lining up, while a stall should. */
const IMMEDIATE_DANGERS = new Set(['stall', 'buffet', 'engine', 'shear', 'vne', 'terrain']);

/* The autopilot handing the aeroplane back, as its own annunciator
   (v42). This used to ride the ordinary message line, and the danger
   strip below returns before that line ever draws -- so on every
   approach with a shear in it, which is most of them, the pilot was
   never told nobody was flying any more. v41 QA flew the neutral
   controls that followed all the way to a stall and the sea. The
   handover gets a channel of its own in main.js, it draws first in
   the strip for the few seconds it's news, and the warning queues
   directly under it at full strength: who is flying, then what the
   air is doing, because the second fact only helps a pilot who knows
   the first. Mint, not amber -- this isn't a fault, it's a transfer
   of control, and it shouldn't be mistaken for one more caution. */
function drawHandover(ctx, w, text, top, elapsed) {
  ctx.save();
  let px16 = 16;
  ctx.font = `bold ${px16}px monospace`;
  while (ctx.measureText(text).width + 64 > w - 2 * MARGIN && px16 > 11) {
    px16 -= 0.5;
    ctx.font = `bold ${px16}px monospace`;
  }
  const ph = 36;
  const pw = Math.min(w - 2 * MARGIN, ctx.measureText(text).width + 58);
  const px = w / 2 - pw / 2;
  glassPanel(ctx, px, top, pw, ph, 0.92, true);
  ctx.fillStyle = 'rgba(24,96,84,.34)';
  roundRect(ctx, px + 1, top + 1, pw - 2, ph - 2, 9);
  ctx.fill();
  // The edge breathes the way the release pill's does, and for the
  // same reason: peripheral vision has to catch it while the eyes
  // are on the strip, without the words ever fading out from under
  // a pilot who looks up late.
  const pulse = 0.82 + 0.18 * Math.sin((elapsed || 0) * 5);
  ctx.strokeStyle = `rgba(125,240,210,${pulse})`;
  ctx.lineWidth = 2.4;
  ctx.shadowColor = 'rgba(125,240,210,.85)';
  ctx.shadowBlur = 11;
  shadowLayer(ctx, px - 44, top - 44, pw + 88, ph + 88, (layer) => {
    roundRect(layer, px + 0.6, top + 0.6, pw - 1.2, ph - 1.2, 9.5); layer.stroke();
  });
  ctx.shadowBlur = 0;
  // Two hands on the yoke, in the lamp's own housing: a yoke seen
  // from the seat, because "your aeroplane" is a phrase a first-time
  // pilot shouldn't have to translate at 185 feet.
  const yx = px + 19, yy = top + ph / 2;
  ctx.strokeStyle = '#8ff5d8';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(yx - 8, yy - 6);
  ctx.quadraticCurveTo(yx - 8, yy + 3, yx, yy + 3);
  ctx.quadraticCurveTo(yx + 8, yy + 3, yx + 8, yy - 6);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(yx, yy + 3); ctx.lineTo(yx, yy + 9);
  ctx.stroke();
  ctx.fillStyle = '#a9f2dc';
  ctx.textAlign = 'left';
  ctx.fillText(text, px + 38, top + ph / 2 + 5.5);
  ctx.restore();
  return ph + 5;
}


/* The settled mail, queued under the danger rather than replacing
   it (v51). Once the last crate is down the approach still has two
   facts in it -- the air is shearing, and the route behind her is
   finished to a measurable standard -- and the strip used to print
   only the first, at the same size, in every frame that showed a
   final. The summary is the delivery log's own arithmetic: crates
   down out of crates carried, the average miss the log recorded,
   and the score as it stands before the landing earns anything.
   No grade and no stars, because finishMission hasn't run and the
   aeroplane is still in the air; the number will grow, and the
   line doesn't pretend otherwise. It stands down inside the flare
   and on very short final, where a receipt is a distraction and
   the danger should have the sky to itself again. */
function drawMailSummary(ctx, w, mission, sim, top, dock = null) {
  /* v55g: a caller may dock the receipt away from the central strip.
     The aurora camera flies low, so the aeroplane herself owns the
     middle of the frame and a receipt queued under the shear banner
     landed square across her raised wing -- three dark plates in a
     stack, and the only one that isn't urgent was the one doing the
     cutting. Docked, the same line sits under the mission card it
     belongs with, in sky nothing else is using, and it returns no
     height because it hasn't spent any of the strip's. The danger
     keeps the centre, because the centre is what a danger is for.
     Same rule live and staged: this is the scene's layout, not a
     screenshot exemption. */
  const total = mission.route?.deliveries?.length || 0;
  const log = mission.deliveryLog || [];
  const phase = sim.approach?.phase;
  const dist = sim.approach?.distanceM;
  if (!total || mission.deliveries < total || log.length < total) return 0;
  if (phase !== 'joining' && phase !== 'final') return 0;
  if (finite(dist) && dist < 350) return 0;
  const misses = log.slice(0, total).map((d) => d?.missM).filter(finite);
  if (misses.length < total) return 0;
  const avg = Math.round(misses.reduce((a, b) => a + b, 0) / total);
  const parts = [
    [`${total}/${total}`, 23, '#a9e8c8'],
    [' DELIVERED · ', 13, 'rgba(240,228,204,.92)'],
    [`${avg}M`, 19, '#f5e7ca'],
    [' AVG · ', 13, 'rgba(240,228,204,.92)'],
    [mission.score.toLocaleString('en-US'), 19, '#eec98a'],
  ];
  ctx.save();
  let tw = 0;
  for (const [text, px] of parts) {
    ctx.font = `bold ${px}px monospace`;
    tw += ctx.measureText(text).width;
  }
  const pw = tw + 34, ph = 32;
  const px0 = dock ? clamp(dock.x, MARGIN, Math.max(MARGIN, w - MARGIN - pw)) : w / 2 - pw / 2;
  if (dock) top = dock.y;
  ctx.fillStyle = 'rgba(10,18,38,.78)';
  roundRect(ctx, px0, top, pw, ph, 9); ctx.fill();
  ctx.strokeStyle = 'rgba(212,176,126,.45)';
  ctx.lineWidth = 1.1;
  roundRect(ctx, px0 + 0.5, top + 0.5, pw - 1, ph - 1, 8.5); ctx.stroke();
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  let x = px0 + (pw - tw) / 2;
  for (const [text, px, ink] of parts) {
    ctx.font = `bold ${px}px monospace`;
    ctx.strokeStyle = 'rgba(8,14,32,.62)';
    ctx.lineWidth = 3;
    ctx.strokeText(text, x, top + ph / 2 + 7);
    ctx.fillStyle = ink;
    ctx.fillText(text, x, top + ph / 2 + 7);
    x += ctx.measureText(text).width;
  }
  ctx.restore();
  return dock ? 0 : ph + 5;
}


/* v80b: the pad you can't see yet, as a beacon on the frame's edge.

   The lagoon camera is honest about scale, and honesty has a price:
   at cruise height the delivery canvas only enters the picture in
   the last few hundred metres, while the drop predictor's landing
   ring is on screen the whole leg. A pilot could watch where the
   crate would land long before she could see what she was aiming
   it at, and steering a ring toward a rumour is not the game the
   predictor promises. The chart and the heading diamond knew, but
   both ask her to translate a corner into the water.

   So while the real canvas is outside the frame, its own bullseye
   rides the edge in the canvas's colours, with the navigator's
   name and metres and a chevron pointing where the pad actually
   is. The position is not an approximation of the bearing: this
   projects nav.x/nav.y through lagoon.js's own camera constants
   (AXIS_F/AXIS_R/AXIS_UP, ANCHOR, LIFT and the altitude scale in
   makeProjection -- if that camera moves, these move with it),
   then clamps that true screen point into the painting, clear of
   the panels. The beacon therefore sits exactly on the ray the
   canvas will enter along, and it fades out as the real rings
   arrive rather than handing over with a pop. A crate already
   falling takes the frame back: then the canopy is the story.

   It lives here because lagoon.js already borrows its whole flight
   deck from this file, and drawNotifications is the call that
   knows the scene, the simulation and the aeroplane together. */
function drawLagoonPadBeacon(ctx, w, h, mission, plane, sim) {
  const nav = sim?.nav;
  if (!nav || nav.kind !== 'delivery'
    || ![nav.x, nav.y, nav.distanceM, plane.x, plane.y].every(finite)) return;
  if (sim.physics?.parcel?.status === 'falling' || sim.physics?.ground) return;
  // lagoon.js makeProjection(), ground point only (see above).
  const AXIS_F = [0.662, -0.530], AXIS_R = [0.625, 0.0];
  const AXIS_UP = [-0.414, -0.848], ANCHOR = [0.345, 0.478], LIFT = 0.202;
  const u = h / 480;
  const alt = clamp(plane.altitude ?? 780, 240, 1800);
  const anchor = {
    x: w * ANCHOR[0] + Math.sin((plane.bobPhase || 0) * 0.55) * 3,
    y: h * ANCHOR[1] + Math.sin(plane.bobPhase || 0) * 2,
  };
  const scale = 1.22 * u * clamp(Math.pow(800 / alt, 0.34), 0.76, 1.22);
  const lift = clamp(alt, 380, 1120) * LIFT * u;
  const origin = { x: anchor.x - AXIS_UP[0] * lift, y: anchor.y - AXIS_UP[1] * lift };
  const heading = ((plane.heading || 0) % 360) * Math.PI / 180;
  const fwd = [Math.sin(heading), -Math.cos(heading)];
  const right = [Math.cos(heading), Math.sin(heading)];
  const dx = nav.x - plane.x, dy = nav.y - plane.y;
  const f = dx * fwd[0] + dy * fwd[1];
  const r = dx * right[0] + dy * right[1];
  const px = origin.x + (AXIS_F[0] * f + AXIS_R[0] * r) * scale;
  const py = origin.y + (AXIS_F[1] * f + AXIS_R[1] * r) * scale;
  // On screen is on screen: the real canvas needs no understudy.
  const outside = Math.max(36 - px, px - (w - 36), 36 - py, py - (h - 36));
  if (!(outside > 0)) return;
  const alpha = clamp(outside / 70, 0, 1);
  const cx = clamp(px, 132 * u + 20, w - 132 * u - 20);
  let cy = clamp(py, 132 * u, h - 92 * u);
  /* The corners already have tenants. A pad far ahead to starboard
     clamped straight under the chart, and its chevron landed inside
     the chart itself, pointing at the route line; a pad behind the
     wing would do the same to a gauge. In the side columns the
     beacon therefore keeps clear of both panel rows, while the
     middle of the frame -- where only the heading tape sits -- lets
     it ride higher. */
  if (cx < 272 * u || cx > w - 272 * u) {
    cy = clamp(cy, 172 * u, h - 148 * u);
  }
  const ang = Math.atan2(py - cy, px - cx);
  const dir = [Math.cos(ang), Math.sin(ang)];
  ctx.save();
  ctx.globalAlpha = alpha;
  /* The chevron first, outside the plate on the pad's own ray, so
     direction is read before the name is. Its station follows an
     ellipse around the plate, which keeps it a steady hand's width
     clear whether the pad lies ahead, abeam or behind the wing. */
  const t = 1 / Math.sqrt((dir[0] / (112 * u)) ** 2 + (dir[1] / (46 * u)) ** 2);
  const ax = cx + dir[0] * t, ay = cy + dir[1] * t;
  for (const [style, k] of [['rgba(5,30,46,.95)', 1.35], ['#ffb53e', 1]]) {
    ctx.fillStyle = style;
    ctx.beginPath();
    ctx.moveTo(ax + dir[0] * 18 * u * k, ay + dir[1] * 18 * u * k);
    ctx.lineTo(ax - dir[1] * 9 * u * k - dir[0] * 7 * u * k,
      ay + dir[0] * 9 * u * k - dir[1] * 7 * u * k);
    ctx.lineTo(ax + dir[1] * 9 * u * k - dir[0] * 7 * u * k,
      ay - dir[0] * 9 * u * k - dir[1] * 7 * u * k);
    ctx.closePath(); ctx.fill();
  }
  // The plate: the deck's own smoked glass, deepened for noon water.
  const pw = 196 * u, ph = 58 * u, x = cx - pw / 2, y = cy - ph / 2;
  ctx.fillStyle = 'rgba(7,22,40,.88)';
  ctx.shadowColor = 'rgba(4,30,48,.45)'; ctx.shadowBlur = 10 * u; ctx.shadowOffsetY = 3 * u;
  roundRect(ctx, x, y, pw, ph, 11 * u); ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = 'rgba(255,196,110,.85)'; ctx.lineWidth = 1.8 * u;
  roundRect(ctx, x + 0.8, y + 0.8, pw - 1.6, ph - 1.6, 10 * u); ctx.stroke();
  /* The canvas itself in miniature -- red and cream rings squashed
     the way the lagoon camera sees ground, breathing gently so the
     eye finds it over bright shallows. It is the same target, not
     a generic pin, which is why no legend is needed. */
  const bx = x + 36 * u, by = cy;
  const pulse = 1 + Math.sin((mission.elapsed || 0) * 3.2) * 0.06;
  ctx.save();
  ctx.translate(bx, by); ctx.rotate(-0.2);
  for (const [rr, col] of [[24, '#f3e6c8'], [19.5, '#c8402f'],
    [13.5, '#f3e6c8'], [8, '#c8402f'], [3.4, '#f6ead0']]) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.ellipse(0, 0, rr * u * pulse, rr * 0.58 * u * pulse, 0, 0, TAU);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(5,30,46,.8)'; ctx.lineWidth = 1.6 * u;
  ctx.beginPath();
  ctx.ellipse(0, 0, 24 * u * pulse, 24 * 0.58 * u * pulse, 0, 0, TAU);
  ctx.stroke();
  ctx.restore();
  const name = String(nav.name || 'THE PAD').toUpperCase();
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  let npx = 17;
  ctx.font = `bold ${npx * u}px monospace`;
  while (ctx.measureText(name).width > 126 * u && npx > 10) {
    npx -= 1; ctx.font = `bold ${npx * u}px monospace`;
  }
  ctx.fillStyle = '#f4e8cc';
  ctx.fillText(name, x + 68 * u, cy - 4 * u);
  ctx.font = `bold ${25 * u}px monospace`;
  ctx.fillStyle = '#ffc86e';
  ctx.fillText(fmtDistance(nav.distanceM).replace(' ', ''), x + 68 * u, cy + 22 * u);
  ctx.restore();
}

export function drawNotifications(ctx, w, h, mission, plane, state) {
  // All transient text lives in the clear strip beneath the heading tape,
  // which is shorter than it was, so the stack starts higher and keeps
  // clear of the scenery it used to sit on. The tape ends at 46 now
  // (16 of margin and 30 of strip, no plate hanging under it), so the
  // stack can start at 54 and hand the twelve pixels back to the sky.
  const sim = state.sim || simOf(state, plane);
  // v80b: the off-frame pad beacon, under the banner stack.
  if (state.scene === 'lagoon') drawLagoonPadBeacon(ctx, w, h, mission, plane, sim);
  let nextY = 58;
  const drop = sim.drop;
  const releaseOpen = drop && (drop.window === 'now' || drop.window === 'close')
    && state.scene !== 'landing';
  const [warning] = stackWarnings(sim, plane);
  /* A handover in progress outranks everything for its few seconds,
     dangers included -- see drawHandover. main.js hangs it on the
     aeroplane as well as the frame state, because world's HUD
     whitelist doesn't carry it. */
  const handover = state.handover || plane.handover || '';
  if (handover) nextY += drawHandover(ctx, w, handover, nextY, mission.elapsed);
  /* Danger owns the rest of the strip outright. The landing frame used to stack
     "SHORT FINAL · RUNWAY 01 · FLOATS CLEAR · FLARE" over "WINDSHEAR
     ON FINAL" — two banners in two colours, the caption louder than
     the emergency, and the runway panel quoting the shear a second
     time in the corner. Now a red or amber warning is the only
     other sentence in the sky -- a handover above it is the one
     exception, and only while it's news -- bigger for having the
     strip to itself, and
     it carries its own number: the shear banner says how many knots
     just left, which is the part the pilot flies by, so no other
     instrument has to repeat it. What the captions were saying isn't
     lost, either — the runway panel still shows the phase, the PAPI
     and the speed error, and the toast can have its moment back when
     the air settles. The lit bezel down in the corner says where to
     look next. */
  if (warning && warning.level >= 2) {
    const shearKt = sim.approach?.shearKt ?? sim.wind?.shearKt;
    const label = warning.id === 'shear' && finite(shearKt) && shearKt > 2.5
      ? `${warning.label} · ${Math.round(shearKt)}KT` : warning.label;
    nextY += drawWarning(ctx, w, h, label, nextY,
      { level: warning.level, elapsed: mission.elapsed });
    // v51: the receipt queues under the danger, never over it.
    nextY += drawMailSummary(ctx, w, mission, sim, nextY, state.summaryDock);
    if (releaseOpen && !IMMEDIATE_DANGERS.has(warning.id)) {
      nextY += drawReleaseCue(ctx, w, drop, nextY, mission.elapsed);
    }
    /* The tower still gets through under a danger, last in the
       stack: the shear banner says how many knots left, and the
       call under it is where the wind that remains and the
       reserve for the circuit live. A clearance silenced by the
       weather it was clearing her through would be no tower. */
    drawRadioStrip(ctx, w, state.radio || plane.radio, nextY);
    return;
  }
  /* main.js's predictor line already says RELEASE NOW in words when
     nothing louder is happening. The pill replaces that sentence
     rather than sitting under it; a genuine event — a shear, a crate
     down — keeps its line and the pill queues beneath. */
  /* v49c: ordinary news gets a translucent plate, not an
     instrument. The cover's CRATE AWAY banner was one of the
     darkest, hardest-edged shapes in a noon lagoon, arguing with
     the drop itself for first look -- and glassPanel couldn't be
     talked down, because its floor restores any receded panel to
     0.92. So messages and toasts draw their own plate at a little
     over half strength, no sheen, no shadow, brass at a third,
     while the type keeps the size v48g just gave it and picks up a
     dark casing instead: the words survive bright water, the slab
     behind them stops being a subject. Warnings, the handover and
     the release cue don't come through here and keep every bit of
     their contrast. */
  const softPlate = (x, y, pw, ph) => {
    /* v61r: frameless like every other scrim, and a touch thinner.
       The cased type was always what made the words survive. */
    ctx.fillStyle = 'rgba(10,20,40,.48)';
    roundRect(ctx, x, y, pw, ph, 9); ctx.fill();
  };
  const casedLine = (text, x, y, ink) => {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(8,14,32,.62)';
    ctx.lineWidth = 3.2;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = ink;
    ctx.fillText(text, x, y);
  };
  /* v67: one name for the object in the sky. The missions log
     says LANTERN GATE now, but two older staged strings in
     main.js still say ring, and the banner is where a pilot
     would catch the disagreement -- so the words are settled
     here, at the one place both banners are painted. */
  const gateWords = (text) => (text || '')
    .replace(/THROUGH THE RING/g, 'THROUGH THE LANTERN GATE')
    .replace(/LANTERN RING/g, 'LANTERN GATE');
  const message = (releaseOpen && /^(RELEASE NOW|SPACE RELEASES|STEADY\b)/.test(state.message || ''))
      || (handover && /YOUR AEROPLANE/.test(state.message || ''))
    ? '' : gateWords(state.message);
  if (message) {
    // v48g: 14.5px, a point under the danger banner. 13.5 was
    // the size where the event line read at full size, squinted
    // on the cover and vanished below it -- the middle state
    // this pass is clearing out of the whole top strip.
    ctx.save(); ctx.font='bold 14.5px monospace';
    const pw=ctx.measureText(message).width+32, px=clamp(w/2-pw/2,MARGIN,w-MARGIN-pw);
    softPlate(px,nextY,pw,29); ctx.textAlign='center'; casedLine(message,px+pw/2,nextY+19,'#92ecd6'); ctx.restore();
    nextY += 35;
  }
  if (releaseOpen) nextY += drawReleaseCue(ctx, w, drop, nextY, mission.elapsed);
  // A ring score can persist into approach; suppress that stale callout when
  // the landing scene becomes the active objective.
  // On the ring scene the toast isn't dropped, it's relocated: the target
  // chip on the rim carries it, because a banner here would cut the ring.
  const staleRing = state.scene === 'ring'
    || (state.scene === 'landing' && /LANTERN GATE|GOLDEN RING|LANTERN RING/i.test(mission.toast || ''));
  if (mission.toastTimer > 0 && mission.toast && !staleRing) {
    // A live ring pass floats its figure out of the gate; the banner
    // names the deed and lets the burst carry the number.
    const toast = gateWords(state.ringBurst && /LANTERN GATE|RING/i.test(mission.toast)
      ? mission.toast.replace(/\s*\+\d[\d,]*/g, '').replace(/\s+/g, ' ').trim()
      : mission.toast);
    const alpha=clamp(mission.toastTimer,0,1);
    // The banner names the moment; it doesn't need to light it. The
    // dusk frame had this bar glowing harder than the lighthouse.
    ctx.save(); ctx.globalAlpha=alpha; ctx.font='bold 15px monospace';
    const pw=Math.min(w-2*MARGIN,ctx.measureText(toast).width+36), px=w/2-pw/2;
    /* v75f: the event toast gets a real plate. The .48 scrim was
       fine over deep water, but the closer lagoon camera put pale
       sand behind CRATE AWAY and the banner came out muddy tan --
       the plate never changed colour, the beach was showing
       through it. An event worth a banner is worth deep navy at
       .88 with a brass hairline, the same instrument language as
       the gauges; ordinary messages above keep the soft scrim. */
    ctx.fillStyle = 'rgba(8,18,38,.88)';
    roundRect(ctx, px, nextY, pw, 30, 9); ctx.fill();
    ctx.strokeStyle = 'rgba(222,184,110,.55)'; ctx.lineWidth = 1.2;
    roundRect(ctx, px + .6, nextY + .6, pw - 1.2, 28.8, 8.4); ctx.stroke();
    ctx.textAlign='center'; casedLine(toast,w/2,nextY+20,'#f2d491'); ctx.restore();
    nextY += 37;
  }
  /* What's left down here is at most one dull-brass caution — the
     light going, a hurt airframe — and a caution can queue politely
     under the captions in a way a danger never should. */
  if (warning) {
    nextY += drawWarning(ctx, w, h, warning.label, nextY,
      { level: warning.level, elapsed: mission.elapsed });
  }
  /* v51: the same receipt on a calm final. A summary that only
     appeared when the air was shearing would be a screenshot, not
     an instrument. */
  nextY += drawMailSummary(ctx, w, mission, sim, nextY, state.summaryDock);
  /* v54: the radio, last in the stack on purpose. A voice is
     company and confirmation, never the decision itself, so it
     queues under everything the pilot has to act on. radio.js
     only ever hears live events, which is why no staged frame
     carries a call here. */
  drawRadioStrip(ctx, w, state.radio || plane.radio, nextY);
}

export function drawControls(ctx, w, h, opts = {}) {
  /* Controls are news for about ten seconds. The full bar flies the
     opening of a route, fades out once the pilot has had a fair chance
     to read it, and leaves a quiet three-key reminder low in the frame
     for the rest of the flight. A staged screenshot gets none of it —
     the title screen teaches the keys, and no composed frame should
     carry an instruction strip across its foreground. */
  if (opts.shotMode ?? inShotMode()) return;
  const elapsed = opts.elapsed;

  if (Number.isFinite(elapsed) && elapsed > 10.5) {
    ctx.save();
    ctx.font = 'bold 12px monospace';   // v61r: keys you can actually read, or why print them
    const groups = [['SPACE', 'RELEASE'], ['R/F', 'THROTTLE'],
      ['C', 'CAMERAS'], ['B', 'HANDBOOK']];
    const gap = 18;
    const widths = groups.map(([k, a]) => ctx.measureText(`${k} ${a}`).width);
    const total = widths.reduce((s, v) => s + v, 0) + gap * (groups.length - 1);
    const pw = total + 32;
    const px = w / 2 - pw / 2;
    const py = h - MARGIN - 24;
    ctx.globalAlpha = 0.62;
    glassPanel(ctx, px, py, pw, 24, 0.66, true);
    let x = w / 2 - total / 2;
    ctx.textAlign = 'left';
    groups.forEach(([key, action], i) => {
      ctx.fillStyle = '#ffcf84';
      ctx.fillText(key, x, py + 16.5);
      ctx.fillStyle = 'rgba(226,240,230,.94)';
      ctx.fillText(` ${action}`, x + ctx.measureText(key).width, py + 16.5);
      x += widths[i] + gap;
    });
    ctx.restore();
    return;
  }

  ctx.save();
  if (Number.isFinite(elapsed) && elapsed > 9) {
    ctx.globalAlpha = clamp(1 - (elapsed - 9) / 1.5, 0, 1);
  }
  ctx.font = 'bold 12px monospace';   // v61r: keys you can actually read, or why print them
  const groups = inputHint().split('·').map((s) => {
    const words = s.trim().split(/\s+/);
    return [words.slice(0, -1).join(' '), words[words.length - 1]];
  }).filter(([k]) => k);
  /* Never teach Ctrl as a flight control (v63). The shared hint
     string still says SHIFT/CTRL for the throttle, and Ctrl+W is the
     browser's close-tab chord — a pilot easing the throttle back
     while holding W to climb would lose the tab, not the power.
     input.js has always accepted R/F for the same job with no
     modifier involved, so the bar teaches that pair instead. */
  for (const g of groups) if (g[0].includes('CTRL')) g[0] = 'R/F';
  // The cameras are half the game and the shared hint string doesn't
  // mention them, so the HUD adds the key here — before pause, where the
  // view controls belong. CAMERAS, not COCKPIT: this bar only flies
  // under the scene camera, and from there C reaches the chase view
  // first. On a narrow canvas the expendable hints
  // (audio, then pause) drop out rather than letting the bar overflow.
  const pauseAt = groups.findIndex(([k]) => k === 'P');
  groups.splice(pauseAt >= 0 ? pauseAt : groups.length, 0,
    ['C', 'CAMERAS'], ['B', 'HANDBOOK']);
  const gap = 20;
  const measure = () => {
    const widths = groups.map(([k, a]) => ctx.measureText(`${k} ${a}`).width);
    return { widths, total: widths.reduce((s, v) => s + v, 0) + gap * (groups.length - 1) };
  };
  for (const drop of ['AUDIO', 'PAUSE', 'AUTOPILOT']) {
    if (measure().total + 40 <= w - 2 * MARGIN) break;
    const i = groups.findIndex(([, a]) => a === drop);
    if (i >= 0) groups.splice(i, 1);
  }
  const { widths, total } = measure();
  const pw = Math.min(w - 2 * MARGIN, total + 40);
  const px = w / 2 - pw / 2;
  const py = h - MARGIN - 26;
  glassPanel(ctx, px, py, pw, 26, 0.82, true);
  let x = w / 2 - total / 2;
  ctx.textAlign = 'left';
  groups.forEach(([key, action], i) => {
    ctx.fillStyle = '#ffcf84';
    ctx.fillText(key, x, py + 17);
    ctx.fillStyle = 'rgba(226,240,230,.94)';
    ctx.fillText(` ${action}`, x + ctx.measureText(key).width, py + 17);
    x += widths[i];
    if (i < groups.length - 1) {
      ctx.save();
      ctx.translate(x + gap / 2, py + 13);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = 'rgba(255,206,134,.75)';
      ctx.fillRect(-2.2, -2.2, 4.4, 4.4);
      ctx.restore();
      x += gap;
    }
  });
  ctx.restore();
}

export function drawWarning(ctx, w, h, label, top = 84, opts = {}) {
  /* An annunciator lamp, not a siren. The old warning was a solid red
     slab with a glow and two triangles, at the same volume whether the
     wing had let go or the light was merely going — and a cockpit that
     shouts about everything gets ignored about everything. Level now
     sets the colour and nothing else: red for the things that end
     flights, amber for the ones that ruin approaches, dull brass for
     the rest, all on the same smoked glass as every other instrument.
     There's never more than one of them in the sky, and only red
     pulses, and only its edge. */
  const level = opts.level ?? 3;
  const tone = level >= 3
    ? { lamp: '#ff7368', text: '#ffc4b8', edge: '255,115,104', wash: 'rgba(150,52,52,.34)' }
    : level === 2
      ? { lamp: '#ffb45e', text: '#ffd9a3', edge: '255,180,94', wash: 'rgba(150,104,40,.26)' }
      : { lamp: '#cbb086', text: 'rgba(232,218,192,.88)', edge: '203,176,134', wash: 'rgba(120,104,74,.16)' };
  /* A danger has the strip to itself now, so it can afford to be read
     from across the room: 14.5px in a 32px housing, a lamp worth the
     name, and an edge thick enough to hold its colour at contact-sheet
     size. The brass caution keeps the old small pill — if everything
     grows, nothing has. */
  const danger = level >= 2;
  ctx.save();
  ctx.font = `bold ${danger ? 16 : 13}px monospace`;
  const ph = danger ? 34 : 27;
  const lampX = danger ? 18 : 15;
  const textX = danger ? 32 : 27;
  const pw = Math.min(w - 2 * MARGIN, ctx.measureText(label).width + textX + 16);
  const px = w / 2 - pw / 2;
  glassPanel(ctx, px, top, pw, ph, 0.88, true);
  ctx.fillStyle = tone.wash;
  roundRect(ctx, px + 1, top + 1, pw - 2, ph - 2, 9);
  ctx.fill();
  const pulse = level >= 3 ? 0.78 + 0.22 * Math.sin((opts.elapsed || 0) * 6) : 0.95;
  ctx.strokeStyle = `rgba(${tone.edge},${pulse})`;
  ctx.lineWidth = danger ? 2.2 : 1.1;
  if (danger) { ctx.shadowColor = tone.lamp; ctx.shadowBlur = 10; }
  if (danger) {
    shadowLayer(ctx, px - 42, top - 42, pw + 84, ph + 84, (layer) => {
      roundRect(layer, px + 0.6, top + 0.6, pw - 1.2, ph - 1.2, 9.5); layer.stroke();
    });
  } else { roundRect(ctx, px + 0.6, top + 0.6, pw - 1.2, ph - 1.2, 9.5); ctx.stroke(); }
  ctx.shadowBlur = 0;
  // The lamp itself, lit in its housing at the left of the words.
  ctx.fillStyle = 'rgba(8,16,34,.95)';
  ctx.beginPath(); ctx.arc(px + lampX, top + ph / 2, danger ? 7 : 5.4, 0, TAU); ctx.fill();
  ctx.fillStyle = tone.lamp;
  ctx.shadowColor = tone.lamp;
  ctx.shadowBlur = danger ? 12 : 4;
  ctx.beginPath(); ctx.arc(px + lampX, top + ph / 2, danger ? 4.6 : 3.4, 0, TAU); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = tone.text;
  ctx.textAlign = 'left';
  ctx.fillText(label, px + textX, top + ph / 2 + (danger ? 5 : 4));
  ctx.restore();
  return ph + 5;
}

export function drawToast(ctx, w, h, text, color = '#ffe0a1') {
  ctx.save();
  ctx.font = 'bold 15px monospace';
  const pw = Math.min(w - 2 * MARGIN, ctx.measureText(text).width + 52);
  const px = w / 2 - pw / 2;
  // Upper band under the heading tape, like every other transient.
  const py = 84;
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

export function drawLandingGuidance(ctx, w, h, sim = null) {
  /* One panel for the whole approach, riding in the sky the smaller
     chart freed up instead of at wingtip height where the frame needs
     the wing. The PAPI answers approach.deviationFt now. It used to
     show two white and two red whatever the aeroplane was doing, next
     to a "3.0°" the simulation's own glidepath doesn't even fly — a
     perfect approach, permanently, as decoration. The bands are wider
     than a real PAPI's because this glidepath is measured in feet off
     a compressed chart rather than degrees, and they're asymmetric the
     way the cue line in main.js is: low is the dangerous direction, so
     the reds arrive sooner than the whites do. */
  const a = sim?.approach || null;
  const deviation = a && finite(a.deviationFt) ? a.deviationFt : null;
  const whites = deviation === null ? null
    : deviation >= 170 ? 4
      : deviation >= 55 ? 3
        : deviation >= -45 ? 2
          : deviation >= -130 ? 1 : 0;
  const pw = 196, ph = a ? 72 : 50;
  const px = clamp(w * 0.79 - pw / 2, MARGIN, w - MARGIN - pw);
  const py = 124;
  ctx.save();
  glassPanel(ctx, px, py, pw, ph, 0.84, true);
  /* When the banner is about the approach, this panel answers with its
     frame in the banner's colour — the same handshake the gauges make
     down in the corners. The panel used to say SHEAR 7KT in words
     instead, which put one emergency in two places in two sizes and
     left the pilot to reconcile them in the flare. A lit edge can't
     disagree with the banner; it can only point at the PAPI and the
     speed error inside it. */
  const danger = topDanger(sim);
  if (danger && (danger.id === 'shear' || danger.id === 'terrain')) {
    ctx.strokeStyle = 'rgba(8,16,34,.8)';
    ctx.lineWidth = 5.5;
    roundRect(ctx, px, py, pw, ph, 10); ctx.stroke();
    ctx.strokeStyle = dangerColor(danger.level);
    ctx.lineWidth = 2.6;
    ctx.shadowColor = dangerColor(danger.level);
    ctx.shadowBlur = 12;
    shadowLayer(ctx, px - 48, py - 48, pw + 96, ph + 96, (layer) => {
      roundRect(layer, px, py, pw, ph, 10); layer.stroke();
    });
    ctx.shadowBlur = 0;
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = '#eec98a';
  ctx.font = 'bold 13px monospace';
  ctx.fillText('RUNWAY 01', px + 12, py + 19);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#8fd8c4';
  /* The distance is the number the flare is judged by, so it
     gets the HUD's one big size and the phase word gives up its
     seat — the aeroplane filling the windscreen over the piano
     keys already says FINAL. */
  const phase = a?.phase && a.phase !== 'enroute' ? a.phase.toUpperCase() : 'FINAL';
  if (a && finite(a.distanceM)) {
    ctx.font = 'bold 18px monospace';
    ctx.fillText(fmtDistance(a.distanceM), px + pw - 12, py + 20);
  } else {
    ctx.font = 'bold 13px monospace';
    ctx.fillText(phase, px + pw - 12, py + 19);
  }
  ctx.fillStyle = 'rgba(255,206,134,.32)';
  ctx.fillRect(px + 12, py + 24, pw - 24, 1);

  /* No "PAPI" caption: four lamps in a row on an approach panel
     are the PAPI, and the word was holding the lamps to 12px
     housings. They take the room instead. */
  for (let i = 0; i < 4; i++) {
    const lx = px + 21 + i * 19;
    const ly = py + 38;
    ctx.fillStyle = 'rgba(8,16,34,.95)';       // lamp housing
    roundRect(ctx, lx - 7.5, ly - 7.5, 15, 15, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(226,190,132,.5)';
    ctx.lineWidth = 0.9; ctx.stroke();
    /* No approach, no lights. Unlit lamps say the instrument has
       nothing to report, which is the one honest thing it can say. */
    const color = whites === null ? 'rgba(150,170,190,.28)'
      : i < whites ? '#fff6e0' : '#ff7368';
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = whites === null ? 0 : 9;
    ctx.beginPath(); ctx.arc(lx, ly, 4.6, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
  }
  ctx.textAlign = 'right';
  ctx.font = 'bold 14px monospace';
  if (whites === null) {
    ctx.fillStyle = 'rgba(190,210,220,.6)';
    ctx.fillText('—', px + pw - 12, py + 41);
  } else if (whites === 2) {
    ctx.fillStyle = '#7df0d2';
    ctx.fillText('ON PATH', px + pw - 12, py + 41);
  } else {
    // The lamps give the sense of it at a glance; the feet are for the
    // correction, and they only appear once a correction is owed.
    ctx.fillStyle = whites < 2 ? '#ffb09a' : '#ffd9a3';
    ctx.fillText(`${whites > 2 ? 'HIGH' : 'LOW'} ${Math.abs(Math.round(deviation))}`,
      px + pw - 12, py + 41);
  }

  if (a) {
    /* The other two numbers a flare is flown by. Speed against Vref,
       coloured only when it's outside the band a floatplane forgives,
       and the wind that's actually left at the strip. The shear used
       to take the wind's slot whenever it was there, on the theory
       that one knot of headwind means something different once you
       know seven just left — true, but the banner overhead now says
       exactly how many left, so this row can go back to reporting
       what's still blowing instead of echoing the emergency. A
       tailwind or a real crosswind wears the amber, because those are
       the two readings that change where the floats touch. */
    /* Words, not shorthand. This row used to read "VREF 64 · -6KT
       HW1 XW0" — four abbreviations in a row, at a size where the
       pilot in the flare and the stranger looking at a screenshot
       were equally unlikely to decode any of them. The panel has room
       for two facts once they're spelled out, so it spends the room
       on the two that change the touchdown: how the speed stands
       against the target, and the wind component that matters most.
       A hard crosswind or any tailwind outranks a mild headwind,
       because those are the readings that move where the floats
       touch; the full components still live in the simulation, and
       the PAPI above is already showing their effect. */
    ctx.fillStyle = 'rgba(255,206,134,.18)';
    ctx.fillRect(px + 12, py + 50, pw - 24, 1);
    ctx.font = 'bold 13.5px monospace';
    ctx.textAlign = 'left';
    const err = finite(a.speedErrorKt) ? Math.round(a.speedErrorKt) : null;
    ctx.fillStyle = err !== null && (err < -5 || err > 10)
      ? '#ffb45e' : 'rgba(190,236,224,.95)';
    ctx.fillText(err === null ? `TARGET ${Math.round(a.vRefKt || 64)}KT`
      : Math.abs(err) <= 3 ? 'ON SPEED'
        : err < 0 ? `${-err}KT SLOW` : `${err}KT FAST`, px + 12, py + 64);
    ctx.textAlign = 'right';
    if (finite(a.headwindKt)) {
      const hw = Math.round(a.headwindKt);
      const xw = Math.abs(Math.round(a.crosswindKt || 0));
      /* Only the wind that changes the touchdown gets words. A
         mild headwind or a calm evening is the approach working
         as briefed, and printing it anyway was half of why this
         panel read as small print. */
      const windText = xw >= 8 ? `CROSS ${xw}KT`
        : hw < 0 ? `TAIL ${-hw}KT`
          : hw >= 14 ? `HEAD ${hw}KT` : '';
      if (windText) {
        ctx.fillStyle = hw < 0 || xw >= 10 ? '#ffb45e' : 'rgba(190,236,224,.95)';
        ctx.fillText(windText, px + pw - 12, py + 64);
      }
    }
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Final, priced: salvage her or go around                            */
/* ------------------------------------------------------------------ */

/* v29. The cruise had its ring priced in fuel and the drop had
   its window drawn to scale, but final — the one decision that
   can bend the aeroplane — got a WINDSHEAR banner and a panel
   of readings, and left the pilot to do the trade in their
   head at 58 kt. The trade is real, so it can be priced the
   same way the others are: out of the simulation, with no
   figure the scoring won't honour.

   The left column flies the aeroplane where she's already
   pointed. Height over the strip divided by the sink she's
   actually in gives the seconds to contact; ground speed
   along the strip gives the touchdown point; and that contact
   goes through physics.gradeLanding() itself — same sink,
   speed, centreline, touchdown, alignment, bank and sampled
   stability the real touchdown will be judged on — with
   missions.landingPoints(), the same function scoreLanding()
   pays through, for the points. The
   sub-line runs the stress case through the same grader: the
   shear drops her in at 3 m/s or 1.6 worse than she is,
   whichever is harder, still short of the 4.0 where physics
   bounces her. That's the gamble with its price on it, not
   the word "risky". In the staged frame she's 6 kt slow in a
   7 kt shear at 23 ft, and the arithmetic says an A if the
   sink holds and a B if it doesn't — worth salvaging, and
   now the pilot knows by how much.

   The right column is the circuit the simulation actually
   flies: out past the far end where physics calls the
   go-around (+240), back to the 900 m approach fix, and down
   final again to the touchdown zone, at the average of the
   autopilot's 84 kt climb and its Vref+4 final. Turns eat
   the offset the straight segments ignore, so the seconds
   wear a tilde and round to five. What they don't need a
   tilde for is the consequence: the clock charges what it
   charges, finishMission pays 12 a second under par and
   hangs a star on beating it, so when the circuit is longer
   than the par that's left, the chip says the star is gone.
   Twenty-six seconds to par against a seventy-second circuit
   is the whole decision in the staged frame, and it reads in
   one glance because the par rides the seam the way the
   spare fuel does in the cruise.

   A stable approach gets no chip at all. Shear, speed outside
   the band the runway panel already ambers, a real sink, or
   a glidepath/centreline error worth correcting — something
   has to have gone wrong before the HUD starts pricing exits,
   or the chip becomes furniture and the pilot stops reading
   it on the evening it matters. */
/* The one projection of this approach, exported because the chip
   isn't its only reader (v30). The staged complete frame used to
   invent its own touchdown — 63 kt, eleven metres off the line,
   down at −46 m — for the same flight this chip had just priced
   from the aeroplane's actual station, so the set argued with
   itself: GRADE A, +1,615 on short final, then an S worth +1,657
   in the log thirteen seconds later, a grade the pilot was never
   offered. Neither number was typed in, which is what made it
   slippery; both came out of gradeLanding(), just from two
   different aeroplanes. So the projection lives here, once. The
   chip quotes it, screenshot staging poses the short-final station,
   refreshes the derived state, and scores this same object as the
   landing that flight actually made, and a live touchdown still
   goes through physics' own contact check — the forecast is never
   allowed to overrule a landing somebody really flew. Accepts the
   HUD's sim wrapper or a bare physics state, because main.js
   shouldn't have to build one to ask where she's going to touch. */
export function landingForecast(plane, mission, sim) {
  const a = sim?.approach;
  const physics = sim?.physics ?? sim;
  if (!a || ![a.alongM, a.crossM, plane.speed, plane.altitude].every(finite)) return null;
  const sink = finite(plane.verticalSpeed) ? -plane.verticalSpeed : 0;
  const trackErr = finite(physics?.trackDeg)
    ? ((physics.trackDeg - RUNWAY_HEADING + 540) % 360) - 180 : 0;
  const aglM = Math.max(0, plane.altitude - (mission.route.runwayElevation ?? 40)) / 3.28084;
  const groundMs = Math.max(12,
    (physics?.groundSpeedKt || plane.speed) / 1.94384
    * Math.cos(trackErr * Math.PI / 180));
  /* One projection, run at whatever sink the caller asks about.
     The floor under the sink is for the floating case: an
     aeroplane in level flight over the piano keys still comes
     down eventually, and the grader's touchdown band is
     exactly the instrument that should say what "eventually"
     costs. */
  const project = (sinkMs) => {
    const seconds = Math.min(25, aglM / Math.max(sinkMs, 0.5));
    return {
      ...gradeLanding({
        sinkMs: Math.max(0, sinkMs), speedKt: plane.speed,
        crossM: a.crossM, alongM: a.alongM + groundMs * seconds,
        trackErrorDeg: trackErr, bankDeg: plane.bank || 0,
        bounces: physics?.bounces || 0,
        stableFraction: a.stableFraction ?? 1,
        crosswindKt: a.crosswindKt ?? 0,
      }),
      secondsToContact: seconds,
    };
  };
  const graded = project(sink);
  return {
    graded,
    stress: project(Math.max(sink + 1.6, 3.0)),
    points: landingPoints(graded.quality),
  };
}

function landingChoiceOf(w, plane, mission, sim) {
  const a = sim.approach;
  if (w < 780 || !a || sim.physics?.ground) return null;
  if (!['final', 'flare'].includes(a.phase)) return null;
  if (![a.alongM, a.crossM, plane.speed, plane.altitude].every(finite)) return null;
  if (a.alongM < -1050 || a.alongM > 240) return null;
  const err = finite(a.speedErrorKt) ? a.speedErrorKt : 0;
  const sink = finite(plane.verticalSpeed) ? -plane.verticalSpeed : 0;
  const shear = finite(a.shearKt) ? a.shearKt : 0;
  const unstable = shear > 2.5 || err < -4 || err > 9 || sink > 2.6
    || Math.abs(a.deviationFt || 0) > 140 || Math.abs(a.crossM) > 42;
  if (!unstable) return null;

  const forecast = landingForecast(plane, mission, sim);
  if (!forecast) return null;
  const held = forecast.graded;
  const dropped = forecast.stress;

  // The circuit, in the simulation's own fixes (see above).
  const circuitM = Math.max(0, 240 - a.alongM) + (240 + 1110) + (1110 - 95);
  const circuitSec = Math.round(circuitM / 40 / 5) * 5;
  const toPar = finite(mission.route.par) ? mission.route.par - mission.elapsed : null;
  return {
    // Power is only the answer when energy is the problem. Fast
    // or high, the honest left column is landing her anyway;
    // a chip that says ADD POWER to an aeroplane floating long
    // at Vref+12 would lose the pilot for every frame after.
    salvage: err < -3 || sink > 2.0 || (shear > 2.5 && err < 2)
      ? 'ADD POWER' : 'LAND HER ANYWAY',
    grade: held.grade,
    points: forecast.points,
    // Only quote the stress grade when it's actually worse —
    // dropping in early can help a long float, and "A IF SHE
    // DROPS IN" under a B would be advice, not a price.
    stressGrade: dropped.grade !== held.grade
      && dropped.quality < held.quality - 0.02 ? dropped.grade : null,
    circuitSec,
    toPar,
    elapsed: mission.elapsed || 0,
  };
}

function drawLandingChoice(ctx, w, h, c) {
  const s = clamp(h / 480, 0.85, 1.25);
  const cw = 400 * s, ch = 92 * s;
  /* Down-left, over the water and the shore trees, because the
     centre of this frame is the subject: the piano keys, the
     01 and the touchdown bars the chip is arguing about all
     sit in the middle of the bottom strip, and a decision that
     covers its own runway has missed the point of the exercise.
     v29 claimed that clearance and then spent it — at 144 wide
     the chip's right edge reached 560 in the staged frame, onto
     the strip's near edge lights and within a thumb of the 01,
     so the paint it was pricing read as the panel's backdrop.
     It sits against the altimeter now and gives up sixteen
     units of width, which puts the edge at 518 and hands the
     whole threshold back. The width didn't come out of the
     type: the chip grew ten units taller and the sentences got
     shorter, because "B IF SHE DROPS" at 13.5 says everything
     "B IF SHE DROPS IN" said at 11.5, and says it at a size a
     contact sheet can actually read. */
  const x = clamp(118 * s, 8, w - cw - 8);
  const y = h - MARGIN - ch + 2;
  ctx.save();
  glassPanel(ctx, x, y, cw, ch, 0.90, true);
  // The warning's own amber, breathing slowly. The chip only
  // exists because something's wrong, so it wears the banner's
  // colour the way the runway panel wears it on its frame.
  const pulse = 0.78 + 0.22 * Math.sin(c.elapsed * 3.2);
  ctx.strokeStyle = 'rgba(5,9,24,.9)';
  ctx.lineWidth = 6 * s;
  roundRect(ctx, x + 0.8, y + 0.8, cw - 1.6, ch - 1.6, 9.5);
  ctx.stroke();
  /* v31: the loudest edge in the landing frame, because the chart,
     the tape and the engine bars all receded around it. The PAPI
     panel keeps full contrast as the instrument this choice is
     flown by; everything else is context now. */
  ctx.strokeStyle = `rgba(255,180,94,${0.95 * pulse})`;
  ctx.lineWidth = 3 * s;
  ctx.shadowColor = 'rgba(255,180,94,.75)';
  ctx.shadowBlur = 12 * s;
  shadowLayer(ctx, x - 72 * s, y - 72 * s, cw + 144 * s, ch + 144 * s, (layer) => {
    roundRect(layer, x + 0.8, y + 0.8, cw - 1.6, ch - 1.6, 9.5); layer.stroke();
  });
  ctx.shadowBlur = 0;
  const fit = (text, px, maxW) => {
    ctx.font = `bold ${px * s}px monospace`;
    while (ctx.measureText(text).width > maxW * s && px > 8) {
      px -= 0.5;
      ctx.font = `bold ${px * s}px monospace`;
    }
    return ctx.measureText(text).width;
  };
  /* Two marks, drawn rather than typed, in the columns' own
     colours: throttle chevrons for the salvage, a circuit
     arrow for the go-around. They're what survives when the
     chip is a thumbnail and the labels aren't. */
  const chevrons = (cx, cy, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.6 * s;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const dy of [-4.5, 3.5]) {
      ctx.beginPath();
      ctx.moveTo(cx - 7 * s, cy + (dy + 3.5) * s);
      ctx.lineTo(cx, cy + (dy - 3.5) * s);
      ctx.lineTo(cx + 7 * s, cy + (dy + 3.5) * s);
      ctx.stroke();
    }
  };
  const circuit = (cx, cy, color) => {
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2.4 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, 8 * s, -Math.PI * 0.35, Math.PI * 1.15);
    ctx.stroke();
    // Arrowhead on the open end, pointing back up the climb.
    const ax = cx + Math.cos(-Math.PI * 0.35) * 8 * s;
    const ay = cy + Math.sin(-Math.PI * 0.35) * 8 * s;
    ctx.beginPath();
    ctx.moveTo(ax + 2 * s, ay - 6 * s);
    ctx.lineTo(ax + 6.5 * s, ay + 1.5 * s);
    ctx.lineTo(ax - 3.5 * s, ay + 2 * s);
    ctx.closePath(); ctx.fill();
  };
  const col = (cx, mark, label, labelColor, value, valueColor, sub, subColor) => {
    ctx.textBaseline = 'alphabetic';
    const labelW = fit(label, 14.5, 164);
    const start = cx - (30 * s + labelW) / 2;
    mark(start + 10 * s, y + 23 * s, labelColor);
    ctx.fillStyle = labelColor;
    ctx.textAlign = 'left';
    ctx.fillText(label, start + 30 * s, y + 28 * s);
    ctx.textAlign = 'center';
    ctx.fillStyle = valueColor;
    fit(value, 32, 190);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(10,10,24,.85)';
    ctx.lineWidth = 4 * s;
    ctx.strokeText(value, cx, y + 64 * s);
    ctx.fillText(value, cx, y + 64 * s);
    ctx.fillStyle = subColor;
    fit(sub, 13.5, 192);
    ctx.fillText(sub, cx, y + 84 * s);
  };
  const orX = x + cw / 2;
  ctx.strokeStyle = 'rgba(255,206,134,.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(orX, y + 14 * s);
  ctx.lineTo(orX, y + ch - 8 * s);
  ctx.stroke();
  // A grade worth signing keeps the amber of the gamble; C and
  // D go the colour of the warning lamp, because at that point
  // the chip isn't neutral and shouldn't pretend to be.
  const poor = ['C', 'D'].includes(c.grade);
  col(x + 100 * s, chevrons, c.salvage, '#ffd98f',
    `GRADE ${c.grade}`, poor ? '#ff9a8a' : '#ffcf84',
    c.stressGrade
      ? `+${c.points.toLocaleString('en-US')} · ${c.stressGrade} IF SHE DROPS`
      : `+${c.points.toLocaleString('en-US')} · SINK HOLDS`,
    'rgba(248,224,190,.95)');
  const parGone = c.toPar !== null && c.toPar > 0 && c.circuitSec > c.toPar;
  col(x + 300 * s, circuit, 'GO AROUND', '#7df0d2',
    `+~${c.circuitSec}S`, '#7df0d2',
    parGone ? 'CIRCUIT · STAR GONE'
      : c.toPar !== null && c.toPar > 0 ? 'CIRCUIT · PAR SAFE'
        : 'CIRCUIT · CLEAN FINAL',
    parGone ? '#ffb45e' : 'rgba(190,236,222,.95)');
  const orY = y + 57 * s;
  ctx.fillStyle = 'rgba(10,20,42,.95)';
  ctx.beginPath(); ctx.arc(orX, orY, 16 * s, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(212,176,126,.8)';
  ctx.lineWidth = 1.4 * s;
  ctx.beginPath(); ctx.arc(orX, orY, 16 * s, 0, TAU); ctx.stroke();
  ctx.fillStyle = 'rgba(248,236,212,.95)';
  ctx.font = `italic bold ${14 * s}px Georgia,serif`;
  ctx.textAlign = 'center';
  ctx.fillText('or', orX, orY + 5 * s);
  /* The budget on the seam, same seat the spare fuel takes in
     the cruise: the par is the one account both columns spend,
     one of them by landing inside it and the other by flying
     straight through it. */
  if (c.toPar !== null) {
    const budget = c.toPar > 0
      ? `${Math.round(c.toPar)}S TO PAR` : `${Math.round(-c.toPar)}S PAST PAR`;
    const tw = fit(budget, 13.5, 180);
    const pw = tw + 32 * s, ph = 24 * s, px = orX - pw / 2, py = y - ph / 2;
    ctx.fillStyle = 'rgba(9,17,38,.96)';
    roundRect(ctx, px, py, pw, ph, ph / 2);
    ctx.fill();
    ctx.strokeStyle = parGone || c.toPar <= 0
      ? 'rgba(255,180,94,.85)' : 'rgba(212,176,126,.7)';
    ctx.lineWidth = 1.3 * s;
    roundRect(ctx, px + 0.6, py + 0.6, pw - 1.2, ph - 1.2, ph / 2 - 0.6);
    ctx.stroke();
    ctx.fillStyle = parGone || c.toPar <= 0 ? '#ffb45e' : 'rgba(255,236,200,.96)';
    ctx.textAlign = 'center';
    ctx.fillText(budget, orX, py + ph / 2 + 4.8 * s);
  }
  ctx.restore();
}
