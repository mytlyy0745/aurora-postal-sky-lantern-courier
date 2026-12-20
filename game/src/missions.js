/* Courier routes, scoring and the flight log.
 *
 * A route is data the rest of the game is obliged to respect: physics.js
 * flies the aeroplane between these coordinates in metres, the weather
 * here decides how hard that is, and the pars below were measured off
 * the actual leg distances rather than picked for how they looked on a
 * card. The Dawn Run is the longest line on the chart (7.5 km, five
 * stops, one big reversal), so it gets the longest par; the Volcano
 * Final is barely half the distance and still the hard one, because
 * its wind, ridge sink and low shear do the work the mileage doesn't.
 *
 * Scoring keeps one invariant everywhere: mission.score is always the
 * sum of mission.breakdown. Combo multipliers are applied before a
 * figure reaches either place, misses cost combo and time instead of
 * quietly docking points, and the results ledger can therefore show
 * its own arithmetic without lying. */
import { clamp, formatTime } from './palette.js';

/* The systems first, the tables they read further down: this file
 * is ordered so its opening declarations are the work it does. */

export function deliverParcel(mission, result = {}) {
  if (allDelivered(mission)) return null;
  const stop = mission.route.deliveries[mission.deliveries];
  const missM = result.missM ?? 0;
  const attemptsHere = result.attemptsHere ?? 1;
  const accuracy = clamp(1 - missM / DELIVERY_RADIUS_M, 0, 1);
  bumpCombo(mission);
  const retryFactor = Math.max(0.55, 1 - (attemptsHere - 1) * 0.18);
  const base = 350 + 650 * Math.pow(accuracy, 1.25) * retryFactor;
  const grade = deliveryGrade(missM);
  const points = addScore(
    mission, base * comboMultiplier(mission),
    `${grade}  ·  ${stop[0].toUpperCase()}${comboTag(mission)}`, 'mail',
  );
  const entry = {
    name: stop[0], missM: Math.round(missM), accuracy, grade,
    points, attempts: attemptsHere, at: mission.elapsed,
  };
  mission.deliveryLog[mission.deliveries] = entry;
  mission.deliveries++;
  return entry;
}

export function passRing(mission, quality = 1, ringIndex = mission.ringCount) {
  const q = clamp(quality, 0, 1);
  mission.ringCount++;
  bumpCombo(mission);
  /* v67: the sky holds a built gate in every camera now, so the
     log names the gate and keeps the verdict as its detail --
     "GOLDEN RING" over two masts and a red beam was the last
     place the words disagreed with the painting. */
  const word = `LANTERN GATE  ·  ${q > 0.82 ? 'PERFECT' : q > 0.5 ? 'CLEAN' : 'CLIPPED'}`;
  const points = addScore(
    mission, (220 + 520 * q) * comboMultiplier(mission),
    `${word}${comboTag(mission)}`, 'rings',
  );
  mission.ringLog.push({ ring: ringIndex, quality: q, points, at: mission.elapsed });
  return points;
}

/* The landing arrives already graded by physics.gradeLanding(); this
 * file only decides what the grade is worth and writes it in the log. */
export function scoreLanding(mission, graded) {
  const g = typeof graded === 'number'
    ? { quality: clamp(graded, 0, 1), grade: graded > 0.8 ? 'A' : 'B', label: 'SAFE LANDING' }
    : graded;
  mission.landings++;
  const points = addScore(mission, landingPoints(g.quality), `${g.label}  ·  GRADE ${g.grade}`, 'landing');
  mission.landing = { ...g, points, at: mission.elapsed };
  return points;
}

/* Three stars, three different virtues, because a single score
 * threshold would let a fast sloppy run buy all of them: finish the
 * route, beat the par the briefing printed, and fly it cleanly —
 * accurate crates, an aeroplane that doesn't need the workshop, and a
 * landing worth signing. finishMission needs the aeroplane for that
 * last judgement, and for the fuel-reserve money. */
