/* The chase camera — the one view that is flown from behind the wing.
 *
 * Every other camera in this game is a photograph: the lagoon looks
 * straight down at a reef, the cockpit sits inside the glass, the
 * aurora watches from off the quarter while the sky does the work.
 * They are good photographs, and none of them answers the first
 * question a player asks a flight game, which is what it looks like
 * to be flying it. This file is that answer. The camera rides thirteen
 * metres behind the tail and five above it — close enough that the
 * model's wingtips agree with where the projection says they are —
 * and it lags a little in a turn the way a real chase aeroplane
 * would. Everything ahead of
 * the nose is the simulation's own geography projected through one
 * honest perspective: terrainHeightAt() sampled into a mesh, the
 * lantern rings standing at their charted coordinates and heights,
 * the villages and pads where missions.js put them, the runway in
 * its own frame, and the lantern line of buoys that the Express is
 * named for, strung along the route legs at sea level.
 *
 * Nothing here knows about screenshots. The staged chase frame in
 * main.js stops the shared Aurora replay at 70 seconds — six seconds
 * before the cockpit frame threads the second ring — and this camera
 * simply photographs the state it is handed, the same way it does
 * live when the pilot presses C. If the ring is big in the frame it
 * is because the aeroplane is 290 metres from it. If the island sits
 * under the ring's right shoulder it is because Starling Point is
 * there. The one liberty is relief, and it runs the other way from a
 * chart's: visG() compresses island heights, because the physics
 * terrain is steep gaussians on a 4.4 km map and a literal island
 * from 1,200 ft is a cake with cliffs. The curve keeps the volcano
 * a mountain and lets the villages sit low, and a modest 1.45 scale
 * on top of it stops the low islands ironing out altogether.
 * Positions, distances, ring heights and every number in the HUD
 * are the simulation's, unedited.
 *
 * The HUD is deliberately the smallest in the game, and it keeps
 * the game's own manners about when to speak. Speed, height and
 * where the mail is going stay up because a pilot checks them
 * without thinking. The rest arrives with its moment: the direct
 * line and its seconds only when the gate really costs something
 * (hud.js's own threshold, mirrored below), the crate's arc, wind
 * and HOLD only when the drop is near enough to aim. A camera that
 * labels everything all the time isn't informing the pilot, it's
 * narrating at her, and the middle of the frame belongs to the
 * flying.
 */
import { clamp, lerp, hash2, angleDelta } from './palette.js';
import {
  chartToWorld, terrainHeightAt, runwayFrame, AIRCRAFT,
} from './physics.js';
import { HOME } from './missions.js';
import { drawAircraft } from './aircraft-render.js';
import { roundRect } from './instruments.js';
import { drawRadioStrip } from './radio.js';

const TAU = Math.PI * 2;
const FT = 0.3048;              // feet to metres, the only unit change here
const RELIEF = 1.45;            // scale on visG()'s compressed curve, see header
/* hud.js's tradeoffOf refuses to price a gate the straight line
 * beats by less than this, on the grounds that there is no choice
 * to price. The chase view mirrors the number exactly (see
 * buildGuide), so the two cameras can never disagree about whether
 * a ring is a dilemma. */
const TRADEOFF_MIN_SEC = 2.5;
/* How much flying the crate's tools give the pilot. The arc, the
 * wind, HOLD and the SPACE keycap all wait until the predicted miss
 * is inside this many seconds of the ground speed she's making —
 * near enough that aiming is a real activity, far enough that she
 * isn't ambushed by the window. */
const DROP_ADVICE_SEC = 9;
const RING_R_M = 62;            // the old hoop's radius; the guide label still stations by it
const GATE_HALF_M = 68;         // mast axes either side of the scored centre
const GATE_TOP_M = 55;          // mast heads above the centre; the beam crosses at +58
const rad = (d) => d * Math.PI / 180;

/* ------------------------------------------------------------------ */
/* Colour, in arrays, because haze mixes everything eventually        */
/* ------------------------------------------------------------------ */

const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const mix = (a, b, t) => [
  lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t),
];
const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

/* Painted once, stamped many times. Clouds and canopy are the two
 * textures this view lives on, and both need far more internal
 * modelling than a frame can afford to repaint hundreds of times —
 * a cloud wants a shaded base, lit lobes and a feathered edge, a
 * hillside wants a hundred crowns per cluster. So each is painted
 * properly into a small offscreen canvas per light and variant, and
 * the frame only pays for the stamps. It is also what keeps the
 * headless frame time where v47 left it while the pictures get
 * denser, which direct drawing never managed. */
const spriteCache = new Map();
function makeSprite(key, w, h, paint) {
  if (spriteCache.has(key)) return spriteCache.get(key);
  let c = null;
  if (typeof document !== 'undefined') {
    c = document.createElement('canvas');
    c.width = w; c.height = h;
    paint(c.getContext('2d'), w, h);
  }
  spriteCache.set(key, c);
  return c;
}
const lightKey = (L) => L.sunBearing;

/* One light per route, set by the hour that route is flown in. The
 * Express delivers in the golden hour before its aurora finale, so
 * this view gets teal sea still lit from above, a rose-and-gold band
 * on the horizon and clouds with warm bellies. The sun itself sits
 * west while the route runs north-east, which is why the glow leans
 * in from the left edge and the horizon ahead carries the
 * anti-twilight pink instead of a disc nobody could be looking at.
 * Dawn keeps its indigo and peach with the sun coming up in the
 * east, the volcano its violet, and the sea never goes black in any
 * of them, because a pilot who can't read the water can't judge
 * her height over it. */
const LIGHTS = {
  aurora: {
    sunBearing: 288,
    sky: [[38, 64, 112], [72, 104, 148], [150, 148, 168], [232, 156, 140], [252, 196, 138], [255, 224, 170]],
    skyAt: [0, 0.34, 0.62, 0.82, 0.94, 1],
    haze: [246, 196, 156],
    seaFar: [120, 150, 158], seaMid: [34, 106, 118], seaNear: [16, 78, 96],
    glitter: [255, 214, 150], foam: [226, 244, 238],
    sand: [238, 206, 158], grass: [110, 158, 96], forest: [52, 96, 72],
    rock: [112, 100, 104], peak: [196, 176, 172],
    cloudTop: [255, 244, 230], cloudMid: [242, 206, 192], cloudBase: [148, 138, 172],
    tree: [46, 92, 66], treeLit: [96, 146, 90],
  },
  dawn: {
    sunBearing: 76,
    sky: [[30, 38, 82], [74, 78, 128], [158, 128, 150], [240, 164, 138], [255, 204, 152], [255, 232, 188]],
    skyAt: [0, 0.32, 0.60, 0.82, 0.94, 1],
    haze: [244, 198, 168],
    seaFar: [128, 148, 166], seaMid: [40, 92, 116], seaNear: [20, 66, 92],
    glitter: [255, 220, 168], foam: [230, 242, 240],
    sand: [232, 206, 176], grass: [104, 142, 104], forest: [48, 88, 76],
    rock: [104, 102, 118], peak: [236, 238, 246],
    cloudTop: [255, 240, 224], cloudMid: [236, 186, 176], cloudBase: [166, 150, 176],
    tree: [34, 78, 68], treeLit: [78, 124, 88],
  },
  volcano: {
    sunBearing: 276,
    sky: [[26, 28, 70], [66, 54, 104], [140, 92, 130], [224, 128, 112], [250, 176, 120], [255, 212, 156]],
    skyAt: [0, 0.32, 0.60, 0.82, 0.94, 1],
    haze: [232, 168, 140],
    seaFar: [104, 120, 146], seaMid: [30, 76, 102], seaNear: [16, 56, 82],
    glitter: [255, 200, 138], foam: [214, 230, 230],
    sand: [222, 188, 150], grass: [96, 132, 88], forest: [44, 82, 66],
    rock: [96, 86, 98], peak: [178, 156, 152],
    cloudTop: [252, 226, 204], cloudMid: [224, 168, 158], cloudBase: [156, 134, 162],
    tree: [32, 74, 58], treeLit: [74, 120, 78],
  },
};

/* ------------------------------------------------------------------ */
/* The camera                                                          */
/* ------------------------------------------------------------------ */

/* Behind and above, with lag. The heading trails the aeroplane's by
 * a slice of the bank and the roll takes up only a third of it, so
 * entering a turn swings the nose across the frame and tilts the
 * horizon without the world ever feeling bolted to the wing. Pitch
 * looks down enough to keep the sea in the picture — a level camera
 * at 1,200 ft in a 480-tall frame shows sky and a rumour of water —
 * and it eases up when she climbs and down when she dives, which is
 * most of what makes the view feel flown rather than tracked.
 *
 * The lens sits at 1.08 times the frame height, longer than the
 * first version's wide shot and well short of a telephoto. Wide
 * made a 62 m gate at 290 m read as jewellery; long would flatter
 * the aeroplane and flatten everything she is flying toward. Here
 * the ring gets the size the pilot is actually aiming at while the
 * island under it and the buoy line converging between them keep
 * their depth. */
/* The camera's own attitude, kept between frames (v62). This view
 * used to be stateless — roll, lens shift and look-down all read
 * straight off the aeroplane's bank and pitch — and that sounds
 * honest until the air gets rough. physics.js shakes the aeroplane
 * herself with buffet and turbulence, several degrees at four to
 * six cycles a second, so a stateless camera shook the horizon,
 * the sea and the gate by exactly as much and left the courier
 * looking bolted to the glass: the world did the shuddering, which
 * is the one thing a real chase aeroplane never does, and it's
 * worst in the stall, the moment the pilot most needs a steady
 * horizon to recover against. The offsets now follow the attitude
 * through a short low-pass, which costs a turn's composition about
 * a fifth of a second of arrival — the chase lag this file always
 * claimed to have — while it roughly halves the horizon's buffet
 * swing and takes most of the frame-to-frame jump out of it, so the
 * aeroplane visibly works against a calm frame.
 * Heading and position stay direct: lagging those wouldn't steady
 * anything, it would only slide the destination. A gap in the
 * clock — coming back from the cockpit, a pause, a staged frame
 * whose time never advances — snaps instead of easing across it,
 * because a camera that glides in from where another view left it
 * is fighting the pilot in a new way. */
let camAttitude = null;
function makeCamera(w, h, plane, time = 0) {
  const dt = camAttitude ? time - camAttitude.t : 0;
  if (!camAttitude || !(dt > 0) || dt > 0.25) {
    camAttitude = { t: time, bank: plane.bank || 0, pitch: plane.pitch || 0, vs: plane.verticalSpeed || 0 };
  } else {
    const k = 1 - Math.exp(-dt * 4.5);
    camAttitude.t = time;
    camAttitude.bank += ((plane.bank || 0) - camAttitude.bank) * k;
    camAttitude.pitch += ((plane.pitch || 0) - camAttitude.pitch) * k;
    camAttitude.vs += ((plane.verticalSpeed || 0) - camAttitude.vs) * k;
  }
  const bank = camAttitude.bank;
  const heading = (plane.heading || 0) - bank * 0.16;
  /* Low down the camera levels out, because the sea is already
   * filling the frame and the islands deserve to loom; at cruise
   * it looks down enough to keep the country in the picture. */
  const pitchDown = clamp(lerp(4.5, 11.8, clamp((plane.altitude || 0) / 950, 0, 1))
    - camAttitude.pitch * 0.35
    - clamp(camAttitude.vs, -6, 6) * 0.42, 3, 23);
  const roll = bank * 0.32;
  const H = rad(heading), P = rad(pitchDown), R = rad(roll);
  const fwdH = [Math.sin(H), -Math.cos(H), 0];
  const rightH = [Math.cos(H), Math.sin(H), 0];
  const fwd = [fwdH[0] * Math.cos(P), fwdH[1] * Math.cos(P), -Math.sin(P)];
  const up0 = [fwdH[0] * Math.sin(P), fwdH[1] * Math.sin(P), Math.cos(P)];
  const right = rightH.map((v, i) => v * Math.cos(R) - up0[i] * Math.sin(R));
  const up = rightH.map((v, i) => v * Math.sin(R) + up0[i] * Math.cos(R));
  /* Thirteen metres, not thirty: the model's wingspan on screen
   * has to agree with where this camera says the wingtips are, or
   * the vortices start in the middle of the wing. */
  const back = 13, rise = 5;
  const cam = {
    w, h, heading, pitchDown, roll, fwd, right, up, fwdH, rightH,
    focal: h * 1.08,
    /* The frame leaves room on the side she's turning toward. A
     * centred principal point put the aeroplane in the middle and
     * gave the left two-fifths to empty sea while the gate she was
     * banked toward crowded the right edge (measured on the v47
     * frame, where the ring sat at x=790 of 1280 and nothing at all
     * happened west of the wingtip). Shifting the lens axis against
     * the bank by up to a tenth of the width composes the turn the
     * way a chase aeroplane would — she slides out of the way of her
     * own destination — and because it follows the bank rather than
     * a fixed side, a left turn in live flight composes just as
     * honestly the other way. The longer focal length came with it:
     * 0.94h was wide enough that a 62 m gate at 290 m read as
     * jewellery, and 1.08h lets the ring, the island under it and
     * the buoy line keep their depth while the gate gets the size
     * the pilot is actually flying toward. */
    cx: w * (0.5 - clamp(bank / 30, -1, 1) * 0.095), cy: h / 2,
    x: plane.x - fwdH[0] * back,
    y: plane.y - fwdH[1] * back,
    z: (plane.altitude || 0) * FT + rise,
  };
  /* Where the horizon crosses the middle of the frame, for the sky
   * and sea gradients that are painted in the rolled frame. */
  cam.horizonY = cam.cy - Math.tan(P) * cam.focal;
  return cam;
}

/* World metres (x east, y south, z up) to screen. Returns the
 * forward distance as z so callers can size billboards and sort by
 * depth, or null behind the near plane. */
function project(cam, x, y, z) {
  const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
  const f = dx * cam.fwd[0] + dy * cam.fwd[1] + dz * cam.fwd[2];
  if (f < 6) return null;
  const r = dx * cam.right[0] + dy * cam.right[1] + dz * cam.right[2];
  const u = dx * cam.up[0] + dy * cam.up[1] + dz * cam.up[2];
  return {
    x: cam.cx + (r / f) * cam.focal,
    y: cam.cy - (u / f) * cam.focal,
    z: f,
    s: cam.focal / f,          // pixels per metre at this depth
  };
}

const onScreen = (cam, p, m = 220) => p
  && p.x > -m && p.x < cam.w + m && p.y > -m && p.y < cam.h + m;

/* Haze by distance: nothing in this archipelago is ever fully lost,
 * but the far islands should sit in the evening air, not on top of
 * it. The curve leaves the first 650 metres alone. */
const hazeT = (z) => clamp((z - 650) / 2600, 0, 0.78);

/* The physics terrain is a sum of gaussians, and a gaussian's tail
 * is land forever: Starling Point still reads 28 ft four hundred
 * metres from its pad, so a literal mesh gives every island a
 * skirt that meets the next island's. The waterline therefore sits
 * at 28 ft of physics height — the shoreline moves to where the
 * lagoon painting has always drawn it. */
/* Relief is compressed, not exaggerated: a literal island from
 * 1,200 ft in a compressed archipelago is a cake with cliffs, because the gaussians are
 * steep where they meet the sea. The curve below keeps the volcano
 * a mountain and lets the villages sit on low green islands. */
const visG = (g) => (g <= 28 ? 0
  : 185 * (1 - Math.exp(-(g - 28) / 185)) + (g - 28) * 0.20);
const groundZ = (g) => visG(g) * FT * RELIEF;

/* ------------------------------------------------------------------ */
/* The route's furniture, built once per route                         */
/* ------------------------------------------------------------------ */

const worldCache = new WeakMap();

