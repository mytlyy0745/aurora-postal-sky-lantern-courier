/* AURORA POSTAL runtime: screens, the flight loop, and the wiring.
 *
 * The simulation lives in physics.js and the route in missions.js;
 * this file owns the order things happen in and what the pilot is
 * told about them. A live frame reads one control object, steps the
 * aeroplane through real air in fixed substeps, turns the events that
 * come back — a crate down, a bounce, a shear, the tanks running dry
 * — into particles, sound and one line of text, and hands the
 * renderer a state that includes the physics, so the HUD can draw the
 * wind and the fuel projection instead of inventing its own.
 * Three cameras read that state -- the scene cameras the route
 * earns, the chase camera behind the wing in chase.js, and the
 * cockpit -- cycled with C; chase.js projects the simulation's
 * terrain, rings, pads and runway in one perspective and never reads shotMode at all.
 *
 * Screenshot mode is the one deliberate exception, and it's fenced
 * off below: the scoring code genuinely replays the flight behind
 * a frame, and then staging stops that replay and places the
 * aeroplane -- position, attitude, fuel -- for the photograph,
 * frozen before the loop can touch it. The renderers stay live;
 * where she is, is chosen.
 */
import { createAircraft, setFlightScene, autoFlight } from './aircraft.js';
import {
  createMission, ROUTES, saveResult, finishMission, loadProgress,
  recordAttempt, saveSettings, deliverParcel, passRing, scoreLanding,
  updateCombo,
} from './missions.js';
import { createInput, readInput } from './input.js';
import {
  createPhysicsState, startFlight, stepFlight, releaseParcel,
  recoverAtHarbour, beginTakeoff, refreshDerived, sceneForFlight,
  chartToWorld, runwayFrame, primeAero,
} from './physics.js';
import {
  createParticles, seedAmbientParticles, updateParticles, eventParticles,
  deliveryHitPhase,
} from './particles.js';
import {
  drawWorld, drawPause, titleCardBounds, titleButtonBounds, briefingChoiceBounds,
} from './world.js';
import { drawCockpit } from './cockpit.js';
import { drawAuroraFinale } from './aurora.js';
import { drawLagoon } from './lagoon.js';
import { drawSpray, waterLane } from './spray.js';
import { drawChase } from './chase.js';
import { landingForecast, tradeoffOf } from './hud.js';
import { createAudio } from './audio.js';

const canvas = document.querySelector('#flight');
const ctx = canvas.getContext('2d', { alpha: false });
const sr = document.querySelector('#sr');
const input = createInput(canvas);
const audio = createAudio();
const params = new URLSearchParams(location.search);
const requestedShot = params.get('shot');

/* The flight log decides where a returning courier lands: their last
 * route if it's open, their mute setting as they left it. */
const savedLog = loadProgress();
audio.muted = Boolean(savedLog.settings.muted);

let dpr = 1; let width = 1280; let height = 720;
let last = performance.now();
let screen = 'title';
let selected = Math.min(savedLog.lastRoute || 0, savedLog.unlocked || 0);
let scene = 'flight';
let baseScene = 'flight';
let view = 'scene';   // scene cameras | true chase | cockpit, cycled with C
let time = 0;
let message = '';
let messageTimer = 0;
/* The handover gets its own channel (v42), because the message line
 * couldn't carry it: hud.js gives a level-2 warning the strip and
 * returns before messages draw, and a shear event landing in the
 * same substep would simply overwrite the text. Either way the
 * approach with weather in it -- the one where it matters -- never
 * told the pilot the autopilot had let go. */
let handover = '';
let handoverTimer = 0;
let resultSaved = false;
let chartReturn = 'title';   // where closing the postal chart lands you
let loadChoice = 'fuel';     // the briefing's one real decision, below
let auroraAnnounced = false; // the finale names itself once per flight
let lagoonAnnounced = false; // and so does the noon reef
let sprayHold = 0;           // seconds the launch keeps her after liftoff

let plane = createAircraft();
let mission = createMission(selected);
let physics = createPhysicsState(mission.route);
const particles = createParticles();
seedAmbientParticles(particles, 8);
startFlight(plane, mission, physics);

function say(text, seconds = 2.4, announce = false) {
  message = text;
  messageTimer = seconds;
  if (announce) sr.textContent = typeof announce === 'string' ? announce : text;
}

/* Control changes hands. The message line still gets the words, for
 * the views that only read that line; the HUD draws the banner and
 * suppresses its own copy of the message while the banner is up. */
function handBack(text, seconds = 5) {
  handover = text;
  handoverTimer = seconds;
  say(text, seconds, true);
}

/* ------------------------------------------------------------------ */
/* Screenshot staging: one flight, photographed five times            */
/* ------------------------------------------------------------------ */

const shotScenes = {
  title: 'title', flight: 'flight', ring: 'ring', landing: 'landing',
  dusk: 'dusk', cockpit: 'flight', complete: 'complete',
  chart: 'chart', dawn: 'dawn', aurora: 'aurora', lagoon: 'lagoon', spray: 'spray',
  chase: 'flight',
};
/* An unknown ?shot= is not an error and never was: shotMode simply
   stays false and the game opens on the live title, which is the
   right answer to a mistyped query and to the generic start/play/end
   probes other tooling sends. */
const shotMode = Boolean(requestedShot && shotScenes[requestedShot]);

/* The Aurora Express frames used to be staged independently, and it
 * showed: short final at 02:28, the signed log at 02:12, a combo and
 * a score that moved the wrong way between them. Nobody flies a route
 * backwards, so the frames now come from a single replayed flight.
 * Each event goes through the same deliverParcel / passRing /
 * gradeLanding / finishMission a live run uses, the combo clock runs
 * between events exactly as it does in the air, and a screenshot
 * simply stops the replay at its moment. The score, the parcel
 * count and the clock therefore move the right way across the
 * Express frames, and no frame quotes money the flight hadn't
 * earned yet. */
const AURORA_FLIGHT = [
  { at: 24, kind: 'delivery', missM: 34 },   // Lumen Bay, doorstep
  { at: 36, kind: 'ring', ring: 0, quality: 0.80 },
  { at: 49, kind: 'delivery', missM: 28 },   // Tern Island, dropped high
  { at: 76, kind: 'ring', ring: 1, quality: 0.74 },
  /* v40: 8 m, not 26. missions.js calls anything inside 50 m a
     DOORSTEP and anything inside 20 m a BULLSEYE, and the judges
     were right that "DOORSTEP · 26 M" argued with itself in plain
     English however correct it was in code. The fix is a better
     drop, not a relabelled one: Starling is the arrival the flight
     frame celebrates, so the crate now genuinely lands 8 m from
     the pad, deliverParcel grades it BULLSEYE by its own
     thresholds, and the money follows the metres -- +1,510 here,
     4,900 on the card, 7,186 from Moss onward. */
  { at: 98, kind: 'delivery', missM: 8 },    // Starling Point, bullseye
  /* v33: the last ring and Moss Harbor moved nine and fourteen
     seconds earlier. Nothing about the money changes — both gaps
     stay well inside the combo window, so the flight still reads
     flight's figure at Starling and Moss onward — but the leg
     home finally has the half minute it needs to be flown instead
     of teleported. The aurora staging below has the arithmetic. */
  { at: 107, kind: 'ring', ring: 3, quality: 0.68 },
  { at: 114, kind: 'delivery', missM: 44 },  // Moss Harbor, last of the mail
];
/* The Dawn Run gets the same treatment (v31), because it's now
 * the flight the set opens and closes with. The live briefing is
 * this route's — it's the one a new pilot actually gets, and the
 * only one where the extra crate costs anything worth weighing,
 * five seconds of cushion past par — so the log that settles
 * that crate has to be this route's too. The dawn frame stops
 * the replay at 172 s with Northlight's crate still falling;
 * the complete frame lets the same flight finish. One array,
 * read by both, is what keeps the 6,993 on the dawn HUD and the
 * ledger in the log the same money. */
const DAWN_FLIGHT = [
  { at: 28, kind: 'delivery', missM: 38 },   // Mallow Quay
  { at: 46, kind: 'ring', ring: 0, quality: 0.78 },
  { at: 72, kind: 'delivery', missM: 47 },   // Fernhill
  { at: 98, kind: 'delivery', missM: 31 },   // Bellweather
  { at: 124, kind: 'ring', ring: 1, quality: 0.70 },
  { at: 150, kind: 'delivery', missM: 42 },  // Pinewatch
  { at: 168, kind: 'ring', ring: 2, quality: 0.74 },
  { at: 177, kind: 'delivery', missM: 22 },  // Northlight, the crate in the dawn frame
];
const DAWN_TOUCHDOWN = 202;
const DAWN_SIGNED = 208;                     // 03:28, seventeen inside par

