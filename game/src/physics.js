/* The air, and everything the aeroplane meets in it.
 *
 * aircraft.js answers the stick — bank, pitch and throttle smoothing —
 * and this file answers for the sky: a real position on the chart in
 * metres, energy traded between speed and height, a wing that stalls
 * when it's asked for more lift than the airflow has, route weather
 * with gusts and a low-level shear, parcels that fall through that
 * weather and land where they land, and a runway you can grease,
 * bounce off, or miss entirely. Nothing here knows about pixels. The
 * old encounters measured distances between screen decorations, which
 * meant a ring was "threaded" whenever two animations coincided; a
 * ring is threaded now when the flight path passes through the gate.
 *
 * Units are the ones the instruments already speak: knots, feet, and
 * metres per second of climb, with metres on the ground. The chart is
 * compressed — 4.4 km across, so a route is minutes rather than an
 * afternoon — and the turn rate is boosted to match, but the trades
 * inside the model (climb bleeds speed, bank raises the stall, a
 * headwind that vanishes on final takes the lift with it) are honest.
 */
import { clamp, angleDelta, lerp, smoothstep } from './palette.js';
import { flightDynamics } from './aircraft.js';
import {
  HOME, RUNWAY_HEADING, DELIVERY_RADIUS_M, allDelivered, deliverParcel,
  recordMiss, passRing, scoreLanding, finishMission, failMission,
  missOpportunity, updateCombo,
} from './missions.js';

export const MAP_W_M = 4400;
export const MAP_H_M = 3200;
const FT_PER_M = 3.28084;
const KT_PER_MS = 1.94384;
const G = 9.81;

/* One floatplane, described once. Every limit the warnings, the
 * autopilot and the landing grader use comes from here, so the game
 * can't warn about a stall at one speed and fly it at another. */
export const AIRCRAFT = {
  stallKt: 46,          // straight, level, undamaged
  warnAoa: 13.6,
  stallAoa: 16,
  recoverAoa: 13.2,     // hysteresis: unstalling takes a real nose-down
  vneKt: 128,
  vRefKt: 64,
  maxG: 1.9,
  cruiseKt: 90,
  stripLengthM: 420,
  stripHalfWidthM: 52,
};

const deg = (r) => r * 180 / Math.PI;
const rad = (d) => d * Math.PI / 180;
export const chartToWorld = ([x, y]) => ({ x: x * MAP_W_M, y: y * MAP_H_M });

/* Deterministic weather. Gusts built from sines replay identically in
 * a test and in the browser, which Math.random weather never would. */
const noise1 = (t, seed = 0) => Math.sin(t * 1.7 + seed) * 0.55
  + Math.sin(t * 4.3 + seed * 2.1) * 0.30 + Math.sin(t * 11.1 + seed * 0.7) * 0.15;

export function bearingTo(fromX, fromY, toX, toY) {
  return (deg(Math.atan2(toX - fromX, -(toY - fromY))) + 360) % 360;
}

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

export function createPhysicsState(route = null) {
  return {
    clock: 0,
    route,
    /* Aerodynamics, mirrored onto the plane each step for the
       renderer and instruments, which already read plane.stall. */
    aoa: 4, loadFactor: 1, stallSpeedKt: AIRCRAFT.stallKt,
    stalled: false, stallDepth: 0, buffet: 0, spin: 0, wingDrop: 1,
    controlAuthority: 1, groundSpeedKt: 0, trackDeg: 0, aglFt: 0,
    terrainFt: 0, verticalAirMs: 0,
    shake: { x: 0, y: 0, roll: 0 },
    disturb: { bank: 0, pitch: 0 },
    engine: { rpm: 0.65, power: 0.65, starved: false, sputter: 0 },
    wind: {
      xMs: 0, yMs: 0, fromDeg: 0, speedKt: 0, gustKt: 0,
      headwindKt: 0, crosswindKt: 0, shearKt: 0, inShear: false,
      turbulence: 0, ridgeMs: 0,
    },
    /* Navigation and cues the HUD draws but doesn't compute. */
    nav: null, ringNav: null, drop: null, approach: null,
    fuel: { burnPerMin: 0, enduranceSec: 0, neededSec: 0, reserveSec: 0, state: 'ok' },
    warnings: [],
    parcel: { status: 'armed', x: 0, y: 0, altM: 0, vx: 0, vy: 0, vz: 0, age: 0, timer: 0 },
    attemptsHere: 0,
    ringsTaken: [],
    prev: null,                 // last position, for gate crossings
    ground: null,               // {kind, phase, timer, surfaceFt}
    bounces: 0,
    approachTrack: { time: 0, stableTime: 0, established: false, handedBack: false },
    autopilotMode: 'cruise',
    warned: {}, burnAvg: null,                 // one-shot event latches (fuel, night, shear)
    lastEvent: null,
    // Kept names from the first physics state, still meaningful:
    landing: false, crashed: false, waterTimer: 0,
  };
}

/* Initialization, not the departure. This resets the simulation and
 * parks her airborne off the home quay, pointed at the first stop
 * with the tanks the route allows, so the briefing has a live
 * aeroplane behind it and every derived number it prints is real.
 * No route is flown from here: main.js's beginDeparture() puts her
 * back on the water lane south of the quay, already taxiing at
 * fourteen knots, and the ground state below flies the whole run —
 * through the hump, on the step past fifty, off at sixty-three.
 * That water start was worth building. A floatplane game that skips
 * the floats has skipped the point. */
export function startFlight(plane, mission, state) {
  const home = chartToWorld(HOME);
  const first = chartToWorld(mission.route.deliveries[0].slice(1, 3));
  Object.assign(state, createPhysicsState(mission.route));
  plane.x = home.x; plane.y = home.y;
  plane.heading = bearingTo(home.x, home.y, first.x, first.y);
  plane.altitude = 640; plane.speed = 78; plane.throttle = 0.68;
  plane.bank = 0; plane.pitch = 3; plane.verticalSpeed = 1.5;
  plane.fuel = mission.route.startFuel ?? 1;
  plane.damage = 0; plane.parcel = true; plane.grounded = false;
  plane.stall = false; plane.autopilot = true;
  state.prev = { x: plane.x, y: plane.y, altitude: plane.altitude };
  refreshDerived(plane, mission, state);
  return plane;
}

/* ------------------------------------------------------------------ */
/* Terrain                                                             */
/* ------------------------------------------------------------------ */

/* The chart's fixed geography, matching what the HUD paints: the
 * volcano north-west, low outer islets, home in the south-west. Route
 * islands join them at their true coordinates, each with the pad at
 * its published elevation and a hill standing behind the village —
 * low passes are accurate, and the hill is why they aren't free. */
const SCENERY = [
  [0.18, 0.19, 880, 460], [0.145, 0.50, 300, 240], [0.58, 0.135, 260, 230],
  [0.94, 0.14, 200, 190], [0.92, 0.83, 240, 220], [0.66, 0.905, 180, 200],
  [0.47, 0.875, 140, 170], [HOME[0], HOME[1], 120, 260],
];
const islandCache = new WeakMap();

function islands(route) {
  if (!route) return SCENERY;
  if (islandCache.has(route)) return islandCache.get(route);
  const list = SCENERY.map(([x, y, peak, r]) => ({ ...chartToWorld([x, y]), peak, r }));
  for (const [, x, y, padFt = 50] of route.deliveries) {
    const c = chartToWorld([x, y]);
    list.push({ ...c, peak: padFt + 25, r: 300 });
    list.push({ x: c.x - 270, y: c.y - 190, peak: padFt + 230, r: 200 });
  }
  islandCache.set(route, list);
  return list;
}

/* Runway coordinates: along the strip in the landing direction (the
 * threshold sits at -length/2), across it positive to the right.
 * Landing, guidance, terrain flattening and the grader all share this
 * frame, so they can't disagree about where the strip is. */
