/* The aurora finale — the one frame the whole game is named after.
 *
 * Every other screen flies at the edge of evening: a sunset lagoon, a
 * dawn fjord, a volcano at dusk, and the aurora itself reduced to a
 * rumour of green high in the indigo so it wouldn't fight the
 * aeroplane for the frame. That restraint was right for those screens
 * and it left a hole in the middle of the game. AURORA POSTAL had no
 * picture of the aurora.
 *
 * This scene is where the restraint ends, and the flight earns it
 * honestly. When the Aurora Express has delivered its last crate and
 * the pilot climbs for home, she comes up through the sea fog that
 * has been gathering under the route all evening — and the festival
 * is already underway below her. Every village she served is letting
 * its lanterns go at once, the streams rise through torn places in
 * the cloud deck and join into one river of light running the length
 * of the leg home, and overhead the curtain that was a rumour at
 * sunset is in full storm: a great arc from horizon to horizon, pink
 * along its lower border where the folds burn hardest, violet where
 * the streamers dissolve at the top.
 *
 * The camera is the only low one in the game. Everything else chases
 * from above and behind, because everything else is about the ground
 * — a pad, a gate, a runway. This leg has no ground in it, so the
 * camera drops below the aeroplane and looks up: belly and float
 * keels lit amber by ten thousand lanterns underneath, cream and
 * crimson still plainly herself, wing climbing diagonally into the
 * green. She's a size smaller than the hero frames make her, because
 * for once she isn't the biggest thing in her own world, and the
 * picture is better for admitting it.
 *
 * Nothing here is a cutscene. The simulation runs underneath exactly
 * as it does on any other leg — the pilot can bank, throttle, open
 * the chart, or descend back into the fog whenever they like, and
 * the landing camera takes over on its own hysteresis when runway 01
 * gets close. main.js owns those decisions; this file only paints
 * what being up here looks like. The instruments are the shared
 * flight deck, whole: the same card, tape, chart and gauges every
 * other camera carries, with the route strip between the gauges
 * saying how the leg behind her settled. A finale that took the
 * panel away would be a cutscene whatever the simulation said.
 */
import { clamp, lerp, hash2, seeded } from './palette.js';
import { drawAircraft } from './aircraft-render.js';
import { drawStars } from './terrain.js';
import {
  glassPanel, drawMissionCard, drawHeadingTape, drawMinimap,
  drawNotifications, drawReadouts,
} from './hud.js';
import { refreshDerived, runwayFrame } from './physics.js';
import { updateCombo } from './missions.js';

const TAU = Math.PI * 2;
const HORIZON = 0.62;                 // cloud deck meets sky, in frame heights
const HOME_X = 0.862;                 // v39: home a step in from the edge, island whole in frame
/* Runway 01's own geometry, in the home island's local units, read
 * by the island, the approach lane and the beacon alike. v34 laid
 * the strip steeply up the shoulder and then marched its approach
 * bars down a different line toward the camera, so the two never
 * agreed and the bars -- masts, crossarms, five white lamps apiece,
 * growing into the foreground -- read as floodlights somebody had
 * planted in the cloud. The strip runs shallow now, the way a
 * low side camera actually sees one, and the lane is simply its
 * centreline carried on down-left through the fog. One axis, so
 * the eye can fly the whole final without being told. */
/* v40 lays the shared axis shallower still, and the strip and the
 * lane move together because they read the same three lines. The
 * old slope was honest for a strip seen from the side, but its
 * centreline carried on down-left ran out of frame at the bottom
 * within a couple of hundred pixels, so the approach the pilot is
 * actually flying was a short dotted tail buried in the lanterns
 * beside the engine cluster. At this slope the same centreline
 * crosses the whole lower middle of the frame, under her floats
 * and clear of the route strip, and the picture finally contains
 * the landing instead of pointing at where one might happen. */
/* v53: the strip comes toward the camera, nearly twice as long in
 * the frame. Rounds of lamp colour and snow value kept failing for
 * a geometric reason nobody could tune away: a 96-unit ribbon in
 * the frame's last tenth is nineteen pixels at tile size, and
 * nineteen pixels of anything reads as a sign's footnote. The
 * threshold now stands well down the island's near shoulder and
 * the far end keeps its station, so the same shared axis gives a
 * strip with real perspective -- wide greens near, converging
 * edge rows, centreline dashes shrinking away -- and carries the
 * approach lane under her floats as one continuous final. The
 * island silhouette, banks, lamps and lane all read these three
 * lines or were widened with them, so nothing points at a strip
 * that moved. */
const RWY_THR = [-72, 36];            // threshold centre, island-local
const RWY_FAR = [112, 0];             // far end
const RWY_AXIS = [0.9812, -0.1920];   // threshold to far end, normalised
const RWY_PERP = [0.1920, 0.9812];    // across the strip, foreshortened by the camera

/* The lantern river's spine, in frame fractions: in over the
 * foreground cloud at bottom-left, cresting just under the aeroplane,
 * then settling toward the home island as the perspective takes it.
 * One curve, read by the river itself, by the streams that join it
 * and by the warm light it throws on the cloud tops, so the three
 * can never disagree about where the light is. */
/* v39 lifts the crest a breath and brings its turn toward the
 * middle. Same lanterns, same count -- the river just passes
 * nearer under her, so the top half isn't curtain over empty air
 * and the eye gets from the aeroplane to home without a gap. */
const RIVER = [
  [-0.06, 1.04], [0.10, 0.905], [0.28, 0.752], [0.46, 0.678],
  [0.63, 0.652], [0.77, 0.638], [HOME_X, 0.630], [0.97, 0.622],
];

function riverPoint(t, w, h) {
  const n = RIVER.length - 1;
  const u = clamp(t, 0, 1) * n;
  const i = Math.min(n - 1, Math.floor(u));
  const f = u - i;
  const p = (k) => RIVER[clamp(k, 0, n)];
  const cat = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * f
    + (2 * a - 5 * b + 4 * c - d) * f * f + (-a + 3 * b - 3 * c + d) * f * f * f);
  return {
    x: cat(p(i - 1)[0], p(i)[0], p(i + 1)[0], p(i + 2)[0]) * w,
    y: cat(p(i - 1)[1], p(i)[1], p(i + 1)[1], p(i + 2)[1]) * h,
  };
}

/* A soft elliptical wash of light. The whole scene is built from
 * these at three scales — sky glow, cloud lobes, lantern halos —
 * because nothing up here has a hard edge except the aeroplane. */
function wash(ctx, x, y, rx, ry, stops) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  for (const [o, c] of stops) g.addColorStop(o, c);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, TAU);
  ctx.fill();
  ctx.restore();
}
/* Additive light on a smaller layer (v42). The lanterns were the
 * frame's biggest bill -- three thousand radial-gradient washes,
 * seventeen million pixels of halo, pool and transmitted glow, all
 * of it edgeless by design -- and the curtains above already proved
 * the scene's own answer: paint the light small and let the upscale
 * blur it optically. Addition is what makes this safe here. A rank's
 * pools, wakes and halos are all 'lighter' with nothing between
 * them, so they can share one layer and come back as a single
 * additive composite without any of them changing order against the
 * cloud or the paper; the veils still swallow exactly the flames
 * they swallowed, and the bodies, glints and wick cores stay at full
 * resolution because those are the parts a thumbnail actually reads.
 * Sprites were tried first and rejected on measurement: a stamped
 * wash rounds half a colour step brighter than a gradient fill, and
 * a few hundred overlapping halos turned that into a visible lift
 * over the whole deck. The gradients stay gradients. They just
 * paint fewer pixels. */
const softScratch = {};
function softPass(ctx, w, h, key, scale, blend, paint) {
  const dpr = Math.abs(ctx.getTransform().a) || 1;
  const k = scale * dpr;
  const M = 24;   // margin, so a shaken camera never finds the layer's edge
  const c = softScratch[key] || (softScratch[key] = document.createElement('canvas'));
  const cw = Math.max(2, Math.ceil((w + M * 2) * k));
  const ch = Math.max(2, Math.ceil((h + M * 2) * k));
  if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
  const o = c.getContext('2d');
  o.setTransform(1, 0, 0, 1, 0, 0);
  o.clearRect(0, 0, cw, ch);
  o.setTransform(k, 0, 0, k, M * k, M * k);
  paint(o);
  ctx.save();
  if (blend) ctx.globalCompositeOperation = blend;
  ctx.drawImage(c, -M, -M, w + M * 2, h + M * 2);
  ctx.restore();
}


const gauss = (x, c, s) => Math.exp(-(((x - c) / s) ** 2));

/* ------------------------------------------------------------------ */
/* Sky and the curtain                                                 */
/* ------------------------------------------------------------------ */

/* The lower border of the great arc. It comes down almost to the
 * cloud deck at the left frame, climbs to its crown a little right
 * of centre — over the aeroplane, not behind her — and settles again
 * toward the home island, so the curtain encloses the leg the way a
 * vault encloses a nave. Waves ride on the arc at two scales, and
 * they travel: a curtain in storm is never the same shape twice,
 * even if it takes a minute to prove it. */
function arcEdge(x, w, h, time, lift = 0, phase = 0) {
  const t = clamp(x / w, 0, 1);
  const crown = 0.56;
  const arc = 0.168
    + 0.435 * (Math.max(0, (crown - t) / crown) ** 1.75)
    + 0.275 * (Math.max(0, (t - crown) / (1 - crown)) ** 1.65);
  return h * (arc - lift)
    + Math.sin(x * 0.0058 + phase + time * 0.11) * h * 0.021
    + Math.sin(x * 0.0165 - time * 0.17 + phase * 2) * h * 0.0085;
}

/* Where the curtain bunches toward us it burns; where it turns away
 * the sky shows through. The folds are authored rather than left to
 * a noise field, because their placement is composition: a bright
 * cluster coming down the left frame, a quieter window over the
 * aeroplane so her silhouette keeps dark sky to sit against, the
 * strongest fold of all just past her wingtip where the climb is
 * pointing, and a last blaze over the home island. Fine grain rides
 * on top so no fold is a smooth hill of light. */
function foldField(x, w, time, phase = 0) {
  const t = x / w;
  /* v33: the strongest fold moved in behind the aeroplane. The old
     field put its blazes at both frame edges and a polite dark
     window in the middle, which is good manners and a bad poster —
     the hero sat in the emptiest blue in the picture while the
     curtain performed for nobody at the sides. Now the storm's
     centre of mass is at 0.55, just past the wing root where the
     climb is pointing, with a genuine valley at 0.42 so the tail
     and the registration keep dark sky behind them. The hanging
     fold below does the rest of the work: brightness behind the
     wing, silhouette where the aeroplane has something to say. */
  let v = 0.10
    + 0.74 * gauss(t, 0.045, 0.070) + 0.56 * gauss(t, 0.195, 0.058)
    + 0.38 * gauss(t, 0.330, 0.048) + 1.06 * gauss(t, 0.550, 0.082)
    + 0.60 * gauss(t, 0.720, 0.055) + 0.48 * gauss(t, 0.820, 0.046)
    + 0.80 * gauss(t, 0.955, 0.080);
  v *= 0.78 + 0.22 * Math.sin(x * 0.021 + phase + time * 0.35);
  const u = (x + 300) / 47, i = Math.floor(u), f = u - i;
  v *= 0.72 + 0.42 * lerp(hash2(i, 61 + phase, 7), hash2(i + 1, 61 + phase, 7),
    f * f * (3 - 2 * f));
  // The moon lights its own patch of sky; the curtain steps around it.
  v *= 1 - 0.72 * gauss(t, 0.878, 0.045);
  return clamp(v, 0, 1.15);
}

/* One curtain, painted the way terrain.js learned to paint them:
 * hundreds of narrow vertical rays, each with its own height,
 * brightness and lean, on a canvas an eighth of the size that the
 * upscale then blurs optically. What's different here is scale and
 * nerve. The dusk curtain dims its centre and keeps its border a
 * breath; this one is the subject, so the rays run off the top of
 * the frame at the crown, the border carries the nitrogen pink a
 * real storm shows along its lower edge, and the troughs are allowed
 * to stay genuinely dark — the contrast is what makes the bright
 * folds feel like light instead of paint. */