export function finishMission(mission, plane = null) {
  if (mission.complete) return mission;
  mission.complete = true;
  const pace = mission.route.par - mission.elapsed;
  if (pace > 0) addScore(mission, pace * TIME_POINTS_PER_SEC, '', 'time');
  const fuel = plane ? clamp(plane.fuel, 0, 1) : 0.3;
  const damage = plane ? clamp(plane.damage, 0, 1) : 0;
  /* Reserve fuel pays a little and an undamaged airframe pays a little
   * more; neither pays enough to make dawdling a strategy, and the
   * autopilot quietly taxes both, because the courier is you. */
  const handsOn = clamp(1 - mission.autopilotSeconds / Math.max(60, mission.elapsed) * 0.6, 0.4, 1);
  addScore(mission, (fuel * RESERVE_FUEL_POINTS + (1 - damage) * 260) * handsOn, '', 'style');
  settleLoadChoice(mission, handsOn);

  const clean = averageAccuracy(mission) >= 0.58
    && damage <= 0.3
    && ['S', 'A', 'B'].includes(mission.landing?.grade || '');
  mission.starReasons = [
    { label: 'Every lantern delivered', earned: allDelivered(mission) && mission.landings > 0 },
    { label: `Home by ${formatTime(mission.route.par)}`, earned: pace >= 0 },
    { label: 'Clean flying, signed landing', earned: clean },
  ];
  mission.stars = mission.starReasons.filter((s) => s.earned).length;
  mission.toast = `ROUTE COMPLETE  ${formatTime(mission.elapsed)}`;
  mission.toastTimer = 5;
  return mission;
}

export function loadProgress() {
  const store = storage();
  if (!store) return sanitize(memoryLog);
  try {
    return sanitize(JSON.parse(store.getItem(LOG_KEY) || 'null'));
  } catch {
    return blankLog();
  }
}

/* Only a finished route unlocks the next one, and only a finished
 * route can set a time — a huge score ditched in the sea is still a
 * ditching. The score best is more forgiving, because chasing it is
 * the reason to refly a route you've already signed. */
export function saveResult(mission) {
  const log = loadProgress();
  const r = routeRecord(log, mission);
  /* Stamped before the record moves, because afterwards the log can
   * no longer say what this run was chasing. The settlement card
   * and the ledger both price the gap off this; a run that never
   * saved -- a staged frame, a debug rollout -- never gets one, so
   * neither can invent a best to compare against. */
  mission.previousBest = r.bestScore;
  mission.newBest = mission.score > r.bestScore;
  r.bestScore = Math.max(r.bestScore, mission.score);
  log.best[mission.index] = r.bestScore;
  r.bestAccuracy = Math.max(r.bestAccuracy, averageAccuracy(mission));
  log.totals.deliveries += mission.deliveries;
  log.totals.rings += mission.ringCount;
  log.totals.recoveries += mission.recoveries;
  if (mission.complete) {
    r.completions++;
    log.totals.completions++;
    r.stars = Math.max(r.stars, mission.stars);
    r.bestTime = r.bestTime === null ? mission.elapsed : Math.min(r.bestTime, mission.elapsed);
    const grade = mission.landing?.grade;
    if (grade && (GRADE_RANK[grade] || 0) > (GRADE_RANK[r.bestLanding] || 0)) {
      r.bestLanding = grade;
    }
    const next = Math.min(ROUTES.length - 1, mission.index + 1);
    if (next > log.unlocked) {
      log.unlocked = next;
      mission.unlockedRoute = ROUTES[next].name;
    }
  }
  writeProgress(log);
  return log;
}


/* Chart coordinates run 0..1 with north at the top, exactly as the HUD
 * chart draws them. physics.js owns the metre scale; this file only
 * promises that home, stops, rings and the runway live in one place. */
export const HOME = [0.19, 0.835];
export const RUNWAY_HEADING = 8;      // runway 01, on every route
export const COMBO_FLOOR = 0;