export function runwayFrame(route) {
  const c = chartToWorld(route.runway);
  const h = rad(RUNWAY_HEADING);
  return {
    cx: c.x, cy: c.y,
    dirX: Math.sin(h), dirY: -Math.cos(h),
    rightX: Math.cos(h), rightY: Math.sin(h),
    thresholdX: c.x - Math.sin(h) * AIRCRAFT.stripLengthM / 2,
    thresholdY: c.y + Math.cos(h) * AIRCRAFT.stripLengthM / 2,
    elevation: route.runwayElevation ?? 40,
  };
}

export function runwayCoords(route, x, y) {
  const f = runwayFrame(route);
  const dx = x - f.cx; const dy = y - f.cy;
  return {
    along: dx * f.dirX + dy * f.dirY,
    cross: dx * f.rightX + dy * f.rightY,
    frame: f,
  };
}

export function terrainHeightAt(x, y, route) {
  let h = 0;
  for (const isle of islands(route)) {
    const d = Math.hypot(x - isle.x, y - isle.y);
    if (d < isle.r * 2.2) h = Math.max(h, isle.peak * Math.exp(-((d / isle.r) ** 2)));
  }
  if (route) {
    /* Somebody graded the strip. Within the fence the ground is the
       published elevation, blending back to the island outside it,
       so short finals don't clip a mathematical hillside. */
    const { along, cross, frame } = runwayCoords(route, x, y);
    const inside = (1 - smoothstep(AIRCRAFT.stripLengthM / 2 + 40,
      AIRCRAFT.stripLengthM / 2 + 220, Math.abs(along)))
      * (1 - smoothstep(55, 190, Math.abs(cross)));
    h = lerp(h, frame.elevation, clamp(inside, 0, 1));
  }
  return h;
}

/* ------------------------------------------------------------------ */
/* Weather                                                             */
/* ------------------------------------------------------------------ */

/* Wind is a vector the ground track, the parcel and the landing all
 * share. It strengthens with height, gusts around its mean, lifts and
 * sinks over the ridges it crosses, and — on the routes that warn
 * about it in the briefing — falls away in a shear layer below about
 * 380 ft near the strip, with a downdraft in the band. A pilot who
 * flies the approach on the numbers they had at 600 ft will watch the
 * speed decay exactly where there's no height left to buy it back. */
export function updateWind(state, time, plane, mission) {
  const route = mission?.route || state.route;
  const wx = route?.weather || { windFrom: 320, windKt: 10, gustKt: 5, shearKt: 0, turbulence: 0.3, thermal: 0 };
  const w = state.wind;
  const gradient = lerp(0.55, 1.18, clamp((plane.altitude || 0) / 1600, 0, 1));
  const gust = wx.gustKt * Math.max(0, noise1(time * 0.35, 3.7));
  let speedKt = (wx.windKt + gust) * gradient;

  let shearKt = 0; let downdraft = 0;
  if (route && wx.shearKt) {
    const distStrip = Math.hypot(plane.x - runwayFrame(route).cx, plane.y - runwayFrame(route).cy);
    const near = 1 - smoothstep(700, 1500, distStrip);
    const layer = 1 - smoothstep(240, 390, plane.altitude);
    shearKt = wx.shearKt * near * layer;
    downdraft = -2.6 * near * layer * (wx.shearKt / 11)
      * smoothstep(60, 170, plane.altitude);
    speedKt = Math.max(0, speedKt - shearKt);
  }
  const toward = rad(wx.windFrom + 180 + noise1(time * 0.12, 9.1) * 14);
  const speedMs = speedKt / KT_PER_MS;
  w.xMs = Math.sin(toward) * speedMs;
  w.yMs = -Math.cos(toward) * speedMs;
  w.fromDeg = wx.windFrom; w.speedKt = speedKt; w.gustKt = gust * gradient;
  w.shearKt = shearKt; w.inShear = shearKt > 2.5;

  /* Ridge lift and sink come from the terrain the wind is actually
   * crossing — the gradient under the aeroplane, fading with height
   * above it — and the volcano adds a thermal of its own. */
  const e = 60;
  const gx = (terrainHeightAt(plane.x + e, plane.y, route)
    - terrainHeightAt(plane.x - e, plane.y, route)) / FT_PER_M / (2 * e);
  const gy = (terrainHeightAt(plane.x, plane.y + e, route)
    - terrainHeightAt(plane.x, plane.y - e, route)) / FT_PER_M / (2 * e);
  const agl = Math.max(0, plane.altitude - terrainHeightAt(plane.x, plane.y, route));
  let ridge = clamp((w.xMs * gx + w.yMs * gy) * 2.4, -3.6, 3.6) * Math.exp(-agl / 800);
  const volcano = chartToWorld([0.18, 0.19]);
  const dVolcano = Math.hypot(plane.x - volcano.x, plane.y - volcano.y);
  if (dVolcano < 800) ridge += (wx.thermal || 0) * (1 - dVolcano / 800) * (0.6 + 0.4 * noise1(time * 0.5, 5));
  w.ridgeMs = ridge;
  state.verticalAirMs = ridge + downdraft
    + noise1(time * 0.9, 17.3) * wx.turbulence * 1.1;
  w.turbulence = clamp(wx.turbulence * (0.55 + 0.45 * Math.exp(-agl / 600))
    + (w.inShear ? 0.35 : 0) + Math.abs(ridge) * 0.08, 0, 1.4);

  const h = rad(plane.heading || 0);
  const alongMs = w.xMs * Math.sin(h) - w.yMs * Math.cos(h);
  w.headwindKt = -alongMs * KT_PER_MS;
  w.crosswindKt = (w.xMs * Math.cos(h) + w.yMs * Math.sin(h)) * KT_PER_MS;
  return w;
}

/* ------------------------------------------------------------------ */
/* Objectives, navigation and the numbers the HUD will need            */
/* ------------------------------------------------------------------ */

export function currentObjective(mission, anticipated = false) {
  const i = mission.deliveries + (anticipated ? 1 : 0);
  if (i < mission.route.deliveries.length) {
    const [name, x, y, padFt = 50] = mission.route.deliveries[i];
    return { kind: 'delivery', index: i, name, ...chartToWorld([x, y]), elevation: padFt };
  }
  const f = runwayFrame(mission.route);
  return {
    kind: 'runway', index: mission.route.deliveries.length, name: 'RUNWAY 01',
    x: f.thresholdX, y: f.thresholdY, elevation: f.elevation,
  };
}

function navTo(plane, target, groundSpeedKt) {
  const distanceM = Math.hypot(target.x - plane.x, target.y - plane.y);
  const bearing = bearingTo(plane.x, plane.y, target.x, target.y);
  const closureMs = Math.max(6, (groundSpeedKt / KT_PER_MS)
    * Math.cos(rad(angleDelta(plane.heading, bearing))));
  return {
    ...target, distanceM, bearing,
    bearingError: angleDelta(plane.heading, bearing),
    etaSec: distanceM / closureMs,
    distanceNm: distanceM / 1852,
  };
}

/* Everything derived rather than integrated, in one place. The main
 * loop calls this after each step, and screenshot staging calls it
 * once, so a staged frame's wind, navigation and fuel projection are
 * computed by the same code that computes a live one's. */
export function refreshDerived(plane, mission, state) {
  state.route = mission.route;
  updateWind(state, mission.elapsed, plane, mission);
  state.terrainFt = terrainHeightAt(plane.x, plane.y, mission.route);
  state.aglFt = plane.altitude - state.terrainFt;
  updateTrack(plane, state);
  state.nav = navTo(plane, currentObjective(mission), state.groundSpeedKt);

  let best = null;
  mission.route.rings.forEach(([x, y, altFt], i) => {
    if (state.ringsTaken[i]) return;
    const n = navTo(plane, { kind: 'ring', index: i, name: `RING ${i + 1}`, ...chartToWorld([x, y]), altitude: altFt }, state.groundSpeedKt);
    n.altitudeErrorFt = altFt - plane.altitude;
    if (!best || n.distanceM < best.distanceM) best = n;
  });
  state.ringNav = best;
  mission.activeRing = best ? best.index : mission.route.rings.length - 1;

  state.drop = state.nav.kind === 'delivery' && state.parcel.status === 'armed'
    ? predictDrop(plane, mission, state) : null;
  state.approach = approachState(plane, mission, state);
  state.fuel = fuelProjection(plane, mission, state);
  state.warnings = collectWarnings(plane, mission, state);
  /* Mirrors for the renderer, which shouldn't need the physics state
   * threaded through every drawing call to shake a stalling wing. */
  plane.mapX = plane.x / MAP_W_M; plane.mapY = plane.y / MAP_H_M;
  plane.aoa = state.aoa; plane.buffet = state.buffet;
  plane.gLoad = state.loadFactor; plane.shake = state.shake;
  plane.agl = state.aglFt; plane.groundSpeed = state.groundSpeedKt;
  return state;
}