function routeWorld(route) {
  if (worldCache.has(route)) return worldCache.get(route);
  const stops = route.deliveries.map(([name, x, y, padFt = 50], i) => ({
    name, i, padFt, ...chartToWorld([x, y]),
  }));
  const home = chartToWorld(HOME);
  const strip = runwayFrame(route);

  /* The lantern line. Crews float a buoy every 150 metres along the
   * legs the courier actually flies, alternating a little either
   * side of the direct line the way a rowed-out lane wanders, and
   * they skip the stretches that cross land because a buoy on a
   * hillside helps nobody. From behind the wing this is the single
   * best depth cue in the game: a string of small fires converging
   * on the next island, sweeping past at exactly the speed the
   * simulation is making. */
  const buoys = [];
  const legs = [home, ...stops, { x: strip.cx, y: strip.cy }];
  for (let l = 0; l < legs.length - 1; l++) {
    const a = legs[l], b = legs[l + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const fx = (b.x - a.x) / len, fy = (b.y - a.y) / len;
    for (let d = 120; d < len - 60; d += 150) {
      const k = Math.round(d / 150);
      const off = (k % 2 ? 1 : -1) * (26 + hash2(l, k, 7) * 22);
      const x = a.x + fx * d - fy * off;
      const y = a.y + fy * d + fx * off;
      if (terrainHeightAt(x, y, route) > 14) continue;
      buoys.push({ x, y, leg: l, seed: hash2(l * 31, k, 3) });
    }
  }

  /* Rings face the leg that arrives at them, not the camera. A gate
   * that always turns to meet the lens is a billboard; this one is
   * an ellipse when you approach it crooked and only becomes a
   * circle when you've actually lined up, which is information the
   * pilot can fly by. */
  const rings = route.rings.map(([cx, cy, altFt], i) => {
    const c = chartToWorld([cx, cy]);
    const from = stops[Math.min(i, stops.length - 1)] || home;
    const n = Math.hypot(c.x - from.x, c.y - from.y) || 1;
    const nx = (c.x - from.x) / n, ny = (c.y - from.y) / n;
    /* Where the gate actually stands (v72): each mast's foot, its
     * two trestle legs splayed along the normal and its guy anchor,
     * with the real terrain height under every one. Solved once per
     * route here, because drawGate runs per frame and the ground
     * doesn't move — and because a foot that found the water by
     * screen arithmetic would be a sticker again. */
    const at = (cross, along) => {
      const x = c.x - ny * cross + nx * along;
      const y = c.y + nx * cross + ny * along;
      return { x, y, g: terrainHeightAt(x, y, route) };
    };
    const feet = [-1, 1].map((side) => ({
      side,
      main: at(side * GATE_HALF_M, 0),
      legs: [-1, 1].map((d) => at(side * (GATE_HALF_M + 7), d * 27)),
      anchor: at(side * (GATE_HALF_M + 62), 36),
    }));
    return { ...c, altFt, i, nx, ny, feet };
  });

  /* Villages: up to sixteen houses gathered on the flat near each
   * pad, placed by hash and seated on the real terrain height, so
   * they stand on the island the mesh drew. The canopy stamps
   * supply the trees; nothing here plants a palm. */
  const houses = [];
  for (const stop of [...stops, { ...home, i: 9, name: 'Home' }]) {
    for (let k = 0; k < 16; k++) {
      const a = hash2(stop.i * 17 + 3, k, 11) * TAU;
      const d = 68 + hash2(stop.i, k * 3, 12) * 150;
      const x = stop.x + Math.cos(a) * d;
      const y = stop.y + Math.sin(a) * d * 0.82;
      const g = terrainHeightAt(x, y, route);
      if (g < 38 || g > 300) continue;
      houses.push({ x, y, g, seed: hash2(k, stop.i, 13), big: k === 0 });
    }
  }

  /* Clouds on a jittered grid over the whole chart and a little
   * beyond it, two decks: fair-weather puffs just above cruise and
   * low wisps under the wing. Fixed in the world, so live flight
   * genuinely passes them and the near ones whip by the edges. */
  const clouds = [];
  for (let gx = -1; gx < 11; gx++) {
    for (let gy = -1; gy < 9; gy++) {
      const h1 = hash2(gx, gy, 21);
      if (h1 < 0.50) continue;   // fewer, bigger: a row of equal puffs is wallpaper
      clouds.push({
        x: gx * 540 + hash2(gx, gy, 22) * 380,
        y: gy * 460 + hash2(gx, gy, 23) * 320,
        altFt: 1680 + hash2(gx, gy, 24) * 760,
        wide: 260 + hash2(gx, gy, 25) * 300,
        seed: gx * 37 + gy * 11, wisp: false,
      });
      if (h1 > 0.84) {
        clouds.push({
          x: gx * 540 + hash2(gx, gy, 26) * 460,
          y: gy * 460 + hash2(gx, gy, 27) * 380,
          altFt: 620 + hash2(gx, gy, 28) * 260,
          wide: 150 + hash2(gx, gy, 29) * 160,
          seed: gx * 53 + gy * 7, wisp: true,
        });
      }
    }
  }

  const world = { stops, home, strip, buoys, rings, houses, clouds };
  worldCache.set(route, world);
  return world;
}

/* ------------------------------------------------------------------ */
/* Sky and sea, painted in the rolled frame                            */
/* ------------------------------------------------------------------ */

/* The gradients live in a frame rotated by the camera's roll about
 * the horizon's centre, so the horizon the sky ends on is the same
 * tilted line the mesh converges to. Getting this wrong by a sign
 * is the classic chase-camera tell — a level sky behind a tilted
 * sea — so both halves are painted in one transform. */
function rolled(ctx, cam, draw) {
  ctx.save();
  ctx.translate(cam.cx, cam.horizonY);
  ctx.rotate(-rad(cam.roll));
  draw();
  ctx.restore();
}

function drawSky(ctx, cam, L, time) {
  const R = Math.hypot(cam.w, cam.h);
  rolled(ctx, cam, () => {
    const top = -cam.h * 0.56;
    const g = ctx.createLinearGradient(0, top, 0, 6);
    L.sky.forEach((c, i) => g.addColorStop(L.skyAt[i], rgb(c)));
    ctx.fillStyle = g;
    ctx.fillRect(-R, top - 4, R * 2, -top + 12);

    /* The sun's glow, placed by its true bearing. When it's ahead
     * (the Dawn Run eastbound) the disc itself shows, low and
     * whole; when it's behind a shoulder, only the warm lean of
     * the light reaches into the frame, which is what the pilot
     * would actually see. */
    const rel = angleDelta(cam.heading, L.sunBearing);
    const sx = Math.tan(rad(clamp(rel, -82, 82))) * cam.focal;
    const sy = -cam.h * 0.055;
    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, cam.h * 1.15);
    glow.addColorStop(0, 'rgba(255,206,140,.85)');
    glow.addColorStop(0.25, 'rgba(252,178,122,.42)');
    glow.addColorStop(0.6, 'rgba(240,150,124,.14)');
    glow.addColorStop(1, 'rgba(240,150,124,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(-R, top - 4, R * 2, -top + cam.h * 0.3);
    if (Math.abs(rel) < 58) {
      const r = cam.h * 0.085;
      const disc = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 2.4);
      disc.addColorStop(0, 'rgba(255,246,222,1)');
      disc.addColorStop(0.38, 'rgba(255,226,176,.98)');
      disc.addColorStop(0.55, 'rgba(255,198,138,.55)');
      disc.addColorStop(1, 'rgba(255,190,130,0)');
      ctx.fillStyle = disc;
      ctx.beginPath(); ctx.arc(sx, sy, r * 2.4, 0, TAU); ctx.fill();
    }

    /* High cirrus, long warm brushstrokes that drift with the
     * heading so a turn genuinely pans the sky. */
    const pan = ((cam.heading * 14) % 900 + 900) % 900;
    for (let i = 0; i < 26; i++) {
      const hx = hash2(i, 3, 31), hy = hash2(i, 5, 32);
      const x = ((hx * 1800 - pan + 1800) % 1800) - 900;
      const y = top * (0.18 + hy * 0.78);
      const len = 90 + hash2(i, 7, 33) * 300;
      const warm = clamp(1 - hy, 0, 1);
      ctx.strokeStyle = rgb(mix([210, 196, 214], [255, 204, 166], warm),
        0.05 + hash2(i, 9, 34) * 0.11);
      ctx.lineWidth = 5 + hash2(i, 11, 35) * 11;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x - len / 2, y + Math.sin(i * 2.3 + time * 0.05) * 3);
      ctx.quadraticCurveTo(x, y - 6 - hy * 10, x + len / 2, y + 2);
      ctx.stroke();
    }
  });
}

function drawSeaBase(ctx, cam, L) {
  const R = Math.hypot(cam.w, cam.h);
  rolled(ctx, cam, () => {
    const g = ctx.createLinearGradient(0, 0, 0, cam.h - cam.horizonY + R * 0.3);
    g.addColorStop(0, rgb(L.seaFar));
    g.addColorStop(0.16, rgb(mix(L.seaFar, L.seaMid, 0.72)));
    g.addColorStop(0.48, rgb(L.seaMid));
    g.addColorStop(1, rgb(L.seaNear));
    ctx.fillStyle = g;
    ctx.fillRect(-R, -2, R * 2, R);
    /* The sun's path on the water, placed by its true bearing the
     * same way the sky places the glow. When the sun is behind a
     * shoulder the path's heart is out of frame and only its warm
     * shoulder leans in from that edge, which is why the centre is
     * allowed off-canvas rather than clamped into the picture. The
     * gold crests in the water texture ask the same bearing, so
     * wash and glitter can't disagree about where the evening is. */
    const rel = angleDelta(cam.heading, L.sunBearing);
    const sx = clamp(Math.tan(rad(clamp(rel, -74, 74))) * cam.focal, -cam.w * 0.78, cam.w * 0.78);
    const wash = ctx.createRadialGradient(sx, cam.h * 0.10, 0, sx, cam.h * 0.10, cam.h * 1.35);
    wash.addColorStop(0, 'rgba(255,196,128,.55)');
    wash.addColorStop(0.4, 'rgba(250,178,120,.18)');
    wash.addColorStop(1, 'rgba(250,178,120,0)');
    ctx.save();
    ctx.translate(sx, cam.h * 0.10); ctx.scale(0.55, 1); ctx.translate(-sx, -cam.h * 0.10);
    ctx.fillStyle = wash;
    ctx.fillRect(sx - cam.h * 1.4, -4, cam.h * 2.8, R);
    ctx.restore();
    /* The bright seam where the evening air meets the water. */
    const seam = ctx.createLinearGradient(0, -3, 0, cam.h * 0.07);
    seam.addColorStop(0, rgb(L.haze, 0.85));
    seam.addColorStop(1, rgb(L.haze, 0));
    ctx.fillStyle = seam;
    ctx.fillRect(-R, -3, R * 2, cam.h * 0.07 + 3);
  });
}

/* ------------------------------------------------------------------ */
/* The mesh: sea texture and islands from the physics                 */
/* ------------------------------------------------------------------ */

/* Rows grow by about a twelfth each time, which keeps a cell roughly the
 * same size on screen wherever it lands. Coarser than this and an
 * island's shoreline becomes a staircase of row boundaries — the
 * first version's slabs — because the terrain is only ever sampled
 * where the rows are. */
const ROWS = [];
for (let d = 28; d < 4200; d = d * 1.088 + 5) ROWS.push(d);

function buildMesh(cam, route) {
  const cols = [];
  for (let t = -1.9; t <= 1.901; t += 0.0339) cols.push(t);
  return ROWS.map((d) => cols.map((t) => {
    const x = cam.x + cam.fwdH[0] * d + cam.rightH[0] * d * t;
    const y = cam.y + cam.fwdH[1] * d + cam.rightH[1] * d * t;
    const g = terrainHeightAt(x, y, route);
    return { x, y, g, d, p: project(cam, x, y, groundZ(g)) };
  }));
}

function landColor(L, g, slope, seed) {
  let c;
  if (g < 58) c = mix(L.sand, L.grass, clamp((g - 30) / 30, 0, 1));
  else if (g < 170) c = mix(L.grass, L.forest, clamp((g - 58) / 120, 0, 1));
  else if (g < 360) c = mix(L.forest, L.rock, clamp((g - 170) / 210, 0, 1));
  else c = mix(L.rock, L.peak, clamp((g - 340) / 420, 0, 1));
  /* Steep faces go to rock whatever their height, and every facet
   * keeps a little of its own value so the mesh reads as country
   * rather than a contour model. */
  c = mix(c, L.rock, clamp(slope * 0.55, 0, 0.42));
  /* A whisper of per-facet value, no more. At 0.09 the mesh rows
   * showed through gentle ground as a grid, and a grid is the one
   * thing an island must never admit to; the canopy carries the
   * texture now, and the facets only carry the light. */
  return shade(c, 0.982 + (seed - 0.5) * 0.036);
}

function drawMesh(ctx, cam, L, mesh, sunH) {
  const trees = [];
  /* Far rows first: the mesh is a heightfield seen from inside it,
   * so painter's order by row is exact enough and costs no sort. */
  for (let r = mesh.length - 2; r >= 0; r--) {
    const near = mesh[r], far = mesh[r + 1];
    for (let c = 0; c < near.length - 1; c++) {
      const a = near[c], b = near[c + 1], d = far[c], e = far[c + 1];
      if (!a.p || !b.p || !d.p || !e.p) continue;
      const gMax = Math.max(a.g, b.g, d.g, e.g);
      if (gMax <= 29) continue;            // open water: the base + texture own it
      const g = (a.g + b.g + d.g + e.g) / 4;
      const cell = Math.max(30, a.d * 0.14);
      const slope = (gMax - Math.min(a.g, b.g, d.g, e.g)) / cell;
      /* One sun for the whole frame, at the route's own bearing.
       * The facet's tilt toward it decides the value, which is why
       * the sunward faces of every island catch the light and the
       * far faces hold the shade — west faces lit on the Express,
       * east faces on the Dawn Run — without anyone painting them
       * that way. */
      const gx = ((b.g + e.g) - (a.g + d.g)) / (2 * cell);
      const gy = ((a.g + b.g) - (d.g + e.g)) / (2 * cell);
      const lit = clamp(0.95 - (gx * sunH[0] + gy * sunH[1]) * 0.60, 0.74, 1.12);
      const seed = hash2(Math.round(a.x / 47), Math.round(a.y / 47), 41);
      let col = shade(landColor(L, g, slope, seed), lit);
      col = mix(col, L.haze, hazeT(a.d));
      /* Quads that straddle the waterline are clipped to the 28 ft
       * contour, with the crossing points interpolated along each
       * edge. Without this the shoreline is wherever the rows
       * happened to fall — beige ramps reaching into the sea — and
       * with it the coast follows the terrain at any heading. */
      let poly = [a, b, e, d].map((v) => ({ x: v.p.x, y: v.p.y, g: v.g }));
      if (Math.min(a.g, b.g, d.g, e.g) < 28) {
        const clipped = [];
        for (let i = 0; i < poly.length; i++) {
          const cur = poly[i], nxt = poly[(i + 1) % poly.length];
          if (cur.g >= 28) clipped.push(cur);
          if ((cur.g >= 28) !== (nxt.g >= 28)) {
            const t = (28 - cur.g) / (nxt.g - cur.g);
            clipped.push({ x: lerp(cur.x, nxt.x, t), y: lerp(cur.y, nxt.y, t), g: 28 });
          }
        }
        poly = clipped;
        if (poly.length < 3) continue;
      }
      ctx.fillStyle = rgb(col);
      ctx.beginPath();
      poly.forEach((v, i) => (i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y)));
      ctx.closePath(); ctx.fill();
      /* Foam on the contour itself, the one line the clip just
       * solved, so the white edge hugs the coast instead of
       * tracing the mesh. */
      const coast = poly.filter((v) => v.g === 28);
      if (coast.length >= 2) {
        /* A shore, not an outline. One hairline of foam made the
         * coast a hard edge between two flats, which is how the
         * judges read v47's islands; a real beach at this hour is
         * a wide soft wash of white water, a bright broken line
         * where the last wave actually breaks, and wet sand
         * darkening just inside it. Three strokes on the same
         * contour, wide-to-narrow, and the break line is dashed
         * by the facet's own hash so it comes and goes along the
         * beach the way surf does instead of ruling the island. */
        const fade = 1 - hazeT(a.d);
        ctx.lineCap = 'round';
        const seg = () => {
          ctx.beginPath();
          ctx.moveTo(coast[0].x, coast[0].y);
          ctx.lineTo(coast[1].x, coast[1].y);
          ctx.stroke();
        };
        ctx.strokeStyle = rgb(L.foam, 0.30 * fade);
        ctx.lineWidth = clamp(15 * a.p.s, 1.6, 11);
        seg();
        ctx.strokeStyle = rgb(mix(L.sand, [150, 118, 92], 0.45), 0.35 * fade);
        ctx.lineWidth = clamp(6.5 * a.p.s, 1, 5);
        seg();
        if (seed > 0.24) {
          ctx.strokeStyle = rgb(L.foam, (0.55 + seed * 0.4) * fade);
          ctx.lineWidth = clamp(2.6 * a.p.s, 0.7, 3);
          seg();
        }
      }
      if (g > 52 && g < 340 && a.d < 1900 && seed > 0.55) {
        trees.push({
          x: (a.x + e.x) / 2 + (seed - 0.5) * cell * 0.7,
          y: (a.y + e.y) / 2 + (hash2(c, r, 43) - 0.5) * cell * 0.7,
          g, seed, d: a.d,
        });
      }
    }
  }
  return trees;
}

/* Water with speed in it. Wave crests live on a jittered world grid
 * — not in camera space — so live flight streams over real water
 * instead of a texture that swims along with the lens. Each crest is
 * a short stroke laid along the wind, pale where it catches the sky
 * and gold where the low sun finds it, and the near ones are long
 * and bright because that's what the bottom of a chase frame is. */
function drawWaterTexture(ctx, cam, L, route, windFrom, time) {
  /* Large soft colour first. An even field of crest dashes on a
   * gradient reads as static — the v47 sea's real problem wasn't
   * too little texture, it was texture at only one scale. These
   * patches are the slow variation underneath: deep water going
   * navy, current lines going teal, each a few hundred metres
   * across and barely there, so the crests have something to sit
   * in. They live on the world grid like everything else. */
  const patch = 300;
  const pcx = cam.x + cam.fwdH[0] * 800, pcy = cam.y + cam.fwdH[1] * 800;
  for (let gx = Math.floor((pcx - 1900) / patch); gx <= Math.ceil((pcx + 1900) / patch); gx++) {
    for (let gy = Math.floor((pcy - 1900) / patch); gy <= Math.ceil((pcy + 1900) / patch); gy++) {
      const s1 = hash2(gx, gy, 57);
      if (s1 < 0.3) continue;
      const x = gx * patch + hash2(gx, gy, 58) * patch;
      const y = gy * patch + hash2(gx, gy, 59) * patch;
      const p = project(cam, x, y, 0);
      if (!onScreen(cam, p, 500) || p.z > 3200) continue;
      const r = (170 + s1 * 190) * p.s;
      if (r < 24) continue;
      const col = s1 > 0.62 ? [24, 116, 122] : [10, 52, 82];
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      g.addColorStop(0, rgb(col, 0.16 * (1 - hazeT(p.z))));
      g.addColorStop(1, rgb(col, 0));
      ctx.save();
      ctx.translate(p.x, p.y); ctx.scale(1, 0.30); ctx.translate(-p.x, -p.y);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }

  const spacing = 44;
  const reach = 1500;
  const cx = cam.x + cam.fwdH[0] * 620, cy = cam.y + cam.fwdH[1] * 620;
  const x0 = Math.floor((cx - reach) / spacing), x1 = Math.ceil((cx + reach) / spacing);
  const y0 = Math.floor((cy - reach) / spacing), y1 = Math.ceil((cy + reach) / spacing);
  const wa = rad((windFrom || 320) + 90);
  ctx.lineCap = 'round';
  for (let gx = x0; gx <= x1; gx++) {
    for (let gy = y0; gy <= y1; gy++) {
      const s1 = hash2(gx, gy, 51);
      /* Crests come in families. A coarse hash decides whether this
       * patch of sea is working at all, the fine one picks the
       * crests inside it, and the water between families stays
       * quiet — even coverage was the other half of the static. */
      if (hash2(gx >> 2, gy >> 2, 55) < 0.26 || s1 < 0.30) continue;
      const x = gx * spacing + hash2(gx, gy, 52) * 40;
      const y = gy * spacing + hash2(gx, gy, 53) * 40;
      const p = project(cam, x, y, 0);
      if (!onScreen(cam, p, 60) || p.z > 2100) continue;
      if (terrainHeightAt(x, y, route) > 28) continue;
      const len = 5 + s1 * 11;
      const a = wa + (hash2(gx, gy, 54) - 0.5) * 0.7;
      const q = project(cam, x + Math.sin(a) * len, y - Math.cos(a) * len, 0);
      if (!q) continue;
      const twinkle = 0.72 + 0.28 * Math.sin(time * 2.2 + s1 * 40);
      /* The glitter path is where the sun is, not where the frame
       * would like it. Each crest asks how far its bearing from
       * the camera sits from the sun's own bearing: inside the
       * path the crests go gold, denser and brighter toward its
       * heart, and outside it they keep the pale sky colour. On
       * the Express the sun is west and the route runs north-east,
       * so the gold leans in from the left edge and dies across
       * the frame — the same lean the sky's glow already has,
       * which is what makes the two halves one evening. */
      const bearing = Math.atan2(x - cam.x, -(y - cam.y)) * 180 / Math.PI;
      const sunOff = Math.abs(angleDelta(bearing, L.sunBearing));
      const glitter = clamp(1 - sunOff / 135, 0, 1) ** 1.4;
      const gold = glitter > 0.06 && s1 > 0.82 - glitter * 0.60;
      const fade = (1 - hazeT(p.z)) * clamp(1.25 - p.z / 1700, 0.12, 1)
        * clamp((p.z - 26) / 90, 0, 1);   // no crest is a plank across the lens
      ctx.strokeStyle = gold
        ? rgb(L.glitter, (0.55 + glitter * 0.45) * fade * twinkle)
        : rgb([196, 230, 226], (0.16 + s1 * 0.26) * fade * twinkle);
      ctx.lineWidth = clamp((gold ? 2.4 : 2.0) * p.s, 0.8, 3.0);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
      /* A darker trough under the near crests gives the water its
       * chop; without it the sea is sprinkles on glass. */
      if (p.z < 620 && s1 > 0.55) {
        ctx.strokeStyle = `rgba(8,34,54,${0.24 * fade})`;
        ctx.lineWidth = clamp(2.6 * p.s, 0.6, 4.5);
        const o = clamp(4 * p.s, 1, 6);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y + o); ctx.lineTo(q.x, q.y + o); ctx.stroke();
      }
    }
  }
}

/* Cloud shadows: the deck above, written on the sea below. They are
 * cheap and they do more for height than any instrument — the
 * aeroplane is plainly between the clouds and their shadows. */
function drawCloudShadows(ctx, cam, world) {
  for (const c of world.clouds) {
    if (c.wisp) continue;
    const p = project(cam, c.x + 130, c.y + 60, 0);
    if (!onScreen(cam, p, 400) || p.z > 2400) continue;
    const r = c.wide * 0.46 * p.s;
    if (r < 6) continue;
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    g.addColorStop(0, `rgba(10,32,56,${0.20 * (1 - hazeT(p.z))})`);
    g.addColorStop(1, 'rgba(10,32,56,0)');
    ctx.save();
    ctx.translate(p.x, p.y); ctx.scale(1, 0.34); ctx.translate(-p.x, -p.y);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
    ctx.restore();
  }
}

/* Forest, as texture rather than as trees. A hillside of flat
 * facets reads as a model; the same hillside stippled with canopy
 * at world scale reads as an island, and the stipple streams
 * correctly in live flight because it lives on the ground grid,
 * not on the lens. Individual billboard trees still stand where
 * they're close enough to have trunks. */