export const ROUTES = [
  {
    id: 'dawn',
    name: 'DAWN RUN',
    subtitle: 'Five lights before sunrise',
    time: 'dawn',
    /* duration is the daylight deadline, not a suggestion: the
       festival lanterns are lit whether the mail arrived or not. */
    duration: 360,
    par: 225,
    // name, chart x, chart y, pad elevation (ft)
    deliveries: [
      ['Mallow Quay', 0.43, 0.77, 35],
      ['Fernhill', 0.61, 0.58, 120],
      ['Bellweather', 0.79, 0.73, 60],
      ['Pinewatch', 0.33, 0.46, 210],
      ['Northlight', 0.68, 0.35, 90],
    ],
    // chart x, chart y, gate centre (ft) — rings sit above the cruise
    // line, so taking one is a climb you choose, not a toll you pass.
    rings: [[0.52, 0.48, 1050], [0.71, 0.56, 1200], [0.47, 0.35, 1300]],
    runway: [0.84, 0.35],
    runwayElevation: 40,
    weather: {
      windFrom: 320, windKt: 9, gustKt: 5, shearKt: 3,
      turbulence: 0.25, thermal: 0.6,
    },
    startFuel: 1,
    briefing: 'Light north-westerly, five stops, and the long leg home.',
  },
  {
    id: 'aurora',
    name: 'AURORA EXPRESS',
    subtitle: 'Follow the lantern line',
    time: 'sunset',
    duration: 320,
    par: 178,
    deliveries: [
      ['Lumen Bay', 0.36, 0.72, 30],
      ['Tern Island', 0.59, 0.62, 55],
      ['Starling Point', 0.74, 0.43, 140],
      ['Moss Harbor', 0.45, 0.36, 70],
    ],
    rings: [
      [0.48, 0.53, 1100], [0.64, 0.45, 1260],
      [0.80, 0.34, 980], [0.39, 0.40, 1180],
    ],
    runway: [0.84, 0.30],
    runwayElevation: 45,
    weather: {
      windFrom: 335, windKt: 14, gustKt: 9, shearKt: 7,
      turbulence: 0.5, thermal: 0.3,
    },
    startFuel: 1,
    briefing: 'A working westerly. Expect the headwind to fall away on final.',
  },
  {
    id: 'volcano',
    name: 'VOLCANO FINAL',
    subtitle: 'One last parcel at dusk',
    time: 'dusk',
    duration: 240,
    par: 112,
    deliveries: [
      ['Ember Cove', 0.34, 0.75, 45],
      ['Cinder Village', 0.58, 0.56, 260],
      ['Old Beacon', 0.74, 0.68, 110],
    ],
    rings: [[0.48, 0.47, 1350], [0.68, 0.41, 1150]],
    runway: [0.84, 0.35],
    runwayElevation: 55,
    weather: {
      windFrom: 315, windKt: 19, gustKt: 14, shearKt: 11,
      turbulence: 0.85, thermal: 1.4,
    },
    /* The last run of the day starts on what the day left in the tanks.
       Flown gently there is plenty; flown at full throttle with a
       go-around, there isn't, and the runway fuel stop starts to look
       like a plan instead of a defeat. */
    startFuel: 0.70,
    briefing: 'Ridge sink off the volcano, a shear on final, and tanks at 70%.',
  },
];

/* ------------------------------------------------------------------ */
/* Mission state                                                       */
/* ------------------------------------------------------------------ */

export function createMission(index = 1) {
  const i = clamp(Math.round(index) || 0, 0, ROUTES.length - 1);
  return {
    route: ROUTES[i],
    index: i,
    elapsed: 0,
    score: 0,
    combo: 0,
    bestCombo: 0,
    comboTimer: 0,          // seconds before the chain starts shedding links
    comboWindow: 0,         // the window comboTimer was set from, for the HUD bar
    deliveries: 0,
    ringCount: 0,
    landings: 0,
    activeRing: 0,
    attempts: 0,            // parcels released, hits and misses alike
    misses: 0,
    goArounds: 0,
    recoveries: 0,
    fuelStops: 0,
    autopilotSeconds: 0,
    deliveryLog: [],        // {name, missM, accuracy, grade, points, attempts, at}
    ringLog: [],            // {ring, quality, points, at}
    landing: null,          // gradeLanding() result plus points, once down
    spareCrate: false,      // the briefing's extra crate, still aboard
    spareCrateUse: null,    // {stop, at, missM, savedSec} once it's spent
    loadSettlement: null,   // finishMission's receipt for the load choice
    toast: '',
    toastTimer: 0,
    complete: false,
    failed: false,
    failReason: '',         // water | terrain | airframe | fuel | night
    failDetail: '',
    recoverable: true,
    stars: 0,
    starReasons: [],
    newBest: false,
    unlockedRoute: null,    // name of the route this flight opened, if any
    breakdown: { mail: 0, rings: 0, landing: 0, time: 0, style: 0, spare: 0 },
  };
}