/* Ground track from airspeed plus wind, recomputed wherever a
 * decision depends on it — the landing grader must never judge a
 * touchdown by last frame's track. */
export function updateTrack(plane, state) {
  const h = rad(plane.heading);
  const airMs = plane.speed / KT_PER_MS;
  const gx = Math.sin(h) * airMs + state.wind.xMs;
  const gy = -Math.cos(h) * airMs + state.wind.yMs;
  state.groundSpeedKt = Math.hypot(gx, gy) * KT_PER_MS;
  state.trackDeg = (deg(Math.atan2(gx, -gy)) + 360) % 360;
  return state;
}

export function approachState(plane, mission, state) {
  const { along, cross, frame } = runwayCoords(mission.route, plane.x, plane.y);
  const toThreshold = Math.hypot(frame.thresholdX - plane.x, frame.thresholdY - plane.y);
  const glideFt = frame.elevation + Math.max(0, -along - AIRCRAFT.stripLengthM / 2) * 0.33;
  const h = rad(RUNWAY_HEADING);
  return {
    distanceM: toThreshold, alongM: along, crossM: cross,
    glidepathFt: glideFt, deviationFt: plane.altitude - glideFt,
    vRefKt: AIRCRAFT.vRefKt, speedErrorKt: plane.speed - AIRCRAFT.vRefKt,
    headwindKt: -(state.wind.xMs * Math.sin(h) - state.wind.yMs * Math.cos(h)) * KT_PER_MS,
    crosswindKt: (state.wind.xMs * Math.cos(h) + state.wind.yMs * Math.sin(h)) * KT_PER_MS,
    shearKt: state.wind.shearKt,
    established: state.approachTrack.established,
    phase: allDelivered(mission)
      ? (toThreshold > 1100 ? 'joining' : plane.altitude < frame.elevation + 90 ? 'flare' : 'final')
      : 'enroute',
    stableFraction: state.approachTrack.time > 1
      ? state.approachTrack.stableTime / state.approachTrack.time : 1,
  };
}

/* Fuel pressure isn't the gauge, it's the gauge against the rest of
 * the route: remaining legs at the ground speed you're making, a
 * circuit and a go-around held in reserve, and the burn your right
 * hand is currently asking for. Full throttle can turn "plenty" into
 * "land for fuel" two stops before the needle looks frightening. */
export function fuelProjection(plane, mission, state) {
  const points = [];
  for (let i = mission.deliveries; i < mission.route.deliveries.length; i++) {
    points.push(chartToWorld(mission.route.deliveries[i].slice(1, 3)));
  }
  const f = runwayFrame(mission.route);
  points.push({ x: f.thresholdX, y: f.thresholdY });
  let distanceM = 0; let px = plane.x; let py = plane.y;
  for (const p of points) { distanceM += Math.hypot(p.x - px, p.y - py); px = p.x; py = p.y; }
  const burn = state.burnAvg ?? fuelBurnPerSec(plane);
  const cruiseBurn = 0.0015 + 0.0050 * 0.68 ** 2;
  const planningMs = clamp(state.groundSpeedKt / KT_PER_MS, 39, 50);
  const circuitSec = 38;   // the circuit and one go-around, held in reserve
  const neededSec = distanceM / planningMs + points.length * 7 + circuitSec;
  // A climb at full throttle shouldn't declare an emergency, and a
  // whole route flown that way should: blend the two burns.
  const enduranceSec = plane.fuel / (burn * 0.7 + cruiseBurn * 0.3);
  const reserveSec = enduranceSec - neededSec;
  return {
    burnPerMin: fuelBurnPerSec(plane) * 60, plannedBurnPerMin: burn * 60, enduranceSec, neededSec, reserveSec,
    distanceM,
    /* v36 QA flew all three routes and found the Dawn Run with the
       spare crate opening at 88% tanks under a red "FUEL WON'T MAKE
       THE ROUTE" — then landing with a quarter of the fuel still
       aboard. The projection wasn't wrong about the margin; the
       label was. neededSec carries a circuit and a go-around the
       pilot may never fly, so a small negative reserve means the
       spare circuit is gone, not that the route is. Critical now
       waits until the route itself doesn't fit, which is the claim
       the banner actually makes; everything above that is tight,
       and the fuel bar's tick still shows the full reserve the
       plan wanted. */
    state: plane.fuel <= 0 ? 'dry' : reserveSec < -circuitSec ? 'critical'
      : reserveSec < 55 ? 'tight' : 'ok',
  };
}

function fuelBurnPerSec(plane) {
  if (plane.fuel <= 0) return 0;
  const leak = plane.damage > 0.35 ? (plane.damage - 0.35) * 0.0016 : 0;
  return 0.0015 + 0.0050 * clamp(plane.throttle, 0, 1) ** 2 + leak;
}

function collectWarnings(plane, mission, state) {
  const out = [];
  const add = (id, level, label) => out.push({ id, level, label });
  if (state.stalled) add('stall', 3, state.spin > 0.35 ? 'SPIN — NOSE DOWN' : 'STALL — NOSE DOWN');
  else if (plane.stall) add('buffet', 2, 'STALL WARNING');
  if (state.engine.starved) add('engine', 3, 'ENGINE OUT — GLIDE');
  else if (state.fuel.state === 'critical') add('fuel', 2, 'FUEL WON\'T MAKE THE ROUTE');
  else if (plane.fuel < 0.16 || state.fuel.state === 'tight') add('fuel', 1, 'FUEL LOW');
  if (state.wind.inShear && state.approach?.phase !== 'enroute') add('shear', 2, 'WINDSHEAR ON FINAL');
  if (plane.speed > AIRCRAFT.vneKt) add('vne', 2, 'OVERSPEED');
  if (!state.ground && state.aglFt < 220 && plane.verticalSpeed < -3.5
    && state.approach?.phase !== 'flare') add('terrain', 2, 'SINKING AT THE GROUND');
  if (plane.damage > 0.55) add('damage', 2, 'AIRFRAME HURT');
  else if (plane.damage > 0.25) add('damage', 1, 'DAMAGE — FLY GENTLY');
  const left = mission.route.duration - mission.elapsed;
  if (left < 60 && !mission.complete) add('night', left < 25 ? 2 : 1, 'THE LIGHT IS GOING');
  if (mission.combo >= 2 && mission.comboTimer < 6) add('combo', 0, 'COMBO FADING');
  return out.sort((a, b) => b.level - a.level);
}

/* ------------------------------------------------------------------ */
/* The autopilot the courier can lean on                               */
/* ------------------------------------------------------------------ */

/* A real, limited autopilot: it produces stick and throttle demands
 * and flies through the same aerodynamics you do, wind and all. It
 * holds a cruise height, descends for the village, climbs away while
 * a crate falls, and joins a proper final — then, once she's below
 * 185 ft above the strip, hands the aeroplane back, because the
 * landing is the part the log signs. Its objective is only ever the
 * next village or the runway, so it never climbs for a ring, and it
 * never touches the parcel winch either. */