/* One cluster of forest, painted once. A hundred crowns inside an
 * irregular mass — dark where the canopy folds, mid green over most
 * of it, warm lit tops offset toward the west sun, the odd yellow-
 * green or deep teal crown because a real hillside isn't one species
 * — with the density falling off toward the rim so clusters overlap
 * into continuous forest with clearings, instead of tiling. Three
 * haze depths are baked per variant, because a stamp can't be
 * tinted on the way down and far canopy that keeps near contrast is
 * exactly the noise that made far hillsides read as static. */
function canopySprite(L, variant, depth) {
  const haze = [0, 0.34, 0.62][depth];
  return makeSprite(`canopy:${lightKey(L)}:${variant}:${depth}`, 176, 176, (x) => {
    const C = (c) => mix(c, L.haze, haze);
    const deep = C(shade(L.tree, 0.52));
    /* The mass under the crowns: a few big dark lobes, never a disc. */
    for (let i = 0; i < 7; i++) {
      const a = hash2(variant, i, 161) * TAU;
      const rr = i ? 22 + hash2(variant, i, 162) * 34 : 0;
      const px = 88 + Math.cos(a) * rr, py = 88 + Math.sin(a) * rr * 0.86;
      const r = 30 + hash2(variant, i, 163) * 22;
      const g = x.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, rgb(deep, 0.96));
      g.addColorStop(0.78, rgb(deep, 0.88));
      g.addColorStop(1, rgb(deep, 0));
      x.fillStyle = g;
      x.beginPath(); x.arc(px, py, r, 0, TAU); x.fill();
    }
    const crowns = [];
    for (let i = 0; i < 150; i++) {
      const a = hash2(variant * 7, i, 164) * TAU;
      const rr = Math.sqrt(hash2(variant, i, 165)) * 76;
      if (rr > 52 && hash2(i, variant, 166) < (rr - 52) / 30) continue;
      crowns.push({
        x: 88 + Math.cos(a) * rr * 1.08,
        y: 88 + Math.sin(a) * rr * 0.88,
        r: 6.5 + hash2(variant, i, 167) * 9.5 * (1 - rr / 150),
        s: hash2(i, variant, 168), i,
      });
    }
    crowns.sort((m, n) => m.y - n.y);
    for (const q of crowns) {
      const base = q.s > 0.88 ? C([122, 156, 82])          // the odd pale crown
        : q.s < 0.14 ? C([30, 76, 70])                       // and the deep teal one
          : C(mix(L.tree, L.treeLit, 0.15 + q.s * 0.5));
      x.fillStyle = rgb(shade(base, 0.72), 0.95);
      x.beginPath(); x.arc(q.x + q.r * 0.16, q.y + q.r * 0.22, q.r, 0, TAU); x.fill();
      x.fillStyle = rgb(base, 0.97);
      x.beginPath(); x.arc(q.x, q.y, q.r * 0.94, 0, TAU); x.fill();
      /* The lit top, always west and up: one sun for the hillside. */
      x.fillStyle = rgb(C(mix(L.treeLit, [196, 196, 130], 0.30)), 0.80);
      x.beginPath();
      x.ellipse(q.x - q.r * 0.34, q.y - q.r * 0.38, q.r * 0.58, q.r * 0.40, -0.5, 0, TAU);
      x.fill();
      x.fillStyle = rgb(C([226, 214, 156]), 0.35);
      x.beginPath();
      x.ellipse(q.x - q.r * 0.52, q.y - q.r * 0.52, q.r * 0.26, q.r * 0.16, -0.5, 0, TAU);
      x.fill();
    }
  });
}

function drawCanopy(ctx, cam, L, route) {
  const spacing = 36, reach = 1350;
  const cx = cam.x + cam.fwdH[0] * 560, cy = cam.y + cam.fwdH[1] * 560;
  const x0 = Math.floor((cx - reach) / spacing), x1 = Math.ceil((cx + reach) / spacing);
  const y0 = Math.floor((cy - reach) / spacing), y1 = Math.ceil((cy + reach) / spacing);
  const stamps = [];
  for (let gx = x0; gx <= x1; gx++) {
    for (let gy = y0; gy <= y1; gy++) {
      const s1 = hash2(gx, gy, 91);
      /* Clearings are coarse, clusters are fine — the same two-scale
       * trick as the sea. Even stipple over every hillside was the
       * broccoli; forest with gaps in it is a place. */
      if (hash2(gx >> 1, gy >> 1, 95) < 0.09 || s1 < 0.10) continue;
      const x = gx * spacing + hash2(gx, gy, 92) * spacing;
      const y = gy * spacing + hash2(gx, gy, 93) * spacing;
      const g = terrainHeightAt(x, y, route);
      if (g < 42 || g > 360) continue;
      const p = project(cam, x, y, groundZ(g) + 3);
      if (!onScreen(cam, p, 90) || p.z > 2000) continue;
      stamps.push({ p, s1, gx, gy, g });
    }
  }
  stamps.sort((a, b) => b.p.z - a.p.z);
  for (const { p, s1, gx, gy } of stamps) {
    const depth = p.z < 700 ? 0 : p.z < 1250 ? 1 : 2;
    const sprite = canopySprite(L, Math.floor(hash2(gx, gy, 96) * 5), depth);
    if (!sprite) continue;
    const size = Math.min((62 + s1 * 46) * p.s, 250);   // a cluster at the lens is a wall, not a forest
    if (size < 5) continue;
    ctx.save();
    ctx.globalAlpha = clamp((p.z - 35) / 110, 0, 1) * (depth === 2 ? 0.86 : 0.97);
    ctx.translate(p.x, p.y);
    /* Foreshortened by the ground's own tilt, flipped by hash so
     * five variants read as ten. */
    ctx.scale(hash2(gx, gy, 97) > 0.5 ? -1 : 1, 0.58);
    ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
    ctx.restore();
  }
}

/* ------------------------------------------------------------------ */
/* Objects: buoys, pads, villages, the strip, rings                    */
/* ------------------------------------------------------------------ */

function glowDot(ctx, x, y, r, core, halo, a = 1) {
  if (r <= 0.3) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.4);
  g.addColorStop(0, rgb(halo, 0.85 * a));
  g.addColorStop(0.35, rgb(halo, 0.34 * a));
  g.addColorStop(1, rgb(halo, 0));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r * 3.4, 0, TAU); ctx.fill();
  ctx.fillStyle = rgb(core, a);
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
}

/* A paper lantern as a billboard: warm body, bright heart, a dark
 * cap and tassel when it's close enough to deserve them. Rings and
 * buoys share it, because the festival only owns one kind. */
function drawLantern(ctx, x, y, r, red, a = 1) {
  glowDot(ctx, x, y, r * 0.62, red ? [255, 196, 150] : [255, 232, 184],
    red ? [255, 128, 84] : [255, 196, 110], a);
  if (r < 2.2) return;
  ctx.save();
  ctx.globalAlpha = a;
  const g = ctx.createLinearGradient(x - r, y, x + r, y);
  if (red) {
    g.addColorStop(0, '#8e2f2c'); g.addColorStop(0.42, '#e0573f');
    g.addColorStop(0.62, '#ff9a62'); g.addColorStop(1, '#7c2826');
  } else {
    g.addColorStop(0, '#b97a34'); g.addColorStop(0.42, '#f4b95e');
    g.addColorStop(0.62, '#ffe0a0'); g.addColorStop(1, '#a0682c');
  }
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(x, y, r * 0.82, r, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(90,40,26,.45)';
  ctx.lineWidth = Math.max(0.6, r * 0.09);
  for (const k of [-0.55, 0, 0.55]) {
    ctx.beginPath();
    ctx.ellipse(x, y, Math.abs(r * 0.82 * (k || 0.12)), r, 0, 0, TAU);
    ctx.stroke();
  }
  ctx.fillStyle = '#4a2c20';
  ctx.fillRect(x - r * 0.34, y - r * 1.12, r * 0.68, r * 0.20);
  ctx.fillRect(x - r * 0.30, y + r * 0.96, r * 0.60, r * 0.16);
  ctx.strokeStyle = red ? 'rgba(255,170,90,.9)' : 'rgba(220,80,60,.9)';
  ctx.lineWidth = Math.max(0.7, r * 0.13);
  ctx.beginPath();
  ctx.moveTo(x, y + r * 1.12);
  ctx.quadraticCurveTo(x + r * 0.3, y + r * 1.5, x + r * 0.12, y + r * 1.85);
  ctx.stroke();
  ctx.restore();
}

function groundCircle(ctx, cam, x, y, gFt, rM, fill, stroke, lwM = 2) {
  const pts = [];
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * TAU;
    const p = project(cam, x + Math.cos(a) * rM, y + Math.sin(a) * rM,
      groundZ(gFt) + 1.2);
    if (!p) return null;
    pts.push(p);
  }
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = clamp(lwM * pts[0].s, 0.7, 5);
    ctx.stroke();
  }
  return pts;
}

function drawPad(ctx, cam, L, stop, state, time) {
  const p = project(cam, stop.x, stop.y, groundZ(stop.padFt));
  if (!onScreen(cam, p, 320) || p.z > 2600) return;
  const a = 1 - hazeT(p.z) * 0.7;
  /* Canvas and paint, staked on the clearing: cream, red, cream,
   * red heart — the same target the lagoon reads from above, seen
   * now the way the pilot actually aims at it. */
  const rings = state === 'done'
    ? [[56, 'rgba(178,226,204,.55)'], [40, 'rgba(70,140,110,.55)'], [24, 'rgba(200,238,218,.6)']]
    : [[56, `rgba(247,232,200,${0.92 * a})`], [42, `rgba(190,62,54,${0.95 * a})`],
      [28, `rgba(247,232,200,${0.95 * a})`], [15, `rgba(205,70,56,${a})`]];
  for (const [r, c] of rings) groundCircle(ctx, cam, stop.x, stop.y, stop.padFt, r, c, null);
  if (state !== 'current') return;
  /* The village lights its pad: a warm column of lamplight and
   * rising sparks, tall enough to find over a ridge and quiet
   * enough not to be a video-game beam. It breathes, slowly. */
  const top = project(cam, stop.x, stop.y, groundZ(stop.padFt) + 150);
  if (top) {
    const pulse = 0.75 + 0.25 * Math.sin(time * 1.7);
    const g = ctx.createLinearGradient(p.x, p.y, top.x, top.y);
    g.addColorStop(0, `rgba(255,206,130,${0.42 * pulse})`);
    g.addColorStop(1, 'rgba(255,206,130,0)');
    ctx.strokeStyle = g;
    ctx.lineWidth = clamp(17 * p.s, 3, 30);
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(top.x, top.y); ctx.stroke();
    ctx.lineWidth = clamp(5 * p.s, 1.4, 8);
    ctx.strokeStyle = `rgba(255,234,190,${0.65 * pulse})`;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(top.x, top.y); ctx.stroke();
    for (let i = 0; i < 9; i++) {
      const t = ((time * 0.14 + i / 9) % 1);
      const sx = lerp(p.x, top.x, t) + Math.sin(i * 7.3 + time) * 9 * p.s * 2;
      const sy = lerp(p.y, top.y, t);
      glowDot(ctx, sx, sy, clamp(2.2 * p.s, 0.8, 3), [255, 240, 200],
        [255, 196, 110], (1 - t) * 0.9);
    }
  }
  const pr = 56 + ((time * 0.5) % 1) * 46;
  groundCircle(ctx, cam, stop.x, stop.y, stop.padFt, pr, null,
    `rgba(255,220,160,${0.55 * (1 - ((time * 0.5) % 1))})`, 2.4);
}

function drawHouse(ctx, cam, L, house, time) {
  const p = project(cam, house.x, house.y, groundZ(house.g));
  if (!onScreen(cam, p, 90) || p.z > 1900) return;
  const wM = house.big ? 38 : 20 + house.seed * 12;
  const w = wM * p.s, hgt = w * (house.big ? 0.86 : 0.66);
  if (w < 2.4) return;
  const a = 1 - hazeT(p.z) * 0.65;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(p.x, p.y);
  /* Lit wall and shade wall, because a flat rectangle with a
   * triangle on it is a map symbol, and these are meant to be the
   * people the mail is for. */
  ctx.fillStyle = rgb(mix([246, 226, 196], L.haze, hazeT(p.z)));
  ctx.fillRect(-w / 2, -hgt * 0.62, w * 0.68, hgt * 0.62);
  ctx.fillStyle = rgb(mix([168, 150, 148], L.haze, hazeT(p.z)));
  ctx.fillRect(w * 0.18, -hgt * 0.62, w * 0.32, hgt * 0.62);
  ctx.fillStyle = house.seed > 0.4 ? '#a9434b' : '#5d6a78';
  ctx.beginPath();
  ctx.moveTo(-w * 0.58, -hgt * 0.60); ctx.lineTo(-w * 0.10, -hgt);
  ctx.lineTo(w * 0.24, -hgt); ctx.lineTo(w * 0.20, -hgt * 0.60);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = house.seed > 0.4 ? '#7e3238' : '#46525e';
  ctx.beginPath();
  ctx.moveTo(w * 0.24, -hgt); ctx.lineTo(w * 0.58, -hgt * 0.60);
  ctx.lineTo(w * 0.20, -hgt * 0.60);
  ctx.closePath(); ctx.fill();
  if (w > 7) {
    ctx.fillStyle = `rgba(255,214,140,${0.82 + 0.18 * Math.sin(time * 2 + house.seed * 30)})`;
    ctx.fillRect(-w * 0.34, -hgt * 0.46, w * 0.13, hgt * 0.20);
    if (w > 13) ctx.fillRect(-w * 0.05, -hgt * 0.46, w * 0.12, hgt * 0.20);
    ctx.fillStyle = 'rgba(74,52,44,.9)';
    ctx.fillRect(w * 0.30, -hgt * 0.38, w * 0.11, hgt * 0.38);
  }
  ctx.restore();
}

function drawTree(ctx, cam, L, tree) {
  const p = project(cam, tree.x, tree.y, groundZ(tree.g));
  if (!onScreen(cam, p, 70)) return;
  const hgt = (15 + tree.seed * 11) * p.s;
  if (hgt < 3) return;
  const a = 1 - hazeT(p.z) * 0.7;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.strokeStyle = 'rgba(74,56,44,.9)';
  ctx.lineWidth = clamp(hgt * 0.07, 0.6, 3);
  ctx.beginPath(); ctx.moveTo(p.x, p.y);
  ctx.lineTo(p.x + (tree.seed - 0.5) * hgt * 0.3, p.y - hgt * 0.55); ctx.stroke();
  const cx = p.x + (tree.seed - 0.5) * hgt * 0.3;
  /* The crown is a canopy cluster stood upright, so a near tree and
   * the hillside behind it are painted by the same hand. The old
   * five circles read as a lollipop the moment live flight got low
   * enough to see one properly. */
  const sprite = canopySprite(L, Math.floor(tree.seed * 5) % 5, p.z < 700 ? 0 : 1);
  if (sprite) {
    const cw = hgt * 1.15;
    ctx.drawImage(sprite, cx - cw / 2, p.y - hgt - cw * 0.18, cw, cw * 0.92);
  }
  ctx.restore();
}