export function objectiveList(mission) {
  return mission.route.deliveries.map((place, i) => ({
    label: `Deliver to ${place[0]}`,
    name: place[0],
    done: i < mission.deliveries,
    current: i === mission.deliveries && !mission.complete,
    result: mission.deliveryLog[i] || null,
  }));
}

export function allDelivered(mission) {
  return mission.deliveries >= mission.route.deliveries.length;
}

export function averageAccuracy(mission) {
  if (!mission.deliveryLog.length) return 0;
  return mission.deliveryLog.reduce((s, d) => s + d.accuracy, 0)
    / mission.deliveryLog.length;
}

/* ------------------------------------------------------------------ */
/* Combo: a chain with a clock on it                                   */
/* ------------------------------------------------------------------ */

/* Legs run 20–45 seconds, so the window has to span a leg or the chain
 * would die of geography alone. What it won't survive is dawdling:
 * each link shortens the next window, and when the clock does run out
 * the chain sheds one link every twelve seconds rather than vanishing,
 * which keeps a slow approach from erasing a good route in one frame. */
export function comboWindowFor(combo) {
  return clamp(38 - combo * 2.2, 20, 38);
}

export function comboMultiplier(mission) {
  return 1 + Math.min(mission.combo, 10) * 0.12;
}

function bumpCombo(mission) {
  mission.combo++;
  mission.bestCombo = Math.max(mission.bestCombo, mission.combo);
  mission.comboWindow = comboWindowFor(mission.combo);
  mission.comboTimer = mission.comboWindow;
  return mission.combo;
}

/* Returns 'decay' on the frame a link drops, so main can tick the
 * audio and the HUD can flash the bar — a silent decay reads as a bug. */
export function updateCombo(mission, dt) {
  if (mission.combo <= COMBO_FLOOR || mission.complete || mission.failed) return null;
  mission.comboTimer -= dt;
  if (mission.comboTimer > 0) return null;
  mission.combo--;
  mission.comboWindow = mission.combo ? 12 : 0;
  mission.comboTimer = mission.comboWindow;
  return 'decay';
}

/* A miss is a choice the pilot made, so it costs more than time does:
 * half the chain, rounded down, and a short clock on what's left. */
export function missOpportunity(mission, severity = 1) {
  mission.combo = severity >= 2 ? 0 : Math.floor(mission.combo / 2);
  mission.comboWindow = mission.combo ? 14 : 0;
  mission.comboTimer = mission.comboWindow;
  return mission.combo;
}

/* ------------------------------------------------------------------ */
/* Scoring                                                             */
/* ------------------------------------------------------------------ */

/* Every point in the game comes through here, already multiplied, and
 * lands in the score and the breakdown in the same breath. */
export function addScore(mission, points, reason = '', bucket = 'style') {
  const total = Math.round(points);
  mission.score += total;
  mission.breakdown[bucket] = (mission.breakdown[bucket] || 0) + total;
  if (reason) {
    mission.toast = `${reason}  +${total}`.trim();
    mission.toastTimer = 3.2;
  }
  return total;
}

const comboTag = (mission) => (mission.combo >= 2 ? `  ·  COMBO x${mission.combo}` : '');