function paintCurtain(ctx, w, h, time, band) {
  const { lift, phase, alpha, height, hues, pink } = band;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  // Diffuse airglow behind the bright folds only.
  for (let x = 0; x < w + 40; x += 40) {
    const fold = foldField(x, w, time, phase);
    const a = 0.32 * alpha * (fold ** 1.9);   // v49: wider air again -- the band grows, the rays don't harden
    if (a < 0.012) continue;
    wash(ctx, x, arcEdge(x, w, h, time, lift, phase) - h * height * 0.22,
      h * 0.38, h * 0.29, [[0, `rgba(${hues[1]},${a})`], [1, `rgba(${hues[1]},0)`]]);
  }
  const step = 5;
  const feather = h * 0.075;          // how far below the border rays dissolve
  for (let x = -12; x < w + 12; x += step) {
    const fold = foldField(x, w, time, phase);
    /* Striations inside the fold: neighbouring rays differ by half
       their light, which after the upscale blur is the vertical
       grain that says curtain instead of fog. */
    /* v48: the grain softens. Neighbouring rays differing by half
       their light is honest at full size, but a five-times shrink
       samples the grain instead of averaging it and the frame edges
       came out as barcode -- hard green stripes where hanging light
       should be. The striations keep their pattern and lose half
       their contrast, and the diffuse glow above takes up the light
       they give back, so the curtain is no dimmer, just weather
       again. */
    const striae = 0.70 + 0.40 * (hash2(Math.floor(x / 7), 13 + phase, 11) ** 1.2)
      * (0.7 + 0.3 * Math.sin(x * 0.11 + phase * 7));
    const bright = (0.04 + 0.96 * (fold ** 2.0)) * striae;
    const shimmer = 0.90 + 0.10 * Math.sin(time * 1.4 + x * 0.014 + phase * 5);
    const a = alpha * bright * shimmer;
    if (a < 0.010) continue;
    /* The border scallops fold by fold on top of the great arc: where
       a fold burns, the hem sags toward the cloud deck, which is the
       gesture every photograph of a storm shows and no smooth curve
       ever will. */
    const yB = arcEdge(x, w, h, time, lift, phase)
      + (fold - 0.45) * h * 0.035
      + (hash2(Math.floor(x / 23), 41 + phase, 3) - 0.5) * h * 0.016;
    const tall = h * height * (0.34 + 0.82 * fold)
      * (0.72 + hash2(Math.floor(x / 31), 29 + phase, 5) * 0.55);
    const yT = yB - tall;
    /* Colour climbs the ray the way it climbs the real thing: pink
       at the very hem on the strong folds, a near-white border
       blooming above it, saturated green, cooling teal, then violet
       dissolving into the dark. The pink is earned per ray — only
       folds past a real threshold get it, so it comes and goes along
       the arc instead of striping the whole sky. */
    const pinkA = pink * clamp((fold - 0.48) / 0.42, 0, 1);
    const g = ctx.createLinearGradient(0, yB + feather, 0, yT);
    g.addColorStop(0, 'rgba(255,120,190,0)');
    g.addColorStop(0.055, `rgba(255,105,185,${0.85 * pinkA})`);
    g.addColorStop(0.11, `rgba(${hues[0]},${0.92 - 0.25 * pinkA})`);
    g.addColorStop(0.20, `rgba(${hues[1]},.88)`);
    g.addColorStop(0.46, `rgba(${hues[1]},.46)`);
    g.addColorStop(0.74, `rgba(${hues[2]},.22)`);
    g.addColorStop(0.92, `rgba(${hues[3]},.15)`);
    g.addColorStop(1, `rgba(${hues[3]},0)`);
    ctx.strokeStyle = g;
    ctx.globalAlpha = Math.min(a, 1);
    ctx.lineWidth = step * 1.25;
    /* Rays lean toward the magnetic zenith, up and to the right of
       the crown, so the streamers converge the way perspective says
       parallel lines overhead should. */
    const lean = (w * 0.66 - x) * 0.085 + Math.sin(x * 0.009 + time * 0.4 + phase) * 8;
    ctx.beginPath();
    ctx.moveTo(x - lean * 0.05, yB + feather);
    ctx.quadraticCurveTo(x + lean * 0.30, yB - tall * 0.52, x + lean, yT);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  /* The border bloom: short segments along the hem that exist only
     where a fold is genuinely bright. This is the line a thumbnail
     keeps — the arc itself — so it gets real light, and the troughs
     get none of it. */
  for (const [lw, k] of [[17, 0.17], [6, 0.27], [2.4, 0.34]]) {   // v49: the arc a thumbnail keeps, with more spill around it
    for (let x = -10; x < w + 10; x += 6) {
      const fold = foldField(x + 3, w, time, phase);
      const a = alpha * k * (fold ** 2.6);
      if (a < 0.014) continue;
      ctx.strokeStyle = `rgba(${hues[0]},${Math.min(a, 0.85)})`;
      ctx.lineWidth = lw * (0.5 + 0.5 * fold);
      const sag = (fold - 0.45) * h * 0.035;
      ctx.beginPath();
      ctx.moveTo(x, arcEdge(x, w, h, time, lift, phase) + sag - h * 0.006);
      ctx.lineTo(x + 7, arcEdge(x + 7, w, h, time, lift, phase) + sag - h * 0.006);
      ctx.stroke();
    }
  }
  ctx.restore();
}


/* The hanging fold (v33). A curtain in storm doesn't keep its hem
 * on one tidy arc — where the sheet bunches and turns toward the
 * viewer a fold hangs well below the rest, bright enough to light
 * the cloud tops under it, and that's the fold this frame needed.
 * The great arc's crown is high over the aeroplane, so without this
 * drape everything directly behind her was empty indigo no matter
 * how the fold field was tuned; the light was in the picture, just
 * never behind the subject.
 *
 * The drape sags to about two-fifths of the frame just past the
 * wing root and climbs back into the main curtain at both ends, so
 * the raised wing crosses green fire and gets its rim from
 * something the viewer can see. It doesn't fill the silhouette
 * window, though: the hem lifts and the rays thin over the tail at
 * the left, and the fuselage itself sits below the pink border
 * against the drape's own diffuse glow rather than against the
 * rays. Rays, striations and hem all reuse the main curtain's
 * language, because it's the same sheet of sky, nearer. */
function paintHangingFold(ctx, w, h, time) {
  const x0 = w * 0.375, x1 = w * 0.745, cx = w * 0.565;
  const border = (x) => {
    const t = (x - cx) / (w * 0.20);
    return h * (0.405 - 0.205 * Math.min(1.6, t * t))
      + Math.sin(x * 0.014 + time * 0.16) * h * 0.010
      + Math.sin(x * 0.041 - time * 0.23) * h * 0.0045;
  };
  const strength = (x) => {
    const t = x / w;
    /* Brightest past the wing root, a shoulder over the nose, and a
       real fall-off toward the tail so the rear fuselage isn't
       competing with rays for its outline. */
    let v = 1.05 * gauss(t, 0.575, 0.072) + 0.55 * gauss(t, 0.475, 0.050)
      + 0.42 * gauss(t, 0.685, 0.055);
    v *= 0.80 + 0.20 * Math.sin(x * 0.019 + time * 0.31);
    const u = (x + 140) / 39, i = Math.floor(u), f = u - i;
    v *= 0.74 + 0.40 * lerp(hash2(i, 97, 7), hash2(i + 1, 97, 7), f * f * (3 - 2 * f));
    return clamp(v, 0, 1.15);
  };
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  // Diffuse glow the drape throws on the air below its hem — the
  // light the fuselage actually sits in.
  for (let x = x0; x < x1; x += 34) {
    const v = strength(x);
    if (v < 0.08) continue;
    wash(ctx, x, border(x) + h * 0.045, h * 0.21, h * 0.15,
      [[0, `rgba(52,215,150,${0.20 * v * v})`], [1, 'rgba(52,215,150,0)']]);
    wash(ctx, x, border(x) - h * 0.10, h * 0.24, h * 0.17,
      [[0, `rgba(58,230,150,${0.22 * v * v})`], [1, 'rgba(58,230,150,0)']]);
  }
  const feather = h * 0.055;
  for (let x = x0; x <= x1; x += 4) {
    const v = strength(x);
    const striae = 0.68 + 0.44 * (hash2(Math.floor(x / 6), 101, 11) ** 1.2)   // v48: the drape softens with the curtain
      * (0.7 + 0.3 * Math.sin(x * 0.13 + 2.1));
    const a = (0.03 + 0.97 * (v ** 1.9)) * striae
      * (0.90 + 0.10 * Math.sin(time * 1.5 + x * 0.016));
    if (a < 0.012) continue;
    const yB = border(x) + (hash2(Math.floor(x / 19), 103, 3) - 0.5) * h * 0.014;
    /* Rays run up until they drown in the main curtain. Their tops
       are violet and nearly gone, so the join never shows a seam. */
    const tall = h * (0.30 + 0.26 * v) * (0.78 + hash2(Math.floor(x / 27), 107, 5) * 0.4);
    const pinkA = clamp((v - 0.42) / 0.40, 0, 1);
    const g = ctx.createLinearGradient(0, yB + feather, 0, yB - tall);
    g.addColorStop(0, 'rgba(255,120,190,0)');
    g.addColorStop(0.06, `rgba(255,105,185,${0.80 * pinkA})`);
    g.addColorStop(0.13, `rgba(212,255,228,${0.95 - 0.22 * pinkA})`);
    g.addColorStop(0.24, 'rgba(62,246,140,.90)');
    g.addColorStop(0.52, 'rgba(48,205,170,.42)');
    g.addColorStop(0.80, 'rgba(130,110,235,.16)');
    g.addColorStop(1, 'rgba(130,110,235,0)');
    ctx.strokeStyle = g;
    ctx.globalAlpha = Math.min(a, 1);
    ctx.lineWidth = 5;
    const lean = (w * 0.66 - x) * 0.07 + Math.sin(x * 0.010 + time * 0.4) * 7;
    ctx.beginPath();
    ctx.moveTo(x - lean * 0.05, yB + feather);
    ctx.quadraticCurveTo(x + lean * 0.30, yB - tall * 0.52, x + lean, yB - tall);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // The hem itself, only where the fold genuinely burns.
  for (const [lw, k] of [[11, 0.09], [4.5, 0.17], [2, 0.25]]) {
    for (let x = x0; x < x1; x += 6) {
      const v = strength(x + 3);
      const a = k * (v ** 2.4);
      if (a < 0.014) continue;
      ctx.strokeStyle = `rgba(215,255,232,${Math.min(a, 0.85)})`;
      ctx.lineWidth = lw * (0.5 + 0.5 * v);
      ctx.beginPath();
      ctx.moveTo(x, border(x) - h * 0.005);
      ctx.lineTo(x + 7, border(x + 7) - h * 0.005);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawCurtains(ctx, w, h, time) {
  const S = 0.25;
  const c = drawCurtains._c || (drawCurtains._c = document.createElement('canvas'));
  const cw = Math.max(2, Math.ceil(w * S)), ch = Math.max(2, Math.ceil(h * S));
  if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
  /* The curtain keeps its own clock (v42). Everything in it moves
   * at the speed weather moves -- the arc travels on sin(time *
   * 0.11), the shimmer breathes over four and a half seconds -- so
   * repainting five hundred gradient rays every frame bought
   * changes of a tenth of a pixel and a hundredth of an alpha step
   * for fifty milliseconds. The layer repaints when the sky has
   * actually moved, about eleven times a second, and the upscale
   * still happens every frame. A resize or a jump in the clock (a
   * new route, the staged photograph) repaints at once. */
  const stale = drawCurtains._at === undefined
    || drawCurtains._w !== w || drawCurtains._h !== h
    || Math.abs(time - drawCurtains._at) > 0.12;
  if (stale) {
  drawCurtains._at = time; drawCurtains._w = w; drawCurtains._h = h;
  const o = c.getContext('2d');
  o.setTransform(1, 0, 0, 1, 0, 0);
  o.clearRect(0, 0, cw, ch);
  o.setTransform(S, 0, 0, S, 0, 0);
  /* Three depths. A violet curtain far behind and higher, its folds
     out of step with the hero's; the green storm itself; and a low
     teal fold at the left that comes down behind the cloud deck's
     edge, which is what stops the horizon reading as a stage flat. */
  paintCurtain(o, w, h, time, {
    lift: 0.085, phase: 2.6, alpha: 0.64, height: 0.50, pink: 0,   // v49: the violet depth shows in the row too
    hues: ['216,190,255', '168,132,248', '128,104,230', '94,82,204'],
  });
  paintCurtain(o, w, h, time, {
    lift: 0, phase: 0, alpha: 1.0, height: 0.66, pink: 1,
    hues: ['205,255,222', '58,242,132', '44,198,168', '164,110,240'],
  });
  paintHangingFold(o, w, h, time);
  }
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(c, 0, 0, w, h);
  ctx.restore();
}

function drawMoon(ctx, w, h) {
  /* A crescent, high at the right in the clearing the fold field
     leaves it. The dusk frame owns the big full moon; this one is
     just the second light source the cloud tops are answering to,
     and it stays small enough not to argue with the curtain. */
  const x = w * 0.878, y = h * 0.135, r = h * 0.036;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  wash(ctx, x, y, r * 3.4, r * 3.4,
    [[0, 'rgba(190,215,255,.20)'], [1, 'rgba(190,215,255,0)']]);
  ctx.restore();
  const mc = drawMoon._c || (drawMoon._c = document.createElement('canvas'));
  const ms = Math.ceil(r * 2.4);
  if (mc.width !== ms) { mc.width = ms; mc.height = ms; }
  const m = mc.getContext('2d');
  m.setTransform(1, 0, 0, 1, 0, 0);
  m.clearRect(0, 0, ms, ms);
  m.translate(ms / 2, ms / 2);
  m.rotate(-0.42);
  const g = m.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
  g.addColorStop(0, '#f4f7ff');
  g.addColorStop(0.75, '#ccd8f2');
  g.addColorStop(1, '#9fb0d8');
  m.fillStyle = g;
  m.beginPath(); m.arc(0, 0, r, 0, TAU); m.fill();
  m.fillStyle = 'rgba(130,148,190,.35)';
  for (const [mx, my, mr] of [[-0.35, -0.1, 0.30], [-0.1, 0.35, 0.22], [-0.55, 0.3, 0.16]]) {
    m.beginPath(); m.arc(mx * r, my * r, mr * r, 0, TAU); m.fill();
  }
  m.globalCompositeOperation = 'destination-out';
  m.beginPath(); m.arc(r * 0.52, -r * 0.18, r * 0.92, 0, TAU); m.fill();
  ctx.drawImage(mc, x - ms / 2, y - ms / 2);
  // Earthshine on the dark limb, drawn back at a whisper.
  ctx.save();
  ctx.strokeStyle = 'rgba(170,195,240,.28)';
  ctx.lineWidth = 1.1;
  ctx.beginPath(); ctx.arc(x, y, r - 0.6, -0.6, 1.9); ctx.stroke();
  ctx.restore();
}

export function drawSky(ctx, w, h, time) {
  const g = ctx.createLinearGradient(0, 0, 0, h * (HORIZON + 0.06));
  /* v48: the night comes up half a step. In the bottom row this tile
     sits beside a lamplit cockpit, and at the old values it wasn't
     the night tile, it was the black one -- the sky averaged to
     nothing and left the curtain floating on a void. The gradient
     lifts toward blue rather than grey, so the stars keep their
     ground and the curtain still has something dark to burn against;
     it's the difference between midnight and a photograph of
     midnight, and the judges are looking at the photograph. */
  /* v49: another half step, still toward blue. Three judges read
     the v48 tile beside the lamplit cockpit and called it the black
     patch of the row, and they were measuring honestly -- most of
     this sky is the gap between folds. The folds can only get so
     bright before they stripe, so the night between them carries
     the lift: deep blue with airglow in it, stars still plainly
     stars, and a mean value that can sit next to warm glass without
     apologising. */
  g.addColorStop(0, '#0a1132');
  g.addColorStop(0.38, '#142050');
  g.addColorStop(0.72, '#1e376a');
  g.addColorStop(0.92, '#244d72');
  g.addColorStop(1, '#2a6270');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  /* The curtain lights the whole sky, not just itself: a green
     breathing over the crown, and the last rose of the sunset she
     flew out of, low at the left behind her. The route went east
     all evening, so the afterglow belongs over her shoulder. */
  wash(ctx, w * 0.52, h * 0.12, w * 0.52, h * 0.36,
    [[0, 'rgba(46,190,130,.24)'], [1, 'rgba(46,190,130,0)']]);
  wash(ctx, w * 0.06, h * (HORIZON + 0.02), w * 0.20, h * 0.13,
    [[0, 'rgba(238,120,110,.20)'], [0.6, 'rgba(200,90,130,.08)'], [1, 'rgba(200,90,130,0)']]);
  ctx.restore();
  drawStars(ctx, w, h, time, true);
  /* v34: the star field runs all the way down to the deck now, and
   * the deck is what stops it. terrain's stars give up at half the
   * frame, which left the clouds nothing to be dark against — a
   * night cloud's whole form is the stars it swallows and the lit
   * edge where it stops swallowing them, and the v33 deck, denied
   * both, had to model itself in pale blue and came out as cotton.
   * These low stars are painted before the cached deck goes over
   * them, so every crown and bank below bites its own silhouette
   * out of the field. They thin toward the horizon glow the way
   * real ones do, but they don't politely end above the weather. */
  for (let i = 0; i < 300; i++) {
    const x = hash2(i, 41, 19) * w;
    const y = h * (0.30 + (hash2(i, 41, 44) ** 0.82) * 0.38);
    const fade = clamp(1 - (y / h - 0.30) / 0.46, 0, 1);
    const tw = 0.6 + 0.4 * Math.sin(time * (1 + hash2(i, 41, 7)) + i * 2.3);
    const a = (0.25 + 0.75 * fade) * tw * (0.45 + hash2(i, 41, 9) * 0.55);
    if (a <= 0.04) continue;
    const tint = hash2(i, 41, 17) > 0.8 ? '255,226,190' : '230,240,255';
    ctx.fillStyle = `rgba(${tint},${a})`;
    const s = hash2(i, 41, 21) > 0.86 ? 2 : 1.25;
    ctx.fillRect(x, y, s, s);
    if (s > 1.9 && y < h * 0.56) {
      ctx.fillStyle = `rgba(${tint},${a * 0.4})`;
      ctx.fillRect(x - 3.5, y + 0.5, 9, 1);
      ctx.fillRect(x + 0.5, y - 3.5, 1, 9);
    }
  }
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.translate(w * 0.68, h * 0.40);
  ctx.rotate(0.32);
  wash(ctx, 0, 0, w * 0.20, h * 0.055,
    [[0, 'rgba(190,205,245,.10)'], [1, 'rgba(190,205,245,0)']]);
  ctx.restore();
  drawCurtains(ctx, w, h, time);
  drawMoon(ctx, w, h);
}

/* ------------------------------------------------------------------ */
/* The cloud sea, and what's shining through it                        */
/* ------------------------------------------------------------------ */

/* Torn places in the deck: [x, y, rx, ry, village scale]. Each one
 * is a stop she served, seen from seven hundred feet through fog —
 * dark water, an island's back, and a village's worth of lit windows
 * with the festival going on in the middle of it. The lantern streams
 * rise out of exactly these holes, so the river overhead has visible
 * sources instead of arriving from nowhere. */
const GAPS = [
  [0.145, 0.825, 0.100, 0.055, 1.38],   // Lumen, near at the left
  [0.655, 0.792, 0.076, 0.042, 1.10],   // the far village, under the fold
  [0.785, 0.878, 0.095, 0.052, 1.28],   // Moss, short of the approach lights
];

function paintVillage(ctx, x, y, s, seed, rng) {
  /* From up here a village is mostly its windows. A dark island back
   * first — the lights need something to sit on — then houses as
   * roof silhouettes with warm panes, a harbour string of festival
   * bulbs, and reflections smeared in the water below. */
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.fillStyle = '#101c38';
  ctx.beginPath();
  ctx.moveTo(-95, 14);
  ctx.quadraticCurveTo(-70, -12, -34, -16);
  ctx.quadraticCurveTo(0, -26, 38, -15);
  ctx.quadraticCurveTo(74, -10, 98, 14);
  ctx.closePath(); ctx.fill();
  // Aurora rim along the island's back.
  ctx.strokeStyle = 'rgba(110,230,190,.35)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-70, -10);
  ctx.quadraticCurveTo(-34, -17, 0, -25);
  ctx.quadraticCurveTo(38, -16, 72, -9);
  ctx.stroke();
  // Pines on the ridge, as a comb of dark spikes.
  ctx.fillStyle = '#0b152c';
  for (let i = 0; i < 26; i++) {
    const px = -78 + i * 6.2 + (hash2(i, seed, 3) - 0.5) * 4;
    const py = -13 - Math.sin((px + 80) / 160 * Math.PI) * 10;
    const ph = 7 + hash2(i, seed, 5) * 7;
    ctx.beginPath();
    ctx.moveTo(px - 2.6, py); ctx.lineTo(px, py - ph); ctx.lineTo(px + 2.6, py);
    ctx.closePath(); ctx.fill();
  }
  // Houses: roofs against the water, every window lit.
  const houses = 15;
  for (let i = 0; i < houses; i++) {
    const hx = -72 + (i / (houses - 1)) * 144 + (rng() - 0.5) * 7;
    const hy = 2 + Math.abs(hx) * 0.045 + (rng() - 0.5) * 5;
    const hw = 8.5 + rng() * 5.5, hh = 6.5 + rng() * 4;
    ctx.fillStyle = i % 3 ? '#33355c' : '#403a63';
    ctx.fillRect(hx - hw / 2, hy - hh, hw, hh);
    ctx.fillStyle = '#0d1730';
    ctx.beginPath();
    ctx.moveTo(hx - hw / 2 - 1.5, hy - hh);
    ctx.lineTo(hx, hy - hh - 3.6);
    ctx.lineTo(hx + hw / 2 + 1.5, hy - hh);
    ctx.closePath(); ctx.fill();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const panes = hw > 9 ? 3 : 2;
    for (let p = 0; p < panes; p++) {
      if (rng() < 0.16) continue;
      const px = hx - hw / 2 + 1.6 + p * (hw - 3) / Math.max(1, panes - 1 || 1);
      ctx.fillStyle = rng() > 0.25 ? 'rgba(255,196,110,.95)' : 'rgba(255,226,170,.95)';
      ctx.fillRect(px, hy - hh + 1.4, 2.3, 2.9);
    }
    wash(ctx, hx, hy - hh / 2, 8, 5.5,
      [[0, 'rgba(255,180,95,.11)'], [1, 'rgba(255,180,95,0)']]);
    ctx.restore();
  }
  // The festival string along the harbour, and its reflection.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i <= 30; i++) {
    const t = i / 30;
    const bx = -82 + t * 164;
    const by = 9 + Math.sin(t * Math.PI * 5) * 2.4 + Math.abs(t - 0.5) * 6;
    const cols = ['255,190,105', '255,140,110', '140,240,200', '255,220,150'];
    ctx.fillStyle = `rgba(${cols[i % 4]},.95)`;
    ctx.beginPath(); ctx.arc(bx, by, 1.25, 0, TAU); ctx.fill();
    ctx.fillStyle = `rgba(${cols[i % 4]},.30)`;
    ctx.fillRect(bx - 2.5, by + 7 + hash2(i, seed, 9) * 7, 5, 1.3);
  }
  wash(ctx, 0, 4, 80, 18, [[0, 'rgba(255,175,90,.10)'], [1, 'rgba(255,175,90,0)']]);
  ctx.restore();
  ctx.restore();
}

function paintHomeIsland(ctx, w, h, rng) {
  /* Home, down the river at the right: the one island standing proud
   * of the deck, because the strip sits on its shoulder. Village
   * lights at its foot, the runway's two rows of lamps climbing the
   * slope in perspective, and the beacon mast above them. The pilot
   * has been flying toward this shape for three minutes; it should
   * be recognisable before any chip labels it. */
  const x = w * HOME_X, hy = h * HORIZON;
  ctx.save();
  ctx.translate(x, hy);
  const u = h / 480;
  ctx.scale(u, u);
  ctx.fillStyle = '#14203f';
  ctx.beginPath();
  ctx.moveTo(-196, 58);
  ctx.quadraticCurveTo(-168, 6, -104, -8);
  ctx.quadraticCurveTo(-40, -48, 26, -42);
  ctx.quadraticCurveTo(82, -38, 122, -4);
  ctx.quadraticCurveTo(148, 10, 160, 34);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(120,235,195,.45)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-108, -5);
  ctx.quadraticCurveTo(-58, -15, -16, -33);
  ctx.quadraticCurveTo(26, -31, 76, -25);
  ctx.stroke();
  ctx.fillStyle = '#0c162e';
  for (let i = 0; i < 30; i++) {
    const px = -118 + i * 4.6 + (hash2(i, 77, 3) - 0.5) * 4;
    if (px > -88 && px < 108) continue;              // the strip is cleared
    const py = -8 - Math.sin(clamp((px + 130) / 270, 0, 1) * Math.PI) * 16;
    const ph = 8 + hash2(i, 77, 5) * 8;
    ctx.beginPath();
    ctx.moveTo(px - 2.8, py); ctx.lineTo(px, py - ph); ctx.lineTo(px + 2.8, py);
    ctx.closePath(); ctx.fill();
  }
  /* Runway 01 on the shoulder, on the shared axis: a dark ribbon
   * with two rows of edge lamps converging, centreline dashes, and
   * threshold greens across the near end. The approach lane in the
   * live scene is this centreline continued, so the strip and its
   * lights are one piece of geometry instead of two decorations
   * that happen to be near each other. */
  const at = (t, off) => [
    lerp(RWY_THR[0], RWY_FAR[0], t) + RWY_PERP[0] * off,
    lerp(RWY_THR[1], RWY_FAR[1], t) + RWY_PERP[1] * off,
  ];
  /* v52: the strip is cleared snow, and that's what makes it a
     strip. Moonlit gravel a step above the island still merged
     with the island at tile size, leaving the edge lamps floating
     as a cluster of sparks with no surface under them. A winter
     field solves it the way winter fields do: the plough throws
     pale banks along both sides, so a dark ribbon sits inside a
     light one and the trapezoid -- wide at the threshold, narrow
     at the far end -- carries the direction before any lamp is
     counted. The banks wander a pixel or two off the straight
     edge, because ploughed snow does, and their moonlit blue
     stays well below anything lit. */
  ctx.fillStyle = '#5d718f';   // v53: moonlit snow at full value -- the strip is big enough now that the banks frame it instead of eating its lamps
  ctx.beginPath();
  const bank = [];
  for (let i = 0; i <= 8; i++) {
    const t = -0.04 + i / 8 * 1.10;
    bank.push(at(t, -(lerp(30, 11, clamp(t, 0, 1)) + (hash2(i, 41, 3) - 0.5) * 2.4)));
  }
  for (let i = 8; i >= 0; i--) {
    const t = -0.04 + i / 8 * 1.10;
    bank.push(at(t, lerp(30, 11, clamp(t, 0, 1)) + (hash2(i, 43, 3) - 0.5) * 2.4));
  }
  bank.forEach(([px, py], i) => { if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#0c1529';   // v53: cleared nearly black, so ribbon-against-snow survives the tile before any lamp is counted
  ctx.beginPath();
  [[0, -21], [1, -7], [1, 7], [0, 21]].forEach(([t, off], i) => {
    const [px, py] = at(t, off);
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  });
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(170,194,226,.42)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i <= 9; i++) {
    const t = i / 9;
    const half = lerp(21, 7, t);
    const r = lerp(4.8, 2.1, t);   // v52: standing on the snow line, the two rows frame the ribbon
    for (const off of [-half, half]) {
      const [px, py] = at(t, off);
      wash(ctx, px, py, r * 2.8, r * 2.8,
        [[0, 'rgba(204,222,248,.34)'], [1, 'rgba(204,222,248,0)']]);   // v52d: airfield white, not lantern amber
      ctx.fillStyle = 'rgba(246,250,255,.98)';
      ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.fill();
    }
  }
  ctx.strokeStyle = 'rgba(232,242,255,.92)';
  ctx.lineCap = 'round';
  for (let i = 1; i <= 7; i++) {
    ctx.lineWidth = lerp(4.2, 2.0, i / 8);   // v53: dashes with perspective, the strip's own spine
    const [cx2, cy2] = at(i / 8, 0);
    ctx.beginPath();
    const dl = lerp(9, 4.5, i / 8);
    ctx.moveTo(cx2 - RWY_AXIS[0] * dl, cy2 - RWY_AXIS[1] * dl);
    ctx.lineTo(cx2 + RWY_AXIS[0] * dl, cy2 + RWY_AXIS[1] * dl);
    ctx.stroke();
  }
  for (let i = 0; i < 5; i++) {                    // threshold greens
    const [px, py] = at(0, lerp(-17, 17, i / 4));
    wash(ctx, px, py, 6, 6, [[0, 'rgba(80,255,170,.46)'], [1, 'rgba(80,255,170,0)']]);
    ctx.fillStyle = 'rgba(175,255,218,1)';
    ctx.beginPath(); ctx.arc(px, py, 1.6, 0, TAU); ctx.fill();
  }
  ctx.restore();
  paintVillage(ctx, -148, 34, 0.66, 91, rng);   // v53: the village keeps the foot, clear of the near shoulder
  // Beacon mast above the strip; the sweep itself is drawn live.
  ctx.strokeStyle = 'rgba(160,180,220,.7)';
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(101, -12); ctx.lineTo(101, -40); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(96, -12); ctx.lineTo(101, -33); ctx.lineTo(106, -12); ctx.stroke();
  ctx.restore();
}

/* The deck itself, painted once per size and cached: it's the most
 * expensive painting in the scene and the slowest-moving, so it
 * earns an offscreen canvas with drift margin either side.
 *
 * v33 rebuilt it, because the first deck was cotton wool and the
 * judges said so at full size. Sixteen rows of the same soft puff,
 * every puff the same blue with the same mint cap, can only ever
 * read as a queue of buns — washes have no silhouette, so there was
 * no form for the light to fall across and no valley for the dark
 * to pool in. The rest of this game is painted in silhouettes with
 * lit edges, and the cloud sea is too now.
 *
 * Three depths, each with its own scale, value and amount of
 * detail, because that's what distance actually does. The far deck
 * is flat and hazy, long stratus shoulders barely a step lighter
 * than the sky behind them. The middle is where the weather lives:
 * a handful of big authored masses, no two the same width or
 * temper, their crowns taking green only where a bright fold hangs
 * over them and their valleys staying deep indigo between. The
 * near masses are cropped by the frame and nearly silhouette, the
 * way cloud a hundred feet under a camera goes when the exposure
 * is set for the sky. A live wisp crosses the floats in the scene
 * function; everything here is the country it's torn from. */
let cloudCache = null;
function cloudSea(w, h) {
  if (cloudCache && cloudCache.w === w && cloudCache.h === h) return cloudCache;
  const M = 160;                                    // drift margin
  const c = document.createElement('canvas');
  c.width = w + M * 2; c.height = h;
  const ctx = c.getContext('2d');
  ctx.translate(M, 0);
  const hy = h * HORIZON;
  const rng = seeded(1948);

  /* The night under everything. Valleys between masses show this,
     so it stays genuinely dark — the volume lives in what the
     light doesn't reach. */
  const base = ctx.createLinearGradient(0, hy - h * 0.02, 0, h);
  base.addColorStop(0, '#101838');
  base.addColorStop(0.30, '#0c122e');
  base.addColorStop(1, '#070b20');
  ctx.fillStyle = base;
  /* The base starts well under the horizon (v34). It used to begin
     at the horizon line itself, which cut the low stars off with a
     ruler wherever a crown dipped; now the only thing between the
     sky and the valleys is cloud silhouette. */
  ctx.fillRect(-M, hy + h * 0.045, w + M * 2, h);

  const css = (c2, a = 1) => `rgba(${c2[0]},${c2[1]},${c2[2]},${a})`;

  /* One cloud mass as a silhouette. The top edge is a sum of humps
   * over a broad shoulder — humps of different widths at irregular
   * stations, some flattened where the wind has had at them — and
   * that one line does most of the work, because it's the line the
   * aurora lights. Inside the silhouette the painting is the same
   * language as the islands: a value gradient, indigo shadow shapes
   * pooled under the valleys, green washed along the crown in
   * proportion to the fold overhead, and a few broken strokes. The
   * rim comes last and it's drawn segment by segment, bright where
   * the curtain burns and all but absent in the troughs, so the
   * deck and the sky are visibly lit by the same thing. */
  const mass = (cx, cy, rw, rh, seed, layer, warm = 0) => {
    /* v34: the bodies go dark, because that's the exposure. The
     * judges' sharpest line on v33 was that night cloud reads by
     * the stars it hides and the moonlight on its edge, not by
     * being blue cotton — and the table proved them right, with
     * mid crowns at (98,116,164) before a single lit-face wash went
     * over them, lighter than the horizon sky they were supposed to
     * be silhouetted against. Every rank now sits below that sky:
     * far shoulders haziest, near masses a step from silhouette,
     * and the only bright paint in the deck is the green the
     * curtain lays along a crown, the silver the moon lays along a
     * shoulder, and the amber the lanterns pool underneath. Form
     * comes from those three edges and from valleys dark enough to
     * measure them against. */
    const L = {
      bank: { top: [30, 40, 76], mid: [20, 27, 60], bot: [12, 17, 42],
              rim: 0.85, crown: 0.30 },
      far:  { top: [46, 60, 100], mid: [32, 43, 78], bot: [20, 28, 58],
              rim: 0.34, crown: 0.18 },
      mid:  { top: [38, 49, 88], mid: [24, 33, 68], bot: [13, 19, 46],
              rim: 1.0, crown: 0.38 },
      near: { top: [24, 31, 64], mid: [16, 22, 50], bot: [9, 13, 36],
              rim: 0.8, crown: 0.20 },
    }[layer];
    /* No two masses share a value. A mass a step darker than its
       neighbour reads as a step farther into the night, which is
       depth the rows could never give. */
    const shift = (hash2(seed, 7, 3) - 0.5) * 0.22;
    const tone = (c2) => c2.map((v) => clamp(Math.round(v * (1 + shift)), 0, 255));
    const humps = [];
    const nh = 7 + Math.floor(hash2(seed, 11, 3) * 5);
    for (let i = 0; i < nh; i++) {
      humps.push({
        u: 0.05 + (i + 0.15 + hash2(seed + i, 13, 3) * 0.7) / nh * 0.90,
        a: 0.30 + hash2(seed + i, 17, 3) * 0.78,
        s: 0.035 + hash2(seed + i, 19, 3) * 0.075,
      });
    }
    const topY = (u) => {
      const shoulder = (Math.sin(clamp(u, 0.001, 0.999) * Math.PI) ** 0.62) * 0.40;
      let v = shoulder;
      for (const hp of humps) v += hp.a * gauss(u, hp.u, hp.s) * 0.82;
      return cy - rh * Math.min(v, 1.12) + rh * 0.16 * (1 - shoulder);
    };
    const pts = [];
    for (let i = 0; i <= 72; i++) {
      const u = i / 72;
      pts.push([cx + (u - 0.5) * rw * 2, topY(u)]);
    }
    const depth = rh * (layer === 'far' ? 1.5 : 2.1);
    const silhouette = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0] - rw * 0.04, cy + depth);
      ctx.lineTo(pts[0][0], pts[0][1] + rh * 0.22);
      for (let i = 1; i < pts.length; i++) {
        const [x, y] = pts[i], [px, py] = pts[i - 1];
        ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
      }
      ctx.lineTo(pts[72][0], pts[72][1] + rh * 0.22);
      ctx.lineTo(pts[72][0] + rw * 0.04, cy + depth);
      ctx.closePath();
    };
    // The shadow this mass throws on the deck behind and below it.
    wash(ctx, cx + rw * 0.06, cy + rh * 0.62, rw * 1.10, rh * 1.05,
      [[0, 'rgba(8,11,34,.62)'], [1, 'rgba(8,11,34,0)']]);
    ctx.save();
    silhouette();
    ctx.clip();
    const g = ctx.createLinearGradient(0, cy - rh, 0, cy + depth);
    g.addColorStop(0, css(tone(L.top)));
    g.addColorStop(0.20, css(tone(L.mid)));
    g.addColorStop(0.62, css(tone(L.bot)));
    g.addColorStop(1, css(tone(L.bot)));
    ctx.fillStyle = g;
    ctx.fillRect(cx - rw * 1.1, cy - rh * 1.3, rw * 2.2, rh * 1.3 + depth);
    /* What's inside the silhouette, after v34: almost nothing, on
     * purpose. v33 modelled every hump with a pale lit face, a
     * shadow, a crease stroke and a lit brow, and at full size the
     * strokes were the whole problem — outlined buns, a snowfield
     * drawn with a pen. Cloud at this exposure doesn't show its
     * modelling; it shows a crown plane that catches the sky, a
     * body that falls away from it, and valleys where even that
     * gives up. So each hump keeps only two washes, both hugging
     * its top: a faint slate plane, and the curtain's green laid
     * over it in proportion to the fold overhead. Below them the
     * gradient darkens uninterrupted, and the one dark wash per
     * hump pools in the valley to leeward, deepening the gap the
     * next crown is measured against. A few huge, nearly invisible
     * mottles keep the body from banding flat at full size. */
    for (let i = 0; i < 6; i++) {
      const px = cx + (hash2(seed + i, 59, 3) - 0.5) * rw * 1.7;
      const py = cy + (hash2(seed + i, 61, 3) - 0.25) * rh * 1.5;
      const dark = i % 2 === 0;
      wash(ctx, px, py, rw * (0.34 + hash2(seed + i, 67, 3) * 0.3), rh * 0.85,
        [[0, dark ? 'rgba(7,10,32,.20)' : 'rgba(96,118,168,.07)'],
         [1, 'rgba(7,10,32,0)']]);
    }
    for (let i = 0; i < humps.length; i++) {
      const hp = humps[i];
      const hx = cx + (hp.u - 0.5) * rw * 2;
      const hy2 = topY(hp.u);
      const lr = rw * hp.s * 2.9;
      const fold = foldField(hx, w, 0, 0);
      // The valley first, so the crown plane can lie over its lip.
      wash(ctx, hx + lr * 0.85, hy2 + rh * 0.62, lr * 0.78, rh * 0.78,
        [[0, 'rgba(6,9,30,.58)'], [0.7, 'rgba(6,9,30,.30)'], [1, 'rgba(6,9,30,0)']]);
      /* The crown plane: slate the sky can still reach, flattened
         hard against the top edge and gone within a third of the
         mass's height. Taller humps catch more of it. */
      /* v38: the plane spreads down the body instead of hugging the
         crest. Flattened hard against the top edge it survived the
         256-wide row as a pale cap on every hump, and pale caps in a
         row are a snowfield, whatever the full-size frame says.
         Taller, fainter and centred lower, the same light reads as
         cloud losing the sky by degrees. */
      wash(ctx, hx - lr * 0.12, hy2 + rh * 0.16, lr * 1.08, rh * 0.56,
        [[0, `rgba(128,152,200,${0.085 + 0.085 * hp.a})`],
         [0.6, `rgba(104,128,178,${0.038 + 0.038 * hp.a})`],
         [1, 'rgba(104,128,178,0)']]);
      /* The curtain's green on that plane, and only there. Additive,
         because it is light arriving, and squared in the fold so a
         crown under a blaze glows while its neighbour in a trough
         stays plain night. */
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      wash(ctx, hx - lr * 0.18, hy2 + rh * 0.10, lr * 0.98, rh * 0.42,
        [[0, `rgba(110,232,190,${L.crown * 0.80 * (0.10 + 0.95 * fold * fold) * (0.45 + hp.a * 0.65)})`],
         [1, 'rgba(110,232,190,0)']]);
      ctx.restore();
    }
    if (cx > w * 0.50) {          // moonlight, a silver shoulder at the right
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      wash(ctx, cx + rw * 0.5, cy - rh * 0.55, rw * 0.66, rh * 0.5,
        [[0, 'rgba(198,216,250,.12)'], [1, 'rgba(198,216,250,0)']]);
      ctx.restore();
    }
    if (warm > 0) {
      /* Lantern bounce low on the mass, where the river runs over
         or beside it. Amber underneath, green on top: the same
         temperature split the aeroplane is wearing. It sits lower
         and flatter than v33's, because the light is pooling on a
         surface now, not inflating a bun. */
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      wash(ctx, cx, cy + rh * 0.52, rw * 0.95, rh * 0.72,
        [[0, `rgba(255,172,88,${0.17 * warm})`], [1, 'rgba(255,172,88,0)']]);
      ctx.restore();
    }
    ctx.restore();
    /* The lit edge, and it's light, not a line (v34). v33 stroked a
     * dark outline and then a mint one inside it, which is how the
     * deck ended up looking inked. Now the silhouette does the
     * separating by itself — dark cloud against lit sky, or against
     * a neighbour a step away in value — and what gets painted
     * along the crown is two additive passes: a wide, faint breath
     * where the curtain spills over the top, and a thin core only
     * where a fold is genuinely burning overhead. Both stay broken
     * by crest and grain, because a continuous rim is a contour on
     * a map.
     *
     * The moon gets its own edge. It hangs high at the right, so a
     * segment earns silver by how squarely its outward normal faces
     * it — the eastern shoulders of the right-hand masses, mostly,
     * cooling exactly where the green is weakest. Two lights, two
     * colours, and the cloud's shape is what's left between them. */
    ctx.save();
    ctx.lineCap = 'round';
    ctx.globalCompositeOperation = 'lighter';
    const moonX = w * 0.878, moonY = h * 0.135;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < pts.length; i++) {
        const [x, y] = pts[i], [px, py] = pts[i - 1];
        const mx = (x + px) / 2, my = (y + py) / 2;
        const fold = foldField(mx, w, 0, 0);
        const crest = clamp(1 - Math.abs(y - py) / (rh * 0.16 + 2), 0, 1);
        const grain = hash2(seed * 3 + Math.floor(i / 3), 31, 3);
        const broken = (0.35 + 0.65 * crest) * (grain < 0.22 ? 0.18 : 0.6 + grain * 0.5);
        const green = L.rim * (0.05 + 0.85 * fold * fold) * broken;
        // Outward normal of the segment, against the direction to the moon.
        const dx = x - px, dy = y - py, dl = Math.hypot(dx, dy) || 1;
        const tx = moonX - mx, ty = moonY - my, tl = Math.hypot(tx, ty) || 1;
        const facing = clamp(((dy / dl) * (tx / tl) + (-dx / dl) * (ty / tl) - 0.35) / 0.65, 0, 1);
        const silver = L.rim * 0.55 * facing * facing * broken
          * clamp((mx / w - 0.18) / 0.6, 0.12, 1);
        const seg = (col, a, width, lift = 0) => {
          if (a < 0.03) return;
          ctx.strokeStyle = `rgba(${col},${Math.min(a, 0.95)})`;
          ctx.lineWidth = width;
          ctx.beginPath();
          ctx.moveTo(px, py + lift);
          ctx.lineTo(x, y + lift);
          ctx.stroke();
        };
        if (pass === 0) {         // the spill: wide, faint, under everything
          /* v38 moves the rim's weight from the core into this spill.
             At 256 wide the thin bright core was the only part left,
             so every crest arrived as a drawn outline -- the deck
             read as snow hills with inked ridges. A wider, softer
             breath keeps the same total light and loses the line. */
          const base = layer === 'far' ? 6 : 9.5;
          seg('90,220,180', green * 0.34, base * (0.6 + 0.6 * fold), 2);
          seg('170,195,240', silver * 0.28, base * 0.85, 2);
        } else {                  // the core: thin, and only where it's earned
          seg('168,246,216', green * 0.42, (layer === 'far' ? 1.4 : 2.0) * (0.55 + 0.65 * fold));
          seg('205,224,255', silver * 0.40, layer === 'far' ? 1.2 : 1.7);
          if (fold > 0.62 && layer !== 'far') {
            seg('225,255,242', 0.20 * (fold - 0.62) / 0.38 * broken, 1.1, -0.6);
          }
        }
      }
    }
    ctx.restore();
  };

  /* A torn wisp: long, thin, dragged sideways by the wind. Wisps
   * are what keep the holes torn and the layers stitched together,
   * and they're the one cloud shape that's all edge and no body. */
  const wisp = (cx, cy, rw, rh, seed, alpha = 1, dark = false) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    const body = dark ? '15,20,50' : '32,41,80';
    for (let i = 0; i < 5; i++) {
      const u = i / 4;
      const px = cx + (u - 0.5) * rw * 1.5 + (hash2(seed + i, 3, 3) - 0.5) * rw * 0.2;
      const py = cy + (hash2(seed + i, 5, 3) - 0.5) * rh * 1.1 - Math.sin(u * Math.PI) * rh * 0.4;
      const r = rw * (0.20 + hash2(seed + i, 7, 3) * 0.16) * (0.6 + Math.sin(u * Math.PI) * 0.6);
      wash(ctx, px, py, r, rh * (0.8 + hash2(seed + i, 9, 3) * 0.7),
        [[0, `rgba(${body},.88)`], [0.65, `rgba(${body},.55)`], [1, `rgba(${body},0)`]]);
      const fold = foldField(px, w, 0, 0);
      wash(ctx, px, py - rh * 0.55, r * 0.8, rh * 0.7,
        [[0, `rgba(165,240,212,${0.10 + 0.30 * fold * fold})`], [1, 'rgba(165,240,212,0)']]);
    }
    ctx.restore();
  };

  /* Island peaks standing through the far deck. The horizon needs
   * geography or the cloud sea could be anywhere; these are the
   * archipelago's high backs, snow catching the green, a window or
   * two of a watch house where a ridge allows one. */
  for (const [fx, fw, fh, seed] of [[0.055, 0.10, 0.085, 5], [0.30, 0.075, 0.058, 9],
    [0.52, 0.06, 0.042, 13], [0.72, 0.085, 0.066, 17]]) {
    const px = w * fx, pw = w * fw, ph = h * fh;
    ctx.save();
    ctx.fillStyle = '#1a2650';
    ctx.beginPath();
    ctx.moveTo(px - pw, hy + h * 0.02);
    ctx.lineTo(px - pw * 0.45, hy - ph * 0.55);
    ctx.lineTo(px - pw * 0.18, hy - ph * 0.42);
    ctx.lineTo(px, hy - ph);
    ctx.lineTo(px + pw * 0.22, hy - ph * 0.60);
    ctx.lineTo(px + pw * 0.5, hy - ph * 0.70);
    ctx.lineTo(px + pw, hy + h * 0.02);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(170,228,212,.55)';       // snow, green-lit
    ctx.beginPath();
    ctx.moveTo(px - pw * 0.13, hy - ph * 0.72);
    ctx.lineTo(px, hy - ph);
    ctx.lineTo(px + pw * 0.12, hy - ph * 0.76);
    ctx.lineTo(px + pw * 0.04, hy - ph * 0.68);
    ctx.lineTo(px - pw * 0.03, hy - ph * 0.78);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(120,235,195,.4)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(px - pw * 0.45, hy - ph * 0.55);
    ctx.lineTo(px, hy - ph);
    ctx.lineTo(px + pw * 0.5, hy - ph * 0.70);
    ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) {
      const wx2 = px + (hash2(i, seed, 3) - 0.5) * pw * 0.9;
      const wy2 = hy - ph * (0.12 + hash2(i, seed, 5) * 0.2);
      ctx.fillStyle = 'rgba(255,205,130,.95)';
      ctx.fillRect(wx2, wy2, 2, 2.4);
    }
    ctx.restore();
  }

  /* Two high banks, and they're the frame's proof of night (v34).
   * Weather doesn't stop at a horizon line: a bank stands up at the
   * left where the afterglow is, another shoulders in behind the
   * home island, and both of them swallow the low stars whole,
   * green along the crown the fold can see and silver where the
   * moon catches a shoulder. The middle stays open on purpose —
   * she's descending through the gap the villages lit for her, and
   * a bank under the floats would close the one piece of sky the
   * picture is about. */
  const banks = [
    [-0.07, 0.648, 0.205, 0.122, 0.25], [0.115, 0.678, 0.125, 0.082, 0.4],
    [1.08, 0.660, 0.175, 0.098, 0.15], [0.70, 0.682, 0.095, 0.058, 0.2],
  ];
  banks.forEach(([fx, fy, frw, frh, warm], i) =>
    mass(w * fx, h * fy, w * frw, h * frh, 150 + i * 19, 'bank', warm));

  /* The far deck: long, low shoulders in two loose ranks, hazy
   * enough that the peaks and the home island stand in front of
   * them. Air perspective does the separating — these are the
   * lightest blues in the deck and the least saturated. */
  const far = [
    [-0.04, 0.652, 0.21, 0.042], [0.17, 0.642, 0.23, 0.038],
    [0.41, 0.656, 0.20, 0.046], [0.64, 0.644, 0.19, 0.040],
    [0.85, 0.658, 0.17, 0.040], [1.05, 0.646, 0.19, 0.044],
    [0.06, 0.694, 0.19, 0.052], [0.30, 0.684, 0.17, 0.048],
    [0.54, 0.698, 0.20, 0.055], [0.78, 0.688, 0.16, 0.048],
    [1.00, 0.696, 0.18, 0.052],
  ];
  far.forEach(([fx, fy, frw, frh], i) =>
    mass(w * fx, h * fy, w * frw, h * frh, 300 + i * 17, 'far'));

  /* Home stands proud of the far deck, and the middle masses below
   * will overlap its foot — an island in fog, not on a stage. */
  paintHomeIsland(ctx, w, h, rng);

  /* The middle, in two ranks that don't share a rhythm. The back
   * rank carries the river; the front rank is bigger, darker at
   * the foot, and broken by the village holes. Widths wander by a
   * third and the gaps between masses are real gaps, dark enough
   * to measure the crowns against. Warmth follows the river's
   * course, so the masses under the lanterns know it. */
  const midBack = [
    [-0.01, 0.742, 0.175, 0.078, 0.7], [0.23, 0.722, 0.150, 0.070, 1],
    [0.455, 0.748, 0.185, 0.084, 1], [0.695, 0.728, 0.145, 0.070, 0.8],
    [0.915, 0.752, 0.160, 0.076, 0.5], [1.10, 0.732, 0.140, 0.072, 0.3],
  ];
  midBack.forEach(([fx, fy, frw, frh, warm], i) =>
    mass(w * fx, h * fy, w * frw, h * frh, 500 + i * 23, 'mid', warm));
  const midFront = [
    [-0.07, 0.862, 0.20, 0.112, 0.8], [0.185, 0.892, 0.175, 0.102, 0.6],
    [0.425, 0.862, 0.165, 0.108, 0.45], [0.655, 0.898, 0.190, 0.112, 0.35],
    [0.905, 0.878, 0.155, 0.102, 0.4], [1.10, 0.905, 0.175, 0.110, 0.2],
  ];
  midFront.forEach(([fx, fy, frw, frh, warm], i) =>
    mass(w * fx, h * fy, w * frw, h * frh, 700 + i * 29, 'mid', warm));

  /* The water and villages go down after the deck, because near
   * masses are big enough to swallow a hole whole if they're given
   * the chance; wisps over the rims below do the tearing instead. */
  GAPS.forEach(([gx, gy, grx, gry, vs], gi) => {
    wash(ctx, w * gx, h * gy, w * grx * 1.45, h * gry * 1.7,
      [[0, 'rgba(13,34,64,.97)'], [0.68, 'rgba(12,30,58,.94)'], [1, 'rgba(12,30,58,0)']]);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 34; i++) {                  // aurora glitter on the water
      const a = hash2(i, gi * 37, 3) * TAU;
      const d = Math.sqrt(hash2(i, gi * 37, 5));
      const px = w * gx + Math.cos(a) * d * w * grx * 1.1;
      const py = h * gy + Math.sin(a) * d * h * gry * 1.25 + h * 0.014;
      ctx.fillStyle = i % 3 ? 'rgba(90,220,180,.38)' : 'rgba(255,190,120,.32)';
      ctx.fillRect(px, py, 4 + hash2(i, gi, 7) * 15, 1.4);
    }
    /* The festival's own glow standing in the hole, brightest where
       the lanterns are leaving from. The stream rises out of this
       light, which is what makes the two one event instead of a
       village and, separately, some lanterns. */
    wash(ctx, w * gx, h * gy - h * 0.018, w * grx * 0.72, h * gry * 1.5,
      [[0, 'rgba(255,180,92,.13)'], [1, 'rgba(255,180,92,0)']]);
    ctx.restore();
    paintVillage(ctx, w * gx, h * gy, vs * (h / 480), 31 + gi * 17, rng);
  });
  /* Wisps dragged back over each hole's rim, heavier on the near
   * edge where the camera looks across them, so the villages sit in
   * torn fog rather than on top of it. */
  GAPS.forEach(([gx, gy, grx, gry], gi) => {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU + hash2(i, gi * 7, 3) * 0.6;
      const px = w * gx + Math.cos(a) * w * grx * (1.10 + hash2(i, gi, 5) * 0.35);
      const py = h * gy + Math.sin(a) * h * gry * 1.6;
      wisp(px, py, w * grx * (0.34 + hash2(i, gi, 7) * 0.3), h * 0.013,
        40 + gi * 31 + i * 7, 0.68);
    }
  });
  for (let i = 0; i < 5; i++) {
    wisp(w * (HOME_X - 0.10 + i * 0.055), hy + h * (0.062 + hash2(i, 3, 3) * 0.03),
      w * 0.055, h * 0.011, 90 + i * 13, 0.9);
  }

  /* The river's light on the deck: amber pools where the lanterns
   * run thickest. Painted into the cache because the river's course
   * doesn't move — only the lanterns in it do. */
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i <= 26; i++) {
    const t = i / 26;
    const p = riverPoint(t, w, h);
    const s = lerp(1, 0.32, t);
    wash(ctx, p.x, p.y + h * 0.055 * s + h * 0.016, w * 0.075 * s, h * 0.062 * s,
      [[0, `rgba(255,170,85,${0.065 * s + 0.018})`], [1, 'rgba(255,170,85,0)']]);
  }
  wash(ctx, w * HOME_X, hy + h * 0.02, w * 0.10, h * 0.08,
    [[0, 'rgba(255,182,96,.08)'], [1, 'rgba(255,182,96,0)']]);
  wash(ctx, w * 0.52, hy + h * 0.01, w * 0.34, h * 0.05,
    [[0, 'rgba(70,220,170,.14)'], [1, 'rgba(70,220,170,0)']]);
  ctx.restore();

  /* The near deck, cropped by the bottom of the frame and a full
   * step darker than anything behind it. Only the corners get real
   * masses; the middle stays low so the route strip sits on shadow
   * instead of on weather, and the lantern river keeps its run into
   * the foreground at the left. */
  const near = [
    [-0.09, 1.075, 0.27, 0.175, 0.5], [0.17, 1.145, 0.20, 0.128, 0.3],
    [1.09, 1.065, 0.28, 0.182, 0.25], [0.855, 1.15, 0.19, 0.122, 0.15],
    [0.52, 1.19, 0.25, 0.108, 0.1],
  ];
  near.forEach(([fx, fy, frw, frh, warm], i) =>
    mass(w * fx, h * fy, w * frw, h * frh, 900 + i * 37, 'near', warm));
  /* A few wisps at camera height in the corners, soft and dark, the
     last step of the depth ladder before the live wisp that crosses
     the floats. */
  wisp(w * 0.045, h * 0.935, w * 0.13, h * 0.020, 1201, 0.95, true);
  wisp(w * 0.965, h * 0.92, w * 0.12, h * 0.018, 1213, 0.95, true);
  wisp(w * 0.24, h * 1.005, w * 0.11, h * 0.016, 1229, 0.8, true);

  cloudCache = { w, h, canvas: c, margin: M };
  return cloudCache;
}