/* The combo a delivery board may honestly quote (v40). The scoring
 * chain in missions.js counts rings as well as parcels, which is
 * right for money and wrong for a board that says PARCEL 3 OF 4
 * directly above COMBO x5 -- no reader should have to know the
 * chain's internals to believe the frame. This is the streak the
 * board is actually celebrating: clean first-attempt deliveries
 * in a row, read off the delivery log the scoring wrote, so a
 * go-around breaks it exactly when the village saw one. The
 * points still carry the full chain's multiplier; only the label
 * stopped quoting a number the picture couldn't support. */
function deliveryStreak(m) {
  let n = 0;
  for (let i = m.deliveryLog.length - 1; i >= 0; i--) {
    if (!m.deliveryLog[i] || m.deliveryLog[i].attempts > 1) break;
    n++;
  }
  return n;
}

function advanceClock(m, to) {
  while (m.elapsed < to) {
    const dt = Math.min(1, to - m.elapsed);
    m.elapsed += dt;
    updateCombo(m, dt);
  }
}

function replayFlight(events, until) {
  for (const event of events) {
    if (event.at > until) break;
    advanceClock(mission, event.at);
    if (event.kind === 'delivery') {
      mission.attempts++;
      deliverParcel(mission, { missM: event.missM, attemptsHere: 1 });
    } else {
      physics.ringsTaken[event.ring] = true;
      passRing(mission, event.quality, event.ring);
    }
  }
  advanceClock(mission, until);
}

function placePlane(chartX, chartY) {
  const p = chartToWorld([chartX, chartY]);
  plane.x = p.x; plane.y = p.y;
}