export function autopilotControls(plane, mission, state) {
  const falling = state.parcel.status === 'falling';
  let target = currentObjective(mission, falling);
  let targetAlt; let targetKt = 88;
  state.autopilotMode = 'cruise';

  if (target.kind === 'delivery') {
    const dist = Math.hypot(target.x - plane.x, target.y - plane.y);
    const cruise = Math.max(920, target.elevation + 640);
    const dropAlt = target.elevation + 470;
    targetAlt = falling ? cruise : lerp(dropAlt, cruise, smoothstep(420, 950, dist));
    targetKt = dist < 600 ? 78 : 92;
    state.autopilotMode = falling ? 'climb-away' : dist < 650 ? 'drop-run' : 'cruise';
    if (!falling && dist < 800) {
      // The run lines up upwind of the pad, because the crate won't
      // fall straight. Sixty per cent of the drift is enough to make
      // the line a good one: the predictor shows what the wind will
      // still do, and the release itself — the timing that decides a
      // bullseye — was never the autopilot's to make. The rings above
      // this line it simply never visits.
      const fallSec = Math.max(2, (plane.altitude - target.elevation) / FT_PER_M / 20);
      target = { ...target, x: target.x - state.wind.xMs * fallSec * 0.6,
        y: target.y - state.wind.yMs * fallSec * 0.6 };
    }
  } else {
    const f = runwayFrame(mission.route);
    const track = state.approachTrack;
    const fix = { x: f.thresholdX - f.dirX * 900, y: f.thresholdY - f.dirY * 900 };
    const { along, cross } = runwayCoords(mission.route, plane.x, plane.y);
    if (!track.established
      && (Math.hypot(fix.x - plane.x, fix.y - plane.y) < 240
        || (along < -320 && Math.abs(cross) < 210))) track.established = true;
    if (!track.established && plane.altitude < f.elevation + 280
      && Math.abs(cross) < 500 && along > -500) {
      /* A missed approach climbs straight ahead first. Turning for
       * the fix at float height is how aeroplanes meet islands. */
      target = { ...target, x: f.cx + f.dirX * (along + 600),
        y: f.cy + f.dirY * (along + 600), name: 'GO-AROUND' };
      targetAlt = f.elevation + 430; targetKt = 84;
      state.autopilotMode = 'go-around';
    } else if (!track.established) {
      target = { ...target, x: fix.x, y: fix.y, name: 'APPROACH FIX' };
      targetAlt = f.elevation + 410; targetKt = 84;
      state.autopilotMode = 'joining';
    } else {
      /* Aim at a point on the centreline ahead of the aeroplane, not
       * at the threshold itself, so the intercept stays a gentle
       * correction instead of a swerve that steepens as you close. */
      const aimAlong = along + 310;   // always ahead, even over the strip
      target = {
        ...target,
        x: f.cx + f.dirX * aimAlong, y: f.cy + f.dirY * aimAlong,
      };
      targetAlt = state.approach?.glidepathFt ?? f.elevation + 300;
      targetKt = AIRCRAFT.vRefKt + 4;
      state.autopilotMode = 'final';
    }
  }

  const error = angleDelta(plane.heading, bearingTo(plane.x, plane.y, target.x, target.y));
  const bank = clamp(error / 16, -1, 1);
  const dAlt = targetAlt - plane.altitude;
  /* Pitch flies a climb rate, not a height error: on final the
     glidepath itself is falling at four metres a second, so a
     controller without that feedforward rides 150 ft high all the
     way to a very long landing. */
  const glideFeed = state.autopilotMode === 'final'
    ? -Math.max(24, state.groundSpeedKt / KT_PER_MS) * 0.101 : 0;
  let desiredVs = glideFeed + clamp((dAlt / FT_PER_M) / 11, -4.5, 5);
  if (plane.speed < 68) desiredVs = Math.min(desiredVs, 1.6);
  const pitch = clamp(desiredVs * 0.115 + (desiredVs - plane.verticalSpeed) * 0.17, -1, 1);
  // Throttle flies the speed and pays for the climb being asked for;
  // on a steep final that arithmetic correctly arrives at idle.
  const wanted = clamp(0.52 + (targetKt - plane.speed) * 0.028 + desiredVs * 0.045, 0.06, 0.97);
  return {
    bank, pitch,
    throttle: clamp((wanted - plane.throttle) * 4, -1, 1),
    target, targetAlt, targetKt,
  };
}

/* ------------------------------------------------------------------ */
/* Aerodynamics                                                        */
/* ------------------------------------------------------------------ */

/* The wing has to make lift equal to weight times the load factor,
 * and lift grows with speed squared — so the angle of attack it needs
 * is set by n/V², which is why a steep turn or a hard pull can stall
 * an aeroplane that's nowhere near its level stall speed. Past 16°
 * the flow lets go: lift collapses into sink, drag surges, the nose
 * and one wing drop, the controls go slack, and the buffet that
 * started as a warning becomes the whole airframe shaking. Recovery
 * needs the angle back under 13°, which in practice means the nose
 * goes down first and the throttle helps afterwards. */