function drawStrip(ctx, cam, L, world, time) {
  const f = world.strip;
  const half = 30, len = AIRCRAFT.stripLengthM / 2;
  const at = (along, cross, up = 1) => project(cam,
    f.cx + f.dirX * along + f.rightX * cross,
    f.cy + f.dirY * along + f.rightY * cross,
    groundZ(f.elevation) + up);
  const corners = [at(-len, -half), at(-len, half), at(len, half), at(len, -half)];
  if (corners.some((p) => !p) || !corners.some((p) => onScreen(cam, p, 300))) return;
  ctx.fillStyle = rgb(mix([74, 78, 92], L.haze, hazeT(corners[0].z)));
  ctx.beginPath();
  corners.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(247,232,200,.75)';
  for (const side of [-1, 1]) {
    const a = at(-len, side * half * 0.92, 1.6), b = at(len, side * half * 0.92, 1.6);
    if (!a || !b) continue;
    ctx.lineWidth = clamp(1.6 * a.s, 0.6, 3);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  for (let d = -len + 26; d < len - 10; d += 46) {
    const a = at(d, 0, 1.6), b = at(d + 22, 0, 1.6);
    if (!a || !b) continue;
    ctx.strokeStyle = 'rgba(255,244,214,.9)';
    ctx.lineWidth = clamp(2.6 * a.s, 0.7, 4.5);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  /* Edge lanterns the whole way down: this strip is lit by the same
   * festival as everything else, and on the leg home that double
   * row is the best sight in the game. */
  for (let d = -len; d <= len; d += 52) {
    for (const side of [-1, 1]) {
      const p = at(d, side * (half + 7), 5);
      if (onScreen(cam, p, 60)) {
        glowDot(ctx, p.x, p.y, clamp(2.4 * p.s, 0.7, 4),
          [255, 238, 196], [255, 196, 110], 0.9);
      }
    }
  }
  void time;
}

/* The gate itself (v72): the same postal gate every other camera
 * already shows — two braced timber masts, the red beam with its
 * cream caps, bunting on the high rope, six crown lanterns flanking
 * the envelope banner — finally built in this view too, where the
 * label had said LANTERN GATE over a bamboo hoop tethered to buoys
 * for several versions. Nothing here is terrain.js's painting
 * shrunk or pasted: this is the one camera with honest perspective,
 * so the carpentry lives in world metres and goes through project()
 * point by point. The masts stand 68 m either side of the scored
 * centre (just outside the old hoop's 62 m, so the guide label's
 * station still clears the structure it names), the beam crosses
 * 58 m over the centre, and the feet go all the way down to whatever
 * terrainHeightAt() says is actually under them — reef and foam in
 * the channel, a rock plinth where the leg crosses land. That makes
 * some of these masts three hundred metres tall, because a gate
 * centred at 1,260 ft is that tall; the trestle legs splayed along
 * the gate's normal, the rungs between them and the guy rope out to
 * its anchor are what let timber plausibly get there, and they're
 * also what gives the structure depth when the pilot approaches it
 * crooked. The opening stays open at the bottom — the side strands
 * stop near the centre's height and nothing ever suggests a circle
 * waiting to be closed. Scoring and labels never knew about any of
 * this and still don't. */
function drawGate(ctx, cam, L, ring, state, time) {
  const cz = ring.altFt * FT;
  const centre = project(cam, ring.x, ring.y, cz);
  if (!onScreen(cam, centre, 420) || centre.z > 3400) return;
  const rx = -ring.ny, ry = ring.nx;      // the gate's horizontal axis
  /* One solver for every point on the structure: metres across the
   * gate, metres along its normal, metres of altitude. Ropes sag in
   * z, the banner bellies along the normal, the beam sweeps up at
   * its ends — all in the world, so a crooked approach foreshortens
   * the gate exactly the way it used to flatten the hoop. */
  const P = (cross, along, z) => project(cam,
    ring.x + rx * cross + ring.nx * along,
    ring.y + ry * cross + ring.ny * along, z);
  const taken = state === 'taken';
  const a = taken ? 0.5 : 1 - hazeT(centre.z) * 0.55;
  const s = centre.s;
  const TOP = cz + GATE_TOP_M;
  const tops = [-1, 1].map((side) => P(side * GATE_HALF_M, 0, TOP));
  /* A gate whose heads are behind the near plane is a gate the
   * pilot is inside of; the old hoop vanished at the same moment
   * rather than smear half a structure across the glass. */
  if (tops.some((p) => !p)) return;
  const detail = s > 0.30;                // rungs, grain, fringe
  const ink = (c, alpha = 1) => rgb(c, alpha * a);
  const TIMBER = taken ? [62, 92, 96] : [74, 54, 46];
  const TIMBER_D = taken ? [36, 58, 64] : [40, 30, 36];
  const TIMBER_L = taken ? [120, 178, 172] : [255, 196, 140];

  const line = (pts, widthPx, style) => {
    if (pts.some((p) => !p)) return;
    ctx.strokeStyle = style;
    ctx.lineWidth = widthPx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
  };
  /* A timber between two world points, tapered in segments because
   * canvas lines can't taper and a 300 m mast of constant width
   * reads as a pipe. Three passes — dark body, lit face, a thin
   * edge where the low sun catches it — the same modelling the
   * painted gates use, at whatever size the projection asks for. */
  const timber = (from, to, w0, w1) => {
    const n = detail ? 7 : 3;
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      pts.push(project(cam, lerp(from.x, to.x, t), lerp(from.y, to.y, t),
        lerp(from.z, to.z, t)));
    }
    if (pts.some((p) => !p)) return;
    for (const [style, k, off] of [[ink(TIMBER_D), 1.35, 0],
      [ink(TIMBER), 1, 0], [ink(TIMBER_L, taken ? 0.5 : 0.75), 0.30, 0.32]]) {
      for (let i = 0; i < n; i++) {
        const wdt = clamp(lerp(w0, w1, (i + 0.5) / n) * pts[i].s * k, 0.7, 16);
        const dx = pts[i + 1].x - pts[i].x, dy = pts[i + 1].y - pts[i].y;
        const len = Math.hypot(dx, dy) || 1;
        const ox = (-dy / len) * wdt * off, oy = (dx / len) * wdt * off;
        line([{ x: pts[i].x + ox, y: pts[i].y + oy },
          { x: pts[i + 1].x + ox, y: pts[i + 1].y + oy }], wdt, style);
      }
    }
  };
  const W = (cross, along, z) => ({
    x: ring.x + rx * cross + ring.nx * along,
    y: ring.y + ry * cross + ring.ny * along, z,
  });
  /* A rope between two stations of the gate plane, sagging in the
   * world. Returns its solver so bunting and paper hang from the
   * rope that was actually drawn, not a second guess at it. */
  const ropeSolver = (c0, z0, c1, z1, sag, along = 0) => (t) =>
    P(lerp(c0, c1, t), along, lerp(z0, z1, t) - sag * 4 * t * (1 - t));
  const drawRope = (at, widthM, alpha = 0.9) => {
    const pts = [];
    for (let i = 0; i <= 24; i++) pts.push(at(i / 24));
    line(pts, clamp(widthM * s, 0.6, 3.4), `rgba(34,26,40,${alpha * a})`);
    if (detail) {
      line(pts.map((p) => p && { x: p.x, y: p.y - clamp(0.5 * s, 0.4, 1.4) }),
        clamp(widthM * 0.45 * s, 0.5, 1.6), `rgba(255,216,160,${0.55 * a})`);
    }
  };

  /* The mouth first, behind the carpentry: a breath of warm air
   * between the masts that gives out well above the water, only on
   * the next gate. It is what makes the opening read as a place to
   * go from a leg away, and because its bottom is open and fading
   * it never turns the gate back into a target. */
  if (state === 'next') {
    const pulse = 0.82 + 0.18 * Math.sin(time * 2.1);
    for (let i = 0; i < 3; i++) {
      const inset = i * 15;
      const quad = [P(-GATE_HALF_M + inset * 0.4, 0, cz + 53 - i * 6),
        P(GATE_HALF_M - inset * 0.4, 0, cz + 53 - i * 6),
        P(GATE_HALF_M - inset, 0, cz - 58), P(-GATE_HALF_M + inset, 0, cz - 58)];
      if (quad.some((p) => !p)) continue;
      const g = ctx.createLinearGradient(0, Math.min(quad[0].y, quad[1].y),
        0, Math.max(quad[2].y, quad[3].y));
      /* Deep air first, warmth inside it: the painted gates'
         indigo mouth is what lets paper read against a sunset,
         and the chase sky is no darker than theirs. */
      g.addColorStop(0, i ? `rgba(255,214,150,${0.10 * pulse})` : 'rgba(16,20,54,.16)');
      g.addColorStop(0.55, i ? `rgba(255,198,122,${0.06 * pulse})` : 'rgba(18,24,60,.09)');
      g.addColorStop(1, 'rgba(20,30,66,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      quad.forEach((p, j) => (j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath(); ctx.fill();
    }
    /* Sparks drifting up through the opening, the festival's own
       weather, kept under the banner where the lanterns light it. */
    for (let i = 0; i < 14; i++) {
      const t = ((time * 0.11 + hash2(i, ring.i, 71)) % 1);
      const p = P((hash2(i, ring.i, 72) - 0.5) * 112,
        (hash2(i, ring.i, 73) - 0.5) * 24, cz - 46 + t * 92);
      if (p) {
        glowDot(ctx, p.x, p.y, clamp(1.7 * s, 0.7, 2.6),
          [255, 242, 204], [255, 200, 116], Math.sin(t * Math.PI) * 0.85);
      }
    }
  }

  /* One mast, far side drawn first so a crooked approach overlaps
   * honestly: guy rope and anchor, reef or plinth, the two trestle
   * legs with their rungs, then the main timber and its iron bands. */
  const mastOrder = [...ring.feet].sort((m, n) => {
    const pm = P(m.side * GATE_HALF_M, 0, TOP);
    const pn = P(n.side * GATE_HALF_M, 0, TOP);
    return (pn?.z || 0) - (pm?.z || 0);
  });
  for (const foot of mastOrder) {
    const { side } = foot;
    const cross = side * GATE_HALF_M;
    const baseZ = groundZ(foot.main.g);
    const head = W(cross, 0, TOP);
    /* Guy rope out and down to its anchor, thin enough to be
       weather rather than diagram, with the anchor's own lantern
       where the old buoys used to carry one. */
    if (!taken) {
      const anch = { x: foot.anchor.x, y: foot.anchor.y, z: groundZ(foot.anchor.g) + 3 };
      const from = W(cross, 0, cz + 34);
      const pts = [];
      for (let i = 0; i <= 16; i++) {
        const t = i / 16;
        pts.push(project(cam, lerp(from.x, anch.x, t), lerp(from.y, anch.y, t),
          lerp(from.z, anch.z, t) - 9 * 4 * t * (1 - t)));
      }
      line(pts, clamp(0.9 * s, 0.5, 2), `rgba(40,36,54,${0.5 * a})`);
      const ap = project(cam, anch.x, anch.y, anch.z);
      if (ap && onScreen(cam, ap, 80)) {
        ctx.fillStyle = `rgba(150,58,48,${0.9 * a})`;
        ctx.beginPath();
        ctx.ellipse(ap.x, ap.y, clamp(5 * ap.s, 1.4, 9), clamp(2.6 * ap.s, 0.8, 5),
          0, 0, TAU);
        ctx.fill();
        drawLantern(ctx, ap.x, ap.y - clamp(6 * ap.s, 2, 10),
          clamp(4 * ap.s, 1.2, 6), side < 0, a * 0.9);
      }
    }
    /* The foot. In the channel it's a reef the village bolted the
       mast to — foam collar projected on the real water plane, wet
       rock, a dry top; on land the same rock sits as a plinth
       without the foam. The rock itself is a billboard the way this
       view's houses are, sized by the projection at its own depth. */
    const fp = project(cam, foot.main.x, foot.main.y, baseZ);
    if (fp && onScreen(cam, fp, 200)) {
      if (foot.main.g <= 28) {
        for (const [rM, alpha] of [[19, 0.5], [14.5, 0.75]]) {
          const pts = [];
          for (let i = 0; i <= 28; i++) {
            const ang = (i / 28) * TAU;
            const wob = 1 + (hash2(i, ring.i * 7 + side + 3, 131) - 0.5) * 0.22;
            pts.push(project(cam, foot.main.x + Math.cos(ang) * rM * wob,
              foot.main.y + Math.sin(ang) * rM * wob, 1.2));
          }
          line(pts, clamp(1.6 * fp.s, 0.7, 3.4), `rgba(238,226,204,${alpha * a})`);
        }
      }
      const rw = clamp(15 * fp.s, 2, 44), rh = clamp(8.5 * fp.s, 1.4, 26);
      const seed = ring.i * 13 + (side < 0 ? 137 : 149);
      ctx.fillStyle = ink(taken ? [44, 68, 74] : [46, 42, 74]);
      ctx.beginPath();
      ctx.moveTo(fp.x - rw, fp.y + rh * 0.24);
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        ctx.lineTo(fp.x + (t - 0.5) * rw * 2,
          fp.y + rh * 0.24 - Math.sin(t * Math.PI) * rh
            * (0.78 + hash2(i, seed, 7) * 0.44));
      }
      ctx.lineTo(fp.x + rw, fp.y + rh * 0.24);
      ctx.closePath(); ctx.fill();
      if (detail) {
        ctx.fillStyle = ink(taken ? [70, 110, 110] : [255, 178, 122], 0.38);
        ctx.beginPath();
        ctx.ellipse(fp.x + rw * 0.36, fp.y - rh * 0.42, rw * 0.34, rh * 0.26,
          -0.3, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = ink(TIMBER_D, 0.8);
        ctx.lineWidth = clamp(0.8 * fp.s, 0.6, 2);
        for (const k of [-0.45, 0.05, 0.5]) {
          ctx.beginPath();
          ctx.moveTo(fp.x + k * rw, fp.y - rh * (0.86 - Math.abs(k) * 0.5));
          ctx.lineTo(fp.x + (k + 0.14) * rw, fp.y + rh * 0.18);
          ctx.stroke();
        }
      }
    }
    /* Trestle legs along the normal, joining the main timber well
       below the head, with rungs through the mast and a diagonal
       between each pair. From dead ahead they nearly hide behind
       the mast, the way real ones would; from the quarter they're
       the whole reason the gate isn't a sticker. */
    const joinZ = baseZ + (TOP - baseZ) * 0.72;
    const legAt = foot.legs.map((leg) => (t) => ({
      x: lerp(leg.x, head.x, t * 0.72), y: lerp(leg.y, head.y, t * 0.72),
      z: lerp(groundZ(leg.g), joinZ, t),
    }));
    if (detail) {
      const rungs = [0.16, 0.38, 0.60, 0.82];
      for (const t of rungs) {
        const pts = legAt.map((at) => { const q = at(t); return project(cam, q.x, q.y, q.z); });
        line(pts, clamp(1.5 * s, 0.6, 3.6), ink(TIMBER_D, 0.92));
      }
      for (let i = 0; i < rungs.length - 1; i++) {
        const q0 = legAt[i % 2](rungs[i]), q1 = legAt[(i + 1) % 2](rungs[i + 1]);
        line([project(cam, q0.x, q0.y, q0.z), project(cam, q1.x, q1.y, q1.z)],
          clamp(1.1 * s, 0.5, 2.6), ink(TIMBER_D, 0.75));
      }
    }
    for (const at of legAt) timber(at(0), at(1), 3.8, 2.3);
    timber({ x: foot.main.x, y: foot.main.y, z: baseZ - 2 }, head, 6.6, 4.0);
    /* Iron bands where the village lashed the ropes on, and a
       keeper's lantern partway down each mast so the long timber
       has a scale the eye can climb. */
    if (detail) {
      for (const t of [0.30, 0.58, 0.86, 0.985]) {
        const p = P(cross, 0, lerp(baseZ, TOP, t));
        if (!p) continue;
        const bw = clamp(6.4 * p.s, 1.6, 15);
        ctx.fillStyle = ink(taken ? [30, 50, 56] : [24, 19, 36], 0.95);
        ctx.fillRect(p.x - bw / 2, p.y - clamp(1.6 * p.s, 0.8, 4) / 2,
          bw, clamp(1.6 * p.s, 0.8, 4));
      }
    }
    if (!taken && s > 0.22) {
      for (const t of [0.42, 0.68]) {
        const p = P(cross - side * 5, 4, lerp(baseZ, TOP, t));
        if (p) drawLantern(ctx, p.x, p.y, clamp(4.6 * p.s, 1.2, 8),
          t > 0.5, a * 0.85);
      }
    }
  }

  /* The beam: one red timber across the heads, overhanging both
     masts, ends swept up in the world and capped in cream. Still
     the one saturated horizontal in the sky, which is what says
     "gate" before any lantern does — muted to teal-grey once the
     pilot has taken it, because a taken gate stays in the world
     without still advertising itself. */
  const beamAt = (t) => P(lerp(-GATE_HALF_M - 19, GATE_HALF_M + 19, t), 0,
    cz + 58 - Math.sin(t * Math.PI) * 2.6
      + Math.pow(Math.abs(t - 0.5) * 2, 3) * 4.5);
  const beamPts = [];
  for (let i = 0; i <= 28; i++) beamPts.push(beamAt(i / 28));
  if (beamPts.every(Boolean)) {
    const thick = clamp(6.2 * s, 1.6, 17);
    const passes = taken
      ? [[ink([26, 44, 50]), thick + clamp(1.6 * s, 0.8, 4), clamp(1 * s, 0.5, 2.6)],
        [ink([58, 104, 104]), thick, 0],
        [ink([140, 196, 188], 0.8), Math.max(0.8, thick * 0.18), -thick * 0.40]]
      : [[ink([26, 18, 40], 0.97), thick + clamp(1.6 * s, 0.8, 4), clamp(1 * s, 0.5, 2.6)],
        [ink([94, 31, 40]), thick, thick * 0.14],
        [ink([168, 50, 42]), thick * 0.82, -thick * 0.06],
        [ink([201, 74, 52]), thick * 0.46, -thick * 0.24],
        [ink([255, 214, 156], 0.95), Math.max(0.8, thick * 0.15), -thick * 0.44]];
    for (const [style, wd, dy] of passes) {
      ctx.strokeStyle = style; ctx.lineWidth = wd; ctx.lineCap = 'butt';
      ctx.beginPath();
      beamPts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y + dy) : ctx.moveTo(p.x, p.y + dy)));
      ctx.stroke();
    }
    ctx.lineCap = 'round';
    if (detail && !taken) {
      /* Plank seams where the beam was scarfed from shorter timbers. */
      ctx.strokeStyle = ink([56, 16, 24], 0.8);
      ctx.lineWidth = clamp(0.9 * s, 0.7, 2.4);
      for (const t of [0.30, 0.55, 0.79]) {
        const p = beamAt(t);
        ctx.beginPath();
        ctx.moveTo(p.x - thick * 0.10, p.y - thick * 0.42);
        ctx.lineTo(p.x + thick * 0.10, p.y + thick * 0.42);
        ctx.stroke();
      }
    }
    for (const t of [0, 1]) {
      const p = beamAt(t), q = beamAt(t ? 0.96 : 0.04);
      const ang = Math.atan2(p.y - q.y, p.x - q.x);
      ctx.fillStyle = ink(taken ? [150, 186, 180] : [233, 211, 164]);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, thick * 0.24, thick * 0.60, ang, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = ink([46, 20, 28], 0.95);
      ctx.lineWidth = clamp(0.8 * s, 0.7, 2.2);
      ctx.stroke();
      if (detail) {
        ctx.strokeStyle = ink([150, 104, 66], 0.7);
        for (const k of [0.45, 0.75]) {
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, thick * 0.24 * k, thick * 0.60 * k, ang, 0, TAU);
          ctx.stroke();
        }
      }
    }
    /* Iron straps over the heads, so beam and mast are joined by
       something visible rather than merely touching. */
    for (const side of [-1, 1]) {
      const p = P(side * GATE_HALF_M, 0, cz + 57);
      if (!p) continue;
      const bw = clamp(8 * p.s, 2, 18), bh = clamp(10 * p.s, 2.4, 22);
      ctx.fillStyle = ink(taken ? [30, 50, 56] : [36, 28, 44], 0.97);
      ctx.fillRect(p.x - bw / 2, p.y - bh / 2, bw, bh);
      if (detail && !taken) {
        ctx.fillStyle = ink([255, 202, 138], 0.95);
        for (const dy of [-0.28, 0.28]) {
          for (const dx of [-0.24, 0.24]) {
            ctx.beginPath();
            ctx.arc(p.x + bw * dx, p.y + bh * dy, Math.max(0.8, bw * 0.09), 0, TAU);
            ctx.fill();
          }
        }
      }
    }
  }

  /* Two ropes between the heads, a little behind the beam's plane
     the way the painted gates hang them. The high one carries the
     festival bunting; the low one carries the paper, and the
     banner hangs at its crown where the sag puts it. */
  const high = ropeSolver(-GATE_HALF_M, TOP - 2, GATE_HALF_M, TOP - 2, 3.6, -3);
  const low = ropeSolver(-GATE_HALF_M + 3, TOP - 7, GATE_HALF_M - 3, TOP - 7, 5.2, -3);
  drawRope(high, 0.9, 0.8);
  if (s > 0.16) {
    const flagCols = taken
      ? ['#4d6f6e', '#5d7d78', '#6b7a6a', '#546a72']
      : ['#c95f4c', '#2fae9f', '#e8bd63', '#a34e6e', '#6883c4', '#e88a5a'];
    const count = detail ? 13 : 9;
    for (let i = 0; i < count; i++) {
      const t = 0.04 + (i / count) * 0.92;
      const p = high(t), q = high(t + 0.045);
      if (!p || !q) continue;
      /* The pennant's tip is a world point below the rope, fluttered
         along the normal — cloth in the same wind as the paper, not
         a triangle glued to the glass. */
      const fs = 6.4 * (0.85 + hash2(i, 59 + ring.i, 3) * 0.3);
      const tip = P(lerp(-GATE_HALF_M, GATE_HALF_M, t + 0.022),
        -3 + Math.sin(time * 4.2 + i * 1.8) * 1.8,
        TOP - 2 - 3.6 * 4 * t * (1 - t) - fs);
      if (!tip) continue;
      ctx.save();
      ctx.globalAlpha = a * 0.94;
      ctx.fillStyle = flagCols[i % flagCols.length];
      ctx.beginPath();
      ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.lineTo(tip.x, tip.y);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(10,16,36,.30)';
      ctx.beginPath();
      ctx.moveTo((p.x + q.x) / 2, (p.y + q.y) / 2);
      ctx.lineTo(q.x, q.y); ctx.lineTo(tip.x, tip.y);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }
  drawRope(low, 1.1);

  /* A lit strand inside each mast, stopping near the centre's
     height the way the near gates' do. Four lamps a side, each on
     its own cord off a rope that bows into the opening. */
  for (const side of [-1, 1]) {
    const strandAt = (t) => P(side * (GATE_HALF_M - 10 - Math.sin(t * Math.PI) * 7),
      -3, lerp(TOP - 6, cz - 12, t));
    const pts = [];
    for (let i = 0; i <= 14; i++) pts.push(strandAt(i / 14));
    line(pts, clamp(0.8 * s, 0.5, 2.2), `rgba(34,26,40,${0.85 * a})`);
    for (let i = 0; i < 4; i++) {
      const t = 0.14 + i * 0.27;
      const p = strandAt(t);
      if (!p) continue;
      const sway = Math.sin(time * 1.3 + ring.i * 7 + side * 3 + i * 1.9)
        * clamp(2.2 * s, 0.6, 4) * (0.4 + t);
      if (taken) {
        glowDot(ctx, p.x + sway, p.y + clamp(4 * s, 1, 7),
          clamp(2.4 * p.s, 0.8, 4), [170, 226, 216], [96, 180, 172], 0.55);
      } else {
        drawLantern(ctx, p.x + sway, p.y + clamp(5 * s, 1.4, 9),
          clamp(5.6 * p.s, 1.3, 11), (i + (side < 0 ? 1 : 0)) % 2 === 0,
          a * (state === 'next' ? 1 : 0.85));
      }
    }
  }

  /* The crown: six big lanterns flanking the banner — the painted
   * gates' count, because every camera has to agree about how many
   * lamps the village hung — on short strings so the sway has
   * somewhere to come from. */
  for (const [i, t] of [0.070, 0.175, 0.275, 0.725, 0.825, 0.930].entries()) {
    const p = low(t);
    if (!p) continue;
    const r = clamp(6.8 * p.s * (0.95 + hash2(i, 61 + ring.i, 3) * 0.12), 1.5, 15);
    const drop = clamp(3 * s, 1, 7) + r * 0.95;
    const sway = Math.sin(time * 1.5 + t * 17) * clamp(2.4 * s, 0.6, 5);
    line([p, { x: p.x + sway, y: p.y + drop - r * 1.05 }],
      clamp(0.8 * s, 0.5, 2.2), `rgba(30,22,30,${0.95 * a})`);
    if (taken) {
      glowDot(ctx, p.x + sway, p.y + drop, r * 0.55,
        [170, 226, 216], [96, 180, 172], 0.6);
    } else {
      drawLantern(ctx, p.x + sway, p.y + drop, r, i === 4,
        a * (state === 'next' ? 1 : 0.88));
    }
  }

  /* The postal banner at the crown: red cloth, a cream envelope,
   * gold fringe. Its corners and folds are world points bellied
   * along the normal, so it foreshortens with the gate instead of
   * staying a rectangle the camera can't explain. */
  {
    const belly = 3.2 + Math.sin(time * 2.2) * 1.4;
    const clothAt = (t, v) => {
      const cross = lerp(-20, 20, t);
      const ropeT = (cross + GATE_HALF_M - 3) / (2 * (GATE_HALF_M - 3));
      const topZ = TOP - 7 - 5.2 * 4 * ropeT * (1 - ropeT);
      return P(cross, -3 + Math.sin(t * Math.PI) * belly * (0.25 + v * 0.75),
        topZ - v * 17.5 + Math.sin(t * Math.PI) * v * 1.6);
    };
    const grid = [];
    for (let i = 0; i <= 10; i++) grid.push([clothAt(i / 10, 0), clothAt(i / 10, 1)]);
    if (grid.flat().every(Boolean)) {
      const path = (dy = 0) => {
        ctx.beginPath();
        grid.forEach(([p], i) => (i ? ctx.lineTo(p.x, p.y + dy) : ctx.moveTo(p.x, p.y + dy)));
        [...grid].reverse().forEach(([, p]) => ctx.lineTo(p.x, p.y + dy));
        ctx.closePath();
      };
      ctx.fillStyle = `rgba(20,14,40,${0.42 * a})`;   // its shade on the sky
      path(clamp(2.4 * s, 1, 6)); ctx.fill();
      const g = ctx.createLinearGradient(grid[0][0].x, grid[0][0].y,
        grid[10][1].x, grid[10][1].y);
      if (taken) {
        g.addColorStop(0, ink([52, 84, 88])); g.addColorStop(1, ink([72, 112, 110]));
      } else {
        g.addColorStop(0, '#7e2230'); g.addColorStop(0.5, '#b23a2e');
        g.addColorStop(1, '#d05438');
      }
      ctx.save();
      ctx.globalAlpha = taken ? 1 : a;
      ctx.fillStyle = g;
      path(); ctx.fill();
      ctx.strokeStyle = 'rgba(46,16,24,.95)';
      ctx.lineWidth = clamp(0.9 * s, 0.7, 2.6);
      ctx.stroke();
      if (detail) {                                   // fold shading
        for (let i = 1; i < 10; i += 2) {
          ctx.fillStyle = 'rgba(30,10,24,.20)';
          ctx.beginPath();
          ctx.moveTo(grid[i][0].x, grid[i][0].y);
          ctx.lineTo(grid[i + 1][0].x, grid[i + 1][0].y);
          ctx.lineTo(grid[i + 1][1].x, grid[i + 1][1].y);
          ctx.lineTo(grid[i][1].x, grid[i][1].y);
          ctx.closePath(); ctx.fill();
        }
      }
      ctx.restore();
      /* The envelope, its flap and the wax seal, all solved on the
         cloth so they ride the same belly. */
      const env = [clothAt(0.24, 0.24), clothAt(0.76, 0.24),
        clothAt(0.76, 0.70), clothAt(0.24, 0.70)];
      if (env.every(Boolean) && s > 0.14) {
        ctx.fillStyle = ink(taken ? [168, 198, 192] : [239, 224, 188], 0.97);
        ctx.beginPath();
        env.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath(); ctx.fill();
        const seal = clothAt(0.5, 0.52);
        ctx.strokeStyle = ink([110, 58, 44], 0.92);
        ctx.lineWidth = clamp(0.8 * s, 0.7, 2.2);
        ctx.beginPath();
        ctx.moveTo(env[0].x, env[0].y); ctx.lineTo(seal.x, seal.y);
        ctx.lineTo(env[1].x, env[1].y);
        ctx.moveTo(env[3].x, env[3].y); ctx.lineTo(seal.x, seal.y);
        ctx.lineTo(env[2].x, env[2].y);
        ctx.stroke();
        ctx.fillStyle = ink(taken ? [70, 120, 116] : [184, 58, 48]);
        ctx.beginPath();
        ctx.arc(seal.x, seal.y, clamp(2.2 * s, 1.1, 5.5), 0, TAU);
        ctx.fill();
      }
      if (detail && !taken) {                          // gold fringe
        ctx.strokeStyle = ink([226, 188, 110], 0.9);
        ctx.lineWidth = clamp(0.8 * s, 0.7, 2.2);
        for (let i = 0; i <= 10; i++) {
          const p = grid[i][1];
          ctx.beginPath(); ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x + Math.sin(time * 3.4 + i) * clamp(1.2 * s, 0.5, 3),
            p.y + clamp(4.4 * s, 1.6, 9));
          ctx.stroke();
        }
      }
    }
  }

  /* Red beacons on the finials finish the silhouette, and give the
   * pilot a top to judge the pass by from a long way out. */
  if (!taken) {
    for (const side of [-1, 1]) {
      const p = P(side * GATE_HALF_M, 0, TOP + 3);
      const q = P(side * GATE_HALF_M, 0, TOP + 9);
      if (!p || !q) continue;
      line([p, q], clamp(1.2 * s, 0.7, 3), `rgba(34,26,40,${0.95 * a})`);
      drawLantern(ctx, q.x, q.y - clamp(3 * s, 1, 6),
        clamp(6 * q.s, 1.5, 12), true, a);
    }
  }
  void L;
}