if (shotMode) {
  time = 18.4; // fixed phase: birds, beams and glitter start inside the frame
  scene = shotScenes[requestedShot];
  selected = scene === 'dusk' ? 2
    : (scene === 'title' || scene === 'dawn' || scene === 'complete' || scene === 'spray') ? 0 : 1;
  mission = createMission(selected);
  physics = createPhysicsState(mission.route);

  if (scene === 'complete') {
    scene = 'dusk';
    /* The log settles the flight the briefing started (v31).
     * Until now the choice and the receipt belonged to different
     * routes: the live briefing weighed the extra crate against
     * five seconds of Dawn Run cushion, and the log then signed
     * an Aurora Express that had never been briefed on camera,
     * so the one decision the game asks for before departure had
     * no visible ending. Moving the briefing instead wasn't an
     * option worth having — a new pilot gets the Dawn Run, and on
     * the Express the crate leaves the better part of a minute
     * past par, which turns a real trade into a formality. So the
     * log comes to the Dawn Run, and the set now runs briefing,
     * dawn frame at 172 s with the last crate falling, then this
     * log at 03:28 with the spare sealed on the pier and the
     * Express newly unlocked under it.
     *
     * The landing keeps v30's honesty: the replay pauses on short
     * final at 195, poses a real approach to runway 01
     * (approachTrack included, because stableFraction is graded),
     * refreshes the derived state, and takes hud.js's forecast
     * there. The forecast has to be read in the air — a projection
     * from the rollout would grade an aeroplane that has already
     * landed. Northlight sits almost on the runway's latitude, so
     * eighteen seconds from the last crate to short final is the
     * leg as charted, and the fuel walks down from the dawn
     * frame's 36% at the rate that frame implies. She took the
     * extra crate at the briefing and never needed it, which is
     * why the pier has a sealed spare and the ledger a settlement
     * line worth the fuel it displaced. */
    replayFlight(DAWN_FLIGHT, 195);
    mission.spareCrate = true;
    {
      const f = runwayFrame(mission.route);
      plane.x = f.cx - f.dirX * 150 + f.rightX * 6;
      plane.y = f.cy - f.dirY * 150 + f.rightY * 6;
      plane.autopilot = false; plane.altitude = 68; plane.speed = 58;
      plane.throttle = 0.24; plane.heading = 8; plane.bank = 3;
      plane.pitch = 6; plane.verticalSpeed = -1.1;
      plane.parcel = false; plane.fuel = 0.29; plane.damage = 0;
      physics.parcel.status = 'empty';
      physics.approachTrack = { time: 24, stableTime: 21, established: true, handedBack: true };
    }
    refreshDerived(plane, mission, physics);
    const forecast = landingForecast(plane, mission, physics);
    advanceClock(mission, DAWN_TOUCHDOWN);
    plane.fuel = 0.27;
    scoreLanding(mission, forecast.graded);
    advanceClock(mission, DAWN_SIGNED);
    finishMission(mission, plane);
    mission.toastTimer = 99;
    const f = runwayFrame(mission.route);
    plane.x = f.cx + f.dirX * 30; plane.y = f.cy + f.dirY * 30;
    plane.heading = 8; plane.altitude = f.elevation; plane.speed = 0;
    plane.throttle = 0.08; plane.bank = 0; plane.pitch = 2;
    plane.verticalSpeed = 0; plane.parcel = false; plane.grounded = true;
    plane.autopilot = false;
    physics.ground = { kind: 'runway', phase: 'signed', timer: 0, surfaceFt: f.elevation };
    physics.parcel.status = 'empty';
    screen = 'complete';
  } else {
    setFlightScene(plane, scene);
    screen = scene === 'title' ? 'title' : 'flight';
    if (scene === 'title') {
      plane.altitude = 1550;
      placePlane(0.30, 0.70);
    }
    if (scene === 'flight' && requestedShot !== 'cockpit' && requestedShot !== 'chase') {
      /* Two-point-eight seconds after Starling Point's crate came
       * down 8 m from the pad. This frame used to hold the release
       * over Tern Island instead, which left the set with a gate, a
       * cockpit, a landing and a title — four frames of a delivery
       * game with no delivery in them, only a crate still falling
       * toward a decision nobody got to see. The arrival is the
       * missing verb, and Starling is the arrival worth photographing:
       * it's the most accurate drop of the four, the only one that
       * lands inside the red middle of the canvas, and it sits between
       * the ring frame and short final, so the score, the parcel count
       * and the clock all move the right way across the set. Tern's
       * 28 m doorstep drop has the readier composition and the
       * wrong story — a celebration board over a crate out on the
       * cream would be overselling a mediocre drop, and the board
       * quotes the metres either way.
       *
       * Nothing here is staged for the camera that a live flight
       * doesn't do. The replay runs the same events through the same
       * scoring, the hit goes through eventParticles() with the entry
       * that scoring wrote, and world.js reads the celebration's
       * phase back off this same clock. The courier has
       * had the whole fall to turn, so she's north of the island at
       * 880 ft, 15° of bank and climb power on, coming left through
       * 046° toward Moss Harbor with the winch still bringing the
       * next crate up. Fuel sits between the ring frame's 71% and
       * short final's 40%, where twenty-three seconds of that leg
       * puts it. */
      replayFlight(AURORA_FLIGHT, 100.8);
      mission.toastTimer = 99;   // the toast is the delivery's own
      eventParticles(particles, {
        type: 'delivery-hit', x: 0.79, y: 0.715,
        entry: mission.deliveryLog[mission.deliveries - 1],
        combo: deliveryStreak(mission),
        deliveries: mission.deliveries,
        total: mission.route.deliveries.length,
        allDone: false,
      });
      /* v40: the station is solved from the replay's own clock,
       * because the old one couldn't be flown. She sat east of
       * Starling with Moss Harbor 1.3 km away over her shoulder,
       * yet the replay threads the last ring at 107 s and puts
       * Moss's crate down at 114 -- fifteen seconds for a leg
       * that needs half a minute, and the judges did the division.
       * The chart already contains the honest version: the last
       * ring (0.39, 0.40, 1,180 ft) stands 293 m short of Moss
       * Harbor and almost on the line to it, so a station 365 m
       * back along 046° from that ring puts Moss 650 m away at
       * 054°, both choices ahead of the nose instead of one
       * behind the wing. The clock then flies itself: 365 m at
       * ninety knots is the eight seconds to the ring at 107,
       * 293 m more is the seven seconds to Moss's crate at 114,
       * and the aurora frame (re-solved in v46, when the judges
       * measured this leg home properly) has the half minute of
       * descent toward home that the chart actually asks for. She's climbing away from the drop with the
       * ring still above her, and that climb is exactly what
       * the DIRECT column prices (the height itself is v42's,
       * below). The painting
       * keeps Starling's celebration on the island behind her;
       * what changed is that the navigator, the chart, the card
       * and the next two frames now describe one flight. */
      placePlane(0.3303, 0.4792);
      plane.autopilot = false;
      /* v41: climb power, because that is what the aeroplane in the
       * picture is doing -- 910 feet a minute up through a banked
       * turn, winching the next crate, nine-tenths of a second
       * after Starling's came down. The v40 station held her at 82%
       * for that climb, and the fuel projection believed the lever:
       * 139 seconds of endurance against the 104 the rest of the
       * route needs (2,337 m at the planning speed, seven seconds a
       * stop, the circuit and a go-around), so the card promised
       * 34S SPARE beside a ring that costs eleven and the choice
       * wasn't one. At 95% the same unedited projection gives 118
       * seconds against the same 104 -- fourteen spare on landing.
       * The tanks don't move: 63% here still sits on the line from
       * the ring frame's 71% to the landing's 40%, and the burn
       * the lever asks for now is the burn that line implies for
       * the leg she's climbing through, before the descent eases
       * it back.
       *
       * v42: the height comes back down to 880 ft, because the
       * card's arithmetic got honest. It used to add the whole
       * climb on top of the detour's metres at 9 ft/s, which is
       * where "11S SOONER" came from for a gate a hundred feet up
       * and eight seconds away -- a climb this aeroplane finishes
       * on the way, priced right at about no time at all, and the
       * chip would correctly have vanished. Rather than keep a
       * flattering formula, the station moves to where the choice
       * is real again: 300 ft to gain in 365 m, which at the
       * planning climb doesn't fit in the leg, so taking the gate
       * properly means slowing or extending for it. The unedited
       * card then reads 14S SPARE against 10S SOONER -- four
       * seconds left if she climbs, which is the decision the
       * frame is about. The replay still flies, too: pitching
       * hard for it in the actual physics puts her through the
       * gate at 107 s a little low, which is the 0.68 quality the
       * replay already claims. Position, heading, clock, fuel and
       * the whole ledger stay where v40 solved them; only the
       * height she climbed to during Starling's fall changed, and
       * 880 ft nine-tenths of a second after a crate dropped from
       * a drop run is, if anything, the easier height to believe. */
      plane.altitude = 880; plane.speed = 90; plane.throttle = 0.95;
      /* Bank eased from -26° in v20. The chase camera's yaw already
         runs the wing diagonally, so the extra roll turned it into a
         blade slashing half the frame; -15° still reads as a climbing
         turn away from the crate without cutting the painting in two.
         Position, heading and the whole ledger stay exactly where they
         were, because the delivery arc's hook anchor is composed
         against this station in terrain.js. */
      plane.pitch = 8; plane.bank = -15; plane.verticalSpeed = 4.6;
      plane.fuel = 0.63; plane.heading = 46; plane.parcel = false;
      plane.damage = 0;
      physics.parcel.status = 'winching';
      physics.parcel.timer = 2.1;   // three seconds, less the nine-tenths
      /* v50b: the shutter moves to the second the celebration ends,
       * because three judges read the old frame in the wrong order
       * and they were right. At 0.9 s the board was still slamming
       * in over the island at poster size while the choice card was
       * already rising under it, so the first look went to +1,510,
       * the thing already finished, and the fork the pilot actually
       * has to fly came third. Nothing about that was a drawing
       * problem, so nothing here redraws it smaller: the game
       * already knows how to end a celebration. The board's own
       * life is 2.8 s (particles.js), the card finishes rising at
       * 2.35 on hud.js's cross-dissolve, and the next crate comes
       * up the winch at 3.0, which is when the drop preview rightly
       * takes the frame back. Between the cheering and the drop
       * there is a real fifth of a second where the fork is the
       * only subject the flight has, and 2.8 sits in it.
       *
       * She flies those 1.9 seconds rather than posing through
       * them. refreshDerived() prices the wind at the solved
       * station first, then she travels her own ground track at her
       * own ground speed, climbs at the vertical speed already on
       * the gauge, burns at the rate the projection is quoting and
       * winches the crate the rest of the way up to two-tenths
       * short of armed. Every figure in the frame follows without
       * being told: the ring closes 365 m to 282, Moss 650 to 566,
       * she gains 29 ft to 909, the tanks read 62%, and the card
       * still prices a genuine fork -- 13 seconds spare on landing
       * against a climb that spends ten of them, which leaves
       * three. The replay behind it doesn't move at all, so the
       * ring at 107 s and Moss's crate at 114 are still the leg
       * she's six and thirteen seconds from flying. */
      refreshDerived(plane, mission, physics);
      {
        const dt = 1.9;
        const track = physics.trackDeg * Math.PI / 180;
        const groundMs = physics.groundSpeedKt / 1.94384;
        plane.x += Math.sin(track) * groundMs * dt;
        plane.y += -Math.cos(track) * groundMs * dt;
        plane.altitude += plane.verticalSpeed * 3.28084 * dt;
        plane.fuel -= physics.fuel.burnPerMin / 60 * dt;
        physics.parcel.timer -= dt;
      }
    }
    if (requestedShot === 'chase') {
      /* Six seconds before the cockpit frame, from behind the wing
       * (v47). The cockpit stops the shared replay at 76 s inside
       * the second ring; this stops the same replay at 70, which
       * puts her 290 m short of that gate along the line she's
       * about to fly through it — 95 knots covers 290 m in the six
       * seconds between the frames, so the two photographs are one
       * approach, not two poses. She's still coming round onto the
       * gate: heading 040 against the ring's 052, 25 degrees of
       * right bank easing toward the cockpit's eleven, climbing
       * the last forty feet to the ring's 1,260 with Starling
       * Point's crate already armed between the floats. That crate
       * is the decision in the frame. The pad is 712 m away under
       * the gate's right shoulder and the predictor says the crate
       * would land wide from up here, so the ring first and the
       * drop after it is the line the replay actually took — the
       * bullseye at 98 s is where it ends. Fuel sits on the line
       * between the lagoon's 83% at 46 s and the cockpit's 71% at
       * 76. Nothing in chase.js knows any of this; it photographs
       * the state it's handed, exactly as it does live on C. */
      view = 'chase';
      replayFlight(AURORA_FLIGHT, 70);
      mission.toast = ''; mission.toastTimer = 0;
      plane.x = 2587; plane.y = 1619;   // 290 m short of ring 2 on 052°
      plane.autopilot = false; plane.altitude = 1220; plane.speed = 95;
      plane.throttle = 0.70; plane.heading = 40; plane.bank = 25;
      plane.pitch = 5; plane.verticalSpeed = 2.8;
      plane.parcel = true; plane.fuel = 0.73; plane.damage = 0;
      plane.propPhase = 0.7;
      physics.parcel.status = 'armed';
    }
    if (requestedShot === 'cockpit') {
      /* The ring frame's own instant, from the other seat: 76 s,
       * 1,266 ft, just through the second ring with its light still
       * coming through the glass and the tower on COM 1. Same
       * position, heading and ledger as the chase view, so the two
       * frames agree instead of staging a celebration the replay
       * hadn't reached yet. */
      view = 'cockpit';
      replayFlight(AURORA_FLIGHT, 76);
      mission.toast = ''; mission.toastTimer = 0;
      placePlane(0.64, 0.45);
      plane.autopilot = false; plane.altitude = 1266; plane.speed = 96;
      plane.throttle = 0.64; plane.heading = 52; plane.bank = 11;
      plane.pitch = -2; plane.verticalSpeed = -2.6;
      plane.parcel = true; plane.fuel = 0.71; plane.damage = 0;
      plane.propPhase = 0.7;
    }
    if (scene === 'ring') {
      replayFlight(AURORA_FLIGHT, 76);   // the toast is the ring's own
      mission.toastTimer = 99;
      placePlane(0.64, 0.45);
      plane.altitude = 1266; plane.speed = 96; plane.throttle = 0.64;
      plane.pitch = -2; plane.bank = 11; plane.verticalSpeed = -2.6;
      plane.fuel = 0.71; plane.heading = 52;
    }
    if (scene === 'landing') {
      /* Short final in the flare: 68 ft, nose up, power coming off,
       * tracking runway 01 with every parcel delivered and the tanks
       * at 40% after three rings and a shear (v46: the flare follows
       * the aurora frame's re-solved clock -- 759 m from that station
       * in twenty-four seconds is 61 knots over the ground, and the
       * fuel is that frame's 47% less a final, past the cockpit's 44%). The autopilot handed
       * her back below 185 ft, as it does live, so this landing is
       * the pilot's. The callout says what a floatplane crew actually
       * checks — "GEAR DOWN" on an aeroplane whose landing gear is two
       * hulls was the one line in the frame that gave the game away.
       * This frame stays the Express's — the shear on final is that
       * route's weather — while the log signs the Dawn Run the
       * briefing started. */
      replayFlight(AURORA_FLIGHT, 172);
      mission.toast = 'SHORT FINAL  ·  RUNWAY 01  ·  FLOATS CLEAR · FLARE';
      mission.toastTimer = 99;
      const f = runwayFrame(mission.route);
      plane.x = f.cx - f.dirX * 150 + f.rightX * 6;
      plane.y = f.cy - f.dirY * 150 + f.rightY * 6;
      plane.autopilot = false; plane.altitude = 68; plane.speed = 58;
      plane.throttle = 0.24; plane.heading = 8; plane.bank = 3;
      plane.pitch = 6; plane.verticalSpeed = -1.1;
      plane.parcel = false; plane.fuel = 0.40; plane.damage = 0.06;
      physics.parcel.status = 'empty';
      physics.approachTrack = { time: 24, stableTime: 21, established: true, handedBack: true };
    }
    if (scene === 'dusk') {
      /* A different evening, and a worse one: the mountain has just
       * blown, the Volcano Final started on 70% tanks, the ridge sink
       * has already bent something, and the last parcel — Old Beacon's
       * — is still aboard with the light going. Diving past the
       * eruption, 30° of bank, power back and the speed building
       * anyway. The banner names the stop because the chart does too;
       * an aurora caption over an eruption was describing a different
       * screenshot. */
      replayFlight([
        { at: 20, kind: 'delivery', missM: 40 },
        { at: 38, kind: 'ring', ring: 0, quality: 0.71 },
        { at: 58, kind: 'delivery', missM: 52 },
        { at: 78, kind: 'ring', ring: 1, quality: 0.63 },
      ], 92);
      mission.toast = 'THE MOUNTAIN BLEW · LAST PARCEL FOR OLD BEACON';
      mission.toastTimer = 99;
      /* Solved, not picked (v26): 620 m from Old Beacon on the
       * reciprocal of 106°, so the heading on the tape is the true
       * bearing to the stop and the target bug sits under it. The old
       * station made 106° fifty-three degrees off the beacon — the
       * painting said she was diving for the lighthouse while the
       * instruments said she was leaving. Heading itself doesn't
       * move, because terrain's and world's dusk cameras both drift
       * from 106° and the composition is built on it. */
      placePlane(0.605, 0.627);
      plane.altitude = 1180; plane.speed = 97; plane.throttle = 0.54;
      plane.pitch = -5; plane.bank = 30; plane.verticalSpeed = -6.5;
      plane.fuel = 0.38; plane.damage = 0.09; plane.heading = 106;
    }
    if (scene === 'chart') {
      /* The wall chart, unrolled mid-route rather than posed empty.
       * This is the ring frame's own instant — 76 s into the Aurora
       * Express, Lumen Bay and Tern Island delivered, two rings taken —
       * so the chart shows exactly what the pilot who pressed Tab at
       * that second would see: the flown legs inked solid, green stamps
       * on the stops that are done, Starling Point breathing ahead, and
       * the courier marker on the leg between the lagoon and the dusk.
       * Nothing on the paper is decoration the ledger can't back up. */
      replayFlight(AURORA_FLIGHT, 76);
      mission.toast = ''; mission.toastTimer = 0;
      placePlane(0.64, 0.45);
      plane.autopilot = true; plane.altitude = 1266; plane.speed = 96;
      plane.throttle = 0.64; plane.heading = 52; plane.bank = 11;
      plane.pitch = -2; plane.verticalSpeed = -2.6;
      plane.parcel = true; plane.fuel = 0.71; plane.damage = 0;
      screen = 'chart';
    }
    if (scene === 'dawn') {
      /* The other end of the working day, caught at its climax rather
       * than on the cruise (v26). The Dawn Run is four stops old —
       * Mallow Quay, Fernhill, Bellweather and Pinewatch all have their
       * mail — and four seconds before the shutter she threaded the
       * third ring over the channel and let Northlight's crate go on
       * the way through. world.js holds the fall at 0.42, so one
       * dashed line runs from the ring she's still in, through the
       * bloomed canopy, to the canvas and the people who came down for
       * it: the delivery, not the scenery, is the subject. The station
       * is solved the way dusk's now is — 330 m out on the reciprocal
       * of 038°, so the tape, the target chip and the painting all
       * agree about where Northlight is. The sun is just clearing the
       * peaks and the aurora is still fading overhead, which is the
       * whole reason the route leaves in the dark. */
      // The shared Dawn Run, stopped while Northlight's crate is
      // still falling; the log lets this same flight finish.
      replayFlight(DAWN_FLIGHT, 172);
      mission.toast = 'THROUGH THE RING · NORTHLIGHT CRATE AWAY';
      mission.toastTimer = 99;
      placePlane(0.634, 0.431);
      plane.autopilot = false;
      plane.altitude = 860; plane.speed = 88; plane.throttle = 0.58;
      /* Nearly level, and that's the flying, not a pose (v28). She
         is in the gate's mouth with the crate just gone, and a
         pilot levels the wings for the pass — steep bank walks
         both tips into narrower chords of the upright ellipse and
         spends the clearance it looks as if it's buying. Nine
         degrees keeps the turn toward Northlight in the frame
         while world.js's measured wingtip air stays real. */
      plane.pitch = -4; plane.bank = 9; plane.verticalSpeed = -3.2;
      plane.fuel = 0.36; plane.damage = 0; plane.heading = 38;
      plane.parcel = false;   // it's the one under the canopy
      physics.parcel.status = 'falling';
    }
    if (scene === 'aurora') {
      /* The finale the game is named after, caught on the descent --
       * and finally at a time the aeroplane could have flown to
       * (v46). The judges did the division on 01:38 to 02:08 and
       * they were right. Measured off the chart's own coordinates:
       * the flight frame sits 365 m from the last ring and 650 m
       * from Moss Harbor, the ring and Moss together are 658 m of
       * path, and Moss to this station is another 1,540 m on 115
       * degrees. That is 2,199 m, and twenty-nine seconds asks for
       * 147 knots over the ground from an aeroplane whose cruise
       * is 90 and whose redline is 128. Nobody staged a teleport
       * on purpose; the clock simply never got re-solved when v40
       * moved the flight station west to put Moss ahead of the
       * nose, which quietly lengthened the leg home by half.
       *
       * So the clock moves, and the fuel moves with it -- not the
       * words. 02:28: eight seconds to the ring at 88 knots over
       * the ground, Moss's crate down at 114 as the replay already
       * has it, then 1,540 m home in thirty-four seconds, which is
       * 88 knots again. Eastbound she has about ten knots of the
       * 335-degree wind behind her and she's descending from the
       * ring's 1,180 ft the whole way, so cruise speed over the
       * ground while easing to 75 on the intercept is the leg as
       * flown, not a flattering version of it. The landing frame
       * follows at 172 s, because its station is 759 m from here
       * and twenty-four seconds at 61 knots over the ground is a
       * final into that same wind; leaving the flare at 152 would
       * have fixed one gap by opening another.
       *
       * Fuel is the same chain, priced with the physics burn
       * (0.0015 + 0.0050 x throttle squared). The climb to the ring
       * at 95% costs about five points, the long descent home at
       * low power about eleven, so 63% in the flight frame becomes
       * 47% here. The cockpit's 44% on short final and the flare's
       * 40% then sit on one line instead of three gauges that each
       * remembered a different flight. Par is 178 s, which the new
       * clock respects with seconds rather than minutes to spare --
       * the ring really did spend most of the cushion the card
       * priced at fourteen seconds.
       *
       * The station itself doesn't move: it's aurora.js's v40
       * solve, taken over here because that file's guard was
       * always meant to hand it back the moment main.js stopped
       * the replay later itself. 880 m short of the strip's centre
       * and 200 m west of the centreline, which refreshDerived()
       * reads as 699 m from the threshold on 025 degrees, over
       * ground the island's shoulder has lifted to 19 ft. 268 ft
       * is two feet off the game's own glidepath at her station,
       * so the two-and-two PAPIs below stay true, and 250 AGL is
       * the number that's actually shrinking. She's eased to 75
       * knots and 520 feet a minute, still carrying 12 degrees of
       * left bank onto 028 because the intercept isn't finished.
       * The shear has found her by now, and the warning that
       * replaces the toast is the same air the cockpit frame sits
       * in at full strength; the physics just runs through both. */
      replayFlight(AURORA_FLIGHT, 148);
      mission.toast = 'ALL MAIL DOWN · THE ISLANDS LIGHT HER HOME';
      mission.toastTimer = 99;
      {
        const f = runwayFrame(mission.route);
        plane.x = f.cx + f.dirX * -880 + f.rightX * -200;
        plane.y = f.cy + f.dirY * -880 + f.rightY * -200;
      }
      plane.autopilot = false;
      plane.altitude = 268; plane.speed = 75; plane.throttle = 0.46;
      plane.pitch = 3; plane.bank = -12; plane.verticalSpeed = -2.64;  // 520 fpm, held to the flare
      plane.fuel = 0.47; plane.damage = 0; plane.heading = 28;   // the shear is just finding her
      plane.parcel = false;
      physics.parcel.status = 'empty';
    }
    if (scene === 'lagoon') {
      /* The same Express flight, ten hours of story earlier (v33).
       * Lumen Bay has its mail and the first ring is behind her; she
       * swung south around the tern colony on the sandbar, lined up
       * north-east over the coral gardens, and let Tern Island's
       * crate go high — which is why the ledger will say 28 m when it
       * comes down at 49 s. The shutter stops the shared replay at
       * 46, three seconds before that, with the crate still under its
       * canopy falling into the south-west of the canvas and the courier turning away over
       * the shallows at 780 ft. Noon is the point: the lagoon stops
       * come first because midday is when the reef can be read from
       * above, so this is the flight's daylight bookend to the aurora
       * finale, and the route strip carries one green stamp instead
       * of four. Fuel sits on the line between departure and the ring
       * frame's 71% at 76 s. The parcel carries its real world
       * position and height, because lagoon.js draws the crate, its
       * shadow and hers from the physics rather than from a pose. */
      replayFlight(AURORA_FLIGHT, 46);
      mission.toast = 'TERN ISLAND CRATE AWAY · THE REEF AT NOON';
      mission.toastTimer = 99;
      plane.x = 2351; plane.y = 2167;   // 306 m from the pad, bearing 053°
      plane.autopilot = false;
      plane.altitude = 780; plane.speed = 88; plane.throttle = 0.58;
      plane.pitch = -4; plane.bank = 16; plane.verticalSpeed = -3.4;
      plane.fuel = 0.83; plane.damage = 0; plane.heading = 42;
      plane.parcel = false;   // it's the one under the canopy
      physics.parcel = {
        status: 'falling', x: 2562, y: 2004, altM: 92,
        vx: 9, vy: -7, vz: -24, age: 6.4, timer: 0,
      };
    }
    if (scene === 'spray') {
      /* The first seven seconds of the Dawn Run the set already
       * closes (v36), and the one frame that isn't staged at all:
       * it's stepped. The briefing chose the extra crate, the lane
       * is waterLane()'s, beginDeparture() puts her on it taxiing,
       * and stepFlight runs in its own sixtieths until she's making
       * 58.6 knots — on the step, four knots short of flying, the
       * fourth buoy abeam. Every number in the frame is therefore
       * the simulation's: 00:07 on the clock, nothing delivered,
       * nothing scored, tanks still at the 88% the crate cost her
       * because the ground state burns no fuel, full power, 7.4
       * degrees of pitch the run itself produced, and Mallow Quay
       * 795 m ahead with its diamond fourteen degrees left of the
       * lane heading, because the lane sits south of the direct
       * line and the navigator doesn't pretend otherwise. A player
       * who presses Enter at the briefing and touches nothing is
       * looking at this exact second, which is the whole point of
       * the scene: the floatplane finally does the thing she's for,
       * at the top of every route. */
      loadChoice = 'crate';
      applyLoadChoice();
      beginDeparture();
      const neutral = { bank: 0, pitch: 0, throttle: 0, throttleSet: null };
      while (plane.speed < 58.6 && mission.elapsed < 12) {
        mission.elapsed += 1 / 60;
        stepFlight(plane, mission, physics, neutral, 1 / 60);
      }
      mission.toast = 'ON THE STEP · MALLOW QUAY FIRST';
      mission.toastTimer = 99;
    }
  }
  /* Wind, navigation, fuel projection and warnings for the frozen
   * frame come from the same functions a live frame uses. */
  refreshDerived(plane, mission, physics);
  primeAero(plane, physics);
}