function aerodynamics(plane, mission, state, controls, dt) {
  const events = [];
  const V = Math.max(18, plane.speed);
  const bankRad = rad(clamp(plane.bank, -55, 55));
  const pull = controls.pitch > 0
    ? controls.pitch * 0.6 * clamp((V - 38) / 58, 0, 1)
    : controls.pitch * 0.32;
  const n = clamp(1 / Math.max(0.45, Math.cos(bankRad)) + pull
    + noise1(state.clock * 2.2, 23) * state.wind.turbulence * 0.16, 0.2, 2.6);
  state.loadFactor = n;
  state.stallSpeedKt = AIRCRAFT.stallKt * Math.sqrt(Math.max(0.4, n))
    * (1 + plane.damage * 0.14);
  const liftDemand = n * (AIRCRAFT.stallKt * (1 + plane.damage * 0.14) / V) ** 2;
  state.aoa = 2 + 14.5 * Math.pow(liftDemand, 0.92);

  if (!state.stalled && state.aoa >= AIRCRAFT.stallAoa && !state.ground) {
    state.stalled = true;
    state.wingDrop = plane.bank !== 0 ? Math.sign(plane.bank) : (noise1(state.clock, 31) > 0 ? 1 : -1);
    events.push({ type: 'stall' });
  } else if (state.stalled && state.aoa < AIRCRAFT.recoverAoa) {
    state.stalled = false;
    events.push({ type: 'stall-recovery' });
  }
  const depthTarget = state.stalled ? clamp((state.aoa - 13) / 7, 0.25, 1) : 0;
  state.stallDepth += (depthTarget - state.stallDepth) * Math.min(1, dt * 3.2);
  state.buffet = clamp(Math.max(
    clamp((state.aoa - 12.4) / 3.6, 0, 1),
    clamp((plane.speed - AIRCRAFT.vneKt + 6) / 16, 0, 0.8),
  ) + state.wind.turbulence * 0.12, 0, 1);
  plane.stall = state.stalled || state.aoa >= AIRCRAFT.warnAoa;

  /* An incipient spin is a stall somebody held through a turn. It
   * builds rather than switches on, and the same nose-down that
   * breaks the stall breaks it. */
  const spinTarget = state.stallDepth > 0.55 && Math.abs(plane.bank) > 20 ? 1 : 0;
  state.spin = clamp(state.spin + (spinTarget ? dt * 0.55 : -dt * 1.4), 0, 1);

  state.controlAuthority = clamp(clamp(V / 72, 0.42, 1)
    * (1 - state.stallDepth * 0.68) * (1 - plane.damage * 0.3), 0.12, 1);

  /* Engine: spool lag, damage, and a sputter on the last of the fuel
   * before it quits outright. */
  const eng = state.engine;
  eng.starved = plane.fuel <= 0;
  const demanded = eng.starved ? 0 : clamp(plane.throttle, 0, 1);
  eng.rpm += (demanded - eng.rpm) * Math.min(1, dt * (eng.starved ? 0.8 : 2.4));
  eng.sputter = !eng.starved && plane.fuel < 0.045
    ? clamp(0.5 + noise1(state.clock * 7, 41), 0, 1) : 0;
  eng.power = eng.rpm * (1 - Math.max(0, plane.damage - 0.45) * 0.7)
    * (1 - eng.sputter * 0.55);

  /* Energy. Thrust minus drag accelerates the aeroplane; climbing
   * spends that acceleration at g·(climb/speed), which is the whole
   * reason a greedy climb ends in a stall and a dive always pays the
   * speed back. Drag carries its induced part, so slow and banked is
   * expensive in exactly the corner where you can least afford it. */
  const thrust = 22 * eng.power * (1 - 0.40 * V / 140);
  const parasite = 0.00105 * V * V * (1 + plane.damage * 0.55);
  const induced = 5200 * n * n / (V * V);
  const stallDrag = state.stallDepth * 7 + state.spin * 4;
  const airMs = V / KT_PER_MS;
  const gravityKt = G * (plane.verticalSpeed / Math.max(12, airMs)) * KT_PER_MS;
  plane.speed = clamp(plane.speed
    + (thrust - parasite - induced - stallDrag - gravityKt) * dt, 24, 152);

  /* Flight path follows the nose, limited by what the wing can hold,
   * plus whatever the air itself is doing — ridge lift, sink, the
   * shear's downdraft. A stalled wing adds its own descent no matter
   * where the nose points. */
  const liftOk = clamp(1 - state.stallDepth * 0.85, 0.1, 1);
  const wantedVs = Math.sin(rad(plane.pitch)) * airMs * 0.72 * liftOk
    + state.verticalAirMs
    - state.stallDepth * 8.5 - state.spin * 6
    - (eng.starved ? 1.2 : 0);
  plane.verticalSpeed += (wantedVs - plane.verticalSpeed) * Math.min(1, dt * 1.9);
  plane.altitude += plane.verticalSpeed * FT_PER_M * dt;

  /* Turn: g·tan(bank)/V, boosted for the compressed chart, slack
   * when stalled — except the spin, which turns you whether you
   * asked or not. Damage pulls a wing down the whole time. */
  const turnDeg = deg(G * Math.tan(bankRad) / Math.max(14, airMs)) * 1.65
    * (1 - state.stallDepth * 0.55)
    + state.spin * state.wingDrop * 42;
  plane.heading = (plane.heading + turnDeg * dt + 360) % 360;
  if (state.stallDepth > 0.05) {
    plane.pitch -= state.stallDepth * dt * 9;
    plane.bank += state.wingDrop * state.stallDepth * dt * 13;
  }
  plane.bank += plane.damage * dt * 1.6;      // the bent wing, always asking

  /* Buffet and turbulence you can see: a disturbance offset whose
   * change is applied to the attitude, so the renderer shakes because
   * the aeroplane is shaking, not because a drawing call faked it. */
  const t = state.clock;
  const turbBank = noise1(t * 1.4, 53) * state.wind.turbulence * 4.5
    + Math.sin(t * 23) * state.buffet * 2.6 + Math.sin(t * 37.7) * state.buffet * 1.2;
  const turbPitch = noise1(t * 1.9, 61) * state.wind.turbulence * 2.2
    + Math.sin(t * 27.3) * state.buffet * 1.4;
  plane.bank += turbBank - state.disturb.bank;
  plane.pitch += turbPitch - state.disturb.pitch;
  state.disturb.bank = turbBank; state.disturb.pitch = turbPitch;
  state.shake = {
    x: Math.sin(t * 47) * state.buffet * 3 + noise1(t * 3, 71) * state.wind.turbulence,
    y: Math.sin(t * 53.3) * state.buffet * 4 + noise1(t * 3.7, 73) * state.wind.turbulence * 1.4,
    roll: turbBank,
  };

  /* Ground track is air plus wind, always. */
  const h = rad(plane.heading);
  const vMs = plane.speed / KT_PER_MS;
  plane.x = clamp(plane.x + (Math.sin(h) * vMs + state.wind.xMs) * dt, -300, MAP_W_M + 300);
  plane.y = clamp(plane.y + (-Math.cos(h) * vMs + state.wind.yMs) * dt, -300, MAP_H_M + 300);
  plane.altitude = Math.min(plane.altitude, 4200);

  /* The airframe keeps accounts. Overspeed and over-G don't explode
   * the aeroplane; they bend it a little at a time, and the bent
   * aeroplane stalls sooner, drags more, leaks, and pulls a wing. */
  let wear = 0;
  if (plane.speed > AIRCRAFT.vneKt) wear += (plane.speed - AIRCRAFT.vneKt) * 0.0016;
  if (n > AIRCRAFT.maxG) wear += (n - AIRCRAFT.maxG) * 0.05;
  if (state.spin > 0.6) wear += 0.006;
  if (wear) plane.damage = clamp(plane.damage + wear * dt, 0, 1);
  return events;
}

/* ------------------------------------------------------------------ */
/* Parcels                                                             */
/* ------------------------------------------------------------------ */

/* A crate leaves with the aeroplane's ground velocity, falls fast
 * until the canopy blooms, then drifts with whatever wind it falls
 * through — the live wind, gusting, which is why a drop from 1,300 ft
 * is a wager and a drop from 400 ft is a skill. The predictor runs
 * the same integration on the current wind, so the RELEASE cue is
 * honest about the throw and the drift it knows about, and the gust
 * it doesn't is the game. */
function parcelStep(p, wind, dt, route) {
  p.age += dt;
  const canopy = p.age > 0.7;
  const terminal = canopy ? 26 : 58;
  p.vz += (-G + G * (Math.abs(p.vz) / terminal) ** 2 * Math.sign(-p.vz || 1)) * dt;
  if (p.vz < -terminal * 1.15) p.vz = -terminal * 1.15;
  const tau = canopy ? 1.15 : 2.6;
  const k = 1 - Math.exp(-dt / tau);
  p.vx += (wind.xMs - p.vx) * k;
  p.vy += (wind.yMs - p.vy) * k;
  p.x += p.vx * dt; p.y += p.vy * dt; p.altM += p.vz * dt;
  return p.altM <= terrainHeightAt(p.x, p.y, route) / FT_PER_M;
}

function parcelFromPlane(plane, state) {
  const h = rad(plane.heading);
  const vMs = plane.speed / KT_PER_MS;
  return {
    status: 'falling', x: plane.x, y: plane.y,
    altM: plane.altitude / FT_PER_M,
    vx: Math.sin(h) * vMs + state.wind.xMs,
    vy: -Math.cos(h) * vMs + state.wind.yMs,
    vz: plane.verticalSpeed, age: 0, timer: 0,
  };
}

export function predictDrop(plane, mission, state) {
  const target = currentObjective(mission);
  if (target.kind !== 'delivery') return null;
  const p = parcelFromPlane(plane, state);
  let seconds = 0;
  while (seconds < 30 && !parcelStep(p, state.wind, 0.08, mission.route)) seconds += 0.08;
  const missM = Math.hypot(p.x - target.x, p.y - target.y);
  const distM = Math.hypot(target.x - plane.x, target.y - plane.y);
  /* "Now" means the predicted crate lands well inside the village;
   * the window is generous at low height and a knife-edge from high
   * up, because the fall — and the weather in it — is longer. */
  return {
    target: target.name, distanceM: distM, predictedMissM: missM,
    fallSec: seconds, impactX: p.x, impactY: p.y,
    window: missM <= 50 ? 'now' : missM <= DELIVERY_RADIUS_M ? 'close'
      : distM < 900 ? 'line-up' : 'far',
    aglFt: plane.altitude - target.elevation,
  };
}

export function releaseParcel(plane, mission, state) {
  if (state.ground) return { type: 'release-denied', reason: 'ON THE GROUND' };
  if (state.parcel.status === 'falling') return { type: 'release-denied', reason: 'A CRATE IS ALREADY AWAY' };
  if (state.parcel.status !== 'armed') return { type: 'release-denied', reason: 'THE WINCH IS STILL RE-ARMING' };
  if (allDelivered(mission)) return { type: 'release-denied', reason: 'THE HOLD IS EMPTY — GO HOME' };
  if (state.aglFt < 70) return { type: 'release-denied', reason: 'TOO LOW FOR THE CANOPY' };
  state.parcel = parcelFromPlane(plane, state);
  state.attemptsHere++;
  mission.attempts++;
  plane.parcel = false;
  return {
    type: 'release', x: 0.5, y: 0.63,
    target: mission.route.deliveries[mission.deliveries][0],
    predictedMissM: state.drop?.predictedMissM ?? null,
  };
}