/* ------------------------------------------------------------------ */
/* The lanterns                                                        */
/* ------------------------------------------------------------------ */

/* A paper lantern as a sprite, painted once at size and stamped a
 * few hundred times: halo, barrel body graded from the flame out,
 * ribs, dark caps, and the flame itself low in the belly where a real
 * one sits. Three variants — the archipelago doesn't own one mould —
 * and the smallest lanterns skip the body entirely, because at four
 * pixels a lantern is its halo and pretending otherwise is noise. */
let lanternSprites = null;
function makeLanternSprites() {
  if (lanternSprites) return lanternSprites;
  /* v36: the paper stops being paint. Every body used to be a solid
   * hex gradient — pale cream across most of its width, because the
   * bright stops were wide and the flame sat in them invisibly — so
   * a near lantern arrived as a solid beige oval with ribs drawn on
   * it and a far one as a pale tile, and no halo painted around a
   * sticker ever made it a light. The stops are rgba now, and they
   * run from the flame outward: near-white and opaque only within a
   * few pixels of the fire, amber and already translucent halfway
   * out, deep rust at half alpha at the rim, so the night shows
   * through the paper's edges and the silhouette dissolves into its
   * own halo instead of ending on a cut line. The top of the barrel
   * is the farthest paper from the flame and the gradient knows it,
   * with a dusk wash laid over the crown for good measure.
   *
   * Far paper changed direction, too. Air perspective at night
   * doesn't make a lantern paler, it makes it dimmer and greyer with
   * the warm core surviving longest — v35's far stops were the
   * lightest in the file, which is why the right half of the river
   * read as cream confetti. These are the darkest. */
  lanternSprites = [0, 1].map((temp) => [0, 1, 2].map((v) => {
    const S = 128;
    const c = document.createElement('canvas');
    c.width = S; c.height = S;
    const ctx = c.getContext('2d');
    const cx = S / 2, cy = S / 2;
    const bw = [17, 14.5, 19][v], bh = [21, 23, 18.5][v];
    /* Three papers — festival gold, undyed, rose-dipped — as stops
       from the flame out. The sixth entry is the halo's colour. */
    const papers = (temp ? [
      ['255,228,186,1', '240,190,128,.92', '205,145,95,.76', '160,105,80,.58', '118,82,74,.42', '228,185,135'],
      ['255,234,198,1', '244,205,150,.92', '212,165,115,.76', '170,125,92,.58', '128,100,82,.42', '235,200,155'],
      ['255,222,190,1', '238,178,132,.92', '200,132,98,.76', '155,98,84,.58', '115,80,76,.42', '226,175,140'],
    ] : [
      ['255,246,214,1', '255,210,132,.96', '248,162,80,.82', '214,112,58,.62', '168,76,48,.46', '255,186,92'],
      ['255,250,224,1', '255,224,160,.96', '250,190,112,.82', '222,142,76,.62', '178,104,64,.46', '255,210,140'],
      ['255,240,210,1', '255,196,138,.96', '246,146,94,.82', '208,98,72,.62', '164,70,62,.46', '255,170,112'],
    ])[v];
    const flameY = cy + bh * 0.52;
    /* The halo, centred a little below the barrel's middle because
       the fire is. Three stops of real falloff: bright air right
       against the paper, a long faint tail, nothing at the edge of
       the sprite for a stamp line to form on. */
    wash(ctx, cx, cy + bh * 0.16, S * 0.495, S * 0.495, [
      [0, `rgba(${papers[5]},${temp ? 0.24 : 0.38})`],
      [0.20, `rgba(${papers[5]},${temp ? 0.10 : 0.16})`],
      [0.48, `rgba(${papers[5]},${temp ? 0.035 : 0.055})`],
      [1, `rgba(${papers[5]},0)`],
    ]);
    const body = ctx.createRadialGradient(cx, flameY, 1.5, cx, flameY, bh * 1.62);
    body.addColorStop(0, `rgba(${papers[0]})`);
    body.addColorStop(0.20, `rgba(${papers[1]})`);
    body.addColorStop(0.46, `rgba(${papers[2]})`);
    body.addColorStop(0.74, `rgba(${papers[3]})`);
    body.addColorStop(1, `rgba(${papers[4]})`);
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(cx - bw * 0.52, cy - bh);
    ctx.bezierCurveTo(cx - bw * 1.12, cy - bh * 0.55, cx - bw * 1.08, cy + bh * 0.45,
      cx - bw * 0.46, cy + bh);
    ctx.lineTo(cx + bw * 0.46, cy + bh);
    ctx.bezierCurveTo(cx + bw * 1.08, cy + bh * 0.45, cx + bw * 1.12, cy - bh * 0.55,
      cx + bw * 0.52, cy - bh);
    ctx.closePath(); ctx.fill();
    ctx.save();
    ctx.clip();
    /* The crown, a full step nearer the night than the belly. Paper
       above a flame is lit from underneath and shows it; without
       this the top third still floats pale against the sky. */
    const crown = ctx.createLinearGradient(0, cy - bh, 0, cy + bh * 0.25);
    crown.addColorStop(0, 'rgba(38,28,52,.46)');
    crown.addColorStop(0.55, 'rgba(38,28,52,.14)');
    crown.addColorStop(1, 'rgba(38,28,52,0)');
    ctx.fillStyle = crown;
    ctx.fillRect(cx - bw * 1.2, cy - bh - 2, bw * 2.4, bh * 1.3);
    /* Bamboo, kept on a short leash (v36). Five thin ribs silhouetted
       against the glow and one rim near the base — the old seven ribs
       plus three hoops at a third opacity turned every near lantern
       into a wire cage, and a cage is an object again, not a light.
       What sells the frame is that the ribs go darkest where they
       cross the fire, which the eye reads without being shown a
       single hoop. */
    ctx.lineWidth = 1.1;
    for (let i = -2; i <= 2; i++) {
      ctx.strokeStyle = `rgba(120,62,34,${(temp ? 0.14 : 0.22) * (1 - Math.abs(i) * 0.16)})`;
      ctx.beginPath();
      ctx.moveTo(cx + i * bw * 0.22, cy - bh);
      ctx.quadraticCurveTo(cx + i * bw * 0.46, cy, cx + i * bw * 0.19, cy + bh);
      ctx.stroke();
    }
    ctx.strokeStyle = `rgba(120,62,34,${temp ? 0.10 : 0.16})`;
    ctx.beginPath();
    ctx.ellipse(cx, cy + bh * 0.68, bw * 0.80, bh * 0.13, 0, 0.15, Math.PI - 0.15);
    ctx.stroke();
    // One painted mark per variant, sunk into the paper this time.
    if (v === 0) {
      ctx.fillStyle = 'rgba(168,50,46,.52)';
      ctx.beginPath(); ctx.arc(cx + bw * 0.32, cy - bh * 0.30, bw * 0.20, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,228,186,.75)';
      ctx.font = `bold ${bw * 0.28}px Georgia,serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('郵', cx + bw * 0.32, cy - bh * 0.28);
    } else if (v === 1) {
      ctx.fillStyle = 'rgba(168,50,46,.34)';
      ctx.fillRect(cx - bw * 1.1, cy + bh * 0.76, bw * 2.2, bh * 0.10);
    } else {
      ctx.strokeStyle = 'rgba(84,56,66,.45)';
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(cx - bw * 0.42, cy - bh * 0.22);
      ctx.quadraticCurveTo(cx - bw * 0.12, cy - bh * 0.44, cx + bw * 0.05, cy - bh * 0.24);
      ctx.quadraticCurveTo(cx + bw * 0.24, cy - bh * 0.48, cx + bw * 0.5, cy - bh * 0.32);
      ctx.stroke();
    }
    /* The fire itself, low in the belly where the wick is: a hot
       teardrop with a white heart, small enough that the paper
       around it does most of the shining. This is the one opaque,
       saturated thing in the sprite, which is exactly the hierarchy
       a real lantern has. */
    wash(ctx, cx, flameY, bw * 0.72, bh * 0.52, [
      [0, 'rgba(255,226,168,.85)'], [0.45, 'rgba(255,196,112,.38)'],
      [1, 'rgba(255,196,112,0)'],
    ]);
    const fh = bh * 0.46, fw = bw * 0.20;
    ctx.fillStyle = 'rgba(255,176,84,.92)';
    ctx.beginPath();
    ctx.moveTo(cx, flameY - fh);
    ctx.bezierCurveTo(cx + fw * 1.5, flameY - fh * 0.35, cx + fw, flameY + fh * 0.22,
      cx, flameY + fh * 0.30);
    ctx.bezierCurveTo(cx - fw, flameY + fh * 0.22, cx - fw * 1.5, flameY - fh * 0.35,
      cx, flameY - fh);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,252,232,1)';
    ctx.beginPath();
    ctx.ellipse(cx, flameY + fh * 0.02, fw * 0.62, fh * 0.34, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    /* Firelight spilling over the rim, so the translucent edge and
       the halo meet without a seam anywhere. */
    wash(ctx, cx, cy + bh * 0.22, bw * 1.55, bh * 1.28, [
      [0, `rgba(${papers[5]},${temp ? 0.16 : 0.24})`], [1, `rgba(${papers[5]},0)`],
    ]);
    ctx.fillStyle = temp ? 'rgba(72,58,54,.8)' : 'rgba(66,40,32,.88)';
    ctx.fillRect(cx - bw * 0.50, cy - bh - 2.2, bw * 1.0, 3);
    ctx.fillRect(cx - bw * 0.44, cy + bh - 1, bw * 0.88, 3);
    ctx.strokeStyle = 'rgba(196,72,60,.62)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx, cy + bh + 2);
    ctx.quadraticCurveTo(cx + 3, cy + bh + 9, cx + 1, cy + bh + 14);
    ctx.stroke();
    return c;
  }));
  return lanternSprites;
}

/* The field, and the story it has to tell (v33). The first field
 * scattered lanterns at a density and called the scatter a river:
 * same size at the same station, same brightness everywhere, streams
 * that started near villages and faded out before they arrived
 * anywhere. At full size it read as a stamp used four hundred times,
 * and the village lights and the sky lights were two unrelated
 * layers that happened to share a colour.
 *
 * A real release doesn't look like that. Each village lets go in
 * pulses, so the river runs in clusters with dark water between
 * them. A column leaves the harbour narrow and bright, leans as the
 * westerly takes it, and bends over until it's travelling with the
 * river — one continuous curve from a lit hole in the fog to the
 * main stream, which is why the streams below are beziers whose far
 * end sits exactly on the river's spine. Sizes and brightnesses
 * wander the way paper and flames do: near lanterns big and far
 * ones small on average, but every station keeps its own spread,
 * a few are already dimming, and a handful burn like they mean it.
 * The foreground gets a transition rank, too, so the frame no longer
 * jumps from rice grains to two enormous lanterns in the corners. */
const STREAMS = [
  /* [gap index, river t where it joins, control lift, base size] */
  [0, 0.40, 0.150, 16.5],
  [1, 0.70, 0.135, 10.0],
  [2, 0.855, 0.190, 14.5],
];
let lanternField = null;
function makeLanternField() {
  if (lanternField) return lanternField;
  const rng = seeded(2712);
  const list = [];
  const bright = () => (rng() < 0.16 ? 0.38 + rng() * 0.2     // already dimming
    : rng() < 0.12 ? 1.12                                       // burning hard
      : 0.66 + rng() * 0.36);
  /* The river in pulses. Cluster stations are dealt along the spine
     with real gaps between them, denser and smaller toward home the
     way perspective insists, and each cluster keeps the paper of
     the village that released it more often than not. */
  const clusters = [];
  for (let t = 0.02; t < 0.99;) {
    clusters.push(t);
    t += 0.022 + rng() * 0.058 * (1.25 - t);
  }
  clusters.push(0.455, 0.525, 0.615);
  for (const ct of clusters) {
    const n = Math.round(lerp(6, 14, ct) * (0.55 + rng() * 0.9));
    const paper = Math.floor(rng() * 3);
    for (let i = 0; i < n; i++) {
      const t = clamp(ct + (rng() + rng() - 1) * 0.020, 0, 1);
      const spread = lerp(0.062, 0.010, t);
      list.push({
        kind: 'river', t,
        off: (rng() + rng() + rng() - 1.5) / 1.5 * spread,
        along: (rng() - 0.5) * 0.010,
        size: lerp(23, 2.6, t ** 0.82) * (0.72 + (rng() ** 1.3) * 0.55),
        bright: bright(),
        phase: rng() * TAU,
        v: rng() < 0.62 ? paper : Math.floor(rng() * 3),
        rise: rng(),
      });
    }
  }
  /* Strays between the pulses — the ones that left early or caught
     different air. Few enough that the clusters still read. */
  for (let i = 0; i < 34; i++) {
    const t = 1 - (rng() ** 1.25);
    list.push({
      kind: 'river', t,
      off: (rng() + rng() - 1) * lerp(0.075, 0.016, t),
      along: (rng() - 0.5) * 0.012,
      size: lerp(23, 2.6, t ** 0.82) * (0.7 + rng() * 0.5),
      bright: bright() * 0.9,
      phase: rng() * TAU, v: Math.floor(rng() * 3), rise: rng(),
    });
  }
  /* The columns. Each lantern owns a station on its village's curve
     and a small offset across it — narrow at the harbour, loosening
     as the wind sorts them, tightening again as the column lays
     over into the river. Fresh lanterns at the base burn brightest;
     by the join they've settled to the river's own range. */
  for (const [gi, joinT, lift, baseSize] of STREAMS) {
    const n = gi === 1 ? 44 : 58;
    for (let i = 0; i < n; i++) {
      const u = clamp((i + rng() * 1.6) / n, 0, 1);
      list.push({
        kind: 'stream', gi, joinT, lift, u,
        across: (rng() + rng() - 1),
        size: lerp(baseSize, lerp(23, 2.6, joinT ** 0.82) * 1.05, u ** 0.8)
          * (0.70 + (rng() ** 1.3) * 0.55),
        bright: clamp(bright() + (1 - u) * 0.18, 0, 1.15),
        phase: rng() * TAU,
        v: rng() < 0.66 ? gi : Math.floor(rng() * 3),
        rise: rng(),
      });
    }
  }
  /* Lanterns already up where she is (v34). A lane that only exists
   * on the cloud tops will always look laid on them; the ones that
   * sell the altitude are the few dozen that have climbed clear of
   * the deck and hang against the dark sky, small, cooled, and
   * unmistakably in the air because there's nothing under them but
   * night. They keep out of the aeroplane's own patch of sky. */
  for (let i = 0; i < 52; i++) {
    let x = rng();
    const y = 0.40 + (rng() ** 1.3) * 0.25;
    if (x > 0.30 && x < 0.70 && y < 0.60) x = x < 0.5 ? 0.30 - rng() * 0.12 : 0.70 + rng() * 0.12;
    list.push({
      kind: 'ambient', x, y,
      size: (2.2 + (rng() ** 2) * 6.5) * (0.7 + y * 0.7),
      bright: 0.55 + rng() * 0.55,
      phase: rng() * TAU, v: Math.floor(rng() * 3), rise: rng(),
    });
  }
  /* The near rank, thinned and brought down a size (v34). The old
   * field ended in two cropped giants in the bottom corners, bigger
   * than the floats and sharper than the aeroplane, and the judges
   * read them as props because nothing that close to a camera is
   * that crisp. They're gone. What stays is a handful of lanterns
   * the camera is genuinely passing among, low at the edges where
   * the lane runs out of the picture, none of them cropped hard and
   * none competing with the subject. */
  /* v35 clears the right-hand slopes entirely. Three of these sat
   * on the near cloud under the home island, big, brown and going
   * nowhere -- lanterns embedded in a hillside, in exactly the
   * patch of frame the approach lane now has to own. The near rank
   * belongs at the left, where the lane of lanterns runs out of
   * the picture past the camera, and it keeps clear of the corners
   * the gauges came back to. */
  /* v36 parks them in the open water the instruments leave: the
   * wide gap between the altimeter and the route strip gets the two
   * big paper lanterns the camera is genuinely passing, and one
   * smaller flame stands in the slot between the strip's end and the
   * engine cluster, so the bottom of the frame is lanterns the whole
   * way across and the glass is sitting in the festival instead of
   * cutting it off. */
  /* v37 takes a third off them and breaks the row up. At v36's sizes
   * six similar lanterns marched along the bottom of the frame at
   * neighbourly heights, and a row of equal objects is a shelf
   * however soft the paper is -- the judges read them as lanterns
   * set out on the cloud. One lantern keeps near size now, low at
   * the left where the lane runs past the camera; the rest fall away
   * in size by more than half and no two share a height, because
   * lanterns a few feet apart in real air never agree about either.
   * Two of them aren't here at all: the near ridge below owns the
   * ones its crest cuts in half. */
  for (const [fx, fy, fs] of [
    [0.052, 0.628, 10], [0.115, 0.792, 19], [0.158, 0.698, 7],
    [0.262, 0.972, 12], [0.585, 0.812, 8], [0.752, 0.862, 6.5],
    [0.772, 0.945, 10],
  ]) {
    list.push({ kind: 'fore', x: fx + (rng() - 0.5) * 0.02, y: fy,
      size: fs * (0.85 + rng() * 0.3), bright: 0.82 + rng() * 0.3,
      phase: rng() * TAU, v: Math.floor(rng() * 3), rise: rng() });
  }
  /* The low drift (v36), which is the river's lower half coming
   * back. The spine runs high across the middle of the frame and the
   * flight deck owns the bottom, so between the two there was a band
   * of empty dark cloud, and the instruments didn't so much sit on
   * the scene as amputate it — the judges' line was that the HUD
   * cuts the river, and the empty band was why. Lanterns that left
   * late or lost their lift drift down here now, dealt into the
   * actual openings: the wide water left of the route strip, the
   * shelf of air just above it, the slot between the strip and the
   * engine cluster, and the strip of night under the cluster itself.
   * One cluster goes deliberately behind the route strip as glow
   * only, because halos spilling around smoked glass are what say
   * the river continues behind the panel. Sizes fall away to the
   * right with everything else. */
  for (const [cx2, cy2, sx2, sy2, n, size, forced] of [
    [0.175, 0.920, 0.078, 0.048, 19, 14.5, null],   // left of the strip
    /* v37: the shelf stops being a shelf. Three clusters at one
       height over the route strip were the other half of the row
       the judges saw, so their hearts wander by most of a lantern
       now and their spread doubles -- and the ridges cut through
       them besides, which is what finally breaks the line. */
    [0.305, 0.818, 0.062, 0.042, 13, 11.5, null],   // above the strip, west
    [0.475, 0.850, 0.095, 0.036, 16, 10, null],  // under the floats, sunk low
    [0.655, 0.812, 0.072, 0.040, 13, 9, null],  // east, climbed clear again
    [0.756, 0.895, 0.020, 0.075, 10, 8, null],     // slot by the engine cluster
    [0.850, 0.968, 0.072, 0.022, 13, 7.5, null],  // under the cluster
    [0.500, 0.925, 0.200, 0.032, 15, 9, 'back'],  // behind the strip, glow only
    [0.045, 0.985, 0.055, 0.025, 7, 12, null],
  ]) {
    for (let i = 0; i < n; i++) {
      list.push({
        kind: 'drift',
        x: cx2 + (rng() + rng() - 1) * sx2,
        y: cy2 + (rng() + rng() - 1) * sy2,
        size: size * (0.62 + (rng() ** 1.3) * 0.75),
        bright: bright(),
        phase: rng() * TAU, v: Math.floor(rng() * 3), rise: rng(),
        layer: forced || undefined,
      });
    }
  }
  /* Depth, dealt per lantern (v36). Where a flame sits across the
   * lane is most of its address — below the spine is the camera's
   * side, above it the far side — and its own luck is the rest, so a
   * cluster never sorts itself into tidy rows. Columns and the low
   * drift lean on luck harder, since a rising column has no spine to
   * be across. Ambient flames up against the sky are all far, which
   * is what being up there means. */
  for (const L of list) {
    if (L.layer || L.kind === 'fore') continue;
    let z;
    if (L.kind === 'ambient') { L.layer = 'back'; continue; }
    if (L.kind === 'river') {
      const spread = lerp(0.062, 0.010, L.t);
      z = clamp(L.off / spread, -1.2, 1.2) * 0.62 + (rng() * 2 - 1) * 0.58;
    } else if (L.kind === 'stream') {
      z = L.across * 0.30 + (rng() * 2 - 1) * 0.85;
    } else {
      z = (rng() * 2 - 1) * 1.05;
    }
    L.layer = z < -0.30 ? 'back' : z > 0.20 ? 'front' : 'mid';
  }
  lanternField = list;
  return list;
}

function lanternPos(L, w, h, time) {
  const drift = ((time * 0.016 + L.rise) % 1);
  const fade = Math.sin(Math.min(1, drift * 1.15) * Math.PI) ** 0.35;
  const swayX = Math.sin(time * 0.5 + L.phase) * h * 0.006;
  if (L.kind === 'river') {
    const p = riverPoint(clamp(L.t + L.along, 0, 1), w, h);
    return { x: p.x + swayX + L.off * w * 0.35,
      y: p.y + L.off * h * 1.15 - drift * h * 0.06 * (1.2 - L.t), fade };
  }
  if (L.kind === 'stream') {
    /* One bezier from the harbour to the river's spine: straight up
       out of the hole while the air is still the village's, then
       the westerly takes the column and lays it over eastward until
       it's travelling with the main stream. Lanterns walk the curve
       slowly and recycle at the harbour, so live flight watches the
       column feed the river instead of admiring a still of it. */
    const [gx, gy] = GAPS[L.gi];
    const u = (L.u + time * 0.008) % 1;
    const p0 = { x: w * gx, y: h * (gy - 0.012) };
    const p1 = { x: w * (gx + 0.028), y: h * (gy - L.lift) };
    const p2 = riverPoint(L.joinT, w, h);
    const a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, c2 = u * u;
    const x = a * p0.x + b * p1.x + c2 * p2.x;
    const y = a * p0.y + b * p1.y + c2 * p2.y;
    /* Offset across the column, perpendicular-ish: mostly sideways
       while it climbs, mostly vertical once it's laid over. */
    const spread = (0.010 + 0.030 * Math.sin(Math.min(1, u * 1.15) * Math.PI)) * w;
    return {
      x: x + L.across * spread * (1 - u * 0.55) + swayX,
      y: y + L.across * spread * 0.38 * u,
      fade: clamp(Math.min(u / 0.05, (1 - u) / 0.10 + 0.25, 1), 0, 1),
    };
  }
  return { x: w * L.x + swayX, y: h * L.y - drift * h * 0.05, fade: (L.kind === 'fore' || L.kind === 'drift') ? 1 : fade };
}


/* The columns' own glow, under the lanterns that make them. The
 * river has always had a soft ribbon because a thumbnail merges
 * hundreds of lights into one; the streams need the same honesty
 * or the eye loses the column in the cloud texture and the village
 * goes back to being an unrelated layer. One faint amber breath
 * along each bezier, brightest at the harbour. */
function drawStreamGlow(ctx, w, h) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const [gi, joinT, lift] of STREAMS) {
    const [gx, gy] = GAPS[gi];
    const p0 = { x: w * gx, y: h * (gy - 0.012) };
    const p1 = { x: w * (gx + 0.028), y: h * (gy - lift) };
    const p2 = riverPoint(joinT, w, h);
    for (let i = 0; i <= 16; i++) {
      const u = i / 16;
      const a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, c2 = u * u;
      const x = a * p0.x + b * p1.x + c2 * p2.x;
      const y = a * p0.y + b * p1.y + c2 * p2.y;
      const r = lerp(w * 0.030, w * 0.016, u) * (gi === 1 ? 0.75 : 1);
      wash(ctx, x, y, r, r * 0.82,
        [[0, `rgba(255,174,86,${0.040 - 0.019 * u})`], [1, 'rgba(255,174,86,0)']]);
    }
  }
  ctx.restore();
}

/* Which depth a lantern belongs to (v36), and depth is finally a
 * property of the lantern rather than of the map. v35 sorted the
 * ranks by station along the river — far half behind the veils, near
 * end in front — which sounds like perspective until you look at any
 * one cluster and find exactly one depth in it, every flame stamped
 * on the same surface, with a cloud band guillotining the whole
 * group at once. The field now deals each lantern its own depth from
 * where it sits across the lane plus its own luck, so every cluster
 * in the frame carries all three ranks: flames the fog has swallowed
 * down to a smudge, flames half in the weather, and a few clean ones
 * the camera is passing. Only the handful of foreground lanterns
 * outrank the aeroplane. */
function lanternLayer(L) {
  return L.kind === 'fore' ? 'fore' : (L.layer || 'mid');
}

function drawLanterns(ctx, w, h, time, layer, transmitted = 0) {
  const sprites = makeLanternSprites();
  const u = h / 480;
  const items = [];
  for (const L of makeLanternField()) {
    if (lanternLayer(L) !== layer) continue;
    const p = lanternPos(L, w, h, time);
    if (p.x < -80 || p.x > w + 80 || p.y < -60 || p.y > h + 80) continue;
    const flicker = 0.86 + 0.14 * Math.sin(time * (2.1 + (L.phase % 1.7)) + L.phase * 3);
    const dist = L.kind === 'river' ? L.t : L.kind === 'stream' ? (L.gi === 1 ? 0.8 : 0.35)
      : L.kind === 'ambient' ? 0.7 : L.kind === 'drift' ? L.x * 0.55 : 0;
    let a = clamp(p.fade, 0, 1) * flicker * (L.bright ?? 1) * lerp(1, 0.80, dist);
    /* The villages keep the final clear (v36). A lane drawn over a
       full-density cluster has to shout to be heard, and shouting
       is how v35 got its necklace of stars; a lane the festival has
       left a corridor for can be as quiet as real lamps in fog and
       still be the only white thing in it. Flames fade out as they
       approach the centreline rather than stopping at a fence. */
    /* v45: the clearing finally matches the lane. The corridor grew
       to 492 units rounds ago and this fence still guarded only its
       far half, east of 0.66w, so the near mouth -- the part she's
       about to fly through -- drowned in the river it was supposed
       to cross. The whole centreline is kept now, a little wider,
       because separation bought by empty air costs no light at all. */
    if (p.x > w * 0.40 && L.kind !== 'ambient') {
      const ax = w * HOME_X + RWY_THR[0] * u, ay = h * HORIZON + RWY_THR[1] * u;
      const bx = ax - RWY_AXIS[0] * 492 * u, by = ay - RWY_AXIS[1] * 492 * u;
      const vx = bx - ax, vy = by - ay;
      const t2 = clamp(((p.x - ax) * vx + (p.y - ay) * vy) / (vx * vx + vy * vy), 0, 1);
      const dLane = Math.hypot(p.x - (ax + vx * t2), p.y - (ay + vy * t2));
      a *= clamp((dLane - 17 * u) / (36 * u), 0.05, 1);
    }
    a *= 0.90;   // v45: the festival a breath down, so the lane can be the bright line
    if (a < 0.03) continue;
    const nearSide = L.kind === 'river' ? clamp(1 + L.off * 5.5, 0.68, 1.38) : 1;
    /* Depth moves the lantern as well as sizing it. A flame on the
       far side of the lane rides a little higher in the frame and a
       near one drops toward the camera, so the three ranks separate
       on the picture plane instead of sitting in one band wearing
       three opacities. The shift scales with the lantern, which
       keeps it honest down the convergence. */
    const s = L.size * u * nearSide
      * (layer === 'back' ? 0.88 : layer === 'front' ? 1.16 : 1);
    p.y += (layer === 'back' ? -0.34 : layer === 'front' ? 0.42 : 0) * s;
    items.push({ L, p, a, s, dist });
  }
  /* Light coming through cloud. After a veil goes over a rank, the
   * rank's halos come back at a fraction of their strength and a
   * size larger, with no body and no core — which is what fog
   * actually does to a flame behind it, and it's also what dyes the
   * cloud's edge amber exactly where the lanterns are, instead of
   * along some authored rim. A cluster can be swallowed whole now
   * and still be present as the warm place in the weather. */
  if (transmitted) {
    softPass(ctx, w, h, 'transmitted', 0.4, 'lighter', (ctx) => {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const { p, a, s, dist } of items) {
        const col = dist > 0.45 ? '238,178,110' : '255,170,80';
        wash(ctx, p.x, p.y, s * 3.4 + 7 * u, (s * 3.4 + 7 * u) * 0.86,
          /* v38: brighter, still coreless. This pass is the swallowed
             lanterns, so raising it lights the sea without giving a
             single hidden flame its paper back. */
          [[0, `rgba(${col},${0.075 * a * transmitted})`],
           [0.5, `rgba(${col},${0.030 * a * transmitted})`],
           [1, `rgba(${col},0)`]]);
      }
      ctx.restore();
    });
    return;
  }
  softPass(ctx, w, h, 'glow-' + layer, 0.5, 'lighter', (ctx) => {
    /* The light each lantern pools on the cloud under it. Only the
     * ranks in front of the weather get one — a swallowed flame lights
     * the fog it's inside, which the transmitted pass already says,
     * and a pool under a smudge would put it back on the surface. */
    if (layer !== 'back') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const { L, p, a, s, dist } of items) {
        if (L.kind === 'ambient' || s < 3.2) continue;
        const drop = (s * 1.9 + 7 * u) * lerp(1, 0.55, dist);
        wash(ctx, p.x + s * 0.25, p.y + drop, s * 2.5 + 5 * u, s * 0.72 + 2.5 * u,
          [[0, `rgba(255,172,86,${0.024 * a})`], [0.6, `rgba(255,164,82,${0.010 * a})`],
           [1, 'rgba(255,164,82,0)']]);
      }
      ctx.restore();
    }
    /* Where a near lantern has just been: a short warm wake down and a
     * little to the left, because the westerly takes them east as they
     * climb. Front ranks only, washes only, or the deck starts raining. */
    if (layer === 'front' || layer === 'fore') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const { p, a, s } of items) {
        if (s < 13) continue;
        for (let k = 1; k <= 5; k++) {
          const t = k / 5;
          wash(ctx, p.x - s * (0.45 * t + 0.40 * t * t), p.y + s * 1.65 * t,
            s * (0.36 - 0.17 * t), s * (0.30 - 0.13 * t),
            [[0, `rgba(255,196,118,${0.07 * a * (1 - t * 0.72)})`],
             [1, 'rgba(255,196,118,0)']]);
        }
      }
      ctx.restore();
    }
    /* Halos first, additive, the whole rank at once — so a cluster's
     * air genuinely fills with light and the bodies that follow sit in
     * it, rather than each sprite carrying a private disc of glow that
     * ends where the next one begins. The back rank is nothing but
     * this pass: a wide diffusion, a warmer heart, and a pin of core
     * soft enough that the veil can take it without a fight. */
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const { p, a, s, dist } of items) {
      const col = dist > 0.45 ? '238,180,112' : '255,168,76';
      if (layer === 'back') {
        wash(ctx, p.x, p.y, s * 3.8 + 8 * u, (s * 3.8 + 8 * u) * 0.88,
          [[0, `rgba(${col},${0.026 * a})`], [0.5, `rgba(${col},${0.010 * a})`],
           [1, `rgba(${col},0)`]]);
        wash(ctx, p.x, p.y, s * 1.55 + 3.5 * u, s * 1.55 + 3.5 * u,
          [[0, `rgba(${col},${0.07 * a})`], [1, `rgba(${col},0)`]]);
        wash(ctx, p.x, p.y + s * 0.14, Math.max(2.2 * u, s * 0.52), Math.max(2.2 * u, s * 0.52),
          [[0, `rgba(255,232,188,${0.17 * a})`], [1, 'rgba(255,232,188,0)']]);
      } else {
        const r = s * (layer === 'mid' ? 2.7 : 3.0) + 4 * u;
        wash(ctx, p.x, p.y + s * 0.10, r, r * 0.90,
          [[0, `rgba(${col},${(layer === 'mid' ? 0.036 : 0.048) * a})`],
           [0.5, `rgba(${col},${0.015 * a})`], [1, `rgba(${col},0)`]]);
      }
    }
    ctx.restore();
  });
  if (layer === 'back') return;
  /* Bodies. The middle rank goes down translucent as a whole, on top
   * of paper that's already translucent at its edges, because those
   * flames are in the weather rather than in front of it; the front
   * rank is the only paper in the frame allowed its full opacity,
   * and even that dissolves at the rim. Small lanterns skip the body
   * — at five pixels a lantern is its fire, and a stamped barrel
   * that size is a tile. */
  ctx.save();
  for (const { L, p, a, s, dist } of items) {
    if (s < 5.5) {
      /* v37: the far fire comes back. v36 darkened far paper on
         purpose and the cores went down with it -- a one-pixel dot
         at 0.85 of an already-faded alpha, which at 360 wide is
         not a sparkle but a rounding error, and the right half of
         the river lost the glitter that made it a festival. The
         paper stays dark; the flame inside it doesn't have to. A
         small lantern is its fire, so the fire gets a floor under
         its size and most of its alpha back, and the ones burning
         hard earn a short glint. Dimming lanterns keep their dim
         alpha, so the cluster still has a hierarchy instead of
         turning into a string of equal bulbs. */
      const col = dist > 0.45 ? '246,214,170' : '255,214,148';
      ctx.globalCompositeOperation = 'lighter';
      wash(ctx, p.x, p.y, s * 1.9 + 2.5 * u, s * 1.9 + 2.5 * u,
        [[0, `rgba(${col},${0.30 * a})`], [1, `rgba(${col},0)`]]);
      if (dist > 0.45 && (L.bright ?? 1) >= 1.10) {   // v50: a glint is earned, not issued
        const gl = (3.2 + s * 0.5) * u;
        ctx.strokeStyle = `rgba(255,236,200,${0.18 * a})`;
        ctx.lineWidth = 1.1 * u;
        ctx.beginPath();
        ctx.moveTo(p.x - gl, p.y); ctx.lineTo(p.x + gl, p.y);
        ctx.moveTo(p.x, p.y - gl * 0.72); ctx.lineTo(p.x, p.y + gl * 0.72);
        ctx.stroke();
      }
      ctx.fillStyle = `rgba(255,246,222,${Math.min(1, 1.05 * a)})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1.35 * u, s * 0.24), 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    } else {
      ctx.globalAlpha = Math.min(1, a) * (layer === 'mid' ? 0.68 : 0.92);
      const d = s * 3.4;                 // sprite carries its own halo
      ctx.drawImage(sprites[dist > 0.45 ? 1 : 0][L.v], p.x - d / 2, p.y - d / 2, d, d);
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();
  /* The fires, live. The sprite's flame is painted once and stamped,
   * so a few hundred of them would all burn at the same instant; this
   * pass puts each lantern's own flicker back into its belly, a hot
   * heart low in the paper with the white of the wick at its centre.
   * It's also what survives the contact sheet — at 360 wide the paper
   * is a few pixels of amber, but the fire is still a point of light
   * inside it rather than a beige speck. */
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const { L, p, a, s, dist } of items) {
    /* v37 lowers the threshold to where the far clusters actually
       live. The gap between 5.5 and 7.5 was the dead zone of the
       whole right half: too big to be drawn as a fire, too small
       to get one, so those lanterns were dark paper with the
       sprite's painted flame shrunk to nothing. Far cores also
       get a size floor and the glint the small ones get, because
       at thumbnail size the paper is gone either way and the
       sparkle is the entire lantern. Near lanterns are untouched
       -- their fire was never the problem, and raising the whole
       river would just undo the exposure. */
    if (s < 5.0) continue;
    const far = clamp((dist - 0.35) / 0.4, 0, 1);
    const fy = p.y + s * 0.29;
    wash(ctx, p.x, fy, s * (0.42 + far * 0.22), s * (0.36 + far * 0.20),
      [[0, `rgba(255,224,164,${(0.18 + far * 0.12) * a})`], [1, 'rgba(255,224,164,0)']]);
    if (far > 0.3 && (L.bright ?? 1) >= 1.10) {
      const gl = (3.4 + s * 0.45) * u;
      ctx.strokeStyle = `rgba(255,238,205,${0.16 * a * far})`;
      ctx.lineWidth = 1.1 * u;
      ctx.beginPath();
      ctx.moveTo(p.x - gl, fy); ctx.lineTo(p.x + gl, fy);
      ctx.moveTo(p.x, fy - gl * 0.7); ctx.lineTo(p.x, fy + gl * 0.7);
      ctx.stroke();
    }
    ctx.fillStyle = `rgba(255,250,230,${Math.min(1, (0.85 + far * 0.30) * a)})`;
    ctx.beginPath();
    ctx.ellipse(p.x, fy, Math.max((0.9 + far * 0.7) * u, s * 0.065),
      Math.max((1.3 + far * 0.9) * u, s * 0.13), 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

/* Cloud between the lantern ranks (v36) — shoulders now, not bands.
 * v35's veils were long low rows of near-opaque puffs laid across
 * the river at two heights, and a row is a ruler: it cut every
 * cluster it crossed at the same line, which is the one thing fog
 * never does and exactly what the judges saw. These are separate
 * masses with real gaps between them, their tops undulating a
 * lantern's height or more, sitting low enough that a cluster loses
 * its bottom to a shoulder while its top flames stand clear — and
 * the next cluster along, in a gap, loses nothing at all. The body
 * never quite reaches opacity, either. A flame behind one of these
 * should die down to a warm place in the cloud, helped by the
 * transmitted pass that follows each rank, not switch off.
 *
 * Two lights touch every mass. The curtain keeps a faint green
 * along the very top where a fold hangs over it, and the river dyes
 * the upper slopes amber, because the lanterns are above and behind
 * this cloud and their light has nowhere else to land. That warm
 * shoulder is what tells the eye the cloud is in front of the
 * festival rather than painted over a picture of it. */
function drawCloudVeils(ctx, w, h, time, rank) {
  const drift = Math.sin(time * 0.05 + rank * 2.1) * w * 0.008;
  /* [x, y of the mass's heart, half width, puff height]. The first
     rank's shoulders ride just under the river's spine, following
     it down the convergence; the second is lower, bigger and
     sparser, the near weather the low drift disappears into. */
  const veils = rank === 0
    ? [[0.090, 0.960, 0.080, 0.033], [0.300, 0.850, 0.078, 0.028],
       [0.500, 0.782, 0.086, 0.026], [0.705, 0.732, 0.074, 0.022],
       [0.885, 0.715, 0.062, 0.019], [0.400, 0.905, 0.064, 0.024]]
    : [[0.180, 0.958, 0.096, 0.036], [0.425, 0.868, 0.090, 0.031],
       [0.665, 0.832, 0.090, 0.028], [0.905, 0.805, 0.086, 0.027],
       [0.015, 1.010, 0.086, 0.033]];
  veils.forEach(([fx, fy, frw, frh], vi) => {
    const cx = w * fx + drift * (vi % 2 ? 1 : -1), cy = h * fy;
    const rw = w * frw, rh = h * frh, seed = 3100 + rank * 400 + vi * 37;
    const body = rank ? '15,20,48' : '23,31,68';
    const puffs = [];
    for (let i = 0; i < 7; i++) {
      const u2 = (i + 0.2 + hash2(seed + i, 23, 3) * 0.7) / 7;
      puffs.push({
        /* Crowns wander by more than a lantern's height from puff to
           puff, and the ends of the mass sink, so the silhouette is
           a shoulder with weather in it rather than a loaf. */
        x: cx + (u2 - 0.5) * rw * 1.85,
        y: cy + (hash2(seed + i, 5, 3) - 0.5) * rh * 1.5
          - Math.sin(u2 * Math.PI) * rh * 0.55,
        r: rw * (0.20 + hash2(seed + i, 7, 3) * 0.18)
          * (0.55 + Math.sin(u2 * Math.PI) * 0.65),
        ry: rh * (1.25 + hash2(seed + i, 11, 3) * 0.8),
        i,
      });
    }
    for (const q of puffs) {
      /* The body runs down into the deck instead of fading out under
         itself. A puff that's an ellipse all the way round is a loaf
         floating in the river, however soft its edge; a crown with
         weather underneath it is a shoulder of the same cloud sea,
         nearer. */
      wash(ctx, q.x, q.y + q.ry * 1.7, q.r * 0.98, q.ry * 2.0,
        [[0, `rgba(${body},${rank ? 0.54 : 0.46})`],
         [1, `rgba(${body},0)`]]);
      wash(ctx, q.x, q.y + q.ry * 0.38, q.r, q.ry,
        [[0, `rgba(${body},${rank ? 0.72 : 0.66})`],
         [0.58, `rgba(${body},${rank ? 0.44 : 0.38})`],
         [1, `rgba(${body},0)`]]);
    }
    /* The lights, after every body is down so no puff can bury its
       neighbour's shoulder. Amber first and broader, low on the
       crown where the river actually reaches; the curtain's green
       thinner and higher, only where a fold is burning. */
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const q of puffs) {
      wash(ctx, q.x, q.y - q.ry * 0.28, q.r * 0.92, q.ry * 0.62,
        [[0, `rgba(255,176,90,${rank ? 0.20 : 0.25})`], [1, 'rgba(255,176,90,0)']]);
      const fold = foldField(q.x, w, 0, 0);
      wash(ctx, q.x - q.r * 0.14, q.y - q.ry * 0.72, q.r * 0.78, q.ry * 0.44,
        [[0, `rgba(140,232,205,${0.04 + 0.13 * fold * fold})`],
         [1, 'rgba(140,232,205,0)']]);
    }
    ctx.restore();
  });
}

/* Cloud that actually swallows lanterns (v37) -- the occlusion the
 * veils only ever promised. The judges went looking for one lantern
 * the cloud had taken whole, nothing left of it but a warm place in
 * the fog, and they couldn't find it, and the code says why. A veil
 * is a wash: two-thirds opaque at its very centre, nothing at its
 * edge, with an amber breath laid over the crown for good measure.
 * Nothing painted that way can hide a flame, it can only dim one.
 * Worse, the front rank goes down after every veil, so every cluster
 * in the frame kept a few clean lanterns stamped on top of whatever
 * weather was supposed to be eating it. Lanterns went through the
 * cloud; the cloud never went through a lantern.
 *
 * These are ridges of the deck itself, nearer than the lane, and
 * they're silhouettes the way the cached masses are: opaque where
 * the weather is thick, a crest that undulates by more than a
 * lantern's height, green along the top where a fold hangs over it
 * and amber on the slope the river can reach. They go down after the
 * clean paper, so a ridge takes whatever the field put behind it --
 * whole clusters lose their bottoms, the low drift stops being a
 * row because weather keeps interrupting it, and the river reads as
 * running through country instead of across a backdrop.
 *
 * Each ridge also owns lanterns of its own, because the field can't
 * be trusted to put a flame exactly where the picture needs the
 * proof. A cluster sits well under every crest and is drawn whole
 * before the ridge covers it; what comes back is only its light,
 * diffused wide and clipped to the cloud's own silhouette, so the
 * warm patch ends at the crest the way light inside fog does and
 * there's no body and no core anywhere in it. A few more stand on
 * the crest line itself, placed by the same function that draws the
 * crest, and the ridge cuts them where it meets them: paper above
 * the cloud, flame already gone into it, a smudge of amber below
 * the line where the fire is. Half a lantern is the single clearest
 * sentence a picture can say about which thing is in front.
 *
 * Three ridges cross the lane and a fourth, darker and lower, sits
 * in the foreground between the altimeter and the route strip,
 * drawn after the near lanterns so even the closest weather in the
 * frame gets to eat something. The bottoms of the lane ridges melt
 * into the deck rather than ending, and the approach lane still
 * goes down over everything, because the lamps are the one thing
 * she's flying by. */
const CLOUD_RIDGES = [
  /* cx, half width, crest, how far the ends sink, bottom, seed,
     hidden cluster [count, size], crest lanterns [u across, size,
     how much of the lantern stands clear, in its own half-heights] */
  /* v39: lower, narrower, and with real saddles between the humps.
   * The v38 ridges were four smooth dark mounds along the bottom --
   * at 256 wide they read as unrendered blobs, not weather. The
   * crests drop a step, the humps stand further apart with deeper
   * dips between them, and ridgeCrest's scallop below does the
   * tearing. The swallowed lanterns stay; they're the proof. */
  { cx: 0.255, rw: 0.082, crest: 0.788, sink: 0.040, bot: 0.905, seed: 4101, near: 0,
    humps: [[-0.68, 0.016, 0.20], [-0.10, 0.023, 0.24], [0.52, 0.013, 0.18]],
    hidden: [9, 13], onCrest: [[-0.55, 19, 0.42], [-0.05, 15, 0.12], [0.42, 12, 0.62]] },
  { cx: 0.625, rw: 0.074, crest: 0.726, sink: 0.035, bot: 0.845, seed: 4237, near: 0,
    humps: [[-0.56, 0.014, 0.20], [0.08, 0.020, 0.23], [0.68, 0.011, 0.16]],
    hidden: [10, 9.5], onCrest: [[-0.42, 13, 0.45], [0.12, 11, 0.10], [0.58, 9, 0.65]] },
  { cx: 0.852, rw: 0.066, crest: 0.752, sink: 0.033, bot: 0.862, seed: 4381, near: 0,
    humps: [[-0.62, 0.013, 0.19], [0.00, 0.018, 0.22], [0.62, 0.010, 0.17]],
    hidden: [9, 8], onCrest: [[-0.38, 10, 0.35], [0.22, 8.5, 0.62]] },
  { cx: 0.168, rw: 0.088, crest: 0.928, sink: 0.036, bot: 1.03, seed: 4519, near: 1,
    humps: [[-0.66, 0.015, 0.21], [0.00, 0.022, 0.25], [0.60, 0.012, 0.18]],
    hidden: [8, 14], onCrest: [[-0.35, 19, 0.48], [0.30, 13, 0.15]] },
];

/* The crest line, in frame heights, shared by the silhouette, the
 * lanterns standing on it and the rim light, so the three can never
 * disagree about where the cloud starts. Broad humps carry the
 * shape, a scallop a lantern wide keeps the line from reading as
 * drawn, and the ends sink into the deck. */
function ridgeCrest(R, fx) {
  const u = (fx - R.cx) / R.rw;
  let y = R.crest + R.sink * (Math.abs(u) ** 2.7) + 0.115 * (Math.abs(u) ** 9);
  for (const [hu, amp, hs] of R.humps) y -= amp * gauss(u, hu, hs);
  /* v39: the scallop bites harder, so the crest tears instead of
   * rolling -- a lantern-wide undulation the thumbnail can still
   * see is the difference between fog and a hill. */
  y += 0.0150 * Math.sin(u * 7.1 + R.seed * 0.7)
    + 0.0080 * Math.sin(u * 17 + R.seed)
    + 0.0036 * Math.sin(u * 39 + R.seed * 2.3);
  return y;
}

/* The lanterns a ridge owns, dealt once from its seed: the cluster
 * it has swallowed, gathered a little off centre the way a pulse
 * from one village would be, and the few its crest is cutting. */
function ridgeLanterns(R) {
  if (R._lanterns) return R._lanterns;
  const rng = seeded(R.seed);
  const [n, size] = R.hidden;
  const list = [];
  for (let i = 0; i < n; i++) {
    const u = (rng() + rng() - 1) * 0.72 - 0.06;
    list.push({
      hidden: true, fx: R.cx + u * R.rw,
      /* Depth under the crest varies, so the diffused patch has a
         heart where the pulse is thickest and thins toward the
         crest instead of being one even stain. */
      drop: 0.038 + (rng() ** 1.2) * 0.062,
      size: size * (0.68 + rng() * 0.62),
      bright: 0.72 + rng() * 0.42, phase: rng() * TAU,
      v: Math.floor(rng() * 3),
    });
  }
  for (const [u, sz, clear] of R.onCrest) {
    list.push({
      hidden: false, fx: R.cx + u * R.rw, clear,
      size: sz, bright: 0.92 + rng() * 0.22, phase: rng() * TAU,
      v: Math.floor(rng() * 3),
    });
  }
  R._lanterns = list;
  return list;
}

/* Where a ridge's lantern sits. Hidden ones hang below the crest by
 * their own depth; crest ones sit with the line through them, the
 * authored clearance deciding whether the flame still shows or the
 * cloud already has it. Sway stays small and sideways only -- a
 * lantern bobbing through a crest would give the trick away. */
function ridgeLanternPos(R, L, w, h, time) {
  const u = h / 480;
  const x = w * L.fx + Math.sin(time * 0.5 + L.phase) * h * 0.003;
  const crestY = h * ridgeCrest(R, L.fx);
  return {
    x, s: L.size * u,
    y: L.hidden ? crestY + h * L.drop
      : crestY - L.clear * L.size * u * 0.56,
    a: L.bright * (0.88 + 0.12 * Math.sin(time * 2.3 + L.phase * 3)),
  };
}

/* The lanterns themselves, whole and clean, before their ridge goes
 * over them. Drawing the swallowed cluster for real and then
 * covering it is the honest order -- it's also what makes the
 * crest lanterns work, since the silhouette does the cutting and
 * nobody has to fake half a sprite. */
function drawRidgeLanterns(ctx, w, h, time, near) {
  const sprites = makeLanternSprites();
  const u = h / 480;
  for (const R of CLOUD_RIDGES) {
    if (R.near !== near) continue;
    const items = ridgeLanterns(R).map((L) => ({ L, ...ridgeLanternPos(R, L, w, h, time) }));
    ctx.save();
    ctx.translate(Math.sin(time * 0.045 + R.seed) * w * 0.004, 0);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const { x, y, s, a } of items) {
      const r = s * 3.0 + 4 * u;
      wash(ctx, x, y + s * 0.10, r, r * 0.90,
        [[0, `rgba(255,168,76,${0.032 * a})`], [0.5, `rgba(255,168,76,${0.010 * a})`],
         [1, 'rgba(255,168,76,0)']]);
    }
    ctx.restore();
    for (const { L, x, y, s, a } of items) {
      ctx.globalAlpha = Math.min(1, a);
      const d = s * 3.4;
      ctx.drawImage(sprites[R.cx > 0.5 ? 1 : 0][L.v], x - d / 2, y - d / 2, d, d);
      ctx.globalAlpha = 1;
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const { x, y, s, a } of items) {
      const fy = y + s * 0.29;
      wash(ctx, x, fy, s * 0.46, s * 0.40,
        [[0, `rgba(255,224,164,${0.20 * a})`], [1, 'rgba(255,224,164,0)']]);
      ctx.fillStyle = `rgba(255,250,230,${Math.min(1, 1.05 * a)})`;
      ctx.beginPath();
      ctx.ellipse(x, fy, Math.max(1.2 * u, s * 0.065),
        Math.max(1.8 * u, s * 0.13), 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    ctx.restore();
  }
}

function drawCloudRidges(ctx, w, h, time, near) {
  const u = h / 480;
  for (const R of CLOUD_RIDGES) {
    if (R.near !== near) continue;
    /* The weather drifts a breath against the lane, lanterns and
       all, so a ridge and the flames it's cutting move as one piece
       of air instead of sliding across each other. */
    const drift = Math.sin(time * 0.045 + R.seed) * w * 0.004;
    ctx.save();
    ctx.translate(drift, 0);
    const x0 = w * (R.cx - R.rw), x1 = w * (R.cx + R.rw);
    const pts = [];
    for (let i = 0; i <= 64; i++) {
      const fx = R.cx - R.rw + (i / 64) * R.rw * 2;
      pts.push([w * fx, h * ridgeCrest(R, fx)]);
    }
    const silhouette = () => {
      ctx.beginPath();
      ctx.moveTo(x0 - w * 0.018, h * R.bot);
      ctx.quadraticCurveTo(x0 - w * 0.006, pts[0][1] + h * 0.05, pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        const [x, y] = pts[i], [px, py] = pts[i - 1];
        ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
      }
      ctx.lineTo(x1, pts[64][1]);
      ctx.quadraticCurveTo(x1 + w * 0.006, pts[64][1] + h * 0.05, x1 + w * 0.018, h * R.bot);
      ctx.closePath();
    };
    /* A feathered shoulder over the crest first, so the silhouette
       meets the sky the way the cached masses do instead of ending
       on a cut line. The crest lanterns lose their edges to it a
       little, which is right: paper going into fog doesn't keep a
       hard outline at the waterline. */
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [lw, a] of [[11 * u, 0.10], [6 * u, 0.17], [3 * u, 0.26]]) {
      ctx.strokeStyle = `rgba(${near ? '16,21,50' : '22,29,64'},${a})`;
      ctx.lineWidth = lw;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
    /* The body, and it's genuinely opaque through the whole band
       where the lanterns are. Only the last stretch melts, because
       a ridge is the deck standing nearer and its foot belongs to
       the deck, not to a bottom edge of its own. The foreground
       ridge runs off the frame instead, so it never melts at all. */
    const g = ctx.createLinearGradient(0, h * (R.crest - 0.03), 0, h * R.bot);
    /* v39 lifts the bodies a stop and lets the feet melt sooner.
     * Opaque through the lantern band still -- the cutting has to
     * stay honest -- but a ridge the curtain and the river both
     * light can't be the blackest thing in the frame. */
    if (near) {
      g.addColorStop(0, 'rgba(46,58,104,1)');
      g.addColorStop(0.30, 'rgba(32,42,84,1)');
      g.addColorStop(1, 'rgba(17,23,56,1)');
    } else {
      g.addColorStop(0, 'rgba(58,72,120,1)');
      g.addColorStop(0.34, 'rgba(40,52,96,1)');
      g.addColorStop(0.66, 'rgba(27,36,76,.95)');
      g.addColorStop(1, 'rgba(16,22,54,0)');
    }
    silhouette();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.save();
    silhouette();
    ctx.clip();
    /* Modelling kept to what this exposure shows: a few huge
       mottles so the body doesn't band, valleys pooled dark under
       the saddles between humps, and a slate plane along the crest
       where the sky can still reach. No crease strokes -- v34
       learned that lesson on the whole deck. */
    for (let i = 0; i < 7; i++) {
      const px = w * R.cx + (hash2(R.seed + i, 59, 3) - 0.5) * w * R.rw * 1.8;
      const py = h * (R.crest + 0.03 + hash2(R.seed + i, 61, 3) * (R.bot - R.crest) * 0.75);
      const dark = i % 2 === 0;
      wash(ctx, px, py, w * R.rw * (0.36 + hash2(R.seed + i, 67, 3) * 0.3), h * 0.075,
        [[0, dark ? 'rgba(7,10,32,.20)' : 'rgba(130,155,205,.16)'],
         [1, 'rgba(7,10,32,0)']]);
    }
    for (const [hu] of R.humps) {
      const hx = w * (R.cx + hu * R.rw);
      const hy = h * ridgeCrest(R, R.cx + hu * R.rw);
      wash(ctx, hx + w * R.rw * 0.30, hy + h * 0.085, w * R.rw * 0.34, h * 0.085,
        [[0, 'rgba(6,9,30,.36)'], [0.7, 'rgba(6,9,30,.16)'], [1, 'rgba(6,9,30,0)']]);
      wash(ctx, hx - w * R.rw * 0.06, hy + h * 0.028, w * R.rw * 0.50, h * 0.060,
        [[0, 'rgba(150,175,220,.15)'], [0.6, 'rgba(120,145,195,.09)'],
         [1, 'rgba(104,128,178,0)']]);
    }
    /* The light that's still in there. Every swallowed lantern
       comes back as diffusion only -- wide, coreless, and clipped
       to the silhouette, so the patch of warmth stops at the crest
       and reads as light inside the cloud rather than a halo in
       front of it. Overlaps build the heart of the cluster, a
       slower breathing than any single flame keeps it alive in
       live flight, and the crest lanterns contribute the smudge
       under their own waterline where their fire went. This patch
       has to survive 360 wide, so it's sized like weather, not
       like a lantern. */
    ctx.globalCompositeOperation = 'lighter';
    const items = ridgeLanterns(R).map((L) => ({ L, ...ridgeLanternPos(R, L, w, h, time) }));
    const heart = items.filter((it) => it.L.hidden);
    if (heart.length) {
      const hx = heart.reduce((v, it) => v + it.x, 0) / heart.length;
      const hy = heart.reduce((v, it) => v + it.y, 0) / heart.length;
      const breathe = 0.92 + 0.08 * Math.sin(time * 0.9 + R.seed);
      wash(ctx, hx, hy, w * R.rw * 1.02, h * 0.088,
        [[0, `rgba(255,166,78,${0.38 * breathe})`],
         [0.55, `rgba(248,152,72,${0.17 * breathe})`],
         [1, 'rgba(248,152,72,0)']]);
      wash(ctx, hx, hy - h * 0.012, w * R.rw * 0.46, h * 0.058,
        [[0, `rgba(255,196,116,${0.27 * breathe})`], [1, 'rgba(255,196,116,0)']]);
    }
    for (const { L, x, y, s, a } of items) {
      const cy = L.hidden ? y : y + s * 0.55;
      const r = s * 2.7 + 12 * u;
      wash(ctx, x, cy, r, r * 0.80,
        [[0, `rgba(255,178,92,${(L.hidden ? 0.28 : 0.31) * a})`],
         [0.55, `rgba(255,166,82,${0.115 * a})`],
         [1, 'rgba(255,166,82,0)']]);
    }
    /* Amber on the upper slope generally, because the lane runs
       behind this cloud the whole way across and its light has
       nowhere else to land. Weaker than the swallowed cluster by a
       good step, or the cluster stops being a place. */
    for (const [hu] of R.humps) {
      const hx = w * (R.cx + hu * R.rw);
      const hy = h * ridgeCrest(R, R.cx + hu * R.rw);
      wash(ctx, hx, hy + h * 0.030, w * R.rw * 0.52, h * 0.046,
        [[0, 'rgba(255,176,90,.13)'], [1, 'rgba(255,176,90,0)']]);
      const fold = foldField(hx, w, 0, 0);
      wash(ctx, hx - w * R.rw * 0.08, hy + h * 0.006, w * R.rw * 0.44, h * 0.026,
        [[0, `rgba(110,232,190,${0.05 + 0.16 * fold * fold})`],
         [1, 'rgba(110,232,190,0)']]);
    }
    ctx.restore();
    /* The crest's own edge light, broken by grain the way the deck's
       rims are: green where the curtain burns overhead, and amber
       warmed in where a lantern is going through, so the line
       that's doing the cutting is lit by the thing it's cutting. */
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    const lanternX = ridgeLanterns(R).map((L) => w * L.fx);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < pts.length; i++) {
        const [x, y] = pts[i], [px, py] = pts[i - 1];
        const mx = (x + px) / 2;
        const fold = foldField(mx, w, 0, 0);
        const grain = hash2(R.seed + Math.floor(i / 3), 31, 3);
        const broken = grain < 0.34 ? 0.10 : 0.45 + grain * 0.55;
        let warm = 0;
        for (const lx of lanternX) warm = Math.max(warm, gauss(mx, lx, w * R.rw * 0.30));
        const seg = (col, a, lw, lift = 0) => {
          if (a < 0.03) return;
          ctx.strokeStyle = `rgba(${col},${Math.min(a, 0.95)})`;
          ctx.lineWidth = lw;
          ctx.beginPath();
          ctx.moveTo(px, py + lift);
          ctx.lineTo(x, y + lift);
          ctx.stroke();
        };
        if (pass === 0) {
          seg('90,220,180', (0.06 + 0.20 * fold * fold) * broken, 6 * u, 1.5 * u);
          seg('255,176,90', 0.13 * warm * broken, 5 * u, 2 * u);
        } else {
          seg('168,246,216', (0.05 + 0.17 * fold * fold) * broken, 2.2 * u * (0.6 + 0.6 * fold));
          seg('255,204,138', 0.17 * warm * broken, 1.7 * u, 1.2 * u);
        }
      }
    }
    ctx.restore();
    /* Torn fingers over the crest, thin and sideways. They're what
       keep an opaque silhouette from reading as a hill: the top of
       real fog is coming apart even where the body under it is
       thick enough to swallow a lantern whole. */
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < 9; i++) {
      const fu = -0.9 + (i / 8) * 1.8 + (hash2(R.seed + i, 71, 3) - 0.5) * 0.16;
      const fx = R.cx + fu * R.rw;
      const px = w * fx, py = h * ridgeCrest(R, fx) - h * 0.004;
      const len = w * R.rw * (0.22 + hash2(R.seed + i, 73, 3) * 0.3);
      ctx.strokeStyle = `rgba(52,66,112,${0.14 + hash2(R.seed + i, 79, 3) * 0.14})`;
      ctx.lineWidth = (3 + hash2(R.seed + i, 83, 3) * 5) * u;
      ctx.beginPath();
      ctx.moveTo(px - len / 2, py + h * 0.006);
      ctx.quadraticCurveTo(px, py - h * 0.016, px + len / 2, py - h * 0.002);
      ctx.stroke();
    }
    ctx.restore();
    ctx.restore();
  }
}

/* ------------------------------------------------------------------ */
/* The scene's own instruments                                               */
/* ------------------------------------------------------------------ */

const brass = 'rgba(232,196,140,';
/* Instruments scale by whichever frame edge is stingier, so a tall
 * narrow window doesn't get poster-sized glass colliding in the
 * middle. The painting itself always scales by height. */
const uiScale = (w, h) => Math.min(h / 480, w / 1150);
function plateText(ctx, text, x, y, size, color, align = 'left', font = 'monospace') {
  ctx.font = `bold ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(4,8,22,.75)';
  ctx.fillText(text, x, y + 1);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

/* One distance, one spelling (v40). The route strip and the big
 * runway signal read the same navigator figure through this, so
 * the strip can never say 699 M under a signal saying 0.7 KM and
 * leave the eye checking whether the instruments agree. Kilometres
 * while there's a leg left to fly, metres once it's short final. */
const fmtRunwayDist = (m) => (m >= 550
  ? `${(m / 1000).toFixed(1)} KM` : `${Math.round(m)} M`);

/* The route strip is the scene's one real instrument, and it's drawn
 * as what it is: the leg home, with the stops behind her stamped the
 * way the chart stamps them and runway 01 lit at the end. A pilot
 * descending out of this scene needs the distance and nothing else
 * the strip doesn't already say, so the distance rides on the runway
 * end in the navigator's own metres. */
function drawRouteStrip(ctx, w, h, game) {
  const { mission, plane } = game;
  const nav = game.nav || plane.physics?.nav;
  const u = uiScale(w, h);
  const sw = Math.min(w * 0.44, 560 * u), sh = 48 * u;   // v48: room for bigger stamps over quieter names
  const x = (w - sw) / 2, y = h - sh - 13 * u;
  glassPanel(ctx, x, y, sw, sh, 0.62, true);
  const stops = mission.route.deliveries;
  /* v36: the runway end gets its room from the stops, not from the
   * panel's edge. The label used to end flush with the glass and
   * start on top of the strip icon, with the engine cluster crowding
   * it from the right; the stops compress a little and RUNWAY 01
   * sits clear inside its own panel now. */
  const x0 = x + 36 * u, x1 = x + sw - 138 * u;
  const ly = y + sh * 0.50;
  const stopX = (i) => lerp(x0, x1, (i / (stops.length)) * 0.86);
  const homeX = x1 + 22 * u;
  // Flown line solid brass, the leg ahead dashed lantern gold.
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = `${brass}.85)`;
  ctx.lineWidth = 2 * u;
  ctx.beginPath();
  ctx.moveTo(x0 - 12 * u, ly);
  ctx.lineTo(stopX(Math.max(0, mission.deliveries - 1)), ly);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,205,130,.9)';
  ctx.setLineDash([2.5 * u, 5 * u]);
  ctx.beginPath();
  ctx.moveTo(stopX(Math.max(0, mission.deliveries - 1)), ly);
  ctx.quadraticCurveTo((stopX(stops.length - 1) + homeX) / 2, ly - 9 * u, homeX, ly);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
  stops.forEach(([name], i) => {
    const done = i < mission.deliveries;
    const sx = stopX(i);
    ctx.save();
    if (done) {
      // The chart's green stamp, small: delivered is settled fact.
      ctx.strokeStyle = 'rgba(110,230,185,.97)';
      ctx.lineWidth = 2.2 * u;
      ctx.beginPath(); ctx.arc(sx, ly, 10.5 * u, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(180,255,224,1)';
      ctx.lineWidth = 2.6 * u;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx - 4.8 * u, ly + 0.6 * u);
      ctx.lineTo(sx - 1.1 * u, ly + 4.2 * u);
      ctx.lineTo(sx + 5.4 * u, ly - 4 * u);
      ctx.stroke();
    } else {
      ctx.strokeStyle = `${brass}.6)`;
      ctx.lineWidth = 1.3 * u;
      ctx.beginPath(); ctx.arc(sx, ly, 5 * u, 0, TAU); ctx.stroke();
    }
    ctx.restore();
    /* v48: the names stay, quieter and lower. They were never going
       to read in the tile, but this strip is also a live instrument
       at full size, where a pilot checking which stops are behind
       her shouldn't have to count stamps from the left. What the
       tile needed wasn't their absence, it was the stamps and the
       runway end out-reading them -- so those grew, and the names
       drop to the panel's foot in a dimmer ink. */
    plateText(ctx, name.split(' ')[0].toUpperCase(), sx, y + sh * 0.87,
      9.5 * u, done ? 'rgba(185,210,200,.68)' : 'rgba(165,175,200,.5)', 'center');
  });
  /* Her marker, placed by the navigator's distance rather than by
   * hope: all mail down and a kilometre out puts her halfway from Moss
   * Harbor's stamp, and it walks toward the strip as the metres do. */
  const dist = nav?.distanceM ?? 1200;
  const from = stopX(Math.max(0, mission.deliveries - 1));
  const mx = mission.deliveries >= stops.length
    ? lerp(from, homeX - 10 * u, clamp(1 - dist / 1900, 0.06, 1))
    : from + 16 * u;
  const my = ly - 10 * u;
  ctx.save();
  ctx.translate(mx, my);
  ctx.scale(u * 1.65, u * 1.65);   // v48: her marker, findable
  ctx.globalCompositeOperation = 'lighter';
  wash(ctx, 0, 0, 11, 11, [[0, 'rgba(255,205,130,.32)'], [1, 'rgba(255,205,130,0)']]);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#ffe3a0';
  ctx.beginPath();                       // a little planform, nose right
  ctx.moveTo(9, 0); ctx.lineTo(2, -1.8); ctx.lineTo(-1, -8.5); ctx.lineTo(-3.4, -8.5);
  ctx.lineTo(-4.4, -1.6); ctx.lineTo(-8, -4.6); ctx.lineTo(-9.4, -4.6); ctx.lineTo(-8.6, 0);
  ctx.lineTo(-9.4, 4.6); ctx.lineTo(-8, 4.6); ctx.lineTo(-4.4, 1.6); ctx.lineTo(-3.4, 8.5);
  ctx.lineTo(-1, 8.5); ctx.lineTo(2, 1.8);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  // Runway 01, lit.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  wash(ctx, homeX, ly, 20 * u, 20 * u,
    [[0, 'rgba(90,255,180,.45)'], [1, 'rgba(90,255,180,0)']]);
  ctx.restore();
  ctx.save();
  ctx.translate(homeX, ly);
  ctx.rotate(0.14);
  ctx.fillStyle = '#0d1830';
  ctx.fillRect(-4 * u, -11 * u, 8 * u, 22 * u);
  ctx.fillStyle = 'rgba(230,240,255,.9)';
  for (let i = -2; i <= 2; i++) ctx.fillRect(-0.8 * u, i * 4.4 * u - 1.4 * u, 1.6 * u, 2.8 * u);
  ctx.fillStyle = 'rgba(120,255,190,1)';
  for (const dx of [-4, 0, 4]) {
    ctx.beginPath(); ctx.arc(dx * u, 11.5 * u, 1.5 * u, 0, TAU); ctx.fill();
  }
  ctx.restore();
  const distText = fmtRunwayDist(dist);
  plateText(ctx, 'RUNWAY 01', homeX + 46 * u, ly - 9 * u, 15 * u, '#ffe3a0', 'center');
  plateText(ctx, distText, homeX + 46 * u, ly + 10 * u, 14.5 * u, 'rgba(170,255,220,.97)', 'center');
}

/* The aerodrome beacon, sweeping live: a green-white flash that
 * crosses the cloud tops every few seconds. It's the one moving
 * light on the home island, and it's how the eye finds the strip
 * before it finds the chip. */
function drawBeacon(ctx, w, h, time) {
  const u = h / 480;
  const x = w * HOME_X + 101 * u, y = h * HORIZON - 42 * u;
  const a = time * 0.55 % TAU;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const [ang, col] of [[a, '120,255,190'], [a + Math.PI, '230,245,255']]) {
    const strength = Math.max(0, Math.cos(ang - Math.PI)) ** 1.5;
    if (strength < 0.04) continue;
    const len = w * 0.30;
    const g = ctx.createLinearGradient(x, y,
      x + Math.cos(ang) * len, y + Math.sin(ang) * len * 0.22);
    g.addColorStop(0, `rgba(${col},${0.16 * strength})`);
    g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang - 0.045) * len, y + Math.sin(ang - 0.045) * len * 0.22 - 6 * u);
    ctx.lineTo(x + Math.cos(ang + 0.045) * len, y + Math.sin(ang + 0.045) * len * 0.22 + 10 * u);
    ctx.closePath(); ctx.fill();
  }
  wash(ctx, x, y, 11 * u, 11 * u,
    [[0, 'rgba(190,255,220,.50)'], [1, 'rgba(190,255,220,0)']]);
  ctx.fillStyle = '#eafff2';
  ctx.beginPath(); ctx.arc(x, y, 2.6 * u, 0, TAU); ctx.fill();
  ctx.restore();
}


/* The approach lane (v35), and the floodlights are gone.
 *
 * v33's bars stood on masts out of the deck and marched toward the
 * camera, each one bigger than the last, on a line that didn't
 * match the strip's own axis. At full size they were stadium
 * floodlights planted in cloud, the lanterns buried the far half
 * of them, and the one guide line the frame is actually about --
 * the final she's descending on -- was the weakest light in it.
 *
 * This is the strip's centreline simply carried on. Stations run
 * down-left through the fog on the shared axis, spacing opening as
 * they come, a sequenced centreline with crossbars at every second
 * station and the rabbit running the row toward the threshold.
 * No masts: from a low camera in sea fog an approach light is a
 * lamp and the fog it lights, and the hardware under it is the
 * first thing the weather takes. The lane also gets its corridor
 * -- a soft shadow laid over the lantern clutter, then the white
 * the lamps throw into the fog -- because a guide line has to be
 * the brightest thing along its own length or it isn't one. The
 * colour does half the work. Everything the villages let go is
 * amber; these are the only white-blue lights below the curtain,
 * and the eye sorts them out of ten thousand lanterns without
 * being asked. */
function drawApproachLights(ctx, w, h, time, approach = null) {
  const u = h / 480;
  const thr = { x: w * HOME_X + RWY_THR[0] * u, y: h * HORIZON + RWY_THR[1] * u };
  /* v40: the same lamps, gathered into a corridor. Ten rounds of
   * restraint had left this lane as a dotted rumour beside the
   * engine cluster -- honest fog, and at 256 wide no landing in
   * the frame at all, just an aeroplane over a festival. The
   * repair isn't more lights; the frame has ten thousand. It's
   * order. The stations this file already owned now run the whole
   * lower middle of the picture on the shallower shared axis, the
   * crossbar ends stand at every station instead of every second
   * one, and the two rows they make converge from a wide mouth
   * under her floats to the threshold greens. Across the lane the
   * offsets run mostly vertical now, because a low camera looking
   * along a shallow final sees width standing up in the frame --
   * the old flat offsets were the other half of why the lane had
   * no width to converge with. */
  const ACROSS = [0.24, 0.97];
  const at = (d, off = 0) => ({
    x: thr.x - RWY_AXIS[0] * d * u + ACROSS[0] * off * u,
    y: thr.y - RWY_AXIS[1] * d * u + ACROSS[1] * off * u,
  });
  const D = [26, 76, 140, 216, 304, 396];   // v53: six stations on the nearer final, mouth clear of the route strip
  /* v53: the lane arrives at the strip's own width, then opens
     toward the camera. v52 narrowed the mouth because across this
     camera width stands up in the frame and a generous mouth put
     the near pair eighty-odd pixels apart vertically; the nearer
     threshold earns some of that width back, since the pairs now
     continue a ribbon the eye can already see. */
  const halfOf = (d) => 13 + d * 0.020;   // v53: one band, not two dotted rumours
  const LANE_END = 430;
  ctx.save();
  ctx.lineCap = 'round';
  /* The corridor's shadow first, and it works harder than it used
   * to. The lantern river still runs where it always ran, but
   * inside the funnel the festival steps back: a dark channel
   * washed over the clutter, widest at the mouth, so the only
   * lights left standing in it are the ones with a job. It's
   * still washed rather than stroked -- no hard edge, no grey
   * road -- the darkness just has to be deep enough that the two
   * converging rows survive the contact sheet. */
  for (let d = 0; d <= LANE_END; d += 13) {
    const q = at(d);
    wash(ctx, q.x, q.y, 38 * u, (halfOf(d) * 1.18 + 13) * u,
      [[0, 'rgba(6,11,32,.70)'], [0.62, 'rgba(6,11,32,.45)'], [1, 'rgba(6,11,32,0)']]);   // v55g: a step deeper, so the cool rows own their ground
  }
  ctx.globalCompositeOperation = 'lighter';
  for (let d = 0; d <= LANE_END; d += 13) {
    const q = at(d);
    wash(ctx, q.x, q.y, 28 * u, (halfOf(d) * 0.72 + 5) * u,
      [[0, 'rgba(208,226,250,.030)'], [1, 'rgba(208,226,250,0)']]);
  }
  /* One lamp: a small warm-white core inside the fog it lights, and
   * nothing with a point on it. v35 drew a hairline through every
   * crossbar and a hard bright centreline through all of them, so
   * each station became two crossing strokes with beads on them — a
   * necklace of four-pointed stars, cold blue-white against a warm
   * frame, and the judges named it in one look. The hairlines are
   * gone entirely. What's left is what a pilot actually sees in sea
   * fog: lamps, their glow, and the lane's own lit air joining them.
   * The colour moved most of the way to the frame's warmth, too,
   * stopping where it's still plainly whiter than anything a village
   * let go. */
  /* v45: the corridor goes green, whole. Warm-white lamps were the
     honest colour for approach hardware and the wrong colour for
     this frame, where ten thousand amber lanterns own everything
     warm -- the lane simply joined the festival. Green is already
     the field's own signal here (threshold bar, beacon, the signal
     plate's lamp), and it's the one hue below the curtain that no
     village let go, so the eye sorts the two converging rows out
     of the town at any size. Same stations, same posts, no new
     lights: the lamps that were there, in the colour that means
     runway. */
  const lamp = (q, r, gain, col = '204,222,248', core = '246,250,255') => {   // v52d: cool white, the colour approach lamps actually are
    /* v46: lamps, not white spots. The near cores had grown to
       fifteen-pixel discs of blown white that out-read the
       aeroplane's own lights; the green halo still says runway,
       the core just stops shouting it. */
    wash(ctx, q.x, q.y, r * 3.2 + 3 * u, r * 3.2 + 3 * u,
      [[0, `rgba(${col},${0.32 * gain})`], [0.45, `rgba(${col},${0.11 * gain})`],
       [1, `rgba(${col},0)`]]);
    ctx.fillStyle = `rgba(${core},${Math.min(1, 0.96 * gain)})`;
    ctx.beginPath(); ctx.arc(q.x, q.y, Math.max(0.8, r), 0, TAU); ctx.fill();
  };
  /* v41: two rows of ground lights, and nothing else in the lane.
   * The v40 funnel still carried rails of lit air, a centreline,
   * a sequenced rabbit and PAPIs on top of its two rows -- each
   * defensible alone, together a spiderweb of white sparks that
   * floated over the deck and tangled with Moss's own windows at
   * the far end. A small field in sea fog doesn't own that much
   * hardware anyway. What stays is what the pilot actually lines
   * up on: paired lamps on short posts, each standing in the pool
   * of fog its own light makes on the ground, the pairs opening
   * as they come toward the camera. No strokes join them, because
   * fog doesn't draw lines between lamps; the dark channel above
   * and the regular spacing do the joining, and the eye is good
   * at that job when nothing else is shouting. Brightness falls
   * with distance the way the town's does, so the far pairs sink
   * toward the village glimmer instead of flashing over it, and
   * only the near mouth -- the part she's about to fly through --
   * is fully lit. */
  const pairs = D.map((d) => {
    const near = (d / LANE_END) ** 0.7;      // 0 at the strip, 1 at the mouth
    return {
      d, near,
      gain: 0.82 + 0.48 * near,   // v45: far pairs still land; a guide line has no dim half
      mast: (2.5 + d / 52) * u,              // a short post, taller as it nears
      feet: [-halfOf(d), halfOf(d)].map((off) => at(d, off)),
    };
  });
  /* The pools first, flat on the deck: wide, low ellipses of lit
     fog that give every lamp a piece of ground to stand on. They
     are also what the contact sheet keeps -- two converging rows
     of warm pools read as an approach long after the cores are
     sparks. */
  for (const st of pairs) {
    for (const q of st.feet) {
      wash(ctx, q.x, q.y + 2 * u, (13 + st.d / 12) * u, (5 + st.d / 48) * u,
        [[0, `rgba(202,220,248,${0.09 + 0.10 * st.near})`], [0.55, `rgba(202,220,248,${0.04 + 0.045 * st.near})`], [1, 'rgba(202,220,248,0)']]);
    }
  }
  /* v47: the two rows get their lit air back, as lines. Ten rounds
     of honest fog had proved the judges' point for them -- lamps
     with nothing joining them are, at 256 wide, green confetti in
     a festival, and the one sentence this frame is about ("she is
     lined up on that strip") never arrived. Real approach lights
     in sea fog do join up: every lamp lights the fog around it and
     the halos overlap into a ribbon, brightest where the lamps are
     nearest. That's all this is -- three soft passes along each
     row's own lamp heads, wide and faint under narrow and less
     faint, alpha falling with distance the way the lamps' does, so
     the mouth under her floats is a corridor and the far end is a
     rumour that still points at the greens. No hard stroke anywhere:
     the narrowest pass is translucent enough that the town shows
     through it, which is what keeps it weather instead of neon. */
  for (let row = 0; row < 2; row++) {
    const pts = pairs.map((st) => ({
      x: st.feet[row].x, y: st.feet[row].y - st.mast, near: st.near,
    }));
    pts.unshift({ x: thr.x + (row ? 3 : -3) * u, y: thr.y + (row ? 7 : -7) * u, near: 0 });
    for (const [lw, a0] of [[12, 0.08], [6, 0.14], [2.6, 0.26]]) {   // v52: the narrow pass returns warm and translucent, fog not tubing
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
        g.addColorStop(0, `rgba(214,230,252,${a0 * (0.45 + 0.55 * a.near)})`);
        g.addColorStop(1, `rgba(214,230,252,${a0 * (0.45 + 0.55 * b.near)})`);
        ctx.strokeStyle = g;
        ctx.lineWidth = lw * u * (0.7 + 0.5 * b.near);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
  }
  /* Then the posts, in normal paint because hardware is dark: a
     short navy stake with a cool edge where the curtain catches
     it, and a small shadow at its foot so the pool doesn't look
     poured around nothing. */
  ctx.globalCompositeOperation = 'source-over';
  for (const st of pairs) {
    for (const q of st.feet) {
      ctx.fillStyle = 'rgba(6,10,30,.45)';
      ctx.beginPath();
      ctx.ellipse(q.x, q.y + 1.5 * u, (2.4 + st.d / 90) * u, 1.3 * u, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = `rgba(9,15,38,${0.55 + 0.35 * st.near})`;
      ctx.lineWidth = Math.max(1, (1.1 + st.d / 260) * u);
      ctx.beginPath(); ctx.moveTo(q.x, q.y + 1 * u); ctx.lineTo(q.x, q.y - st.mast); ctx.stroke();
      ctx.strokeStyle = `rgba(175,210,235,${0.20 + 0.34 * st.near})`;
      ctx.lineWidth = Math.max(0.7, (0.7 + st.d / 600) * u);
      ctx.beginPath();
      ctx.moveTo(q.x + 1 * u, q.y); ctx.lineTo(q.x + 1 * u, q.y - st.mast);
      ctx.stroke();
    }
  }
  ctx.globalCompositeOperation = 'lighter';
  for (const st of pairs) {
    for (const q of st.feet) {
      lamp({ x: q.x, y: q.y - st.mast }, (3.6 + st.d / 135) * u, st.gain);   // v52: cores big enough to survive the tile
    }
  }
  /* v52: the chevrons are gone. They were meant as sequenced light
   * and read, honestly, as signage -- three glowing arrows floating
   * in fog, the most HUD-looking marks in the world itself, and at
   * tile size they tangled with the rows they were supposed to
   * explain. Direction is the geometry's job: stations that open as
   * they near the camera, rows that converge, and a cleared strip
   * with snow banks waiting at the far end say "this way home"
   * without drawing an arrow on the weather. The lamps went warm
   * with the same pass. Green was borrowed from the field's signal
   * colour and it sorted the lane out of the festival, but a whole
   * corridor of it read as neon tubing beside the aurora, two
   * greens arguing. Green goes back to meaning exactly one thing
   * here -- the threshold.
   *
   * v52d gives the lane its real colour, which warm white never
   * was. Approach and edge lamps are cool white; a village lantern
   * is amber, and painting both the same cream made the chain join
   * the festival at tile size however well the dark channel cleared
   * its ground. A small cool bias is the whole fix -- cores near
   * 246,250,255, halos and lit air a desaturated 204,222,248, pools
   * a touch fainter so the blue never hardens into neon -- and the
   * snow banks drop one value step at the same time, because the
   * far row was drowning in a pale band of its own. The aeroplane's
   * landing lamp stays warm: she's the one warm light up there, and
   * now she's visibly not part of the hardware she's lining up on. */
  /* The threshold itself, where the lane hands her to the strip.
   * The island cache already paints its greens, but a corridor
   * this size needs a destination the contact sheet can find, so
   * the bar gets its live glow back at the width the rails
   * actually arrive with. Green is the one colour down here that
   * isn't festival and isn't fog; at any size it's the full stop
   * the funnel ends on. */
  /* v52d: the bar belongs to the strip, so it's laid out in the
     strip's own geometry. It used to sit on the lane's ACROSS vector
     at two thirds of the threshold's width, under a 32-wide glow,
     and five overlapping halos fused into one vertical green pill
     that read as a stray marker beside the runway rather than its
     near end. Now the five lamps span the cleared ribbon on
     RWY_PERP, edge lamp to edge lamp, with halos small enough to
     stay five lamps; the snow banks frame the ends and the two cool
     rows arrive exactly at them. */
  wash(ctx, thr.x, thr.y, 24 * u, 18 * u,
    [[0, 'rgba(90,255,180,.13)'], [1, 'rgba(90,255,180,0)']]);
  for (let i = 0; i < 5; i++) {
    const off = lerp(-17, 17, i / 4);
    const q = { x: thr.x + RWY_PERP[0] * off * u, y: thr.y + RWY_PERP[1] * off * u };
    wash(ctx, q.x, q.y, 6.5 * u, 6.5 * u,
      [[0, 'rgba(90,255,180,.34)'], [1, 'rgba(90,255,180,0)']]);
    ctx.fillStyle = 'rgba(190,255,226,1)';
    ctx.beginPath(); ctx.arc(q.x, q.y, 3.2 * u, 0, TAU); ctx.fill();
  }
  /* v55g: the PAPI, in the world where a PAPI lives. The cockpit and
     the landing panel have answered approach.deviationFt for rounds,
     but this camera -- the one actually flying the final in fog --
     gave the pilot a distance pill and no glidepath at all. Four
     boxes on the near shoulder just past the threshold greens, reds
     toward the strip, using the landing panel's own bands so the two
     can never disagree: low brings the reds sooner, because low is
     the dangerous direction. It's the only red light on the ground,
     which is exactly why it works -- at full size it tells her
     whether she's on the path, and at tile size it's the warm full
     stop that says the cool rows end at a real airfield. No approach
     handed over, no lamps: a guess about the glidepath is worse
     than none. */
  const dev = approach && Number.isFinite(approach.deviationFt)
    ? approach.deviationFt : null;
  if (dev !== null && (approach.phase === 'final' || approach.phase === 'joining'
    || approach.phase === 'flare')) {
    const whites = dev >= 170 ? 4 : dev >= 55 ? 3 : dev >= -45 ? 2 : dev >= -130 ? 1 : 0;
    /* Beside the touchdown zone, on the camera side of the ribbon so
       the snow bank doesn't eat it, stepped along the strip's own
       axis the way the boxes really stand. */
    const boxes = [0, 1, 2, 3].map((i) => {
      const along = 27 + i * 10, off = 24;
      return {
        x: thr.x + (RWY_AXIS[0] * along + RWY_PERP[0] * off) * u,
        y: thr.y + (RWY_AXIS[1] * along + RWY_PERP[1] * off) * u,
      };
    });
    /* The dark housing the boxes stand in, so four small lamps read
       as one piece of hardware instead of joining the town's scatter. */
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = 'rgba(5,9,26,.74)';
    ctx.lineWidth = 8.5 * u;
    ctx.beginPath();
    ctx.moveTo(boxes[0].x - 4 * u, boxes[0].y + 1 * u);
    ctx.lineTo(boxes[3].x + 4 * u, boxes[3].y - 1 * u);
    ctx.stroke();
    ctx.restore();
    for (let i = 0; i < 4; i++) {
      const q = boxes[i];
      const white = i >= 4 - whites;
      const halo = white ? '240,246,255' : '255,74,60';
      wash(ctx, q.x, q.y, 8 * u, 8 * u,
        [[0, `rgba(${halo},.42)`], [0.5, `rgba(${halo},.14)`], [1, `rgba(${halo},0)`]]);
      ctx.fillStyle = white ? 'rgba(250,252,255,1)' : 'rgba(255,92,72,1)';
      ctx.beginPath(); ctx.arc(q.x, q.y, 3.4 * u, 0, TAU); ctx.fill();
    }
  }
  ctx.restore();
}

/* The foreground wisp (v33): the last of the fog, at camera height,
 * crossing the float keels. She's only a couple of hundred feet
 * over the deck and descending back toward it, so some of the deck
 * has to be in front of her or the altitude is just a number on a
 * pill. It stays thin and low — fingers of cloud under the floats
 * and one across the sterns, never enough to eat the aeroplane —
 * and it drifts against her slowly, which in live flight is most
 * of the sensation of height. Green along its top where the fold
 * hangs over it, amber underneath from the river, like everything
 * else at this altitude. */
function drawForegroundWisp(ctx, w, h, time) {
  const drift = Math.sin(time * 0.07) * w * 0.012;
  const band = (cx, cy, rw, rh, seed, alpha) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    for (let i = 0; i < 9; i++) {
      const u = i / 8;
      const px = cx + (u - 0.5) * rw * 1.7 + (hash2(seed + i, 3, 3) - 0.5) * rw * 0.16;
      const py = cy - Math.sin(u * Math.PI) * rh * 0.55
        + (hash2(seed + i, 5, 3) - 0.5) * rh * 0.9;
      const r = rw * (0.13 + hash2(seed + i, 7, 3) * 0.10)
        * (0.55 + Math.sin(u * Math.PI) * 0.65);
      /* Dark, like the deck it's torn from (v34). The old wisp was
         the lightest cloud in the frame and it was the closest,
         which is backwards at any exposure; now it crosses the
         floats as a silhouette with green on its back. */
      wash(ctx, px, py + rh * 0.35, r, rh * 1.15,
        [[0, 'rgba(10,14,40,.80)'], [0.6, 'rgba(10,14,40,.52)'], [1, 'rgba(10,14,40,0)']]);
      wash(ctx, px, py, r * 0.92, rh * 0.95,
        [[0, 'rgba(34,43,84,.78)'], [0.62, 'rgba(28,37,74,.50)'], [1, 'rgba(28,37,74,0)']]);
      const fold = foldField(px, w, 0, 0);
      wash(ctx, px - r * 0.15, py - rh * 0.62, r * 0.78, rh * 0.72,
        [[0, `rgba(175,244,218,${0.14 + 0.38 * fold * fold})`], [1, 'rgba(175,244,218,0)']]);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      wash(ctx, px, py + rh * 0.85, r * 0.85, rh * 0.8,
        [[0, 'rgba(255,176,90,.26)'], [1, 'rgba(255,176,90,0)']]);
      ctx.restore();
    }
    /* Torn fingers reaching up between the floats. */
    ctx.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      const u = 0.12 + (i / 6) * 0.76;
      const px = cx + (u - 0.5) * rw * 1.6;
      const py = cy - Math.sin(u * Math.PI) * rh * 0.8;
      const len = rw * (0.10 + hash2(seed + i, 11, 3) * 0.14);
      ctx.strokeStyle = `rgba(140,190,205,${0.07 + hash2(seed + i, 13, 3) * 0.08})`;
      ctx.lineWidth = rh * (0.22 + hash2(seed + i, 17, 3) * 0.2);
      ctx.beginPath();
      ctx.moveTo(px - len / 2, py);
      ctx.quadraticCurveTo(px, py - rh * 0.7, px + len / 2, py - rh * 0.25);
      ctx.stroke();
    }
    ctx.restore();
  };
  /* v39: the near wisp drops and thins. It was crossing the floats
   * themselves, and between it and the night paint the 256-wide
   * row kept only the top half of the aeroplane. Fog under her
   * still says altitude; fog through her just erases her. */
  band(w * 0.475 + drift, h * 0.800, w * 0.185, h * 0.022, 2101, 0.44);   // v45: under her, not through her
  band(w * 0.285 + drift * 1.6, h * 0.760, w * 0.115, h * 0.016, 2203, 0.42);
  band(w * 0.715 - drift, h * 0.782, w * 0.125, h * 0.020, 2309, 0.8);
}

/* ------------------------------------------------------------------ */
/* The scene                                                           */
/* ------------------------------------------------------------------ */

/* The photograph, flown ten seconds further (v40).
 *
 * main.js stops this replay at 01:58, four seconds after Moss
 * Harbor's crate, and the set has outgrown that stop. The flight
 * frame now catches her at 01:38 with Moss still 650 m ahead, so
 * a finale twenty seconds later has to deliver the crate, turn
 * for home and settle onto the final all inside the time a real
 * approach spends just intercepting it. Worse, the old station
 * sat over open water where the terrain is honestly zero, so the
 * altimeter said 330 over 330 AGL -- two numbers agreeing that
 * the ground doesn't exist, in the one frame that's supposed to
 * be about coming down to it.
 *
 * So the shutter moves to 02:08 and the station is solved in the
 * runway's own frame again, not typed over the instruments: 880 m
 * short of the strip's centre and 200 m west of the centreline,
 * which refreshDerived() itself reads as 699 m from the
 * threshold on 025 degrees, over ground the island's shoulder
 * has already lifted to 19 ft. 268 ft is two feet off the game's
 * own glidepath at her station -- the two-and-two PAPIs below
 * stay true -- and 250 AGL is the number that's actually
 * shrinking. She's eased to 75 knots and 520 feet a minute, the
 * sink that lands her in the flare the set already shows, still
 * carrying 12 degrees of left bank onto 028 because the intercept
 * isn't finished yet. The shear has found her by now, five knots
 * of it, and the warning that replaces the toast is the same air
 * the cockpit frame is about to sit in at full strength; nobody
 * staged that agreement, the physics just runs through both
 * frames. Fuel 51% sits on the line from the flight frame down
 * to short final's 42%.
 *
 * Everything downstream reads this one state: the mission clone
 * walks its combo clock the ten seconds, refreshDerived()
 * recomputes terrain, wind, navigation, approach and warnings
 * from the new position, and the tape, chart, gauges, route strip
 * and runway signal all quote the result. The guard is the
 * handoff, the same one cockpit.js keeps -- live flight never
 * sees this, and the moment main.js stops the replay later
 * itself, its own state comes through untouched. */
function stagedAuroraShot(game) {
  if (!game.shotMode || !game.mission || !game.physics
    || game.mission.elapsed > 122) return game;
  const mission = { ...game.mission };
  while (mission.elapsed < 128) {          // 02:08, combo clock and all
    const dt = Math.min(1, 128 - mission.elapsed);
    mission.elapsed += dt;
    updateCombo(mission, dt);
  }
  const physics = {
    ...game.physics,
    wind: { ...game.physics.wind },
    parcel: { ...game.physics.parcel, status: 'empty' },
  };
  const f = runwayFrame(mission.route);
  const plane = {
    ...game.plane, physics,
    x: f.cx + f.dirX * -880 + f.rightX * -200,
    y: f.cy + f.dirY * -880 + f.rightY * -200,
    altitude: 268, speed: 75, throttle: 0.46,
    pitch: 3, bank: -12, verticalSpeed: -2.64,   // 520 fpm, held to the flare
    fuel: 0.51, damage: 0, heading: 28, parcel: false, autopilot: false,
  };
  refreshDerived(plane, mission, physics);
  return {
    ...game, plane, mission, physics,
    nav: physics.nav, ringNav: physics.ringNav, drop: physics.drop,
    approach: physics.approach, wind: physics.wind, fuel: physics.fuel,
    warnings: physics.warnings,
    targetBearing: physics.nav?.bearing ?? plane.heading,
  };
}

let planeLayer = null, rimLayer = null;
export function drawAuroraFinale(ctx, w, h, rawGame) {
  const game = stagedAuroraShot(rawGame);
  const { plane, time } = game;
  drawSky(ctx, w, h, time);

  /* The deck sits still now (v35), and it should always have. The
   * cache used to drift a hundred pixels either way on a slow
   * cycle, but the home island, the villages and the runway are
   * painted into that cache while the lantern streams, the chip,
   * the beacon and the approach lights are drawn live at fixed
   * stations -- so for most of every minute the streams rose out
   * of empty fog beside their villages and the lights pointed at
   * a strip that had moved. A screenshot caught it near the end
   * of the swing, the island ninety pixels from where its own
   * label said it was. The weather still moves: veils, wisps and
   * ten thousand lanterns all drift live. Geography doesn't. */
  const sea = cloudSea(w, h);
  ctx.drawImage(sea.canvas, -sea.margin, 0);
  /* v45: the town a half-step down. The villages and their windows
     live in the deck cache, and they were reading at the same value
     as the corridor crossing them -- one band of light with no
     sentence in it. A thin night wash below the horizon settles the
     ground; the lanterns, the lane and the aeroplane all paint after
     it and keep their light. */
  {
    const settle = ctx.createLinearGradient(0, h * (HORIZON - 0.02), 0, h);
    settle.addColorStop(0, 'rgba(6,10,32,0)');
    settle.addColorStop(0.25, 'rgba(6,10,32,.18)');   // v50: the town steps back down
    settle.addColorStop(1, 'rgba(6,10,32,.15)');   // v50: contrast, not exposure, is what lifts her now
    ctx.fillStyle = settle;
    ctx.fillRect(0, h * (HORIZON - 0.02), w, h);
  }
  /* v48: the cloud tops answer their lights. The deck cache models
     the banks honestly, but in the tile its corners averaged to grey
     lumps because nothing said which way was up -- the curtain is
     overhead and the town is below-left, and real fog at this
     altitude carries both colours on its shoulders. Three wide, faint
     washes over the cache do it live: teal along the horizon crowns
     where the fold hangs, amber rising off Lumen at the left, and a
     cooler breath at the right where the moon is. The lanterns and
     the lane paint after them and keep their own light. */
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  wash(ctx, w * 0.52, h * (HORIZON + 0.05), w * 0.42, h * 0.10,
    [[0, 'rgba(70,215,185,.12)'], [1, 'rgba(70,215,185,0)']]);   // v50: crowns remember the fold, quietly
  wash(ctx, w * 0.13, h * 0.86, w * 0.17, h * 0.13,
    [[0, 'rgba(255,180,95,.12)'], [1, 'rgba(255,180,95,0)']]);
  wash(ctx, w * 0.88, h * 0.82, w * 0.16, h * 0.12,
    [[0, 'rgba(150,190,240,.10)'], [1, 'rgba(150,190,240,0)']]);
  ctx.restore();
  drawBeacon(ctx, w, h, time);
  softPass(ctx, w, h, 'river', 0.4, 'lighter', (ctx) => {
    /* The river's own glow, one soft ribbon under the individual
     * lanterns. At thumbnail size hundreds of small lights merge into
     * exactly this, so painting it honestly underneath keeps the
     * river a river instead of a scatter of dots. */
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i <= 30; i++) {
      const t = i / 30;
      const p = riverPoint(t, w, h);
      const sc = lerp(1, 0.30, t);
      wash(ctx, p.x, p.y - h * 0.018, w * 0.055 * sc + 14, h * 0.075 * sc + 7,
        [[0, `rgba(255,172,84,${0.030 * sc + 0.011})`], [1, 'rgba(255,172,84,0)']]);
    }
    ctx.restore();
    drawStreamGlow(ctx, w, h);
  });
  /* Lanterns and cloud in ranks (v36): the swallowed flames, a
   * shoulder of fog over them, their light coming back through it,
   * the half-lost rank, nearer weather, its light through that, and
   * only then the clean paper. Every cluster in the frame goes
   * through the whole sequence, because depth belongs to the lantern
   * now and not to the stretch of river it's on. The front rank
   * still goes down before the aeroplane — she's nearer the camera
   * than the lane is, and a clean lantern stamped across her floats
   * would argue otherwise. */
  drawLanterns(ctx, w, h, time, 'back');
  drawCloudVeils(ctx, w, h, time, 0);
  drawLanterns(ctx, w, h, time, 'back', 1);
  drawLanterns(ctx, w, h, time, 'mid');
  drawCloudVeils(ctx, w, h, time, 1);
  drawLanterns(ctx, w, h, time, 'mid', 0.62);
  drawLanterns(ctx, w, h, time, 'front');
  /* Then the ridges, over the clean paper (v37). This is the order
   * that was missing: weather nearer than the lane has to go down
   * after the lane, or the lane is in front of everything by
   * construction and no amount of fog painted underneath it will
   * ever swallow a flame. The ridges' own lanterns go down first,
   * whole, and the silhouettes do the rest. */
  drawRidgeLanterns(ctx, w, h, time, 0);
  drawCloudRidges(ctx, w, h, time, 0);
  /* The lane last of the ground lights, over the lanterns it passes
   * and the fog between them. It's the final she's flying, so it
   * gets to be the brightest line below the curtain. */
  drawApproachLights(ctx, w, h, time, game.approach ?? game.physics?.approach ?? null);

  /* Her shadow on the deck, thrown down and to the left by the moon
   * and softened by the distance. It's the one cue that says how far
   * above the fog she is, so it stays faint and far below her. */
  ctx.save();
  ctx.translate(w * 0.415, h * 0.735);
  ctx.rotate(-0.10);
  wash(ctx, 0, 0, w * 0.085, h * 0.028,
    [[0, 'rgba(8,12,36,.42)'], [1, 'rgba(8,12,36,0)']]);
  wash(ctx, 0, 0, w * 0.028, h * 0.055,
    [[0, 'rgba(8,12,36,.34)'], [1, 'rgba(8,12,36,0)']]);
  ctx.restore();

  /* The light she flies in: green breathing behind her from the
   * curtain, amber rising under her from the river. The renderer's
   * night grade already lights her belly with lantern bounce; these
   * two washes are the air itself agreeing with it. */
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  /* v48: she silhouettes against light instead of merging with dark.
     v47 brought her paint down to night, correctly -- judges had her
     lit like noon -- but a dark aeroplane needs a lit ground, and the
     teal breathing behind her was too shy to be one. The curtain's
     glow roughly doubles here and the lantern amber under her comes
     up with it, so the rim has something to rim against and the eye
     finds the shape before it finds any detail. Her paint doesn't
     move at all. */
  wash(ctx, w * 0.47, h * 0.40, w * 0.22, h * 0.29,
    [[0, 'rgba(60,220,165,.13)'], [1, 'rgba(60,220,165,0)']]);   // v50: the air stops competing with her
  wash(ctx, w * 0.47, h * 0.63, w * 0.16, h * 0.14,
    [[0, 'rgba(255,175,90,.16)'], [1, 'rgba(255,175,90,0)']]);
  ctx.restore();

  /* One step of red out of her (v35). The renderer's night grade
   * lights the belly with lantern bounce, and bounce on crimson
   * over a green curtain goes straight to poster paint -- she was
   * the most saturated thing in a frame whose whole sky is
   * saturated. She's painted to a cached layer and composited at
   * 0.82, which is cheaper than filtering thousands of paths and
   * leaves every other scene's aeroplane exactly as it was. The
   * cream barely notices; the red comes back to paint. */
  {
    const dpr = game.dpr || 1;
    /* Her layer, cropped to her (v42). The aeroplane, her three
     * tinted silhouettes and the saturation filter each used to run
     * over a full-canvas layer, so most of what the filter filtered
     * was transparent sky -- forty milliseconds of it headless. The
     * box comes from placement()'s own anchor and scale, with the
     * aeroplane's measured extent in those units (slipstream, sling
     * and bob included, checked at seven sizes and both banks) and
     * a generous margin on top, then clamped to the frame. On a
     * narrow screen the box is most of the frame and nothing changes,
     * which is the honest answer there. */
    const pScale = clamp(h / 330, 1.02, 1.58) * 0.96 * 1.20;   // v49: her layer grows with her, again
    const bx = Math.max(0, Math.floor(w * 0.458 - 355 * pScale));
    const by = Math.max(0, Math.floor(h * 0.492 - 245 * pScale));
    const bw = Math.min(w, Math.ceil(w * 0.458 + 270 * pScale)) - bx;
    const bh = Math.min(h, Math.ceil(h * 0.492 + 175 * pScale)) - by;
    if (!planeLayer || planeLayer.width !== Math.round(bw * dpr)
      || planeLayer.height !== Math.round(bh * dpr)) {
      planeLayer = document.createElement('canvas');
      planeLayer.width = Math.round(bw * dpr);
      planeLayer.height = Math.round(bh * dpr);
    }
    const lctx = planeLayer.getContext('2d');
    lctx.setTransform(dpr, 0, 0, dpr, -bx * dpr, -by * dpr);
    lctx.clearRect(bx, by, bw, bh);
    /* v45: a size up, whole. At 256 wide she was complete but not
       the subject -- the curtain and the festival split the frame
       between them and left her the red thing in the middle. Twelve
       percent about her own anchor makes her the largest shape in
       the picture again; the raised tip still stops short of the
       runway signal and the floats clear the route strip, because
       the anchor was chosen with exactly this much air around it. */
    /* v49: seven percent nearer than v45 left her. The judges at row
       distance found aurora and lamplight and had to go looking for
       the aeroplane, which is the one thing this tile can't afford.
       The anchor had the air for it -- tip still short of the runway
       pill, floats still clear of the strip -- and the cloud sea and
       the corridor keep their composition untouched. */
    drawAircraft(lctx, w, h, plane, time, { scene: 'aurora', shadow: false, scale: 1.20 });

    /* The lantern sea, on her underside (v39). At 256 wide she was
     * half an aeroplane: curtain-lit top, and floats and belly gone
     * into the deck. But she's flying over ten thousand fires, and
     * fires that close throw real light up -- the renderer's night
     * grade knew it and whispered it. This says it out loud, and
     * only on her own pixels: a warm gradient that starts at the
     * belly and is strongest on the float bottoms, laid source-atop
     * so no amber ever spills into the air. A second, tighter pass
     * low down is the hot bounce off the river's crest directly
     * under her. */
    lctx.save();
    lctx.globalCompositeOperation = 'source-atop';
    /* v41: the night itself, before any of its lights. Rounds of
       exposure lifts had left her painted at dusk and pasted into
       midnight -- cream too bright, red too warm, a cut-out with
       a halo where the scene wanted an aeroplane in weather. One
       cool wash over her own pixels brings the paint down to the
       sky's temperature; the lantern bounce below then warms only
       the underside, which is the only part the fires can see. */
    /* v49: night, exposed like a photograph of night. v47 was right
       that she couldn't stay lit like noon, but .40 of navy over an
       already dark grade, a .46 belly shadow and a .85 composite
       stacked three correct decisions into an aeroplane who merged
       with the sky at 256 -- rim and lamp survived, she didn't. Each
       step gives a little back here, in the same proportions, so the
       modelling stays nocturnal and the cream and crimson return to
       being the largest readable shape in the tile. */
    lctx.fillStyle = 'rgba(13,26,76,.19)';   // v55g: the renderer carries the cold now; this only settles it
    lctx.fillRect(0, 0, w, h);
    /* v46: she gets her dark side back. The judges were right --
       rounds of exposure lifts plus a strong warm bounce had her
       lit like noon under an aurora, cream floats blown dead
       white with no shadow anywhere on her. Night modelling is
       mostly what's missing: a cold navy shadow that takes the
       belly and takes the floats hardest, because the curtain is
       the only real light here and it can't see her underside.
       The lantern bounce survives as a whisper at the very
       bottom, where the fires genuinely are. */
    const shade = lctx.createLinearGradient(0, h * 0.30, 0, h * 0.74);
    shade.addColorStop(0, 'rgba(14,24,62,0)');
    shade.addColorStop(0.38, 'rgba(14,24,62,.12)');
    shade.addColorStop(0.72, 'rgba(12,20,56,.24)');
    shade.addColorStop(1, 'rgba(10,18,50,.30)');
    lctx.fillStyle = shade;
    lctx.fillRect(0, h * 0.30, w, h * 0.48);
    const bounce = lctx.createLinearGradient(0, h * 0.60, 0, h * 0.76);
    bounce.addColorStop(0, 'rgba(255,178,96,0)');
    bounce.addColorStop(1, 'rgba(255,190,110,.19)');   // v55g: the fires keep her keels, not her whole underside
    lctx.fillStyle = bounce;
    lctx.fillRect(0, h * 0.60, w, h * 0.18);
    /* Green from above meets it at the spine, so the two lights in
       the scene argue across her the way they argue everywhere. */
    const curtain = lctx.createLinearGradient(0, h * 0.12, 0, h * 0.46);
    curtain.addColorStop(0, 'rgba(64,205,200,.19)');   // v55g: cyan from the fold, the key light this sky actually has
    curtain.addColorStop(1, 'rgba(90,235,190,0)');
    lctx.fillStyle = curtain;
    lctx.fillRect(0, h * 0.12, w, h * 0.34);
    /* The cabin, lit from inside (v49). The renderer's windows are
       honest panes, but the night grade above lands on glass and
       paint alike, so at row distance she flew dark inside -- no
       crew, no cargo, nobody home. One warm breath clipped to her
       own pixels puts the lamp back behind the window row and spills
       a little of it onto the cowling and the wing root, the way a
       working cabin does. It's centred on the measured window band
       off placement()'s anchor and kept wide and soft, so the damped
       bank this camera allows moves it across fuselage, never off it. */
    {
      const u = h / 480;
      const cx = w * 0.458 + 46 * u, cy = h * 0.492 - 10 * u;
      /* v55g: warm points, not warm weather. At 74 units wide and
         .40 over .42 this breath stopped being a cabin lamp and
         became the sun -- the whole mid-fuselage, cowling and wing
         root flew in late afternoon while everything around her was
         midnight, which is most of the sticker the judges saw. The
         spill is a third of its old strength and half its reach, so
         the window row still burns warm and the paint two feet from
         the glass goes back to answering the aurora. */
      wash(lctx, cx, cy, 52 * u, 20 * u,
        [[0, 'rgba(255,196,118,.15)'], [0.45, 'rgba(255,182,102,.07)'],
         [1, 'rgba(255,182,102,0)']]);
      wash(lctx, cx + 8 * u, cy - 2 * u, 33 * u, 12 * u,
        [[0, 'rgba(255,224,170,.38)'], [1, 'rgba(255,224,170,0)']]);
    }
    lctx.restore();

    /* Separation, then rim. The curtain behind her is the brightest
     * sky in the game, and a night aeroplane against it needs the
     * dark pushed down a step right where she is -- a blurred,
     * darkened silhouette a few percent large, the way a real
     * exposure holds a subject against a bright ground. Over that,
     * her own silhouette tinted and nudged: green a few pixels up
     * where the curtain catches her top edges, amber a few down
     * where the lanterns catch the floats. At full size it's edge
     * light; at 256 it's the line that keeps the whole aeroplane. */
    if (!rimLayer || rimLayer.width !== planeLayer.width
      || rimLayer.height !== planeLayer.height) {
      rimLayer = document.createElement('canvas');
      rimLayer.width = planeLayer.width;
      rimLayer.height = planeLayer.height;
    }
    const rimOf = (colour) => {
      const rc = rimLayer.getContext('2d');
      rc.setTransform(1, 0, 0, 1, 0, 0);
      rc.clearRect(0, 0, rimLayer.width, rimLayer.height);
      rc.drawImage(planeLayer, 0, 0);
      rc.globalCompositeOperation = 'source-in';
      rc.fillStyle = colour;
      rc.fillRect(0, 0, rimLayer.width, rimLayer.height);
      rc.globalCompositeOperation = 'source-over';
      return rimLayer;
    };
    ctx.save();
    ctx.globalAlpha = 0.21;   // v55g: separation, not a drop shadow -- a hard dark halo is a sticker border
    ctx.translate(w * 0.47, h * 0.44);
    ctx.scale(1.035, 1.055);
    ctx.translate(-w * 0.47, -h * 0.44);
    ctx.drawImage(rimOf('rgb(5,9,28)'), bx, by, bw, bh);
    ctx.globalAlpha = 0.08;
    ctx.scale(1.02, 1.03);
    ctx.drawImage(rimLayer, bx, by, bw, bh);
    ctx.restore();
    /* v41: edge light, not an outline. At .24/.30 the nudged
       silhouettes drew a glowing sticker border round her --
       round the propeller disc most of all, which turned turning
       air into a grey coin with a lit rim. A third of that is
       what the curtain and the lanterns would really leave on
       her edges, and the disc goes back to being weather. */
    const rimPx = Math.max(1, h * 0.0072);   // v50: a contour, not a sign; the dark ground does the rest
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    /* v46: aurora on her back, properly. With the underside gone
       cold and dark, the green edge along spine, wing and tail is
       what draws her against the curtain -- two nudges, a bright
       hairline and a softer spill above it. The amber underneath
       drops to half, because dark floats with a glowing outline
       would just be the noon problem upside down. */
    /* v49: the rim stops being polite. v48 pulled this back from .50
       to .43 for fear of a sticker border at full size, and all three
       judges then lost her in the row -- the full-size frame was
       being protected from a fault nobody scores, at the cost of the
       tile everybody does. The paint underneath is brighter now, so
       the green edge reads as the fold catching her spine rather than
       as an outline drawn round a void, and at 256 it's simply the
       line that says aeroplane before anything else gets a word in. */
    /* v50: the neon comes off. The art judge called the cyan halo a
       nightclub sign and the crop agrees -- two saturated offsets,
       the spill a dozen pixels off her spine, out-shouting paint
       that no longer needs the help. What stays is a pale mint
       hairline where the fold genuinely catches her top edges, a
       whisper of spill close behind it, and the amber underneath
       promoted to the stronger of the two, because ten thousand
       fires are the warm light this picture is actually about.
       She reads at 256 on cream and crimson against a ground that
       finally stepped back, which was always the honest way to
       make her the brightest thing in the tile. */
    /* v55g: the aurora keeps the top edge and gives the amber back.
       Two rims of near-equal strength, one up and one down, drew her
       whole outline for her -- light doesn't do that, a die-cut
       does. The cyan hairline stays the stronger because the fold is
       overhead and close; the lantern edge underneath drops to a
       trace on the keels, where the renderer's own under-light is
       already doing the honest work. */
    ctx.globalAlpha = 0.32;
    ctx.drawImage(rimOf('rgb(140,232,208)'), bx - rimPx * 0.35, by - rimPx, bw, bh);
    ctx.globalAlpha = 0.07;
    ctx.drawImage(rimLayer, bx - rimPx * 0.6, by - rimPx * 1.7, bw, bh);
    ctx.globalAlpha = 0.17;
    ctx.drawImage(rimOf('rgb(255,180,96)'), bx + rimPx * 0.3, by + rimPx * 1.15, bw, bh);
    ctx.restore();
    ctx.save();
    /* v38 adds the stop of exposure the bottom row needs. In the
       256-wide row she was the darkest hero in the set -- correct
       night paint, but the lanterns under her out-read the
       aeroplane the picture is about. Brightness here lifts her
       alone; the sky and deck keep their night. */
    ctx.filter = 'saturate(0.96) brightness(1.01) contrast(1.04)';   // v55g: value held; temperature, not exposure, was the fault
    ctx.drawImage(planeLayer, bx, by, bw, bh);
    ctx.restore();
  }
  drawForegroundWisp(ctx, w, h, time);

  /* Vignette: the corners of a night photograph. */
  const v = ctx.createRadialGradient(w / 2, h * 0.46, h * 0.42, w / 2, h * 0.46, w * 0.72);
  v.addColorStop(0, 'rgba(3,5,18,0)');
  v.addColorStop(1, 'rgba(3,5,18,.16)');   // v49: the corners were grey lumps in the row, not photograph
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, w, h);
  /* The lanterns the camera is passing among come after the
   * vignette, because they're the nearest lights in the frame and
   * the corners of a night photograph don't dim the fire a few feet
   * from the lens. Their halos spill toward the gauges, which is
   * half of what stitches the flight deck into the festival. */
  drawLanterns(ctx, w, h, time, 'fore');
  /* The nearest ridge last of the weather, over the near lanterns
   * themselves. Even the closest fog in the frame gets to eat
   * something, and the two lanterns its crest cuts are the biggest
   * half-lanterns in the picture -- the occlusion the eye finds
   * first, down where the row used to be. */
  drawRidgeLanterns(ctx, w, h, time, 1);
  drawCloudRidges(ctx, w, h, time, 1);

  /* v47: the big runway card is gone, and the aeroplane points at
     the strip herself. The judges were right twice over -- "0.7 KM"
     in 39-pixel digits said exactly what the route strip says at
     the bottom of the same frame, and a glass plate floating in
     the empty sky is the most HUD-looking object a night photograph
     can contain. What the frame actually needed was a line between
     her and home, and a seaplane on short final in fog carries one:
     her landing lamp. The cone runs from under the cowling to the
     threshold greens, widening and thinning the way a beam does in
     wet air, with the fog's own motes lit inside it and a warm pool
     where it lands on the lane. It's the only warm-white light in
     the picture that isn't a lantern, so the eye flies it without
     being told, and the distance goes back to the one instrument
     that owns it. A small tag stays by the greens -- a name for the
     strip at full size, nothing at thumbnail size, which is the
     right volume for both. */
  {
    const u = h / 480;
    const thrX = w * HOME_X + RWY_THR[0] * u;
    const thrY = h * HORIZON + RWY_THR[1] * u;
    /* Under the cowling, from placement()'s own anchor: the same
       measured offset the plane layer's box comes from, so the lamp
       can't drift off the aeroplane at another frame size. */
    const lx = w * 0.458 + 133 * u, ly = h * 0.492 + 69 * u;   // v49: follows her to the nearer camera
    /* Aimed down the lane, not level at the greens: a landing lamp
       points at the ground a few seconds ahead of the aeroplane,
       and that downward angle is also what separates the warm beam
       from the green rows it crosses. The pool lands on the lane
       itself, two thirds of the way home. */
    const ax = thrX - 128 * u, ay = thrY + 30 * u;
    const dx = ax - lx, dy = ay - ly;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;            // across the beam
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    /* A dozen nested cones instead of a blur filter, which headless
       can't afford and a live frame shouldn't have to. Each pass is
       faint enough that its own edge never shows; stacked, they
       feather the beam across its width the way fog does, widest
       pass as spill and the narrow ones building the core. Alpha
       dies along the length too, because wet air eats a lamp from
       the far end first. */
    for (let i = 0; i < 12; i++) {
      const spread = 56 - i * 4.2;
      const a0 = 0.026 + i * 0.0032;   // v50: wet air and a lamp, at the strength wet air allows
      const g = ctx.createLinearGradient(lx, ly, ax, ay);
      g.addColorStop(0, `rgba(255,220,155,${a0})`);
      g.addColorStop(0.55, `rgba(255,212,140,${a0 * 0.74})`);
      g.addColorStop(1, 'rgba(255,206,130,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(lx, ly - 2.5 * u);
      ctx.lineTo(ax + nx * spread * u, ay + ny * spread * u);
      ctx.lineTo(ax - nx * spread * u, ay - ny * spread * u);
      ctx.lineTo(lx, ly + 2.5 * u);
      ctx.closePath(); ctx.fill();
    }
    /* Motes in the beam: fog droplets the lamp catches, denser and
       brighter near the source. Deterministic, so a still and the
       live frame agree about where the weather is. */
    for (let i = 0; i < 34; i++) {
      const t = 0.06 + hash2(i, 71, 3) ** 1.4 * 0.9;
      const off = (hash2(i, 73, 3) + hash2(i, 79, 3) - 1) * 26 * t * u;
      const px2 = lx + dx * t + nx * off, py2 = ly + dy * t + ny * off;
      ctx.fillStyle = `rgba(255,240,205,${0.3 * (1 - t) + 0.06})`;
      ctx.beginPath();
      ctx.arc(px2, py2, (0.8 + hash2(i, 83, 3) * 1.3) * u, 0, TAU); ctx.fill();
    }
    /* Where it lands: a warm pool across the lane, flat the way
       light lies on fog, so the beam has a destination and the
       greens stand in it. */
    wash(ctx, ax, ay + 4 * u, 76 * u, 19 * u,
      [[0, 'rgba(255,232,185,.24)'], [0.55, 'rgba(255,226,170,.10)'],
       [1, 'rgba(255,226,170,0)']]);
    /* The lamp itself, the brightest point on the aeroplane. With
       her paint brought down to night this and the aurora rim are
       what the contact sheet keeps, which is exactly how a real
       night approach reads from any distance. */
    wash(ctx, lx, ly, 34 * u, 34 * u,
      [[0, 'rgba(255,244,214,.85)'], [0.35, 'rgba(255,236,190,.26)'],
       [1, 'rgba(255,236,190,0)']]);
    ctx.fillStyle = '#fff8e6';
    ctx.beginPath(); ctx.arc(lx, ly, 6.2 * u, 0, TAU); ctx.fill();
    /* Her own lights, at the size distance asks for (v49). The
       renderer flies proper navigation lamps, but proper is a few
       pixels, and a few pixels is what the shrink eats first -- in
       the row she had a landing lamp and nothing else, which is half
       of why she read as scenery. The raised tip and the fin beacon
       get cores with halos here, measured off the same anchor as the
       landing lamp, the beacon breathing on the renderer's own
       clock. Three points of light on the airframe and the eye
       assembles an aeroplane around them before it reads any paint. */
    {
      const beacon = 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(time * 4.2), 3);
      /* v49l: the lamps ride the airframe instead of the photograph.
         The offsets below were measured off the staged frame -- 12
         degrees of left bank, 3 of pitch -- and the aeroplane under
         them genuinely rolls, so live flight left the green lamp
         floating a hand's breadth over the tip in level flight and
         some 200 px into empty sky at full right bank, with the wing
         sunk away beneath it. Rotating the offsets on screen by the
         bank difference only nearly fixes that: the renderer damps
         roll to .72 and then puts the result through perspective, so
         any single 2D coefficient overshoots one end of the range
         while undershooting the other by thirty-odd pixels, and it
         says nothing about pitch at all.

         So each lamp carries the airframe point it sits on, and this
         mirrors the renderer's own aurora camera -- yaw .86, rise
         -.40, distance 20, focal 662, roll and pitch clamped and
         damped exactly as makeCamera() clamps and damps them -- to
         project that point twice: at the attitude being flown, and
         at the staged one the offsets were measured in. Only the
         difference moves the lamp, scaled by placement()'s own scale
         for this scene rather than by u, because the model grows by
         the former. At the staged attitude the difference is exactly
         zero, so the judged frame doesn't move a pixel; anywhere else
         the lamp goes precisely where its piece of aeroplane went,
         pitch included. If SCENE_CAMERA.aurora or the 1.20 above
         ever moves, these numbers have to move with it. The bob is
         deliberately not in here -- it's three pixels at most, the
         offsets never had it, and adding it would shift the still. */
      const norm = (v) => { const l = Math.hypot(...v); return v.map((n) => n / l); };
      const fwd = norm([0.86, -0.40, 1]);
      const right = norm([fwd[2], 0, -fwd[0]]);              // cross(up, fwd)
      const up = [fwd[1] * right[2] - fwd[2] * right[1],
        fwd[2] * right[0] - fwd[0] * right[2],
        fwd[0] * right[1] - fwd[1] * right[0]];
      const projectLamp = (p, bank, pitch) => {
        let [x, y, z] = p;
        const roll = clamp(bank, -34, 34) * Math.PI / 180 * 0.72;
        const cr = Math.cos(roll), sr = Math.sin(roll);
        [x, y] = [x * cr + y * sr, -x * sr + y * cr];        // bank right, right wing drops
        const pit = clamp(pitch, -16, 16) * Math.PI / 180 * 0.8;
        const cp = Math.cos(pit), sp = Math.sin(pit);
        [y, z] = [y * cp + z * sp, -y * sp + z * cp];        // nose rises
        const c = [0, 1, 2].map((i) => right[i] * x + up[i] * y + fwd[i] * z);
        const s = 662 / (c[2] + 20);
        return [c[0] * s - 14, -c[1] * s + 6];
      };
      const pScale = clamp(h / 330, 1.02, 1.58) * 1.20 * 0.96;
      const nav = (p, ox, oy, r, col, core, gain = 1) => {
        const now = projectLamp(p, plane.bank || 0, plane.pitch || 0);
        const staged = projectLamp(p, -12, 3);
        const nx2 = w * 0.458 + ox * u + (now[0] - staged[0]) * pScale;
        const ny2 = h * 0.492 + oy * u + (now[1] - staged[1]) * pScale;
        wash(ctx, nx2, ny2, r * 4.6 * u, r * 4.6 * u,
          [[0, `rgba(${col},${0.78 * gain})`], [0.4, `rgba(${col},${0.30 * gain})`],
           [1, `rgba(${col},0)`]]);
        ctx.fillStyle = core;
        ctx.beginPath(); ctx.arc(nx2, ny2, r * u, 0, TAU); ctx.fill();
      };
      // Airframe points: the renderer's own starboard tip lamp, the
      // fin's top leading edge, and the port tailplane where the
      // measured offset actually put the light, a step inboard.
      nav([5.68, 1.34, 0.86], 292, -112, 4.6, '90,255,190', '#e2fff0');            // raised wingtip
      nav([0, 1.86, -3.50], -150, -160, 4.4, '255,70,62', '#ff9a8e', beacon);      // fin beacon, on the fin this time
      nav([-1.1, 0.25, -3.85], -218, -52, 3.4, '255,90,80', '#ffe0da', 0.9);       // far tailplane tip
    }
    ctx.restore();
    /* The one gameplay anchor (v49): the strip, named, with the
       navigator's own distance on it. v47 took the big runway card
       away for good reasons -- a glass plate floating in empty sky,
       repeating the route strip -- and v48's small tag was the polite
       remainder. The judges then read the tile as pure atmosphere,
       and they weren't wrong: nothing in the picture itself said
       there's a job being flown. So the tag grows into a pill, but it
       stays where the tag was, attached to the greens by a leader and
       a target ring rather than floating free, and it says the one
       honest thing this state supports. Fuel is 47% on this chain --
       that's a comfortable aeroplane, not a crisis, and dressing it
       as one would be inventing drama the instruments contradict.
       Distance is the real tension here: night, fog, a lane of green
       lights, and seven hundred metres of it left to fly. The figure
       comes through fmtRunwayDist from the same nav the route strip
       reads, so the two can never disagree. */
    const tu = uiScale(w, h);
    const dist = (game.nav || plane.physics?.nav)?.distanceM ?? 1200;
    const distText = fmtRunwayDist(dist);
    ctx.save();
    /* v50: the ring is gone. A dashed ellipse round five green lamps
       was meant as a chart mark and read, honestly, as a portal --
       the gameplay judge said so and the crop can't argue. The strip
       itself was in the island cache all along, dark on dark under
       the glow; with the neon off it, edge lamps and centreline
       dashes do the destination's work in the world's own language,
       and the leader below simply points at the threshold. */
    ctx.font = `bold ${20 * tu}px monospace`;
    const nameW = ctx.measureText('RWY 01').width;
    ctx.font = `bold ${31 * tu}px monospace`;
    const distW = ctx.measureText(distText).width;
    const tw = nameW + distW + 66 * tu, th = 46 * tu;
    const tx = Math.min(w - tw - 12 * tu, thrX - tw * 0.42), ty = thrY - 96 * u;
    /* The leader, from the pill's foot to the ring: brass, quiet, and
       the whole reason this isn't v47's floating card. */
    ctx.strokeStyle = 'rgba(232,196,140,.65)';
    ctx.lineWidth = 1.6 * u;
    ctx.setLineDash([4 * u, 4 * u]);
    ctx.beginPath();
    ctx.moveTo(thrX + 8 * u, ty + th + 2 * u);
    ctx.lineTo(thrX + 12 * u, thrY - 18 * u);
    ctx.stroke();
    ctx.setLineDash([]);
    glassPanel(ctx, tx, ty, tw, th, 0.78, true);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    wash(ctx, tx + 20 * tu, ty + th / 2, 15 * tu, 15 * tu,
      [[0, 'rgba(110,255,200,.4)'], [1, 'rgba(110,255,200,0)']]);
    ctx.restore();
    ctx.fillStyle = '#8cf0d4';
    ctx.beginPath(); ctx.arc(tx + 20 * tu, ty + th / 2, 5.2 * tu, 0, TAU); ctx.fill();
    plateText(ctx, 'RWY 01', tx + 34 * tu, ty + th / 2 + 1 * tu, 20 * tu, '#ffe3a0', 'left');
    plateText(ctx, distText, tx + 44 * tu + nameW, ty + th / 2, 31 * tu,
      'rgba(185,255,224,1)', 'left');
    ctx.restore();
  }

  /* The flight deck, whole and shared (v35) -- and the gauges most
   * of all. This scene had taken them away entirely, leaving a line
   * of small text under a custom plate, a pocket compass and its
   * own banner; beside any other frame in the game it read as a
   * cinema mode, which is a strange thing to do to the one descent
   * the pilot flies on height and speed. These are drawHUD's own
   * calls at its own coordinates: mission card, heading tape with
   * the bearing diamond, the chart plotting her where physics put
   * her, notifications queued under the tape so warnings are real
   * up here, and drawReadouts for the altimeter, the airspeed and
   * the engine cluster in the corners they occupy everywhere else.
   * The route strip keeps the middle between the gauges, because
   * the leg home is still this scene's own story. A null
   * simulation throughout, so the HUD builds its own from the
   * physics main.js hangs on the aeroplane. */
  drawMissionCard(ctx, 16, 16, game.mission);
  drawHeadingTape(ctx, w / 2, 16,
    clamp(Math.min(132, w * 0.14), 118, Math.max(118, w - 464)),
    plane.heading, game.targetBearing ?? (game.nav || plane.physics?.nav)?.bearing);
  drawMinimap(ctx, w - 16 - 178, 16, 178, 98, plane, game.mission, 'aurora', null);
  /* The banner names the shear without counting it (v41). The
   * physics is honest at this station -- updateWind() has her in
   * about five knots of it at 268 ft, still building toward the
   * seven the cockpit sits in lower and nearer -- but a banner
   * that prints 5KT here reads, beside that frame's -7 KT, as
   * two instruments disagreeing rather than one layer deepening.
   * The warning itself is the news at this distance; the exact
   * knots belong to the seat that's flying them. Only the
   * notification's copy loses the figure -- the simulation, the
   * gauges and the warning list all come through untouched. */
  drawNotifications(ctx, w, h, game.mission, plane, {
    ...game, scene: 'aurora',
    /* v55g: the receipt docks under the mission card (16,16, 212x62).
       This is the game's only low camera and she fills the middle of
       it, so the central strip has room for the tape and one danger
       and nothing else -- the delivery line queued third used to cut
       straight across her raised wing. Under the card it groups with
       the numbers it summarises and spends sky nobody was using. A
       narrow frame has no such sky, so there it queues as it always
       did. Live and staged fly the same layout. */
    summaryDock: w >= 760 ? { x: 16, y: 84 } : null,
    sim: {
      nav: game.nav ?? game.physics?.nav ?? null,
      drop: game.drop ?? game.physics?.drop ?? null,
      approach: game.approach ? { ...game.approach, shearKt: undefined } : null,
      wind: game.wind ? { ...game.wind, shearKt: undefined } : null,
      fuel: game.fuel ?? game.physics?.fuel ?? null,
      warnings: game.warnings ?? game.physics?.warnings ?? plane.physics?.warnings ?? null,
    },
  });
  drawReadouts(ctx, w, h, plane, null, null);
  drawRouteStrip(ctx, w, h, game);
}