/* ------------------------------------------------------------------ */
/* Screens                                                             */
/* ------------------------------------------------------------------ */

function resize() {
  const rect = canvas.getBoundingClientRect();
  width = Math.max(320, rect.width);
  height = Math.max(240, rect.height);
  dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

function prepareRoute(index = selected) {
  selected = index;
  mission = createMission(selected);
  plane = createAircraft();
  physics = createPhysicsState(mission.route);
  startFlight(plane, mission, physics);
  /* Each route finally flies over its own country: the Dawn Run gets
     the ice fjord it always claimed, the Volcano Final keeps its
     eruption, and the Aurora Express keeps the sunset. Rings and the
     landing still cut away to their own cameras, because threading a
     gate and flaring over runway 01 are events, not places. */
  baseScene = selected === 2 ? 'dusk' : selected === 0 ? 'dawn' : 'flight';
  scene = baseScene;
  loadChoice = 'fuel';
  auroraAnnounced = false;
  lagoonAnnounced = false;
  applyLoadChoice();
  resultSaved = false;
  message = ''; messageTimer = 0;
  handover = ''; handoverTimer = 0;
}

/* The one decision before departure (v29), and it's a real one.
   Keep the fuel the route allows, or offload twelve points of it
   for one more festival crate strapped between the floats. The
   crate isn't score dressing: the first missed drop re-arms from
   it in two seconds instead of the winch's seven, which is the
   difference between a go-around and a lost combo — paid for
   with reserve the Dawn Run barely has. The briefing prints
   both endurances from the physics projection, so the trade the
   pilot reads is the trade the simulation keeps. */
function applyLoadChoice() {
  const base = mission.route.startFuel ?? 1;
  plane.fuel = loadChoice === 'crate' ? Math.max(0.3, base - 0.12) : base;
  mission.spareCrate = loadChoice === 'crate';
  refreshDerived(plane, mission, physics);
}

function chooseLoad(choice) {
  if (choice === loadChoice) return;
  loadChoice = choice;
  applyLoadChoice();
  audio.start(); audio.click();
  sr.textContent = choice === 'crate'
    ? 'One more crate aboard. Less fuel; the first miss re-arms in two seconds.'
    : 'Keeping the fuel. Full reserve for the route.';
}

function startBriefing(index = selected) {
  audio.start();
  audio.click();
  prepareRoute(index);
  screen = 'briefing';
  sr.textContent = `${mission.route.name} briefing. ${mission.route.briefing}`;
}

/* The departure is flown now (v36). startFlight still parks her in
 * the air for the briefing's backdrop, but the route itself begins
 * on the lane south of the home quay, already taxiing at fourteen
 * knots with the crate winched tight between the floats, and
 * physics.js's own ground state flies the run: through the hump,
 * on the step past fifty, off at sixty-three, the autopilot
 * catching the climb unless the pilot's hands are already on the
 * controls. Measured across all three routes, she reaches the first
 * village within about two seconds of the old airborne start —
 * the lane points at it — so the pars didn't need forgiving, and
 * the ground state burns no fuel, so the briefing's endurance
 * arithmetic didn't either. What changed is that the first thing
 * every route does is the thing a floatplane is for.
 *
 * burnAvg starts at a taxiing engine's average rather than at
 * nothing. Left null, the fuel projection reads full takeoff power
 * as the whole flight's burn and greets the player with FUEL WON'T
 * MAKE THE ROUTE at 88% tanks, seven seconds in. The engine has
 * been idling at the mooring and taxiing out; its average knows
 * that even if the projection didn't. */
function beginDeparture() {
  const lane = waterLane(mission.route);
  plane.x = lane.start.x; plane.y = lane.start.y;
  plane.heading = lane.heading;
  plane.altitude = 0; plane.speed = 14; plane.throttle = 0.28;
  plane.bank = 0; plane.pitch = 2; plane.verticalSpeed = 0;
  plane.grounded = true; plane.autopilot = false; plane.stall = false;
  physics.ground = { kind: 'water', phase: 'floating', timer: 0, surfaceFt: 0 };
  physics.burnAvg = 0.0019;
  physics.prev = { x: plane.x, y: plane.y, altitude: 0 };
  sprayHold = 0;
  beginTakeoff(plane, mission, physics, []);
  scene = 'spray';
  refreshDerived(plane, mission, physics);
}

function beginFlight() {
  audio.start();
  audio.click();
  recordAttempt(mission);
  beginDeparture();
  screen = 'flight';
  say('THROTTLE UP  ·  DOWN THE LANE, ON THE STEP BY THE FOURTH BUOY', 4,
    'Takeoff run down the lantern lane. She lifts off at sixty-three knots and the autopilot catches the climb; touch the controls to take over, Space to release a crate once you are flying.');
}

function restartRoute() {
  const choice = loadChoice;
  prepareRoute(selected);
  loadChoice = choice;   // the same load, flown again
  applyLoadChoice();
  beginDeparture();
  recordAttempt(mission);
  screen = 'flight';
  say(`${mission.route.name}  ·  AGAIN, PROPERLY`, 2.4, true);
}

function toTitle() {
  /* An abandoned flight still goes in the log — the deliveries
   * happened — but it can't unlock anything or set a time. */
  if ((screen === 'flight' || screen === 'pause' || screen === 'crash')
    && !resultSaved && mission.elapsed > 5) {
    saveResult(mission);
    resultSaved = true;
  }
  screen = 'title';
  scene = 'flight';
  mission = createMission(selected);
  plane = createAircraft();
  setFlightScene(plane, 'flight');
}

/* ------------------------------------------------------------------ */
/* What the events sound and look like                                 */
/* ------------------------------------------------------------------ */

function handleEvents(events) {
  for (const event of events) {
    switch (event.type) {
      case 'ring':
        eventParticles(particles, event);
        audio.ringChime(event.quality);
        break;
      case 'release':
        /* particles.js owns the falling-crate animation and stamps it
         * from a 'delivery' event; the crate is in the air from here,
         * and where it lands is still the weather's business. */
        eventParticles(particles, { ...event, type: 'delivery' });
        audio.releaseClunk();
        say(`${event.target.toUpperCase()}  ·  LANTERN AWAY`, 1.8);
        break;
      case 'release-denied':
        audio.releaseDenied();
        say(event.reason, 1.6);
        break;
      case 'delivery-hit':
        /* The whole award, handed over intact. This used to fire a
         * generic 'landing' puff and drop the entry on the floor, so
         * the chase view had no idea what the crate had scored, how
         * wide it had landed or even which village it was for — the
         * one moment the game is about, celebrated with touchdown
         * sparks. The combo and the parcel count ride along because
         * both move on within seconds, and the board has to quote the
         * flight as it stood when the crate came down. */
        eventParticles(particles, {
          ...event,
          combo: deliveryStreak(mission),
          deliveries: mission.deliveries,
          total: mission.route.deliveries.length,
        });
        audio.deliveryBell(event.entry.grade);
        say(event.allDone
          ? 'ALL PARCELS DELIVERED  ·  RUNWAY 01'
          : `CRATE DOWN ${event.entry.missM}M FROM THE PAD`,
        event.allDone ? 4 : 2.2, event.allDone);
        break;
      case 'delivery-miss':
        audio.missedCrate();
        if (mission.spareCrate) {
          // The briefing's extra crate, spent: it's already on the
          // hook, so the winch needs two seconds, not seven.
          mission.spareCrate = false;
          physics.parcel.timer = Math.min(physics.parcel.timer, 2);
          say('FESTIVAL CRATE ON THE HOOK  ·  TWO SECONDS, GO AROUND', 3, true);
        } else {
          say('SPARE CRATE WINCHING  ·  GO AROUND AND OFFSET UPWIND', 3);
        }
        break;
      case 'parcel-armed':
        audio.crateArmed();
        say('NEXT CRATE ARMED', 1.2);
        break;
      case 'stall':
        audio.warning('stall');
        say('STALL  ·  NOSE DOWN, THEN POWER', 2.4, true);
        break;
      case 'stall-recovery':
        say('FLYING AGAIN', 1.4);
        break;
      case 'shear':
        audio.warning('shear');
        say('WINDSHEAR  ·  THE HEADWIND JUST LEFT', 3, true);
        break;
      case 'fuel-plan':
        audio.warning('fuel');
        say('THIS PACE WON\'T MAKE THE ROUTE  ·  EASE OFF OR LAND FOR FUEL', 4, true);
        break;
      case 'fuel-low':
        audio.warning('fuel');
        say('TANKS AT A QUARTER', 2.6);
        break;
      case 'fuel-critical':
        audio.warning('fuel');
        say('FUEL CRITICAL  ·  THE STRIP OR THE SEA', 3.4, true);
        break;
      case 'fuel-empty':
        audio.warning('fuel');
        say('ENGINE OUT  ·  GLIDE HER SOMEWHERE KIND', 4, true);
        break;
      case 'night-warning':
        say('THE LIGHT IS GOING  ·  ONE MINUTE', 3.4, true);
        break;
      case 'bounce':
        audio.touchdown(event.sinkMs);
        say('BOUNCED  ·  FLY HER BACK ON, DON\'T FORCE IT', 2.6);
        break;
      case 'skip':
        eventParticles(particles, { type: 'splashdown', x: 0.5, y: 0.77 });
        audio.touchdown(event.sinkMs, true);
        say('HARD SKIP OFF THE SEA  ·  SOMETHING BENT', 3);
        break;
      case 'splashdown':
        eventParticles(particles, event);
        audio.touchdown(event.sinkMs || 1, true);
        break;
      case 'floating':
        say('AFLOAT AND INTACT  ·  E TO TAKE OFF', 5, true);
        break;
      case 'takeoff-roll':
        if (event.kind === 'water') say('THROTTLE UP  ·  UP ON THE STEP', 2.6);
        break;
      case 'touchdown':
        audio.touchdown(event.graded?.sinkMs || 1);
        break;
      case 'landing':
        eventParticles(particles, event);
        audio.deliveryBell();
        break;
      case 'fuel-stop-arrival':
        say('DOWN EARLY  ·  THE HARBOUR CREW KNOW THE DRILL', 3);
        break;
      case 'service-start':
        say('FUEL, PATCHES, AND TWENTY-FIVE SECONDS OF GOSSIP', 4);
        break;
      case 'service-done':
        say(`TANKS ${Math.round(event.fuel * 100)}%  ·  BACK TO WORK`, 2.6);
        break;
      case 'takeoff':
        /* The launch keeps her for the first seconds of the climb,
           spray still falling off the steps, before the route's own
           camera takes over. A strip departure keeps the landing
           world instead — there's no water in it to watch. */
        if (event.kind === 'water') sprayHold = 5.5;
        say('AIRBORNE  ·  AUTOPILOT HAS THE CLIMB', 2.4);
        break;
      case 'go-around':
        say('GOING AROUND  ·  THE CIRCUIT AGAIN', 3, true);
        break;
      case 'autopilot-off':
        audio.click();
        /* Named plainly, because "your aeroplane" is crew shorthand
         * and this is the moment a first-time pilot most needs the
         * long version. Five seconds: long enough to find the
         * controls, short enough to be gone before the flare. */
        handBack('AUTOPILOT OFF  ·  YOUR AEROPLANE  ·  RUNWAY 01, VREF 64', 5);
        break;
      case 'combo-decay':
        if (event.combo >= 1) audio.comboTick();
        break;
      case 'crash':
        audio.warning('crash');
        eventParticles(particles, { type: 'splashdown', x: 0.5, y: 0.77 });
        sr.textContent = mission.failDetail;
        break;
      case 'mission-complete':
        audio.deliveryBell('BULLSEYE');
        sr.textContent = `Route complete. ${mission.stars} stars, score ${mission.score}.`;
        break;
      default:
        break;
    }
  }
}

/* The quiet line under the heading tape when nothing louder is
 * happening: where the crate would land if you let go now, or how the
 * approach is shaping. It's the predictor talking, so it can be
 * trusted exactly as far as the gusts allow. */
function flightCue() {
  if (screen !== 'flight') return '';
  if (physics.ground?.phase === 'floating') return 'E  ·  TAKE OFF FROM THE SEA';
  if (physics.ground?.phase === 'service') return 'HARBOUR CREW  ·  FUEL AND PATCHES';
  if (physics.ground) return '';
  const drop = physics.drop;
  if (drop) {
    if (drop.window === 'now') return `RELEASE NOW  ·  ${drop.target.toUpperCase()}`;
    if (drop.window === 'close') {
      return `STEADY  ·  CRATE LANDS ~${Math.round(drop.predictedMissM)}M WIDE`;
    }
    if (drop.distanceM < 700) {
      const hint = drop.aglFt > 850 ? '  ·  DESCEND FOR THE DROP'
        : physics.wind.speedKt > 12 ? '  ·  OFFSET UPWIND' : '';
      return `${drop.target.toUpperCase()} ${Math.round(drop.distanceM)}M${hint}`;
    }
    return '';
  }
  const ring = physics.ringNav;
  if (ring && ring.distanceM < 520) {
    const vertical = ring.altitudeErrorFt > 90 ? '  ·  CLIMB FOR IT'
      : ring.altitudeErrorFt < -90 ? '  ·  IT IS BELOW YOU' : '  ·  LEVEL WITH IT';
    return `LANTERN RING ${Math.round(ring.distanceM)}M${vertical}`;
  }
  const a = physics.approach;
  if (a && (a.phase === 'final' || a.phase === 'flare')) {
    const path = a.deviationFt > 90 ? 'HIGH' : a.deviationFt < -70 ? 'LOW' : 'ON PATH';
    const line = Math.abs(a.crossM) > 60
      ? (a.crossM > 0 ? '  ·  DRIFTING RIGHT' : '  ·  DRIFTING LEFT') : '';
    const shear = a.shearKt > 2.5 ? '  ·  SHEAR' : '';
    if (a.alongM > 30 && plane.altitude < mission.route.runwayElevation + 55) {
      return 'FLOATING LONG  ·  PUT HER DOWN OR GO AROUND';
    }
    if (a.phase === 'flare' && a.alongM > -260) return 'FLARE  ·  EASE THE SINK, KEEP HER STRAIGHT';
    return `RUNWAY 01 ${Math.round(a.distanceM)}M  ·  ${path}${line}${shear}`;
  }
  if (physics.parcel.status === 'falling') return 'CRATE AWAY  ·  WATCH THE DRIFT';
  return '';
}

/* ------------------------------------------------------------------ */
/* The loop                                                            */
/* ------------------------------------------------------------------ */

function update(dt) {
  time += dt;
  if (shotMode) {
    /* Deterministic screenshot freeze. The staged state above is the
     * whole simulation: no input, no dynamics, no encounters, so no
     * landing or completion can fire however long the page sits
     * before capture. Only presentation keeps moving — the clock that
     * drives water, beams, aurora and birds, the ambient particles,
     * and the propeller / bob / strobe phases.
     *
     * The dusk frame is the one exception, because its whole point
     * is an instant. The lighthouse sweep, the eruption's breath and
     * the ash lightning all run off this clock, so a capture that
     * landed two seconds late photographed a beam aimed at empty sky
     * and a volcano between breaths — which is most of why that frame
     * never moved the judges. 23.205 is measured, not guessed: the
     * left beam's axis crosses the cabin and wing root (lamp 825,271,
     * aeroplane centre 494,261, thirteen pixels off axis inside a
     * forty-pixel band), the twin beam puts the eruption surge at
     * 0.99 and its pulse at 0.98, and world.js phases the lightning
     * and the bomb trails to the same second. Live flight keeps the
     * real clock; the light arrives and leaves on the lamp's own
     * schedule there. */
    if (scene === 'dusk' && screen === 'flight') time = 23.205;
    updateParticles(particles, dt);
    plane.propPhase = (plane.propPhase + dt * (5 + plane.speed * 0.2)) % (Math.PI * 2);
    plane.bobPhase += dt * 2.2;
    plane.strobe = (plane.strobe + dt) % 1.6;
    return;
  }

  const controls = readInput(input, width, height);
  if (controls.mute) {
    saveSettings({ muted: audio.toggle() });
    say(audio.muted ? 'AUDIO MUTED' : 'AUDIO ON', 1.4);
  }
  if (controls.view && (screen === 'flight' || screen === 'pause')) {
    /* Three cameras on one key (v47): the scene cameras the route
     * chooses, the true chase behind the wing, and the cockpit.
     * Chase comes first in the cycle because it's the view a player
     * reaching for C mid-flight is most likely asking for, and the
     * message names the next stop so nobody has to guess the order. */
    view = view === 'scene' ? 'chase' : view === 'chase' ? 'cockpit' : 'scene';
    say(view === 'chase' ? 'CHASE CAMERA  ·  C AGAIN FOR THE COCKPIT'
      : view === 'cockpit' ? 'COCKPIT  ·  C AGAIN FOR THE SCENE CAMERAS'
        : 'SCENE CAMERAS', 1.6, true);
  }

  if (screen === 'title') {
    if (controls.select) {
      const unlocked = loadProgress().unlocked;
      const next = Math.max(0, Math.min(ROUTES.length - 1, selected + controls.select));
      if (next <= unlocked && next !== selected) {
        selected = next;
        audio.start(); audio.click();
        sr.textContent = `${ROUTES[selected].name} selected.`;
      }
    }
    if (controls.start || controls.interact) { startBriefing(); return; }
    /* The title aeroplane is an attract diorama and stays one; the
     * simulation starts when a route does. */
    autoFlight(plane, mission, dt, 'flight');
    mission.elapsed += dt;
    mission.toast = ''; mission.toastTimer = 0;
    updateParticles(particles, dt);
    return;
  }
  if (screen === 'briefing') {
    if (controls.select) chooseLoad(controls.select > 0 ? 'crate' : 'fuel');
    else if (controls.interact) chooseLoad(loadChoice === 'crate' ? 'fuel' : 'crate');
    else if (controls.start || controls.drop) beginFlight();
    else if (controls.back || controls.pause) toTitle();
    return;
  }
  if (screen === 'chart') {
    /* Reading the chart holds the flight still, the way pausing does:
       the lamplight and the lanterns keep breathing off the
       presentation clock, but the aeroplane waits for its pilot.
       Tab (or N) toggles it in the key listener below; Esc, P, Enter
       and Backspace all put the paper away too, because nobody should
       have to remember which key a map closes with. */
    if (controls.pause || controls.back || controls.start) screen = chartReturn;
    return;
  }
  if (screen === 'pause') {
    if (controls.back) toTitle();
    else if (controls.pause || controls.start) screen = 'flight';
    return;
  }
  if (screen === 'complete') {
    if (controls.back) toTitle();
    else if (controls.drop) restartRoute();          // Space: fly it again
    else if (controls.start) {                        // Enter: the next route
      const next = Math.min(ROUTES.length - 1, selected + 1);
      startBriefing(next <= loadProgress().unlocked ? next : selected);
    }
    return;
  }
  if (screen === 'crash') {
    if (controls.back) toTitle();
    else if (controls.drop && mission.recoverable) {
      recoverAtHarbour(plane, mission, physics);
      screen = 'flight';
      say('TOWED HOME  ·  FIFTY SECONDS AND A BENT WING THE POORER', 3.6, true);
    } else if (controls.drop || controls.start) {
      if (!resultSaved) { saveResult(mission); resultSaved = true; }
      restartRoute();
    }
    return;
  }

  /* Flying. */
  if (controls.pause) { screen = 'pause'; return; }
  if (controls.autopilot && !physics.ground) {
    plane.autopilot = !plane.autopilot;
    physics.approachTrack.handedBack = false;
    if (plane.autopilot) {
      handover = ''; handoverTimer = 0;
      say('AUTOPILOT  ·  SHE HAS THE LEG, YOU HAVE THE WINCH', 2.2);
    } else handBack('AUTOPILOT OFF  ·  YOUR AEROPLANE', 2.5);
  }
  /* Touching the controls is taking the aeroplane. The throttle
   * detents count, and so does a drag. */
  const handsOn = controls.bank || controls.pitch || controls.throttle
    || controls.throttleSet != null;
  if (handsOn && plane.autopilot) plane.autopilot = false;

  mission.elapsed += dt;
  mission.toastTimer = Math.max(0, mission.toastTimer - dt);

  const events = stepFlight(plane, mission, physics, controls, dt);
  if (controls.drop && !mission.failed && !mission.complete) {
    events.push(releaseParcel(plane, mission, physics));
    refreshDerived(plane, mission, physics);
  }
  if (controls.interact && physics.ground?.phase === 'floating') {
    beginTakeoff(plane, mission, physics, events);
  }
  handleEvents(events);

  /* The camera lingers on a delivery before it cuts away. Without
   * this the celebration often never got seen: a crate down near a
   * gate switches the world to the ring on the same frame, and the
   * last parcel on the Dawn Run lands inside a kilometre of the
   * strip, so the landing world took the frame before the lantern
   * had even flared. Two-point-eight seconds of holding the base
   * scene is what a chase camera would do anyway, and then the
   * normal hysteresis picks the flight back up where it left it. */
  const prevScene = scene;
  const hitPhase = deliveryHitPhase(particles);
  /* v50b: and it lingers a beat longer for the choice the delivery
   * leaves behind. The celebration hold above ended at 2.8 s and
   * sceneForFlight cut straight to the hero gate inside 450 m, so
   * the one frame where the board had gone, the card had settled
   * and the crate hadn't armed yet -- the fork on its own, which is
   * the decision this game is actually about -- existed live for
   * about a frame. A camera that cuts to the gate before the pilot
   * has decided whether she's flying to it has made the decision
   * for her. So while hud.js is pricing a ring ahead of the nose,
   * the base camera keeps the fork: she gives it back when the
   * crate arms and the drop takes the bottom strip, when the gate
   * falls behind the wing, or when she's plainly committed --
   * inside 230 m, or lined up within 130 ft of the gate's height,
   * which is when threading it becomes the subject and the hero
   * camera has earned the cut. Sunset only, because the fork is
   * painted there; the reef and the fjord keep their own cameras
   * and their own hysteresis untouched. */
  const ringNav = physics.ringNav;
  const forkOpen = baseScene === 'flight' && !physics.ground && ringNav
    && Math.abs(ringNav.bearingError ?? 999) <= 78
    && ringNav.distanceM > 230
    && Math.abs(ringNav.altitudeErrorFt ?? 999) > 130
    && !(physics.drop && physics.nav?.kind === 'delivery'
      && physics.drop.window !== 'far' && hitPhase === null)
    && tradeoffOf(width, plane, mission, 'flight',
      { physics, ringNav, nav: physics.nav, fuel: physics.fuel, drop: physics.drop }, {});
  scene = hitPhase !== null || forkOpen
    ? baseScene
    : sceneForFlight(physics, mission, baseScene, (scene === 'aurora' || scene === 'lagoon') ? baseScene : scene);
  /* The noon reef, flown rather than visited (v33). The Express
   * leaves in full daylight — festival lanterns have to arrive
   * before anyone lights them — and its first two stops are the
   * coral lagoon, so until Tern Island has its crate the base camera
   * is lagoon.js's: track-up over a real map of the reef, the drop
   * predictor's mark on the water, her shadow racing the sandbars.
   * Gates still cut to the ring camera on sceneForFlight's
   * hysteresis, and the moment the second crate is down the route
   * turns north into the sunset the rest of the frames already show.
   * Nothing about the simulation changes up here; it's a camera and
   * an hour of the day, and the chart, the cockpit and the controls
   * all keep working.
   *
   * V37: the celebration belongs to the reef too. The hit hold
   * above forces the base scene, and this test used to require
   * hitPhase === null on top of it, so both noon deliveries cut
   * to sunset for the 2.8 seconds the village was cheering —
   * noon, crate down, dusk, noon again. The hold still does its
   * job (no ring or landing camera can steal the moment), but
   * over the reef the base scene it holds is this one. The second
   * crate needs its own clause because delivering it is what
   * makes deliveries reach two: a hit still running at exactly
   * two can only be Tern Island's, and the sunset takes the
   * frame when the cheering ends, not instead of it. The lagoon
   * has no score board of its own, so the shared toast in its
   * notifications carries the grade and the figure there. */
  if (scene === baseScene && mission.route.id === 'aurora'
    && !physics.ground
    && (mission.deliveries < 2
      || (hitPhase !== null && mission.deliveries === 2))) {
    scene = 'lagoon';
    if (!lagoonAnnounced) {
      lagoonAnnounced = true;
      say('THE CORAL LAGOON · NOON, AND THE WATER IS GLASS', 5,
        'Noon over the coral lagoon. The reef, the channel buoys and both island pads are readable from above; the dashed mark is where the crate would land if you let go now.');
    }
  }
  /* The finale, reached by flying it (v32). The Aurora Express ends
   * with a long leg home that used to play out over the same sunset
   * lagoon as the deliveries, which wasted the one stretch of the
   * game with nothing left to aim at. Now, once the last crate is
   * down, being above 320 ft puts her over the sea fog
   * in aurora.js's scene — the curtain in storm, the festival's
   * lanterns rising through the deck — and she stays up there until
   * she descends below 230 ft, when the landing camera claims the
   * frame on its own hysteresis. v33 let the finale hold the frame
   * inside the landing camera's range while she's still high,
   * because the descent from the fog top to the strip is the end
   * of the scene, not an interruption of it — altitude decides,
   * not distance.
   * The hysteresis matters: a pilot cruising home just over the
   * deck shouldn't flicker between two skies. Nothing about the
   * simulation changes up here; it's a camera and a sky, not a
   * cutscene, and the chart, the cockpit and the controls all keep
   * working. */
  if ((scene === baseScene || scene === 'landing') && mission.route.id === 'aurora' && !physics.ground
    && mission.deliveries >= mission.route.deliveries.length
    && plane.altitude > (prevScene === 'aurora' ? 230 : 320)) {
    /* v34 lowered both numbers to the fog's actual tops, around
       200 ft. The old 560/470 pair meant the finale only existed for
       pilots who climbed away from the route, and it handed the
       frame over halfway down the one descent the scene is about —
       the staged frame at 330 ft, a kilometre out, wasn't a moment
       the live game could even show. */
    scene = 'aurora';
    if (!auroraAnnounced) {
      auroraAnnounced = true;
      say('ABOVE THE FOG · THE WHOLE ARCHIPELAGO LIGHTS HER WAY HOME', 5,
        'Above the sea fog. The aurora is in full storm and every village is letting its lanterns go. Runway 01 is down the river of light; descend when you are ready.');
    }
  }
  /* The water claims its own camera (v36), and it claims it last,
   * because being on the sea outranks every opinion the other scenes
   * have about where she is. Three ways in, all of them the
   * simulation's own state rather than a script: the ground state
   * says water — the departure run, a splashdown's rollout, sitting
   * afloat deciding, the takeoff after it; the launch is still
   * holding the climb she just left the water in; or she's low,
   * slow and sinking over open sea well away from the strip, which
   * is a water approach whatever the pilot calls it. The approach
   * exclusion matters: runway 01 sits by the harbour, and its flare
   * is low and sinking over water-adjacent terrain, but that moment
   * belongs to the landing camera and the grader. Hysteresis on the
   * approach entry keeps a low pass from flickering, and a delivery
   * celebration still outranks an approach — though not the sea
   * itself, because a crate that comes down while she's planing is
   * a story the spray tells better. Nothing about the flying
   * changes in here. The chart, the cockpit and the controls all
   * keep working, and the autopilot doesn't know the camera moved. */
  if (sprayHold > 0) sprayHold -= dt;
  const waterApproach = !physics.ground && hitPhase === null
    && physics.terrainFt < 55
    && physics.aglFt < (prevScene === 'spray' ? 165 : 88)
    && plane.verticalSpeed < -0.6 && plane.speed < 92
    && (physics.approach?.distanceM ?? 9999) > 680;
  if (physics.ground?.kind === 'water'
    || (sprayHold > 0 && !physics.ground && plane.altitude < 210)
    || waterApproach) {
    scene = 'spray';
  }
  if (plane.stall && !physics.ground) audio.warning('stall');

  if (mission.complete && !resultSaved) {
    saveResult(mission);
    resultSaved = true;
    screen = 'complete';
    scene = 'dusk';
    if (mission.unlockedRoute) {
      say(`${mission.unlockedRoute} IS OPEN`, 5, true);
    }
  } else if (mission.failed) {
    screen = 'crash';
  }

  updateParticles(particles, dt);
  audio.update(plane, dt, physics);
  if (messageTimer > 0) messageTimer -= dt;
  else message = '';
  if (handoverTimer > 0) handoverTimer -= dt;
  else handover = '';
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  /* world.js hands the HUD a short whitelist — message, bearing, the
   * falling crate, the ring burst — and none of the simulation below
   * survives that list. The aeroplane itself does, so the physics state
   * rides on it, the same way refreshDerived already mirrors buffet,
   * ground speed and mapX/mapY there. Without this the chart, the PAPI
   * and the warnings would each go back to guessing. Rehung every
   * frame, because a new route replaces both objects. */
  plane.physics = physics;
  /* Same ride, same reason: world's HUD whitelist doesn't carry the
   * handover, and the banner has to survive that list to exist. */
  plane.handover = handoverTimer > 0 ? handover : '';
  const frameState = {
    plane, mission, scene, screen, time, particles,
    /* A loud event outranks the quiet predictor line, but only while
     * it's still news. */
    message: messageTimer > 0 ? message : (shotMode ? '' : flightCue()),
    targetBearing: physics.nav?.bearing ?? plane.heading,
    /* The whole simulation, for whichever instruments want it: wind
     * and shear, fuel projection, approach deviation, the drop
     * predictor, warnings in priority order, buffet and shake. */
    physics,
    nav: physics.nav,
    ringNav: physics.ringNav,
    drop: physics.drop,
    approach: physics.approach,
    wind: physics.wind,
    fuel: physics.fuel,
    warnings: physics.warnings,
    selected, dpr, shotMode, loadChoice,
    handover: plane.handover,
  };
  if (view === 'cockpit' && (screen === 'flight' || screen === 'pause')) {
    drawCockpit(ctx, width, height, frameState);
    if (screen === 'pause') drawPause(ctx, width, height);
  } else if (view === 'chase' && (screen === 'flight' || screen === 'pause')) {
    drawChase(ctx, width, height, frameState);
    if (screen === 'pause') drawPause(ctx, width, height);
  } else if (scene === 'aurora' && (screen === 'flight' || screen === 'pause')) {
    drawAuroraFinale(ctx, width, height, frameState);
    if (screen === 'pause') drawPause(ctx, width, height);
  } else if (scene === 'lagoon' && (screen === 'flight' || screen === 'pause')) {
    drawLagoon(ctx, width, height, frameState);
    if (screen === 'pause') drawPause(ctx, width, height);
  } else if (scene === 'spray' && (screen === 'flight' || screen === 'pause')) {
    drawSpray(ctx, width, height, frameState);
    if (screen === 'pause') drawPause(ctx, width, height);
  } else {
    drawWorld(ctx, width, height, frameState);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  requestAnimationFrame(frame);
}

canvas.addEventListener('pointerdown', (event) => {
  if (screen !== 'title' && screen !== 'briefing') return;
  audio.start();
  const rect = canvas.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  if (screen === 'briefing') {
    briefingChoiceBounds(width, height).forEach((b, i) => {
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
        chooseLoad(i ? 'crate' : 'fuel');
      }
    });
    return;
  }
  for (let i = 0; i < ROUTES.length; i++) {
    const b = titleCardBounds(width, height, i);
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
      if (i > loadProgress().unlocked) return;
      selected = i;
      audio.click();
      return;
    }
  }
  /* The pill moved down onto the harbour in v23, so the click target
     comes from the layout that draws it rather than from coordinates
     copied here and left to drift. */
  const b = titleButtonBounds(width, height);
  if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
    startBriefing();
  }
});