/* ------------------------------------------------------------------ */
/* Clouds                                                              */
/* ------------------------------------------------------------------ */

/* A cumulus, painted once per light and variant, because volume is
 * not something a frame can afford to improvise. The v47 clouds were
 * a row of equal radial washes — flat cream lozenges with a warm
 * smear under them, stickers in the judges' word, and they were
 * right. This one is built the way the sky builds them: a silhouette
 * first (a flat-ish base where the air stops rising, lobes doming
 * off it, small towers on the dome, the peak off-centre), then the
 * light worked into that silhouette — cream where the low sun
 * strikes the lobe tops, mauve shadow gathering low on the far
 * side, creases darkening between lobes, a warm underlight along
 * one end of the base — and the edge feathered last, so the cloud
 * has a
 * body but never an outline. Fewer of these, bigger, at real
 * distances, is the whole recipe; the haze and scale do the layering
 * that a row of equal puffs never could. */
function cloudSprite(L, variant) {
  return makeSprite(`cloud:${lightKey(L)}:${variant}`, 400, 224, (x, W, H) => {
    const peak = 0.34 + hash2(variant, 3, 181) * 0.30;
    const baseY = 186;
    const lobes = [];
    const n = 8;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const dome = Math.exp(-((t - peak) ** 2) / 0.11) * 0.82
        + Math.sin(t * Math.PI) * 0.30;
      const r = 24 + dome * 60 + hash2(variant, i, 182) * 13;
      lobes.push({
        x: 58 + t * 284 + (hash2(variant, i, 183) - 0.5) * 22,
        y: baseY - r * 0.55 - dome * 52 + (hash2(variant, i, 184) - 0.5) * 10,
        r, t,
      });
    }
    /* Small towers riding the dome, the detail that says cumulus
     * rather than cushion. */
    for (let i = 0; i < 9; i++) {
      const host = lobes[1 + Math.floor(hash2(variant, i, 185) * (n - 2))];
      const a = -Math.PI * (0.18 + hash2(variant, i, 186) * 0.64);
      lobes.push({
        x: host.x + Math.cos(a) * host.r * 0.82,
        y: host.y + Math.sin(a) * host.r * 0.82,
        r: host.r * (0.30 + hash2(variant, i, 187) * 0.26), t: host.t,
      });
    }
    const body = document.createElement('canvas');
    body.width = W; body.height = H;
    const b = body.getContext('2d');
    b.fillStyle = '#fff';
    for (const q of lobes) {
      b.beginPath(); b.arc(q.x, q.y, q.r, 0, TAU); b.fill();
    }
    b.beginPath(); b.ellipse(W / 2, baseY - 6, 132, 24, 0, 0, TAU); b.fill();
    /* The light, only ever inside the silhouette. */
    b.globalCompositeOperation = 'source-atop';
    const sky = b.createLinearGradient(0, 8, 0, baseY + 26);
    sky.addColorStop(0, rgb(L.cloudTop));
    sky.addColorStop(0.42, rgb(mix(L.cloudTop, L.cloudMid, 0.72)));
    sky.addColorStop(0.74, rgb(L.cloudMid));
    sky.addColorStop(1, rgb(shade(L.cloudBase, 0.86)));
    b.fillStyle = sky; b.fillRect(0, 0, W, H);
    /* Shade low and east of every lobe, then the sun on its west top.
     * Order matters: the lit caps have to sit over the neighbouring
     * lobe's shadow or the dome flattens back into one wash. */
    for (const q of lobes) {
      const g = b.createRadialGradient(q.x + q.r * 0.42, q.y + q.r * 0.55, 0,
        q.x + q.r * 0.42, q.y + q.r * 0.55, q.r * 1.25);
      g.addColorStop(0, rgb(shade(L.cloudBase, 0.78), 0.78));
      g.addColorStop(0.62, rgb(L.cloudBase, 0.28));
      g.addColorStop(1, rgb(L.cloudBase, 0));
      b.fillStyle = g;
      b.beginPath(); b.arc(q.x + q.r * 0.42, q.y + q.r * 0.55, q.r * 1.25, 0, TAU); b.fill();
    }
    for (const q of lobes) {
      const g = b.createRadialGradient(q.x - q.r * 0.40, q.y - q.r * 0.55, 0,
        q.x - q.r * 0.40, q.y - q.r * 0.55, q.r * 1.05);
      g.addColorStop(0, rgb([255, 250, 238], 0.95));
      g.addColorStop(0.55, rgb(L.cloudTop, 0.55));
      g.addColorStop(1, rgb(L.cloudTop, 0));
      b.fillStyle = g;
      b.beginPath(); b.arc(q.x - q.r * 0.40, q.y - q.r * 0.55, q.r * 1.05, 0, TAU); b.fill();
    }
    /* Warm underlight along the base's west end and a cool east
     * shoulder: the low sun gets under a cloud on one side only. */
    let g = b.createRadialGradient(W * 0.16, baseY + 6, 0, W * 0.16, baseY + 6, 190);
    g.addColorStop(0, 'rgba(255,186,128,.66)');
    g.addColorStop(1, 'rgba(255,186,128,0)');
    b.fillStyle = g; b.fillRect(0, 0, W, H);
    g = b.createRadialGradient(W * 0.94, baseY - 30, 0, W * 0.94, baseY - 30, 210);
    g.addColorStop(0, rgb(shade(L.cloudBase, 0.78), 0.50));
    g.addColorStop(1, rgb(L.cloudBase, 0));
    b.fillStyle = g; b.fillRect(0, 0, W, H);
    /* Feather the edge without softening the modelling: a blurred
     * copy underneath carries the rim, the sharp body sits on it at
     * a touch under full strength. */
    if ('filter' in x) {
      x.filter = 'blur(7px)';
      x.globalAlpha = 0.85;
      x.drawImage(body, 0, 0);
      x.filter = 'blur(2px)';
      x.globalAlpha = 0.96;
      x.drawImage(body, 0, 0);
      x.filter = 'none';
    } else {
      x.drawImage(body, 0, 0);
    }
    x.globalAlpha = 1;
  });
}

/* A torn wisp: long, thin, already half dissolved. The low deck used
 * to be white lozenges sitting on the sea, which is worse than no
 * low deck at all. */
function wispSprite(L, variant) {
  return makeSprite(`wisp:${lightKey(L)}:${variant}`, 340, 72, (x, W, H) => {
    for (let i = 0; i < 16; i++) {
      const t = hash2(variant, i, 191);
      const px = 30 + t * 280;
      const py = H / 2 + (hash2(variant, i, 192) - 0.5) * 22 - Math.sin(t * Math.PI) * 6;
      const r = 16 + hash2(variant, i, 193) * 34;
      const col = py > H / 2 ? L.cloudBase : mix(L.cloudMid, L.cloudTop, 0.6);
      const g = x.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, rgb(col, 0.34));
      g.addColorStop(1, rgb(col, 0));
      x.save();
      x.translate(px, py); x.scale(1, 0.24); x.translate(-px, -py);
      x.fillStyle = g;
      x.beginPath(); x.arc(px, py, r, 0, TAU); x.fill();
      x.restore();
    }
  });
}

function drawCloud(ctx, cam, L, cloud, time) {
  const p = project(cam, cloud.x, cloud.y, cloud.altFt * FT);
  if (!onScreen(cam, p, 520) || p.z > 3800 || p.z < 60) return;
  const wide = cloud.wide * p.s;
  if (wide < 18) return;
  /* Far clouds sit in the evening air: paler and quieter with
   * distance, while a near one keeps its modelling. The fade-in
   * close to the lens is what lets live flight pass a cloud instead
   * of hitting a wall of cream. */
  const a = (cloud.wisp ? 0.62 : 0.97) * (1 - hazeT(p.z) * 0.62)
    * clamp((p.z - 90) / 320, 0, 1);
  if (a < 0.03) return;
  const variant = Math.abs(cloud.seed) % 6;
  const sprite = cloud.wisp ? wispSprite(L, variant) : cloudSprite(L, variant);
  if (!sprite) return;
  const hgt = wide * (cloud.wisp ? 72 / 340 : 224 / 400);
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(p.x, p.y);
  if (hash2(cloud.seed, 5, 194) > 0.5) ctx.scale(-1, 1);
  ctx.drawImage(sprite, -wide / 2, -hgt * 0.72, wide, hgt);
  ctx.restore();
  void time;
}

/* Shallow water around the settled islands: a soft turquoise halo
 * of a fixed 560 metres laid on the sea before the mesh, one under
 * each stop and home. It is the lagoon's coral colour arriving in
 * this view, and it stops the coast being a hard line between two
 * flats where the pilot is actually looking. */
function drawShallows(ctx, cam, L, world) {
  for (const c of [...world.stops, world.home]) {
    const p = project(cam, c.x, c.y, 0);
    if (!onScreen(cam, p, 500) || p.z > 2800) continue;
    const r = 560 * p.s;
    if (r < 20) continue;
    const g = ctx.createRadialGradient(p.x, p.y, r * 0.18, p.x, p.y, r);
    g.addColorStop(0, `rgba(94,196,182,${0.50 * (1 - hazeT(p.z))})`);
    g.addColorStop(0.62, `rgba(70,170,172,${0.30 * (1 - hazeT(p.z))})`);
    g.addColorStop(1, 'rgba(70,170,172,0)');
    ctx.save();
    ctx.translate(p.x, p.y); ctx.scale(1, 0.40); ctx.translate(-p.x, -p.y);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
    ctx.restore();
  }
  void L;
}

/* Terns working the channel, in the world like everything else:
 * small white birds on slow circles over the water between the
 * islands, flapping on their own phases. They cost nothing and
 * they give the middle distance a pulse. */
function drawBirds(ctx, cam, world, time) {
  ctx.lineCap = 'round';
  world.stops.forEach((stop, si) => {
    for (let i = 0; i < 7; i++) {
      const s1 = hash2(si, i, 121), s2 = hash2(si, i, 122);
      const a = time * (0.10 + s1 * 0.08) + s2 * TAU;
      const rr = 240 + s1 * 340;
      const x = stop.x + Math.cos(a) * rr;
      const y = stop.y + Math.sin(a) * rr * 0.8;
      const p = project(cam, x, y, (240 + s2 * 520) * FT);
      if (!onScreen(cam, p, 40) || p.z > 1500 || p.z < 70) continue;
      const w = clamp(4.6 * p.s, 1.6, 13);
      const flap = Math.sin(time * 7 + i * 2.4 + si) * 0.55;
      ctx.strokeStyle = `rgba(250,246,238,${0.92 * (1 - hazeT(p.z))})`;
      ctx.lineWidth = clamp(0.5 * p.s, 0.8, 2.2);
      ctx.beginPath();
      ctx.moveTo(p.x - w, p.y - flap * w * 0.6);
      ctx.quadraticCurveTo(p.x - w * 0.4, p.y - w * 0.22, p.x, p.y);
      ctx.quadraticCurveTo(p.x + w * 0.4, p.y - w * 0.22, p.x + w, p.y - flap * w * 0.6);
      ctx.stroke();
      ctx.fillStyle = 'rgba(60,58,70,.85)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, w * 0.16, w * 0.10, 0, 0, TAU); ctx.fill();
    }
  });
}

/* ------------------------------------------------------------------ */
/* The aeroplane's own weather: vortices, shadow, the falling crate   */
/* ------------------------------------------------------------------ */

/* Wingtip vortices in world space. The trail is integrated
 * backwards along the turn she's actually in — heading unwinding
 * at the rate her bank implies, the wake sinking and spreading —
 * so in a turn the ribbons curve away the way real ones do, and
 * because the camera sits inside their length they sweep past the
 * lens and out of the bottom corners. That sweep is most of the
 * speed in a still frame. */
function drawVortices(ctx, cam, plane, time) {
  const speed = plane.speed || 0;
  if (speed < 44 || plane.grounded) return;
  const strength = clamp((speed - 40) / 60, 0, 1)
    * (0.65 + Math.abs(plane.bank || 0) / 46);
  for (const side of [-1, 1]) {
    const pts = [];
    let x = plane.x, y = plane.y;
    let heading = plane.heading || 0;
    let z = (plane.altitude || 0) * FT;
    const step = 5;
    for (let d = 0; d <= 78; d += step) {
      const H = rad(heading);
      const rx = Math.cos(H), ry = Math.sin(H);
      const spread = 5.7 + d * 0.028;
      const tipZ = z + 1.6 - Math.sin(rad(plane.bank || 0)) * side * 5.7
        * Math.exp(-d / 34) - d * 0.055
        + Math.sin(d * 0.34 + side * 2.1 + time * 3) * 0.35 * (d / 40);
      pts.push({
        p: project(cam,
          x + rx * side * spread + Math.sin(d * 0.30 + side) * 0.3 * (d / 46),
          y + ry * side * spread, tipZ),
        d,
      });
      heading -= (plane.bank || 0) * 0.016 * step * 0.28;
      x -= Math.sin(rad(heading)) * step;
      y += Math.cos(rad(heading)) * step;
      z -= (plane.verticalSpeed || 0) * step / Math.max(18, speed * 0.51);
    }
    for (let i = pts.length - 2; i >= 0; i--) {
      const a = pts[i], b = pts[i + 1];
      if (!a.p || !b.p) continue;
      const t = a.d / 78;
      const fade = (1 - t) ** 1.25 * strength
        * clamp((a.p.z - 7) / 15, 0, 1);
      if (fade < 0.02) continue;
      ctx.lineCap = 'round';
      ctx.strokeStyle = `rgba(216,246,246,${0.16 * fade})`;
      ctx.lineWidth = clamp((0.9 + t * 4.6) * a.p.s, 0.6, 34);
      ctx.beginPath(); ctx.moveTo(a.p.x, a.p.y); ctx.lineTo(b.p.x, b.p.y); ctx.stroke();
      ctx.strokeStyle = side < 0
        ? `rgba(255,150,132,${0.34 * fade * (1 - t)})`
        : `rgba(140,244,214,${0.34 * fade * (1 - t)})`;
      ctx.lineWidth = clamp((0.34 + t * 1.1) * a.p.s, 0.5, 8);
      ctx.beginPath(); ctx.moveTo(a.p.x, a.p.y); ctx.lineTo(b.p.x, b.p.y); ctx.stroke();
    }
  }
}