function updateParcel(plane, mission, state, dt, events) {
  const p = state.parcel;
  if (p.status === 'winching') {
    p.timer -= dt;
    if (p.timer <= 0 && !allDelivered(mission)) {
      p.status = 'armed'; plane.parcel = true;
      events.push({ type: 'parcel-armed' });
    }
    return;
  }
  if (p.status !== 'falling') return;
  /* The crate falls through the wind where it is, not where the
   * aeroplane went — a cheap second weather sample at the crate. */
  const probe = { x: p.x, y: p.y, altitude: p.altM * FT_PER_M, heading: plane.heading };
  const saved = { ...state.wind };
  updateWind(state, mission.elapsed, probe, mission);
  const crateWind = { xMs: state.wind.xMs, yMs: state.wind.yMs };
  state.wind = saved;
  if (!parcelStep(p, crateWind, dt, mission.route)) return;

  const target = currentObjective(mission);
  const missM = Math.hypot(p.x - target.x, p.y - target.y);
  p.status = 'winching';
  if (missM <= DELIVERY_RADIUS_M) {
    const entry = deliverParcel(mission, { missM, attemptsHere: state.attemptsHere });
    state.attemptsHere = 0;
    p.timer = 3;
    events.push({
      type: 'delivery-hit', x: 0.79, y: 0.715, missM, entry,
      allDone: allDelivered(mission),
    });
    if (allDelivered(mission)) { p.status = 'empty'; plane.parcel = false; }
  } else {
    recordMiss(mission, missM);
    p.timer = 7;               // a spare crate, and the go-around to use it
    mission.goArounds++;
    events.push({ type: 'delivery-miss', missM, target: target.name });
  }
}

/* ------------------------------------------------------------------ */
/* Rings, contact and the landing                                      */
/* ------------------------------------------------------------------ */

function checkRings(plane, mission, state, events) {
  if (state.ground || !state.prev || plane.speed < 48) return;
  mission.route.rings.forEach(([cx, cy, altFt], i) => {
    if (state.ringsTaken[i]) return;
    const c = chartToWorld([cx, cy]);
    const ax = state.prev.x; const ay = state.prev.y;
    const dx = plane.x - ax; const dy = plane.y - ay;
    const len2 = dx * dx + dy * dy || 1;
    const rawT = ((c.x - ax) * dx + (c.y - ay) * dy) / len2;
    /* Only the substep that contains the closest approach can score
     * the gate. v36 QA flew dead through a ring's centre and got
     * quality 0.00, "CLIPPED THE RING", 247 points — the same award
     * as a pass 100 m wide — because the old test fired on the first
     * substep inside the ellipsoid, which is by construction its
     * edge, where the error is always about 1. Every live ring was
     * a clip; only the replayed screenshot flights, which hand
     * passRing() a quality directly, ever saw a good one. Waiting
     * for the segment whose interior holds the closest point costs
     * nothing in timing — that segment is the pass itself — and the
     * error there is the one the pilot actually flew. A turn can
     * produce another closest approach later, so a wide first pass
     * doesn't spend the ring. */
    if (rawT < 0 || rawT > 1) return;
    const t = rawT;
    const horizM = Math.hypot(c.x - (ax + dx * t), c.y - (ay + dy * t));
    const altError = Math.abs(altFt - lerp(state.prev.altitude, plane.altitude, t));
    /* The gate is an ellipsoid the flight path has to pierce: 150 m
     * either side of the centre, 260 ft above or below it, quality
     * from how central the piercing was. A segment test, not a point
     * test, so a fast pass can't step over the gate between frames. */
    const error = Math.hypot(horizM / 150, altError / 260);
    if (error <= 1) {
      state.ringsTaken[i] = true;
      const quality = clamp(1 - error, 0, 1);
      const points = passRing(mission, quality, i);
      events.push({ type: 'ring', quality, points, ring: i, x: 0.55, y: 0.40 });
    }
  });
}

/* Graded on what a check pilot would write down: the sink at contact,
 * the speed, where on the strip and how far off its centreline, the
 * track against the strip, the bank, and whether the approach that
 * produced it was stable or salvaged. Pure, so the tests can land the
 * aeroplane a hundred ways without flying any of them. */
export function gradeLanding(m) {
  const band = (v, good, bad) => clamp(1 - (Math.abs(v) - good) / (bad - good), 0, 1);
  const parts = {
    sink: band(m.sinkMs, 0.7, 3.6),
    speed: band(m.speedKt - 62, 4, 20),
    centreline: band(m.crossM, 6, 48),
    touchdown: band(m.alongM + 95, 42, 205),
    alignment: band(m.trackErrorDeg, 4, 22),
    bank: band(m.bankDeg, 4, 18),
    stability: clamp(m.stableFraction ?? 1, 0, 1),
  };
  const quality = clamp(
    parts.sink * 0.30 + parts.speed * 0.18 + parts.centreline * 0.15
    + parts.touchdown * 0.14 + parts.alignment * 0.10 + parts.bank * 0.06
    + parts.stability * 0.07 - (m.bounces || 0) * 0.16, 0, 1);
  const grade = quality >= 0.90 ? 'S' : quality >= 0.78 ? 'A'
    : quality >= 0.62 ? 'B' : quality >= 0.45 ? 'C' : 'D';
  const label = { S: 'GREASER', A: 'SMOOTH ARRIVAL', B: 'SAFE LANDING', C: 'FIRM ARRIVAL', D: 'THE STRIP CAUGHT YOU' }[grade];
  return { quality, grade, label, parts, ...m };
}

function beginGround(plane, state, kind, surfaceFt, events, extra = {}) {
  state.ground = { kind, phase: 'rollout', timer: 0, surfaceFt, ...extra };
  state.stalled = false; state.stallDepth = 0; state.spin = 0;
  plane.stall = false; plane.grounded = true;
  plane.altitude = surfaceFt; plane.verticalSpeed = 0;
  plane.pitch = Math.min(plane.pitch, 4);
  events.push({ type: kind === 'water' ? 'splashdown' : 'touchdown', x: 0.5, y: 0.77, ...extra });
}

/* Contact is where all the systems present their bill at once. The
 * strip forgives a bounce; the sea forgives a proper alighting,
 * because this is a seaplane and the floats are there for a reason;
 * an island forgives nothing. Landing before the route is done isn't
 * a mistake either — it's a fuel stop, priced in minutes. */