/* The prices every other file quotes, kept in the one file that pays
 * them (v30). The landing chip used to carry its own copy of
 * 350 + 1450·quality, the briefing its own 0.12, and the log its own
 * idea of both — copies that agreed only until somebody tuned one.
 * A forecast the ledger won't honour to the point is worse than no
 * forecast, so the HUD, the briefing and the settlement below all
 * read these, and tuning the game means tuning this block. */
export const TIME_POINTS_PER_SEC = 12;    // what a second under par pays
export const RESERVE_FUEL_POINTS = 220;   // full tanks at the dock, before handsOn
export const SPARE_CRATE_FUEL = 0.12;     // tank fraction the extra crate displaces
export const SPARE_CRATE_SEALED_POINTS = 240; // a sealed crate home, before handsOn
export const WINCH_REARM_SEC = 7;         // a miss with no crate on the hook
export const SPARE_REARM_SEC = 2;         // the same miss with one
export const SPARE_SAVED_SEC = WINCH_REARM_SEC - SPARE_REARM_SEC;

export function landingPoints(quality) {
  return Math.round(350 + 1450 * clamp(quality, 0, 1));
}

/* Endurance against par, in words that point the right way (v30).
 * The briefing used to print "+0:37 OVER PAR" under full tanks, and
 * over par is what a slow run is — every other clock in the game,
 * the star included, treats it as the bad side. What the figure
 * actually means is kinder: the tanks keep flying 37 seconds after
 * par has come and gone. So the margin names the fuel, not the
 * run: "37S FUEL PAST PAR" when there's cushion, "37S SHORT OF
 * PAR" when there isn't, and a short form for the crate chip, which
 * has to carry its re-arm promise on the same line. That chip needs
 * the margin most, incidentally — on the Dawn Run the crate leaves
 * five seconds past par, and a pilot who only sees 3:50 against a
 * 3:45 somewhere else on the panel isn't being shown the trade. */
export function fuelMargin(enduranceSec, parSec) {
  const sec = Math.round(enduranceSec - parSec);
  const abs = Math.abs(sec);
  const amount = abs >= 60
    ? `${Math.floor(abs / 60)}:${String(abs % 60).padStart(2, '0')}` : `${abs}S`;
  return {
    sec,
    label: sec >= 0 ? `${amount} FUEL PAST PAR` : `${amount} SHORT OF PAR`,
    short: sec >= 0 ? `${amount} PAST PAR` : `${amount} SHORT`,
    // Under fifteen seconds of cushion, one go-around drinks it.
    tight: sec < 15,
  };
}

/* Delivery accuracy is the distance the crate actually came to rest
 * from the pad, measured by the parcel simulation — the grades are
 * just names for bands of that number. A second attempt at the same
 * stop still counts, but the village has watched you circle, and the
 * accuracy money knows it. */
export const DELIVERY_RADIUS_M = 115;

export function deliveryGrade(missM) {
  if (missM <= 20) return 'BULLSEYE';
  if (missM <= 50) return 'DOORSTEP';
  if (missM <= 85) return 'VILLAGE GREEN';
  if (missM <= DELIVERY_RADIUS_M) return 'SCRAPED IN';
  return 'MISSED';
}


/* A missed crate isn't the end of the stop — the winch carries spares
 * and physics re-arms one after a go-around — but the chain and the
 * clock both take the hit, and the toast says by how much. */
export function recordMiss(mission, missM) {
  mission.misses++;
  missOpportunity(mission);
  const stop = mission.route.deliveries[mission.deliveries];
  /* The moment the briefing's crate earns its fuel back. This runs
   * before main.js hears the delivery-miss event and takes the crate
   * off the hook, so spareCrate is still true here and only here —
   * latch who it was spent on now, or by the log there's nothing
   * left to settle but a false flag that looks exactly like never
   * having carried one. The flag itself stays main.js's to clear,
   * because clearing it here would also cancel the two-second
   * re-arm the crate was bought for. */
  if (mission.spareCrate && !mission.spareCrateUse) {
    mission.spareCrateUse = {
      stop: stop ? stop[0] : 'the pad',
      at: mission.elapsed,
      missM: Math.round(missM),
      savedSec: SPARE_SAVED_SEC,
    };
  }
  mission.toast = `CRATE ${Math.round(missM)}M WIDE OF ${stop ? stop[0].toUpperCase() : 'THE PAD'}  ·  GO AROUND`;
  mission.toastTimer = 3.4;
  return mission.misses;
}