/* Her shadow, offset away from the sun by her true height and laid
 * on whatever is under it. Low down it's the cue that says how high
 * she is without anyone reading the altimeter; at cruise the honest
 * throw usually puts it out of the frame, and this doesn't invent
 * one to fill the picture. */
function drawShadow(ctx, cam, L, plane, route) {
  const altM = (plane.altitude || 0) * FT;
  if (altM < 8) return;
  const sa = rad(L.sunBearing + 180);
  const off = altM * 1.15;
  const x = plane.x + Math.sin(sa) * off;
  const y = plane.y - Math.cos(sa) * off;
  const g = Math.max(0, terrainHeightAt(x, y, route));
  const p = project(cam, x, y, groundZ(g) + 1);
  if (!onScreen(cam, p, 120)) return;
  /* Height tells in the order the eye believes: the shadow grows,
   * softens and thins as she climbs, and on the takeoff run — the
   * moment the player actually watches it, racing the spray — it's
   * crisp, dark and unmistakably a floatplane, two hulls and all.
   * At cruise on the Express the honest shadow is usually out of
   * frame altogether (the sun is west, the route north-east, so
   * 1,220 ft of throw lands it well past the right edge); this
   * doesn't invent one for the picture, it just makes sure the
   * shadow live flight can see is worth seeing. */
  const s = p.s * (1 + altM / 620);
  const a = clamp(0.50 - altM / 1150, 0.13, 0.50);
  const soft = clamp(altM / 300, 0, 1);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(rad(angleDelta(cam.heading, plane.heading || 0)) * 0.6);
  ctx.scale(s, s * 0.42);
  if ('filter' in ctx && soft > 0.08) ctx.filter = `blur(${(soft * 3.2).toFixed(1)}px)`;
  ctx.fillStyle = `rgba(7,24,42,${a})`;
  ctx.beginPath();                       // wing, tapered at the tips
  ctx.moveTo(-7.6, 0.5); ctx.quadraticCurveTo(-7.6, -0.7, -4, -0.95);
  ctx.lineTo(4, -0.95); ctx.quadraticCurveTo(7.6, -0.7, 7.6, 0.5);
  ctx.quadraticCurveTo(4, 1.15, 0, 1.05); ctx.quadraticCurveTo(-4, 1.15, -7.6, 0.5);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();                       // fuselage
  ctx.ellipse(0, 0.2, 0.95, 6.0, 0, 0, TAU); ctx.fill();
  ctx.beginPath();                       // tailplane
  ctx.ellipse(0, 5.6, 2.7, 0.75, 0, 0, TAU); ctx.fill();
  for (const side of [-1, 1]) {          // the two floats, fore and aft
    ctx.beginPath();
    ctx.ellipse(side * 1.7, -0.4, 0.52, 5.2, 0, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

function drawFallingCrate(ctx, cam, physics, time) {
  const c = physics?.parcel;
  if (!c || c.status !== 'falling') return;
  const p = project(cam, c.x, c.y, c.altM);
  if (!onScreen(cam, p, 90)) return;
  const s = Math.max(p.s, 0.24);
  const sway = Math.sin(time * 1.6 + c.age * 2) * 3 * s;
  ctx.save();
  ctx.translate(p.x + sway, p.y);
  /* Canopy first: cream and red gores, bloomed. */
  const r = 9 * s;
  for (let i = 0; i < 6; i++) {
    const a0 = Math.PI + (i / 6) * Math.PI;
    ctx.fillStyle = i % 2 ? '#c8402f' : '#f7e8c8';
    ctx.beginPath();
    ctx.moveTo(0, -6 * s);
    ctx.arc(0, -6 * s, r, a0, a0 + Math.PI / 6);
    ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(50,40,40,.8)';
  ctx.lineWidth = Math.max(0.7, s * 0.7);
  for (const k of [-1, -0.4, 0.4, 1]) {
    ctx.beginPath();
    ctx.moveTo(k * r * 0.92, -6 * s - Math.abs(k) * -2 * s);
    ctx.lineTo(k * 2 * s, 4 * s); ctx.stroke();
  }
  ctx.fillStyle = '#8a5a34';
  ctx.fillRect(-3.4 * s, 4 * s, 6.8 * s, 5.4 * s);
  ctx.fillStyle = '#a9434b';
  ctx.fillRect(-3.4 * s, 4 * s, 6.8 * s, 1.6 * s);
  drawLantern(ctx, 0, 12.5 * s, 3.4 * s, true, 1);
  ctx.restore();
}

/* Where the crate would land if she let go now — the predictor's
 * own integrated impact point, marked on the ground. It keeps the
 * same hours as the rest of the crate's tools (dropAdvice below):
 * absent while the drop is still a plan for later in the leg, quiet
 * while she's lining up, green and breathing when it's now. */
function drawDropMark(ctx, cam, drop, route, time) {
  if (!drop) return;
  const g = Math.max(0, terrainHeightAt(drop.impactX, drop.impactY, route));
  const p = project(cam, drop.impactX, drop.impactY, groundZ(g) + 1.5);
  if (!onScreen(cam, p, 80)) return;
  const now = drop.window === 'now', close = drop.window === 'close';
  const col = now ? [120, 255, 190] : close ? [255, 214, 130] : [200, 228, 235];
  const a = now ? 0.95 : close ? 0.8 : 0.45;
  const pulse = now ? 1 + Math.sin(time * 6) * 0.16 : 1;
  groundCircle(ctx, cam, drop.impactX, drop.impactY, g, 26 * pulse, null,
    rgb(col, a), 2.6);
  groundCircle(ctx, cam, drop.impactX, drop.impactY, g, 10 * pulse,
    rgb(col, a * 0.35), rgb(col, a), 1.8);
  const r = clamp(9 * p.s, 3, 16);
  ctx.strokeStyle = rgb(col, a);
  ctx.lineWidth = clamp(1.8 * p.s, 1, 3.4);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(p.x - r, p.y - r * 0.4); ctx.lineTo(p.x + r, p.y + r * 0.4);
  ctx.moveTo(p.x + r, p.y - r * 0.4); ctx.lineTo(p.x - r, p.y + r * 0.4);
  ctx.stroke();
}

/* The air itself, going past. Streaks live in a tube around the
 * flight path and stream backwards at the speed the simulation is
 * making, kept out of the middle where the aeroplane is. In a still
 * they are the difference between flying and floating; live, they
 * are simply how fast it feels. */
function drawAirStreaks(ctx, cam, plane, time) {
  const speedMs = (plane.speed || 0) * 0.514;
  if (speedMs < 16 || plane.grounded) return;
  const H = rad(plane.heading || 0);
  const f = [Math.sin(H), -Math.cos(H)], r = [Math.cos(H), Math.sin(H)];
  const altM = (plane.altitude || 0) * FT;
  ctx.lineCap = 'round';
  for (let i = 0; i < 30; i++) {
    const s1 = hash2(i, 7, 101), s2 = hash2(i, 11, 102), s3 = hash2(i, 13, 103);
    const side = s1 > 0.5 ? 1 : -1;
    const lat = side * (8 + s2 * 30);
    const up = (s3 - 0.42) * 17;
    const along = ((s1 * 170 - time * speedMs) % 170 + 170) % 170 - 34;
    const len = 2.2 + speedMs * 0.07;
    const at = (d) => project(cam,
      plane.x + f[0] * d + r[0] * lat,
      plane.y + f[1] * d + r[1] * lat, altM + up);
    const a = at(along), b = at(along - len);
    if (!a || !b || !onScreen(cam, a, 40)) continue;
    const fade = clamp((a.z - 8) / 26, 0, 1) * clamp(1.2 - a.z / 150, 0, 1);
    if (fade < 0.03) continue;
    ctx.strokeStyle = `rgba(238,248,250,${0.22 * fade * clamp(speedMs / 46, 0.4, 1)})`;
    ctx.lineWidth = clamp(0.16 * a.s, 0.6, 2.4);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
}

/* Spray off the steps while she's on the water, because a chase
 * camera that watches a floatplane take off dry has missed the
 * point of the aeroplane. Ballistic enough: thrown up and back
 * from each float, falling where gravity puts it, whiter and
 * taller the closer she gets to flying. */
function drawStepSpray(ctx, cam, plane, physics, time) {
  if (physics?.ground?.kind !== 'water' || (plane.speed || 0) < 20) return;
  const H = rad(plane.heading || 0);
  const f = [Math.sin(H), -Math.cos(H)], r = [Math.cos(H), Math.sin(H)];
  const k = clamp(((plane.speed || 0) - 18) / 46, 0, 1.2);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 60; i++) {
      const s1 = hash2(i, side, 111), s2 = hash2(i, side, 112);
      const t = ((time * (0.9 + k) + s1) % 1);
      const back = t * (16 + 26 * k) * (0.6 + s2 * 0.7);
      const lat = side * (1.6 + t * (3 + 6 * k) * s2);
      const z = Math.sin(t * Math.PI) * (1.5 + 4.5 * k) * (0.4 + s1);
      const p = project(cam,
        plane.x - f[0] * back + r[0] * lat,
        plane.y - f[1] * back + r[1] * lat, z);
      if (!onScreen(cam, p, 40)) continue;
      ctx.fillStyle = `rgba(240,250,250,${(1 - t) * 0.75 * k})`;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, clamp((0.5 + t * 2.2) * p.s, 0.7, 16),
        clamp((0.35 + t * 1.2) * p.s, 0.5, 9), 0, 0, TAU);
      ctx.fill();
    }
    /* The wake itself, two bright lines converging behind her. */
    const a = project(cam, plane.x + r[0] * side * 1.6, plane.y + r[1] * side * 1.6, 0.3);
    const b = project(cam, plane.x - f[0] * 130 + r[0] * side * 15,
      plane.y - f[1] * 130 + r[1] * side * 15, 0.3);
    if (a && b) {
      ctx.strokeStyle = `rgba(235,250,248,${0.55 * k})`;
      ctx.lineWidth = clamp(1.4 * a.s, 1, 7);
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
  }
}

/* ------------------------------------------------------------------ */
/* The aeroplane, from the one model the game owns                     */
/* ------------------------------------------------------------------ */

/* aircraft-render.js already has a camera that sits behind and
 * above the tail — the landing one, yaw 0.12 — so this view borrows
 * the model instead of building a second aeroplane that would drift
 * out of agreement with the first. What changes is placement: the
 * anchor moves to where this camera's own projection puts the
 * simulation's position, and the scale is solved to a constant so
 * the renderer's altitude-based shrinking doesn't fight a camera
 * that already knows how far behind her it is.
 *
 * The wheels answer to the approach, the way aircraft-render's own
 * checklist does. This view borrows the landing camera, so for a
 * long while it simply pinned the gear up — low over the sea is not
 * an approach, and wheels down for a water landing is how
 * floatplanes flip. But the chase camera also flies the leg home,
 * and a pilot who flew final from behind the wing used to touch
 * down on floats over asphalt. Now the gear comes out only when
 * physics says she's on final or in the flare, on the renderer's
 * own schedule (in transit below 600 ft, locked by 360), and it
 * stays out for the rollout. */
function drawPlane(ctx, cam, plane, time, physics) {
  const phase = physics?.approach?.phase;
  const gear = physics?.ground?.kind === 'runway' ? 1
    : phase === 'final' || phase === 'flare'
      ? clamp((600 - (plane.altitude ?? 68)) / 240, 0, 1) : 0;
  const p = project(cam, plane.x, plane.y, (plane.altitude || 0) * FT);
  const tx = p ? clamp(p.x, cam.w * 0.2, cam.w * 0.8) : cam.cx;
  const ty = p ? clamp(p.y, cam.h * 0.34, cam.h * 0.80) : cam.h * 0.6;
  const heightT = clamp(((plane.altitude ?? 68) - 70) / 242, 0, 1.2);
  const anchorX = cam.w * 0.54 + Math.sin((plane.bobPhase || 0) * 0.55) * 3;
  const anchorY = cam.h * (0.424 - 0.055 * heightT) + Math.sin(plane.bobPhase || 0) * 2;
  const base = clamp(cam.h / 330, 1.02, 1.58) * (0.81 - 0.15 * heightT);
  const wanted = clamp(cam.h / 480, 0.62, 1.7) * 1.04;
  ctx.save();
  ctx.translate(tx - anchorX, ty - anchorY);
  drawAircraft(ctx, cam.w, cam.h, { ...plane, gearExtension: gear }, time,
    { scene: 'landing', shadow: false, scale: wanted / base });
  ctx.restore();
  return { x: tx, y: ty };
}

/* ------------------------------------------------------------------ */
/* The choice, drawn in the world instead of on a card                 */
/* ------------------------------------------------------------------ */

/* The flight scene prices the gate on a card, and it's a good card,
 * but behind the wing the pilot is looking at the gate itself, so
 * this view hangs the price on the thing being priced. A gold line
 * flies the route she is actually on — up through the ring's
 * centre, then the long descent to a drop point above the pad,
 * with the crate's fall dotted down to the bullseye. That line and
 * the ring's points stay up whenever a gate is in reach, because
 * they're navigation, and navigation is always the pilot's
 * business.
 *
 * The alternative keeps the card's manners. hud.js's tradeoffOf
 * won't show its decision at all when the straight line saves less
 * than 2.5 seconds — the gate is on the way, so there is no choice
 * to make — and for a while this view didn't: it drew the cool
 * direct line and hung "DIRECT −0.5S" on it in the very state the
 * card had politely declined to comment on, turning a non-event
 * into an argument in the middle of the frame. Now the direct line
 * and its seconds follow TRADEOFF_MIN_SEC, the same threshold on
 * the same arithmetic. Below it, the frame just flies the gold
 * line. Above it — a gate hung well over the cruise line, or off
 * the leg far enough that taking it is a real detour — the cool
 * line descends from now and the fork is honest, because the gate
 * makes her climb and hold while the straight line can go down at
 * once, so the profiles separate without anyone exaggerating a
 * metre.
 *
 * Every number mirrors hud.js's tradeoffOf, on purpose. The points
 * are passRing's own — 220 plus 520 for a dead-centre pass, times
 * the multiplier after this ring bumps the chain — and the seconds
 * use the same planning-speed clamp and the same climb pricing
 * (the leg to the gate takes whichever is longer, covering the
 * ground or gaining the height at 5 m/s). What isn't mirrored is
 * the card's range: a card along the bottom has to wait until the
 * gate is close, while a line drawn in the world can usefully
 * warn a pilot a little earlier, which is when a climb still has
 * time to be gentle. The threshold is the game's, though, and so
 * is every figure on either side of it. Two views of one flight
 * must never tell different stories about what a ring costs. */
function buildGuide(cam, game) {
  const { plane, mission, physics } = game;
  const ring = physics?.ringNav, nav = physics?.nav;
  if (!ring || !nav || nav.kind !== 'delivery' || physics.ground) return null;
  /* One decision at a time, hud.js's rule for its own bottom strip.
   * Once the crate's tools are up the drop is the only question
   * left, and a gold line climbing away to a gate 700 ft overhead —
   * with DIRECT −51S hung on it, as the first live pass of this
   * change faithfully drew — isn't a choice any more, it's a heckler
   * on the run-in. The gate will still be there after the crate. */
  if (dropAdvice(physics)) return null;
  if (ring.distanceM > 1150 || nav.distanceM > 1750) return null;
  if (Math.abs(ring.bearingError || 0) > 82 || Math.abs(nav.bearingError || 0) > 88) return null;

  const H = rad(plane.heading || 0);
  const fwd = [Math.sin(H), -Math.cos(H)];
  const planeAlt = plane.altitude || 0;
  const ringAlt = ring.altitude ?? planeAlt + (ring.altitudeErrorFt || 0);
  /* A drop height the game itself flies: a few hundred feet over
   * the pad, where the predictor's window is skill rather than
   * wager. Both profiles end here, because both choices still owe
   * the village its crate. */
  const dropAlt = (nav.elevation || 50) + 430;
  const start = {
    x: plane.x + fwd[0] * 20, y: plane.y + fwd[1] * 20, alt: planeAlt,
  };
  const gate = { x: ring.x, y: ring.y, alt: ringAlt };
  const dropPt = { x: nav.x, y: nav.y, alt: dropAlt };
  const bez = (a, c, b, n) => Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, u = 1 - t;
    return {
      x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
      y: u * u * a.y + 2 * u * t * c.y + t * t * b.y,
      alt: u * u * a.alt + 2 * u * t * c.alt + t * t * b.alt,
    };
  });
  const gold = [
    ...bez(start, {
      x: plane.x + fwd[0] * ring.distanceM * 0.48,
      y: plane.y + fwd[1] * ring.distanceM * 0.48,
      alt: lerp(planeAlt, ringAlt, 0.30),
    }, gate, 90),
    ...bez(gate, {
      x: lerp(gate.x, dropPt.x, 0.36), y: lerp(gate.y, dropPt.y, 0.36),
      alt: ringAlt - 70,
    }, dropPt, 110).slice(1),
  ];
  const direct = bez(start, {
    x: lerp(start.x, dropPt.x, 0.44), y: lerp(start.y, dropPt.y, 0.44),
    alt: dropAlt + 150,
  }, dropPt, 130);
  const toScreen = (pts) => pts
    .map((q) => project(cam, q.x, q.y, q.alt * FT))
    .filter(Boolean);

  const planningMs = clamp((physics.groundSpeedKt || plane.speed || 90) / 1.94384, 39, 50);
  const climbFt = Math.max(0, ring.altitudeErrorFt || 0);
  const onwardM = Math.hypot(nav.x - ring.x, nav.y - ring.y);
  const directM = Math.hypot(nav.x - plane.x, nav.y - plane.y);
  const toRingSec = Math.max(ring.distanceM / planningMs, climbFt / (5 * 3.28084));
  const extraSec = Math.max(0, toRingSec + onwardM / planningMs - directM / planningMs);
  const points = Math.round(740 * (1 + Math.min((mission.combo || 0) + 1, 10) * 0.12));
  /* tradeoffOf's line, in tradeoffOf's units: under it the gate is
   * on the way and the direct line has nothing to say. */
  const dilemma = extraSec >= TRADEOFF_MIN_SEC;

  return {
    gold: toScreen(gold), direct: toScreen(direct),
    gateP: project(cam, gate.x, gate.y, gate.alt * FT),
    dropP: project(cam, dropPt.x, dropPt.y, dropPt.alt * FT),
    padP: project(cam, nav.x, nav.y, groundZ(nav.elevation || 50) + 1.5),
    directMid: toScreen([direct[Math.floor(direct.length * 0.46)]])[0],
    points, extraSec, dilemma, ring, nav,
  };
}

/* Dashes with a dark casing, sized by depth, and a chevron every
 * few dashes so the line has a direction and not just a shape. The
 * casing is what lets gold read over cream cloud and teal read over
 * dark canopy in the same frame. */
function drawGuideLine(ctx, pts, col, casing, width, chevrons) {
  if (pts.length < 2) return;
  ctx.lineCap = 'round';
  /* Dashes are measured on the glass, not in the world. Equal world
   * samples bunch into a solid rope at the far end and stretch into
   * planks near the lens — the first version's cyan slashes — while
   * a pilot's eye wants one rhythm all the way to the gate. The
   * width still comes from depth, so the line thins as it leaves. */
  const dash = 15, gap = 10;
  for (const pass of [0, 1]) {
    let travelled = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const seg = Math.hypot(b.x - a.x, b.y - a.y);
      if (seg > 260) { travelled += seg; continue; }
      let t0 = 0;
      while (t0 < seg) {
        const phase = (travelled + t0) % (dash + gap);
        const t1 = Math.min(seg, t0 + (phase < dash ? dash - phase : dash + gap - phase));
        if (phase < dash && t1 > t0) {
          ctx.strokeStyle = pass ? col : casing;
          ctx.lineWidth = clamp(width * a.s, 1.6, 4.6) + (pass ? 0 : 2.6);
          ctx.beginPath();
          ctx.moveTo(lerp(a.x, b.x, t0 / seg), lerp(a.y, b.y, t0 / seg));
          ctx.lineTo(lerp(a.x, b.x, t1 / seg), lerp(a.y, b.y, t1 / seg));
          ctx.stroke();
        }
        t0 = t1;
      }
      travelled += seg;
    }
  }
  if (!chevrons) return;
  /* A chevron every 130-odd pixels of glass, pointing the way she'll
   * fly it. */
  let travelled = 0, next = 70;
  for (let i = 0; i < pts.length - 3; i++) {
    const a = pts[i], b = pts[i + 1];
    travelled += Math.hypot(b.x - a.x, b.y - a.y);
    if (travelled < next) continue;
    next += 132;
    const c = pts[i + 3];
    const ang = Math.atan2(c.y - a.y, c.x - a.x);
    const r = clamp(6.5 * a.s, 4.5, 10);
    for (const pass of [0, 1]) {
      ctx.strokeStyle = pass ? col : casing;
      ctx.lineWidth = clamp(2.2 * a.s, 1.6, 3.6) + (pass ? 0 : 2.4);
      ctx.beginPath();
      ctx.moveTo(a.x + Math.cos(ang + 2.55) * r, a.y + Math.sin(ang + 2.55) * r);
      ctx.lineTo(a.x + Math.cos(ang) * r * 0.55, a.y + Math.sin(ang) * r * 0.55);
      ctx.lineTo(a.x + Math.cos(ang - 2.55) * r, a.y + Math.sin(ang - 2.55) * r);
      ctx.stroke();
    }
  }
}