function checkContact(plane, mission, state, events) {
  if (state.ground || plane.verticalSpeed > 0.5) return;
  updateTrack(plane, state);
  const terrain = terrainHeightAt(plane.x, plane.y, mission.route);
  if (plane.altitude > terrain + 2) return;
  const sink = Math.max(0, -plane.verticalSpeed);
  const { along, cross, frame } = runwayCoords(mission.route, plane.x, plane.y);
  const onStrip = Math.abs(along) <= AIRCRAFT.stripLengthM / 2 + 25
    && Math.abs(cross) <= AIRCRAFT.stripHalfWidthM;

  if (onStrip) {
    const trackError = angleDelta(state.trackDeg, RUNWAY_HEADING);
    const violent = sink > 7 || Math.abs(plane.bank) > 30 || Math.abs(trackError) > 55;
    if (violent) {
      plane.damage = clamp(plane.damage + 0.75, 0, 1);
      failMission(mission, 'airframe', 'THE STRIP ARRIVAL BROKE HER');
      state.crashed = true;
      events.push({ type: 'crash', reason: 'airframe', x: 0.5, y: 0.77 });
      return;
    }
    if ((sink > 4.0 || plane.speed > 94) && state.bounces < 2) {
      state.bounces++;
      plane.damage = clamp(plane.damage + 0.10 + sink * 0.02, 0, 1);
      plane.altitude = frame.elevation + 26;
      plane.verticalSpeed = 2.4;
      plane.speed = Math.max(52, plane.speed - 7);
      missOpportunity(mission);
      events.push({ type: 'bounce', bounces: state.bounces, sinkMs: sink });
      return;
    }
    plane.damage = clamp(plane.damage + Math.max(0, sink - 2.2) * 0.07, 0, 1);
    const graded = gradeLanding({
      sinkMs: sink, speedKt: plane.speed, crossM: cross, alongM: along,
      trackErrorDeg: trackError, bankDeg: plane.bank, bounces: state.bounces,
      stableFraction: state.approach?.stableFraction ?? 1,
      crosswindKt: state.approach?.crosswindKt ?? 0,
    });
    state.landing = true;
    beginGround(plane, state, 'runway', frame.elevation, events, { graded });
    if (allDelivered(mission)) {
      scoreLanding(mission, graded);
      events.push({ type: 'landing', quality: graded.quality, graded });
    } else {
      events.push({ type: 'fuel-stop-arrival', graded });
    }
    return;
  }

  if (terrain < 55) {                       // open water, or a beach
    const gentle = sink <= 3.2 && plane.speed <= 84 && Math.abs(plane.bank) <= 16;
    if (gentle) {
      plane.damage = clamp(plane.damage + Math.max(0, sink - 1.8) * 0.05, 0, 1);
      beginGround(plane, state, 'water', 0, events, { sinkMs: sink });
      return;
    }
    plane.damage = clamp(plane.damage + 0.32 + sink * 0.07
      + Math.max(0, plane.speed - 84) * 0.006, 0, 1);
    if (sink > 5.5 || plane.damage >= 0.78) {
      failMission(mission, plane.fuel <= 0 ? 'fuel' : 'water',
        plane.fuel <= 0 ? 'DRY TANKS, HARD SEA' : 'THE SEA TOOK THAT ONE PERSONALLY');
      state.crashed = true;
      events.push({ type: 'crash', reason: mission.failReason, x: 0.5, y: 0.77 });
    } else {
      plane.altitude = 40; plane.verticalSpeed = 2.0;
      plane.speed = Math.max(54, plane.speed - 12);
      missOpportunity(mission, 2);
      events.push({ type: 'skip', sinkMs: sink, damage: plane.damage, x: 0.5, y: 0.77 });
    }
    return;
  }

  plane.damage = 1;
  failMission(mission, 'terrain', 'THE ISLAND WAS HIGHER THAN THE FLIGHT');
  state.crashed = true;
  events.push({ type: 'crash', reason: 'terrain', x: 0.5, y: 0.77 });
}

/* Rollout, service and departure. The aeroplane decelerates along its
 * track, and what happens at walking pace depends on why it's down:
 * the log gets signed, the harbour crew refuel and patch her, or a
 * seaplane on the sea waits for its pilot to ask for the takeoff. */
function updateGround(plane, mission, state, dt, events) {
  const g = state.ground;
  const h = rad(plane.heading);
  const vMs = plane.speed / KT_PER_MS;
  plane.x += Math.sin(h) * vMs * dt;
  plane.y += -Math.cos(h) * vMs * dt;
  plane.altitude = g.surfaceFt;
  plane.bank += (0 - plane.bank) * Math.min(1, dt * 2.5);
  plane.propPhase = (plane.propPhase + dt * (3 + state.engine.rpm * 22)) % (Math.PI * 2);

  if (g.phase === 'rollout') {
    state.engine.rpm += ((plane.fuel > 0 ? 0.18 : 0) - state.engine.rpm) * dt * 1.5;
    plane.throttle = Math.max(0.1, plane.throttle - dt * 0.5);
    plane.speed = Math.max(0, plane.speed - (g.kind === 'water' ? 7.5 : 9.5) * dt);
    if (plane.speed > 7) return;
    plane.speed = 0;
    if (g.kind === 'runway' && allDelivered(mission)) {
      g.phase = 'signed';
      finishMission(mission, plane);
      events.push({ type: 'mission-complete', graded: g.graded });
    } else if (g.kind === 'runway') {
      g.phase = 'service'; g.timer = 4.5;
      mission.fuelStops++;
      mission.elapsed += 25;       // hoses, crates, and the harbour gossip
      events.push({ type: 'service-start' });
    } else if (plane.fuel <= 0) {
      failMission(mission, 'fuel', 'AFLOAT, DRY, AND WAITING FOR THE TOW');
      events.push({ type: 'crash', reason: 'fuel', x: 0.5, y: 0.77 });
    } else {
      g.phase = 'floating';
      events.push({ type: 'floating' });
    }
    return;
  }
  if (g.phase === 'service') {
    g.timer -= dt;
    plane.fuel = Math.min(0.92, plane.fuel + dt * 0.16);
    plane.damage = Math.max(0.05, plane.damage - dt * 0.05);
    if (g.timer > 0) return;
    if (state.parcel.status === 'winching') { state.parcel.status = 'armed'; plane.parcel = true; }
    events.push({ type: 'service-done', fuel: plane.fuel, damage: plane.damage });
    beginTakeoff(plane, mission, state, events);
    return;
  }
  if (g.phase === 'takeoff') {
    plane.throttle = Math.min(1, plane.throttle + dt * 0.8);
    state.engine.rpm += (1 - state.engine.rpm) * dt * 2;
    plane.speed += (g.kind === 'water' ? 6.2 : 8.5) * (1 - plane.damage * 0.3) * dt;
    plane.pitch += ((plane.speed > 50 ? 8 : 2) - plane.pitch) * dt * 1.6;
    if (plane.speed >= 63) {
      const kind = g.kind;
      state.ground = null;
      state.bounces = 0; state.landing = false;
      state.approachTrack = { time: 0, stableTime: 0, established: false, handedBack: false };
      plane.grounded = false;
      plane.verticalSpeed = 2.6;
      plane.altitude = g.surfaceFt + 14;
      plane.autopilot = true;      // climb away hands-off; touch a key to take her
      events.push({ type: 'takeoff', kind });
    }
  }
}

export function beginTakeoff(plane, mission, state, events = []) {
  if (mission.failed || mission.complete) return null;
  if (!state.ground || !['floating', 'service'].includes(state.ground.phase)) return null;
  if (plane.fuel <= 0) return null;
  state.ground.phase = 'takeoff';
  /* A strip departure turns to the strip heading; the sea lets you
   * leave the way you're pointing, which is its one kindness. */
  if (state.ground.kind === 'runway') plane.heading = RUNWAY_HEADING;
  events.push({ type: 'takeoff-roll', kind: state.ground.kind });
  return state.ground;
}

/* ------------------------------------------------------------------ */
/* The step the main loop calls                                        */
/* ------------------------------------------------------------------ */

export function stepFlight(plane, mission, state, controls, dt) {
  const events = [];
  let left = Math.min(dt, 0.1);
  while (left > 0.0001) {
    const h = Math.min(left, 1 / 60);
    left -= h;
    substep(plane, mission, state, controls, h, events);
    if (mission.failed || mission.complete) break;
  }
  refreshDerived(plane, mission, state);
  if (events.length) state.lastEvent = events[events.length - 1];
  return events;
}