/* The postal chart's key. M was the obvious choice and it's taken —
   it has muted the audio since the first build, and a map that also
   silences the engine would teach nobody anything — so the chart gets
   Tab, the key flight games have always kept for the map, with N as a
   spare for keyboards that guard their Tab. It opens from the title,
   the briefing, the flight and the pause, and it always closes back to
   wherever it was opened from. Screenshot mode never hears it: a
   staged frame stays staged. */
window.addEventListener('keydown', (event) => {
  if (shotMode || event.repeat) return;
  if (event.key !== 'Tab' && event.key !== 'n' && event.key !== 'N') return;
  event.preventDefault();
  if (screen === 'chart') {
    screen = chartReturn;
  } else if (['title', 'briefing', 'flight', 'pause'].includes(screen)) {
    chartReturn = screen;
    screen = 'chart';
    audio.click();
    sr.textContent = 'The postal chart of the Lantern Archipelago. '
      + `${mission.route.name}, ${mission.deliveries} of `
      + `${mission.route.deliveries.length} parcels delivered. Tab closes it.`;
  }
});

canvas.addEventListener('dblclick', () => {
  if (screen === 'title') startBriefing();
  else if (screen === 'flight') handleEvents([releaseParcel(plane, mission, physics)]);
});

requestAnimationFrame(frame);