function drawGuide(ctx, cam, guide) {
  if (!guide) return;
  if (guide.dilemma) {
    drawGuideLine(ctx, guide.direct, 'rgba(126,232,220,.90)', 'rgba(8,26,44,.58)', 1.5, false);
  }
  drawGuideLine(ctx, guide.gold, 'rgba(255,206,116,.95)', 'rgba(52,32,18,.60)', 2.1, true);
  /* The fall from the drop point to the bullseye, dotted straight
   * down. This short vertical is what finally separates the pad
   * from a gate it can appear to sit under: the gate is a place in
   * the sky on the way, the bullseye is the end of a long descent
   * and a fall, and the line spends most of its length saying so. */
  if (guide.dropP && guide.padP) {
    const n = 9;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = lerp(guide.dropP.x, guide.padP.x, t);
      const y = lerp(guide.dropP.y, guide.padP.y, t);
      ctx.fillStyle = 'rgba(52,32,18,.65)';
      ctx.beginPath(); ctx.arc(x, y, 3.6, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,224,166,.95)';
      ctx.beginPath(); ctx.arc(x, y, 2.2, 0, TAU); ctx.fill();
    }
  }
  void cam;
}

/* When the crate gets to speak. predictDrop always has an answer —
 * let go on the takeoff run and it will faithfully report a miss of
 * most of a kilometre — but an answer isn't advice, and this view
 * used to hang the whole apparatus on the frame anyway: HOLD 648M
 * over the floats at 36 ft, a wind pill floating off the wingtip
 * in cruise, white arc dots threading the ring the gold line was
 * already explaining. None of it was wrong, exactly; all of it was
 * early. The scene cameras learned this first — hud.js won't draw
 * its drop preview while the pad is 'far', and its tradeoff card
 * stands down once the drop takes over — so the chase view keeps
 * one gate for all of the crate's tools. The predicted miss has to
 * be inside DROP_ADVICE_SEC of flying at the ground speed she's
 * making, which is roughly the last nine seconds of a lined-up
 * approach: long enough to correct the line and read the wind,
 * short enough that the rest of the leg belongs to the flying. The
 * close and now windows always qualify, because a window that's
 * open is news whatever the arithmetic around it says. */
function dropAdvice(physics) {
  const drop = physics?.drop;
  if (!drop || physics.parcel?.status !== 'armed' || physics.ground) return null;
  if (drop.window === 'now' || drop.window === 'close') return drop;
  const groundMs = clamp((physics.groundSpeedKt || 90) / 1.94384, 22, 58);
  return drop.predictedMissM <= groundMs * DROP_ADVICE_SEC ? drop : null;
}

/* Where the crate would go if she let go now, integrated the way
 * physics.js integrates it. parcelStep isn't exported, so the
 * integration is mirrored here — canopy at 0.7 s, terminal 26 under
 * it and 58 before, the velocity relaxing toward the live wind with
 * the same time constants — and the verdict hung on the arc comes
 * from physics.drop itself, so the copy can draw the path but can
 * never move the answer. By the time dropAdvice lets this draw, the
 * arc is short enough to aim with: it leaves on her velocity, bends
 * as the wind takes the canopy, and ends on the impact mark the
 * predictor already put on the ground. */
function buildPredictor(cam, game) {
  const { plane, physics, mission } = game;
  const drop = dropAdvice(physics), wind = physics?.wind;
  if (!drop || !wind) return null;
  const H = rad(plane.heading || 0);
  const vMs = (plane.speed || 0) / 1.94384;
  const q = {
    x: plane.x, y: plane.y, altM: (plane.altitude || 0) * FT,
    vx: Math.sin(H) * vMs + wind.xMs, vy: -Math.cos(H) * vMs + wind.yMs,
    vz: plane.verticalSpeed || 0, age: 0,
  };
  const pts = [];
  const dt = 0.08;
  while (q.age < 30) {
    q.age += dt;
    const canopy = q.age > 0.7;
    const terminal = canopy ? 26 : 58;
    q.vz += (-9.81 + 9.81 * (Math.abs(q.vz) / terminal) ** 2 * Math.sign(-q.vz || 1)) * dt;
    if (q.vz < -terminal * 1.15) q.vz = -terminal * 1.15;
    const k = 1 - Math.exp(-dt / (canopy ? 1.15 : 2.6));
    q.vx += (wind.xMs - q.vx) * k;
    q.vy += (wind.yMs - q.vy) * k;
    q.x += q.vx * dt; q.y += q.vy * dt; q.altM += q.vz * dt;
    if (pts.length === 0 || q.age - pts[pts.length - 1].age >= 0.30) {
      pts.push({ x: q.x, y: q.y, z: q.altM, age: q.age });
    }
    if (q.altM <= terrainHeightAt(q.x, q.y, mission.route) * FT) break;
  }
  const screen = pts
    .map((v) => ({ ...v, p: project(cam, v.x, v.y, v.z) }))
    .filter((v) => v.p);
  /* Why the crate is waiting, in hud.js's own words. This view used
   * to call every miss WIDE, which on a lined-up approach is almost
   * never true — the crate is SHORT, and the cure is patience, not
   * a turn. The remainder along the leg to the pad decides, with
   * the navigator's bearing error breaking the tie once the pad is
   * behind the wing and the leg vector has flipped. */
  const nav = physics.nav;
  let why = 'WIDE';
  if (nav) {
    const tx = nav.x - plane.x, ty = nav.y - plane.y;
    const leg = Math.hypot(tx, ty) || 1;
    const remainingM = leg
      - ((drop.impactX - plane.x) * tx + (drop.impactY - plane.y) * ty) / leg;
    const behind = Math.abs(nav.bearingError || 0) > 90;
    why = behind || remainingM < -45 ? 'LONG'
      : remainingM > 45 ? 'SHORT' : 'WIDE';
  }
  return { screen, drop, wind, why };
}