function substep(plane, mission, state, controls, dt, events) {
  state.clock += dt;
  state.prev = { x: plane.x, y: plane.y, altitude: plane.altitude };
  if (updateCombo(mission, dt) === 'decay') {
    events.push({ type: 'combo-decay', combo: mission.combo });
  }

  /* The daylight deadline, with a warning while there's still a
   * decision to make about it. */
  const lightLeft = mission.route.duration - mission.elapsed;
  if (lightLeft < 60 && !state.warned.night) {
    state.warned.night = true;
    events.push({ type: 'night-warning', secondsLeft: lightLeft });
  }
  /* v48 QA: service and the takeoff roll belong to the deadline too.
   * The rollout that signs the log stays exempt — she was down in
   * time — but a fuel stop whose twenty-five seconds of gossip ran
   * past dark used to refuel, roll, lift off at fourteen feet and
   * only then discover the festival, which reads as a bug rather
   * than a deadline. The harbour crew now says so on the ground. */
  if (lightLeft <= 0 && (!state.ground
    || ['floating', 'service', 'takeoff'].includes(state.ground.phase))) {
    mission.elapsed = mission.route.duration;
    failMission(mission, 'night', state.ground?.phase === 'floating'
      ? 'AFLOAT WHEN THE FESTIVAL LIT'
      : state.ground ? 'STILL ON THE GROUND WHEN THE FESTIVAL LIT' : '');
    events.push({ type: 'crash', reason: 'night' });
    return;
  }

  if (state.ground) {
    updateGround(plane, mission, state, dt, events);
    updateParcel(plane, mission, state, dt, events);
    return;
  }

  let stick = controls;
  if (plane.autopilot) {
    mission.autopilotSeconds += dt;
    stick = autopilotControls(plane, mission, state);
    const f = runwayFrame(mission.route);
    if (state.autopilotMode === 'final' && !state.approachTrack.handedBack
      && plane.altitude < f.elevation + 185) {
      state.approachTrack.handedBack = true;
      plane.autopilot = false;
      stick = controls;
      events.push({ type: 'autopilot-off', reason: 'final' });
    }
  }

  /* The stick moves the attitude, scaled by how much air the surfaces
   * have; everything else flightDynamics touched belongs to this file
   * and is put back before the aerodynamics run. */
  const keep = {
    speed: plane.speed, altitude: plane.altitude, heading: plane.heading,
    verticalSpeed: plane.verticalSpeed, fuel: plane.fuel, stall: plane.stall,
  };
  const bank0 = plane.bank; const pitch0 = plane.pitch;
  flightDynamics(plane, stick, dt);
  Object.assign(plane, keep);
  const authority = state.controlAuthority;
  plane.bank = bank0 + (plane.bank - bank0) * authority;
  plane.pitch = pitch0 + (plane.pitch - pitch0) * authority;
  if (controls.throttleSet != null && !plane.autopilot) {
    plane.throttle = clamp(controls.throttleSet, 0, 1);
  }

  updateWind(state, mission.elapsed, plane, mission);
  if (state.wind.inShear && !state.warned.shear && allDelivered(mission)) {
    state.warned.shear = true;
    events.push({ type: 'shear', shearKt: state.wind.shearKt });
  }
  events.push(...aerodynamics(plane, mission, state, stick, dt));

  /* Fuel, with the warnings tied to the projection as well as the
   * needle — "won't make the route" arrives while a fuel stop is
   * still a choice. */
  const before = plane.fuel;
  const burnNow = fuelBurnPerSec(plane);
  state.burnAvg = state.burnAvg === null ? burnNow
    : lerp(state.burnAvg, burnNow, 1 - Math.exp(-dt / 14));
  plane.fuel = Math.max(0, plane.fuel - burnNow * dt);
  if (before > 0.25 && plane.fuel <= 0.25) events.push({ type: 'fuel-low' });
  if (before > 0.1 && plane.fuel <= 0.1) events.push({ type: 'fuel-critical' });
  if (before > 0 && plane.fuel <= 0) {
    events.push({ type: 'fuel-empty' });
    plane.autopilot = false;       // the glide is yours to judge
  }
  if (state.fuel.state === 'critical' && !state.warned.fuelPlan && plane.fuel > 0.1) {
    state.warned.fuelPlan = true;
    events.push({ type: 'fuel-plan', reserveSec: state.fuel.reserveSec });
  }
  if (plane.damage >= 1) {
    failMission(mission, 'airframe');
    state.crashed = true;
    events.push({ type: 'crash', reason: 'airframe' });
    return;
  }

  /* Approach stability is sampled, not remembered fondly: the grader
   * reads the fraction of the last stretch that was actually stable. */
  if (allDelivered(mission) && state.approach?.distanceM < 950) {
    const t = state.approachTrack;
    t.time += dt;
    const a = state.approach;
    if (Math.abs(a.crossM) < 90 && Math.abs(a.deviationFt) < 200
      && plane.speed > 54 && plane.speed < 82 && Math.abs(plane.bank) < 16
      && plane.verticalSpeed > -4.5) t.stableTime += dt;
  }

  if (allDelivered(mission) && state.approachTrack.established
    && (state.approach?.alongM ?? 0) > 240) {
    /* Past the far end still flying is a go-around, not a failure:
       the circuit opens again, and the fuel and the clock charge
       what they charge. */
    state.approachTrack = { time: 0, stableTime: 0, established: false, handedBack: false };
    state.bounces = 0;
    mission.goArounds++;
    events.push({ type: 'go-around' });
  }
  checkRings(plane, mission, state, events);
  updateParcel(plane, mission, state, dt, events);
  checkContact(plane, mission, state, events);
}

/* The tow home. Deliveries already made stay made — the villages
 * don't give the mail back — but the clock, the tanks and the bent
 * airframe all remember, and a route finished after a tow will not be
 * pretending it was clean. */
export function recoverAtHarbour(plane, mission, state) {
  const home = chartToWorld(HOME);
  mission.recoveries++;
  mission.elapsed += 50;
  mission.failed = false;
  mission.failReason = '';
  mission.combo = 0; mission.comboTimer = 0;
  plane.x = home.x; plane.y = home.y;
  plane.altitude = 560; plane.speed = 74; plane.throttle = 0.68;
  plane.bank = 0; plane.pitch = 3; plane.verticalSpeed = 1.2;
  plane.fuel = Math.max(plane.fuel, 0.55);
  plane.damage = Math.min(plane.damage, 0.45);
  plane.grounded = false; plane.autopilot = true;
  const target = currentObjective(mission);
  plane.heading = bearingTo(home.x, home.y, target.x, target.y);
  state.ground = null; state.crashed = false; state.landing = false;
  state.stalled = false; state.stallDepth = 0; state.spin = 0; state.bounces = 0;
  state.approachTrack = { time: 0, stableTime: 0, established: false, handedBack: false };
  state.warned.shear = false;
  if (!allDelivered(mission)) { state.parcel.status = 'armed'; plane.parcel = true; }
  refreshDerived(plane, mission, state);
  return plane;
}

/* Scene honesty for the renderer: the ring world appears when a gate
 * is genuinely close, the landing world when the strip is, with
 * hysteresis so neither flickers at the boundary. */
export function sceneForFlight(state, mission, baseScene, currentScene) {
  const approachDist = state.approach?.distanceM ?? 9999;
  if (allDelivered(mission) && approachDist < (currentScene === 'landing' ? 1250 : 1020)) {
    return 'landing';
  }
  if (state.ground?.kind === 'runway') return 'landing';
  const ringDist = state.ringNav?.distanceM ?? 9999;
  if (!state.ground && ringDist < (currentScene === 'ring' ? 580 : 450)
    && Math.abs(state.ringNav?.altitudeErrorFt ?? 999) < 520) return 'ring';
  return baseScene;
}

/* The aerodynamic readings for an aeroplane that isn't being stepped —
 * a staged screenshot, a briefing backdrop. Same lift-demand
 * arithmetic as the live model, minus the pull nobody is making, so a
 * frozen frame's buffet and stall margin are the ones that speed and
 * bank would really produce. */
export function primeAero(plane, state) {
  const n = 1 / Math.max(0.45, Math.cos(rad(clamp(plane.bank, -55, 55))));
  state.loadFactor = n;
  state.stallSpeedKt = AIRCRAFT.stallKt * Math.sqrt(n) * (1 + plane.damage * 0.14);
  const demand = n * (AIRCRAFT.stallKt * (1 + plane.damage * 0.14)
    / Math.max(18, plane.speed)) ** 2;
  state.aoa = 2 + 14.5 * Math.pow(demand, 0.92);
  state.buffet = clamp((state.aoa - 12.4) / 3.6, 0, 1);
  state.engine.rpm = plane.throttle;
  state.engine.power = plane.throttle;
  plane.stall = state.aoa >= AIRCRAFT.warnAoa;
  return state;
}