/* ------------------------------------------------------------------ */
/* Finishing, failing, and what the stars are for                      */
/* ------------------------------------------------------------------ */

/* The briefing's one decision, settled in the open (v30). Until now
 * the extra crate cost twelve points of fuel at departure, quietly
 * shortened one re-arm if a drop went wide, and then vanished — the
 * log never said whether it had been spent, what it had bought, or
 * what carrying it home sealed was worth, so the choice the whole
 * briefing is built around had no receipt. Insurance is what it is,
 * and insurance settles three ways:
 *
 *   Spent. The winch took two seconds where it wanted seven, so the
 *   policy pays the five seconds it saved at par's own rate, 60.
 *   The clock keeps its separate gain, because the miss itself
 *   already charged for the accident — half the combo, a retry
 *   discount on the crate, and the go-around. Sixty points doesn't
 *   make missing profitable; it makes having planned for it legible.
 *
 *   Sealed. A crate that comes home untouched goes back into stores.
 *   The 12% of tank it displaced is about 32 seconds of endurance,
 *   and at par's 12 points a second that risk was worth roughly 384;
 *   stores credit 240 for bringing the crate home sealed — a return
 *   in proportion to what was given up, but deliberately below the
 *   full price of the risk, so the crate never becomes a free lunch
 *   and the fuel chip never becomes a trap for the careful.
 *
 *   Never aboard. The line still prints, at zero, because "kept the
 *   fuel" was a choice too and the reserve above it is where it paid.
 *
 * The points land in their own breakdown bucket rather than style,
 * so the ledger row the log draws from this object is the score's
 * own arithmetic, not a caption pasted over somebody else's money. */
export function settleLoadChoice(mission, handsOn = 1) {
  if (mission.loadSettlement) return mission.loadSettlement;
  const use = mission.spareCrateUse;
  const settled = use
    ? {
      kind: 'crate-spent',
      label: `Spare crate · ${use.stop.split(' ')[0]}`,
      detail: `${use.savedSec}S SAVED`,
      points: use.savedSec * TIME_POINTS_PER_SEC,
      stop: use.stop, at: use.at, savedSec: use.savedSec,
    }
    : mission.spareCrate
      ? {
        kind: 'crate-sealed',
        label: 'Spare crate sealed',
        detail: 'UNUSED',
        points: Math.round(SPARE_CRATE_SEALED_POINTS * handsOn),
      }
      : {
        kind: 'fuel',
        label: 'Kept the fuel',
        detail: 'NO CRATE',
        points: 0,
      };
  settled.points = addScore(mission, settled.points, '', 'spare');
  settled.pointsText = settled.points ? `+${settled.points}` : '—';
  mission.loadSettlement = settled;
  return settled;
}


const FAILURES = {
  water: ['DITCHED IN THE SEA', true],
  terrain: ['FLEW INTO THE ISLAND', false],
  airframe: ['THE AIRFRAME GAVE UP', false],
  fuel: ['TANKS DRY OVER THE WATER', true],
  night: ['THE FESTIVAL LIT WITHOUT YOU', false],
};

export function failMission(mission, reason = 'water', detail = '') {
  if (mission.failed || mission.complete) return mission;
  const [label, recoverable] = FAILURES[reason] || FAILURES.water;
  mission.failed = true;
  mission.failReason = reason;
  mission.failDetail = detail || label;
  mission.recoverable = recoverable;
  mission.combo = 0;
  mission.comboTimer = 0;
  mission.toast = label;
  mission.toastTimer = 5;
  return mission;
}

/* ------------------------------------------------------------------ */
/* The flight log: localStorage, migrated, never trusted              */
/* ------------------------------------------------------------------ */

const LOG_KEY = 'aurora-postal-progress';