function drawPredictor(ctx, cam, pred) {
  if (!pred) return;
  for (const v of pred.screen) {
    const { p } = v;
    if (p.x < -30 || p.x > cam.w + 30 || p.y < -30 || p.y > cam.h + 30) continue;
    const r = clamp(1.15 * p.s, 1.8, 4.6);
    ctx.fillStyle = 'rgba(8,22,40,.72)';
    ctx.beginPath(); ctx.arc(p.x, p.y, r + 1.6, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(244,250,246,.96)';
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
  }
}

/* A brass pill that can hold its own in the scene, sized for the
 * pilot rather than for a poster. These labels spent a while at
 * contact-sheet size — 42-point ring points, a HOLD you could read
 * from the next room — and live, at a real window's height, they
 * were furniture in front of the flying. A pilot has time to read
 * and a whole frame to read it in, so the numbers came down to
 * instrument size and the gating above does the work the shouting
 * used to: what's on screen is what's being decided. Dark glass and
 * brass either way, so they belong to the same game as the gauges,
 * and still no small print doing any real work. */
function scenePill(ctx, cx, cy, parts, u, accent = '#ffce7a') {
  let w = 30 * u;
  for (const [s, size] of parts) {
    ctx.font = `bold ${size * u}px monospace`;
    w += ctx.measureText(s).width + 8 * u;
  }
  const h = Math.max(...parts.map(([, size]) => size)) * u + 24 * u;
  const x = cx - w / 2, y = cy - h / 2;
  glass(ctx, x, y, w, h, h * 0.32);
  ctx.save();
  ctx.fillStyle = accent;
  ctx.beginPath(); ctx.arc(x + 13 * u, cy, 4.5 * u, 0, TAU); ctx.fill();
  ctx.restore();
  let tx = x + 24 * u;
  for (const [s, size, col] of parts) {
    text(ctx, s, tx, cy + 1, size * u, col);
    ctx.font = `bold ${size * u}px monospace`;
    tx += ctx.measureText(s).width + 8 * u;
  }
  return { x, y, w, h };
}

function drawGuideLabels(ctx, cam, guide, pred, u) {
  if (guide?.gateP && onScreen(cam, guide.gateP, 60)) {
    const rPx = RING_R_M * guide.gateP.s;
    /* Beside the gate's west shoulder, clear of the lanterns and of
     * the top-left readout, clamped so live flight can't push it
     * off the glass. */
    const cx = clamp(guide.gateP.x - rPx - 66 * u, 108 * u, cam.w - 108 * u);
    /* Below the top panels, not behind them: a gate high and to
     * port used to slide its points under the ring line, which is
     * the one label in the frame it must never fight. */
    const cy = clamp(guide.gateP.y - rPx * 0.66, 94 * u, cam.h - 60 * u);
    scenePill(ctx, cx, cy, [
      [`+${guide.points.toLocaleString('en-US')}`, 30, '#ffe1a0'],
    ], u, '#ffce7a');
  }
  /* The seconds only exist when the line under them does. Above the
   * threshold they're whole numbers, because a pilot choosing
   * between a climb and a shortcut doesn't need the decimal the
   * old −0.5S used to apologise with. */
  if (guide?.dilemma && guide.directMid && onScreen(cam, guide.directMid, 40)) {
    const sec = `${Math.round(guide.extraSec)}`;
    const cx = clamp(guide.directMid.x - 128 * u, 130 * u, cam.w - 130 * u);
    const cy = clamp(guide.directMid.y + 34 * u, 88 * u, cam.h - 60 * u);
    scenePill(ctx, cx, cy, [
      ['DIRECT', 14, '#9fe8dc'], [`−${sec}S`, 22, '#c9fff2'],
    ], u, '#7fe8c8');
  }
  if (!pred) return;
  const visible = pred.screen.filter((v) => v.p.x > 0 && v.p.x < cam.w
    && v.p.y > 0 && v.p.y < cam.h);
  if (!visible.length) return;
  /* The wind, naming the cause of the arc's bend, and only while
   * there's an arc to explain — in cruise it was a pill floating
   * off the wingtip answering a question nobody had asked yet. The
   * arrow is the live wind vector projected at the arc, not a
   * compass ornament, and the number is physics.wind's own gusting
   * field: the Express's route weather says 335° at 14 kt, but the
   * crate falls through whatever the evening is actually doing.
   * Fuel keeps its other cameras; warnings don't, and the HUD below
   * still puts the serious ones in the middle of this one. */
  const { wind, drop } = pred;
  if (wind.speedKt >= 6) {
    const host = visible[Math.min(8, visible.length - 1)];
    const tip = project(cam, host.x + wind.xMs * 9, host.y + wind.yMs * 9, host.z);
    if (tip) {
      const ang = Math.atan2(tip.y - host.p.y, tip.x - host.p.x);
      const ax = clamp(host.p.x - 352 * u, 66 * u, cam.w - 90 * u);
      const ay = clamp(host.p.y - 58 * u, 44 * u, cam.h - 70 * u);
      const pill = scenePill(ctx, ax, ay, [
        [`${Math.round(wind.speedKt)}KT`, 18, '#d8f4ff'],
      ], u, '#9fc4d4');
      const x0 = pill.x + pill.w + 8 * u, y0 = ay;
      const len = 34 * u;
      ctx.save();
      ctx.strokeStyle = 'rgba(8,22,40,.75)';
      ctx.lineCap = 'round';
      for (const pass of [0, 1]) {
        ctx.lineWidth = (pass ? 3.4 : 6.4) * u;
        if (pass) ctx.strokeStyle = '#bfe9ff';
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
        ctx.moveTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
        ctx.lineTo(x0 + Math.cos(ang + 2.7) * len * 0.42 + Math.cos(ang) * len * 0.62,
          y0 + Math.sin(ang + 2.7) * len * 0.42 + Math.sin(ang) * len * 0.62);
        ctx.moveTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
        ctx.lineTo(x0 + Math.cos(ang - 2.7) * len * 0.42 + Math.cos(ang) * len * 0.62,
          y0 + Math.sin(ang - 2.7) * len * 0.42 + Math.sin(ang) * len * 0.62);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  /* The predictor's verdict where the arc leaves the picture, in
   * the window dropAdvice opened and no earlier. The close and now
   * windows already own the release call at the bottom — STEADY and
   * RELEASE, in predictDrop's own bands rather than a rounded-off
   * 120 metres of this view's invention — so this only speaks when
   * the answer is genuinely hold, and it says which kind of hold. */
  if (drop.window !== 'close' && drop.window !== 'now') {
    const last = visible[visible.length - 1].p;
    const cx = clamp(last.x + 150 * u, 150 * u, cam.w - 190 * u);
    /* Above the crate, not on it: the arc leaves the frame right
     * where the SPACE keycap lives, and the verdict used to sit on
     * the key it was telling the pilot not to press yet. */
    const cy = clamp(last.y - 56 * u, 76 * u, cam.h - 108 * u);
    scenePill(ctx, cx, cy, [
      ['HOLD', 16, '#ffd682'],
      [`${Math.round(drop.predictedMissM)}M ${pred.why}`, 17, '#f7e8c8'],
    ], u, '#ffd682');
  }
}

/* The crate the player is about to drop, big enough to see. The
 * model carries a parcel, but from behind and above it hides under
 * the tailplane, and a drop the player can't see coming is a button
 * press rather than a decision. So the armed crate hangs here in
 * the open, slung on straps between the floats: canvas and battens,
 * the postal red band, a cream label, and the little lantern the
 * falling crate already wears, so the thing under the aeroplane and
 * the thing under the canopy are recognisably one object. It hangs
 * toward gravity with a slow sway rather than rolling rigidly with
 * the wing, because that's what slung loads do. The crate itself
 * stays in sight for the whole leg, because "armed" is a state the
 * pilot should never have to remember. The SPACE keycap doesn't:
 * a key prompt in cruise is an invitation to drop a kilometre
 * early, so it arrives with the rest of the crate's tools, and it
 * leaves again when the window opens and the release call at the
 * bottom is already saying SPACE in green. */
function drawArmedCrate(ctx, cam, anchor, game, u) {
  const { plane, physics, time } = game;
  if (physics?.parcel?.status !== 'armed' || physics.ground) return;
  const sway = Math.sin(time * 1.35) * 4 * u - (plane.bank || 0) * 0.35 * u;
  const cx = anchor.x + 14 * u + sway;
  const cy = anchor.y + 66 * u;
  const w = 66 * u, h = 50 * u;
  ctx.save();
  /* Straps up to the fuselage first, behind the box. */
  ctx.strokeStyle = 'rgba(46,32,26,.92)';
  ctx.lineWidth = 3 * u;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(anchor.x + side * 26 * u, anchor.y + 6 * u);
    ctx.quadraticCurveTo(cx + side * w * 0.42, cy - h * 0.72, cx + side * w * 0.38, cy - h / 2);
    ctx.stroke();
  }
  ctx.translate(cx, cy);
  ctx.rotate(rad(-(plane.bank || 0) * 0.14 + Math.sin(time * 1.35) * 2.2));
  /* Shadow side, lit face, top — a box, not a rectangle. */
  ctx.fillStyle = '#6e4a2c';
  ctx.beginPath();
  ctx.moveTo(w / 2, -h / 2); ctx.lineTo(w / 2 + 11 * u, -h / 2 - 9 * u);
  ctx.lineTo(w / 2 + 11 * u, h / 2 - 9 * u); ctx.lineTo(w / 2, h / 2);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#c9a068';
  ctx.beginPath();
  ctx.moveTo(-w / 2, -h / 2); ctx.lineTo(-w / 2 + 11 * u, -h / 2 - 9 * u);
  ctx.lineTo(w / 2 + 11 * u, -h / 2 - 9 * u); ctx.lineTo(w / 2, -h / 2);
  ctx.closePath(); ctx.fill();
  const face = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
  face.addColorStop(0, '#b98a52');
  face.addColorStop(0.55, '#a2763f');
  face.addColorStop(1, '#7d5830');
  ctx.fillStyle = face;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = 'rgba(84,56,30,.85)';
  ctx.lineWidth = 2 * u;
  for (const t of [-0.25, 0, 0.25]) {
    ctx.beginPath(); ctx.moveTo(-w / 2, t * h * 1.6); ctx.lineTo(w / 2, t * h * 1.6); ctx.stroke();
  }
  ctx.strokeRect(-w / 2, -h / 2, w, h);
  /* The postal band and the label, the two things that make it mail. */
  ctx.fillStyle = '#b83238';
  ctx.fillRect(-w / 2, -7 * u, w, 13 * u);
  ctx.fillStyle = '#8e242c';
  ctx.fillRect(w / 2, -7 * u, 11 * u, 13 * u);
  ctx.fillStyle = '#f7e8c8';
  ctx.fillRect(-15 * u, -16 * u, 27 * u, 18 * u);
  ctx.strokeStyle = 'rgba(120,90,60,.8)';
  ctx.lineWidth = 1.2 * u;
  ctx.strokeRect(-15 * u, -16 * u, 27 * u, 18 * u);
  ctx.fillStyle = '#b83238';
  ctx.beginPath(); ctx.arc(6 * u, -11 * u, 4.6 * u, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(90,70,55,.85)';
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(-12 * u, (-12 + i * 5) * u);
    ctx.lineTo((-1 - i * 2) * u, (-12 + i * 5) * u);
    ctx.stroke();
  }
  /* Battens over the band, so the straps have something to hold. */
  ctx.strokeStyle = 'rgba(58,38,24,.95)';
  ctx.lineWidth = 4 * u;
  for (const side of [-0.36, 0.36]) {
    ctx.beginPath(); ctx.moveTo(side * w, -h / 2); ctx.lineTo(side * w, h / 2); ctx.stroke();
  }
  drawLantern(ctx, w * 0.30, h / 2 + 13 * u, 8.5 * u, true, 1);
  ctx.restore();

  const advice = dropAdvice(physics);
  if (!advice || advice.window === 'now') return;
  /* The keycap, while aiming is the job. */
  const kx = clamp(cx + 96 * u, 70 * u, cam.w - 70 * u);
  const ky = clamp(cy + 4 * u, 40 * u, cam.h - 40 * u);
  const kw = 92 * u, kh = 36 * u;
  ctx.save();
  ctx.fillStyle = 'rgba(8,16,32,.85)';
  roundRect(ctx, kx - kw / 2, ky - kh / 2 + 5 * u, kw, kh, 9 * u); ctx.fill();
  const cap = ctx.createLinearGradient(0, ky - kh / 2, 0, ky + kh / 2);
  cap.addColorStop(0, '#f4e7c9');
  cap.addColorStop(1, '#cbb489');
  ctx.fillStyle = cap;
  roundRect(ctx, kx - kw / 2, ky - kh / 2, kw, kh, 9 * u); ctx.fill();
  ctx.strokeStyle = 'rgba(122,92,52,.9)';
  ctx.lineWidth = 1.6 * u; ctx.stroke();
  ctx.restore();
  text(ctx, 'SPACE', kx, ky + 1, 18 * u, '#3c2c1c', 'center');
}

/* ------------------------------------------------------------------ */
/* The smallest HUD in the game                                        */
/* ------------------------------------------------------------------ */

/* The game's own brass, not a third style. The lagoon's gauges and
 * the cockpit both sit in dark navy with a warm metal edge and
 * screws at the corners, and v47's chase HUD — flat glass, hairline
 * border — was the one panel in the set that looked like it came
 * from a plainer game. Same navy, same brass gradient running
 * bright at the top where the evening catches it, a fine inner
 * hairline, and rivets where the panel is big enough to have
 * corners worth screwing down. */
function glass(ctx, x, y, w, h, r = 13) {
  ctx.save();
  ctx.shadowColor = 'rgba(6,12,28,.45)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  roundRect(ctx, x, y, w, h, r);
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, 'rgba(20,36,62,.90)');
  g.addColorStop(0.5, 'rgba(12,24,48,.92)');
  g.addColorStop(1, 'rgba(8,17,36,.94)');
  ctx.fillStyle = g; ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  const brass = ctx.createLinearGradient(0, y, 0, y + h);
  brass.addColorStop(0, 'rgba(255,224,168,.95)');
  brass.addColorStop(0.45, 'rgba(206,162,96,.85)');
  brass.addColorStop(1, 'rgba(140,104,58,.9)');
  ctx.strokeStyle = brass;
  ctx.lineWidth = 2.2; ctx.stroke();
  roundRect(ctx, x + 3, y + 3, w - 6, h - 6, Math.max(3, r - 3));
  ctx.strokeStyle = 'rgba(255,220,170,.22)';
  ctx.lineWidth = 1; ctx.stroke();
  roundRect(ctx, x + 2, y + 2, w - 4, h * 0.42, Math.max(3, r - 2));
  ctx.fillStyle = 'rgba(190,225,240,.07)'; ctx.fill();
  if (w > 86 && h > 40) {
    for (const [rx, ry] of [[x + 8, y + 8], [x + w - 8, y + 8],
      [x + 8, y + h - 8], [x + w - 8, y + h - 8]]) {
      const rg = ctx.createRadialGradient(rx - 1, ry - 1, 0, rx, ry, 3.4);
      rg.addColorStop(0, '#ffe2ac');
      rg.addColorStop(1, '#8a6a3c');
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(rx, ry, 3, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(70,50,26,.8)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(rx - 2, ry + 1.4); ctx.lineTo(rx + 2, ry - 1.4);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function text(ctx, s, x, y, size, col, align = 'left', weight = 'bold') {
  ctx.font = `${weight} ${size}px monospace`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = col;
  ctx.fillText(s, x, y);
}

const distText = (m) => (m < 1000
  ? `${Math.round(m)} M` : `${(m / 1000).toFixed(1)} KM`);

/* Speed and height as two big numbers in the bottom corners, the
 * destination and its metres at the top right, and one line at the
 * top left for the job in hand. Those four stay up on purpose —
 * they're what a pilot glances at between decisions, and a live
 * frame can afford them in a way a thumbnail couldn't. Everything
 * that argues for a decision lives in the world instead, gated by
 * the rules above, and everything here reads a simulation field:
 * the ring line quotes the navigator's metres and the height still
 * to gain, the release call quotes the predictor's miss, and the
 * warning pill is physics.js's own list. */
function repeatsThisView(message, nav) {
  if (nav && message.startsWith(nav.name.toUpperCase())) return true;
  return ['LANTERN GATE', 'LANTERN RING', 'RELEASE NOW', 'STEADY', 'CRATE AWAY']
    .some((k) => message.startsWith(k));
}

function drawChaseHUD(ctx, cam, game) {
  const { plane, mission, physics, time } = game;
  const w = cam.w, h = cam.h;
  const u = clamp(h / 480, 0.72, 1.5);
  const nav = physics?.nav, ringNav = physics?.ringNav, drop = physics?.drop;

  /* Destination, top right, with an arrow that points the way the
   * nose still has to come round. The name earns its keep even when
   * the island is in sight: three villages look alike from behind
   * the wing, and the mail is only for one of them. */
  if (nav) {
    const shortName = nav.name.toUpperCase().split(' ')[0];
    const label = `${shortName}   ${distText(nav.distanceM)}`;
    ctx.font = `bold ${18 * u}px monospace`;
    const tw = ctx.measureText(label).width;
    const bw = tw + 78 * u, bh = 46 * u;
    const x = w - bw - 16 * u, y = 14 * u;   // the centre belongs to the gate
    glass(ctx, x, y, bw, bh, 20 * u);
    ctx.save();
    ctx.translate(x + 26 * u, y + bh / 2);
    ctx.rotate(rad(clamp(nav.bearingError || 0, -120, 120)));
    ctx.fillStyle = '#ffd98e';
    ctx.beginPath();
    ctx.moveTo(0, -10 * u); ctx.lineTo(6.5 * u, 7 * u);
    ctx.lineTo(0, 3 * u); ctx.lineTo(-6.5 * u, 7 * u);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    text(ctx, shortName, x + 46 * u, y + bh / 2 + 1, 18 * u, '#f7e8c8');
    text(ctx, distText(nav.distanceM), x + bw - 18 * u, y + bh / 2 + 1,
      20 * u, '#8ff0cd', 'right');
  }

  /* One line for the job in hand. The v47 chip stacked "RING 291 M ·
   * CLIMB 40 FT" over "CRATE ARMED · GATE FIRST, THEN THE DROP", and
   * the scene says the second line better anyway — the gold line
   * flies the sequence and the crate hangs in plain sight. What the
   * picture can't say is the height still to gain, because a gate's
   * size tells you the metres and nothing tells you the feet, so
   * that's what survives. The points pill out by the ring isn't a
   * repeat of it: this line is how to fly the gate, that one is
   * what the gate is worth, and a pilot wants them in different
   * glances. */
  let headline = null;
  /* The ring line keeps the guide's hours. On the run-in the crate
   * is the job, and on final the runway is — "RING 519M ↑680FT"
   * over a windshear warning was this view offering a detour to a
   * pilot who was landing. An open window gets no headline
   * either; the green call at the bottom says it better. */
  if (ringNav && ringNav.distanceM < 1150 && nav?.kind === 'delivery'
    && !dropAdvice(physics)) {
    const dh = Math.round(ringNav.altitudeErrorFt || 0);
    headline = {
      dot: '#ffce7a',
      s: `GATE ${distText(ringNav.distanceM).replace(' ', '')}${Math.abs(dh) > 25
        ? `  ${dh > 0 ? '↑' : '↓'}${Math.abs(dh)}FT` : '  LEVEL'}`,
    };
  } else if (physics?.parcel?.status === 'falling') {
    headline = { dot: '#ffd682', s: 'CRATE AWAY' };
  } else if (physics?.parcel?.status === 'winching') {
    headline = { dot: '#9fc4d4', s: 'WINCHING CRATE' };
  }
  if (headline) {
    ctx.font = `bold ${21 * u}px monospace`;
    const bw = ctx.measureText(headline.s).width + 58 * u;
    glass(ctx, 16 * u, 14 * u, bw, 46 * u, 14 * u);
    ctx.fillStyle = headline.dot;
    ctx.beginPath(); ctx.arc(36 * u, 37 * u, 6 * u, 0, TAU); ctx.fill();
    text(ctx, headline.s, 54 * u, 38 * u, 21 * u, '#f7e8c8');
  }

  /* One warning, the simulation's own, only when there is one. */
  const warn = physics?.warnings?.find((v) => v.level >= 2);
  if (warn) {
    ctx.font = `bold ${14 * u}px monospace`;
    const bw = ctx.measureText(warn.label).width + 44 * u;
    const x = w / 2 - bw / 2, y = 62 * u;
    ctx.save();
    roundRect(ctx, x, y, bw, 32 * u, 16 * u);
    ctx.fillStyle = 'rgba(120,26,26,.88)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,180,150,.7)'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.restore();
    text(ctx, warn.label, w / 2, y + 17 * u, 14 * u, '#ffe4d4', 'center');
  } else if (game.message && !repeatsThisView(game.message, nav)) {
    /* flightCue() speaks for the scene cameras, and most of what it
       says this view already shows bigger: the destination and its
       metres are the top-right pill, the ring and its climb are the
       top-left line, RELEASE NOW and STEADY are the call at the
       bottom, and near the pad the crate's own arc carries HOLD.
       v47 filtered
       only the destination prefix, which did match flightCue's
       strings — that part was fine — but let LANTERN RING and
       STEADY repeat their panels word for word. Only real news
       (the approach, the harbour, a loud event) gets the centre. */
    ctx.font = `bold ${13 * u}px monospace`;
    const bw = ctx.measureText(game.message).width + 40 * u;
    glass(ctx, w / 2 - bw / 2, 62 * u, bw, 30 * u, 15 * u);
    text(ctx, game.message, w / 2, 78 * u, 13 * u, '#ffe3a0', 'center');
  }

  /* The radio, under whatever this view already put in the centre.
   * Behind the wing is where a pilot flies the drop and the final
   * by eye, so the village confirming a crate and the tower
   * clearing runway 01 have to reach this seat too — same strip,
   * same queue, last in line like everywhere else. */
  drawRadioStrip(ctx, w, plane.radio,
    (warn || (game.message && !repeatsThisView(game.message, nav)) ? 102 : 62) * u);

  /* Speed, bottom left. The bar carries the stall and the redline
   * from the same AIRCRAFT table the physics flies, so the quiet
   * part of the gauge is the part that's true. */
  const pw = 192 * u, ph = 78 * u, py = h - ph - 16 * u;
  glass(ctx, 16 * u, py, pw, ph, 15 * u);
  text(ctx, `${Math.round(plane.speed || 0)}`, 32 * u, py + 34 * u,
    38 * u, '#fff3d6');
  ctx.font = `bold ${38 * u}px monospace`;
  const sw = ctx.measureText(`${Math.round(plane.speed || 0)}`).width;
  text(ctx, 'KTS', 42 * u + sw, py + 42 * u, 16 * u, 'rgba(190,220,230,.92)');
  const bx = 32 * u, bw2 = pw - 32 * u, by = py + ph - 13 * u;
  ctx.fillStyle = 'rgba(255,255,255,.14)';
  roundRect(ctx, bx, by, bw2, 5 * u, 3 * u); ctx.fill();
  const frac = clamp((plane.speed || 0) / 140, 0, 1);
  ctx.fillStyle = plane.speed < (physics?.stallSpeedKt || AIRCRAFT.stallKt) + 8
    ? '#ff8a70' : '#7fe8c8';
  roundRect(ctx, bx, by, bw2 * frac, 5 * u, 3 * u); ctx.fill();
  for (const [kt, col] of [[physics?.stallSpeedKt || AIRCRAFT.stallKt, '#ff8a70'],
    [AIRCRAFT.vneKt, '#ffce7a']]) {
    ctx.fillStyle = col;
    ctx.fillRect(bx + bw2 * clamp(kt / 140, 0, 1) - 1, by - 3 * u, 2, 11 * u);
  }

  /* Height, bottom right, with the climb as an arrow and a number
   * because behind the wing the horizon already shows the rest. */
  const ax = w - pw - 16 * u;
  glass(ctx, ax, py, pw, ph, 15 * u);
  text(ctx, `${Math.round(plane.altitude || 0).toLocaleString('en-US')}`,
    ax + pw - 56 * u, py + 34 * u, 38 * u, '#fff3d6', 'right');
  text(ctx, 'FT', ax + pw - 16 * u, py + 42 * u, 16 * u,
    'rgba(190,220,230,.9)', 'right');
  const fpm = Math.round((plane.verticalSpeed || 0) * 196.85 / 10) * 10;
  text(ctx, `${fpm >= 0 ? '▲' : '▼'} ${Math.abs(fpm)} FPM`,
    ax + pw - 16 * u, py + ph - 14 * u, 16 * u,
    fpm >= 0 ? '#8ff0cd' : '#ffd682', 'right');

  /* The release call, where the eyes already are. */
  if (drop?.window === 'now' || drop?.window === 'close') {
    const now = drop.window === 'now';
    const s = now ? 'RELEASE  ·  SPACE' : `STEADY  ·  ~${Math.round(drop.predictedMissM)} M`;
    ctx.font = `bold ${16 * u}px monospace`;
    const bw = ctx.measureText(s).width + 48 * u;
    const x = w / 2 - bw / 2, y = h - 58 * u;
    ctx.save();
    if (now) ctx.globalAlpha = 0.88 + 0.12 * Math.sin(time * 7);
    roundRect(ctx, x, y, bw, 38 * u, 19 * u);
    ctx.fillStyle = now ? 'rgba(14,80,58,.92)' : 'rgba(16,30,54,.88)';
    ctx.fill();
    ctx.strokeStyle = now ? 'rgba(140,255,200,.9)' : 'rgba(255,214,130,.8)';
    ctx.lineWidth = 1.6; ctx.stroke();
    ctx.restore();
    text(ctx, s, w / 2, y + 20 * u, 16 * u, now ? '#c9ffe2' : '#ffe3a0', 'center');
  }
  void mission;
}

/* ------------------------------------------------------------------ */
/* The scene                                                           */
/* ------------------------------------------------------------------ */

export function drawChase(ctx, w, h, game) {
  const { plane, mission, physics, time } = game;
  const route = mission.route;
  const L = LIGHTS[route.id] || LIGHTS.aurora;
  const cam = makeCamera(w, h, plane, time);
  const world = routeWorld(route);
  const sunA = rad(L.sunBearing);
  const sunH = [Math.sin(sunA), -Math.cos(sunA)];

  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();

  drawSky(ctx, cam, L, time);
  drawSeaBase(ctx, cam, L);

  /* Far clouds sit behind the country, near ones in front of it;
   * the split is by the same forward distance everything else
   * uses, so a cloud can't be in two places at once. */
  const clouds = world.clouds
    .map((c) => ({ c, p: project(cam, c.x, c.y, c.altFt * FT) }))
    .filter((e) => e.p && e.p.z > 60)
    .sort((a, b) => b.p.z - a.p.z);
  for (const e of clouds) if (e.p.z > 1050) drawCloud(ctx, cam, L, e.c, time);

  const mesh = buildMesh(cam, route);
  drawShallows(ctx, cam, L, world);
  drawCloudShadows(ctx, cam, world);
  drawWaterTexture(ctx, cam, L, route, route.weather?.windFrom, time);
  const trees = drawMesh(ctx, cam, L, mesh, sunH);
  drawCanopy(ctx, cam, L, route);
  drawShadow(ctx, cam, L, plane, route);
  drawStrip(ctx, cam, L, world, time);

  world.stops.forEach((stop, i) => {
    drawPad(ctx, cam, L, stop,
      i < mission.deliveries ? 'done' : i === mission.deliveries ? 'current' : 'later',
      time);
  });

  /* Ground furniture in one depth-sorted pass: a tree in front of a
   * house in front of a buoy, in that order, wherever they stand. */
  const items = [];
  for (const b of world.buoys) {
    const p = project(cam, b.x, b.y, 3);
    if (onScreen(cam, p, 90) && p.z < 2600) items.push({ z: p.z, kind: 'buoy', b, p });
  }
  for (const t of trees) {
    const p = project(cam, t.x, t.y, groundZ(t.g));
    /* Trunks only where a tree is big enough to be a tree. Beyond
     * a few hundred metres the billboards were lollipops standing
     * on the canopy they were meant to be part of, and the canopy
     * mass reads better without them. */
    if (p && p.z < 640 && t.seed > 0.68) items.push({ z: p.z, kind: 'tree', t });
  }
  for (const house of world.houses) {
    const p = project(cam, house.x, house.y, groundZ(house.g));
    if (onScreen(cam, p, 90) && p.z < 1900) items.push({ z: p.z, kind: 'house', house });
  }
  items.sort((a, b) => b.z - a.z);
  for (const item of items) {
    if (item.kind === 'tree') drawTree(ctx, cam, L, item.t);
    else if (item.kind === 'house') drawHouse(ctx, cam, L, item.house, time);
    else {
      const { b, p } = item;
      const a = 1 - hazeT(p.z) * 0.6;
      const bob = Math.sin(time * 1.8 + b.seed * 20) * 1.6 * p.s;
      /* Reflection first: a short warm smear on the water under
       * every lantern is what ties the line to the sea. */
      ctx.strokeStyle = rgb(L.glitter, 0.5 * a);
      ctx.lineWidth = clamp(3.6 * p.s, 0.8, 6);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y + 2);
      ctx.lineTo(p.x + (b.seed - 0.5) * 8 * p.s, p.y + clamp(20 * p.s, 3, 26));
      ctx.stroke();
      ctx.fillStyle = `rgba(60,44,36,${0.9 * a})`;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + bob * 0.3, clamp(5.5 * p.s, 1.2, 10),
        clamp(2 * p.s, 0.6, 4), 0, 0, TAU);
      ctx.fill();
      const mast = clamp(15 * p.s, 3, 26);
      ctx.strokeStyle = `rgba(50,40,38,${0.9 * a})`;
      ctx.lineWidth = clamp(1 * p.s, 0.6, 2.4);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - mast); ctx.stroke();
      drawLantern(ctx, p.x, p.y - mast - clamp(4 * p.s, 1.4, 8) + bob,
        clamp(8.5 * p.s, 1.8, 15), b.seed > 0.5, a);
    }
  }

  drawDropMark(ctx, cam, dropAdvice(physics), route, time);

  /* Rings far to near, so the next gate hangs in front of the one
   * beyond it exactly as it does on the chart. */
  const nextRing = physics?.ringNav?.index;
  const ringDraws = world.rings
    .map((ring) => ({ ring, p: project(cam, ring.x, ring.y, ring.altFt * FT) }))
    .filter((e) => e.p)
    .sort((a, b) => b.p.z - a.p.z);
  for (const { ring } of ringDraws) {
    drawGate(ctx, cam, L, ring,
      physics?.ringsTaken?.[ring.i] ? 'taken'
        : ring.i === nextRing ? 'next' : 'later', time);
  }

  for (const e of clouds) if (e.p.z <= 1050) drawCloud(ctx, cam, L, e.c, time);
  drawBirds(ctx, cam, world, time);
  const guide = buildGuide(cam, game);
  const pred = buildPredictor(cam, game);
  drawGuide(ctx, cam, guide);
  drawPredictor(ctx, cam, pred);
  drawFallingCrate(ctx, cam, physics, time);
  drawStepSpray(ctx, cam, plane, physics, time);
  drawVortices(ctx, cam, plane, time);
  drawAirStreaks(ctx, cam, plane, time);
  const anchor = drawPlane(ctx, cam, plane, time, physics);
  drawArmedCrate(ctx, cam, anchor, game, clamp(h / 480, 0.72, 1.5));

  /* A whisper of vignette, warm at the corners rather than black:
   * the frame should feel like evening air, not a tunnel. */
  const vg = ctx.createRadialGradient(w / 2, h * 0.46, h * 0.42,
    w / 2, h * 0.5, Math.max(w, h) * 0.78);
  vg.addColorStop(0, 'rgba(20,16,40,0)');
  vg.addColorStop(1, 'rgba(20,16,40,.30)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  drawGuideLabels(ctx, cam, guide, pred, clamp(h / 480, 0.72, 1.5));
  drawChaseHUD(ctx, cam, game);
}