/* The title screen reads progress.unlocked and progress.best[index] as
 * plain numbers, and it was right to keep them simple — so the v2 log
 * keeps those mirrors exact and puts the richer record beside them:
 * per-route bests, attempts and completions, the best landing anyone
 * has signed, lifetime totals, and the mute setting. A corrupt or
 * hand-edited log degrades to a fresh one field by field instead of
 * taking the title screen down with it. */
function blankLog() {
  return {
    version: 2,
    unlocked: 0,
    best: [],
    routes: {},
    totals: { flights: 0, completions: 0, deliveries: 0, rings: 0, recoveries: 0 },
    settings: { muted: false },
    lastRoute: 0,
  };
}

function storage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;              // private mode, or Node running the tests
  }
}

let memoryLog = null;         // session fallback when storage says no

const num = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);

function scoreCeiling(route) {
  /* A perfect score can give every delivery 1,000 and every ring 740 at
     the capped 2.2 combo, plus 1,800 landing, 480 style, 240 sealed
     crate, and par*12 time points. Add 50% headroom, then round up to
     10,000; this stays well above that route's attainable score and
     at least twice its grade scale. */
  const perfect = route.deliveries.length * 1000 * 2.2
    + route.rings.length * 740 * 2.2 + 1800 + 480 + 240 + route.par * 12;
  return Math.ceil(perfect * 1.5 / 10000) * 10000;
}

function sanitize(raw) {
  const log = blankLog();
  if (!raw || typeof raw !== 'object') return log;
  log.unlocked = clamp(Math.round(num(raw.unlocked)), 0, ROUTES.length - 1);
  log.best = ROUTES.map((route, i) => Math.min(scoreCeiling(route),
    Math.max(0, Math.round(num(raw.best?.[i])))));
  log.lastRoute = clamp(Math.round(num(raw.lastRoute)), 0, ROUTES.length - 1);
  log.settings.muted = Boolean(raw.settings?.muted);
  for (const key of Object.keys(log.totals)) {
    log.totals[key] = Math.max(0, Math.round(num(raw.totals?.[key])));
  }
  ROUTES.forEach((route, i) => {
    const r = raw.routes?.[route.id];
    if (!r && !log.best[i]) return;
    log.routes[route.id] = {
      /* v1 logs only knew a best score; carry it forward rather than
         telling a returning courier they've never flown. */
      bestScore: Math.min(scoreCeiling(route),
        Math.max(log.best[i], Math.round(num(r?.bestScore)))),
      bestTime: r?.bestTime > 0 ? num(r.bestTime) : null,
      stars: clamp(Math.round(num(r?.stars)), 0, 3),
      attempts: Math.max(0, Math.round(num(r?.attempts))),
      completions: Math.max(0, Math.round(num(r?.completions))),
      bestAccuracy: clamp(num(r?.bestAccuracy), 0, 1),
      bestLanding: typeof r?.bestLanding === 'string' ? r.bestLanding : null,
      lastFlown: r?.lastFlown || null,
    };
    log.best[i] = log.routes[route.id].bestScore;
  });
  return log;
}


function writeProgress(log) {
  memoryLog = log;
  const store = storage();
  if (store) {
    try {
      store.setItem(LOG_KEY, JSON.stringify(log));
    } catch { /* full or blocked: the session copy still works */ }
  }
  return log;
}

function routeRecord(log, mission) {
  const id = mission.route.id;
  log.routes[id] = log.routes[id] || {
    bestScore: 0, bestTime: null, stars: 0, attempts: 0,
    completions: 0, bestAccuracy: 0, bestLanding: null, lastFlown: null,
  };
  return log.routes[id];
}

export function recordAttempt(mission) {
  const log = loadProgress();
  const r = routeRecord(log, mission);
  r.attempts++;
  r.lastFlown = new Date().toISOString();
  log.totals.flights++;
  log.lastRoute = mission.index;
  return writeProgress(log);
}

const GRADE_RANK = { S: 5, A: 4, B: 3, C: 2, D: 1 };


export function saveSettings(settings) {
  const log = loadProgress();
  Object.assign(log.settings, settings);
  return writeProgress(log);
}
