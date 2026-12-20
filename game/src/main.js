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
import {
  createPilotHandbook, handleHandbookKeys, drawPilotHandbook,
} from './pilot-handbook.js';
import { createAudio } from './audio.js';
import { createFlightRecorder, recordFlightSample, noteRecorderEvent, buildIncidentReport } from './incident.js';
import { createRadio, radioHear, updateRadio, resetRadio } from './radio.js';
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
/* Last import on purpose: finale.js pulls in aurora.js and the
 * aircraft renderer, and the dossier's depth-first outline would
 * drag both in ahead of the simulation if it met this line early. */
import { drawIncidentReport, stageDebugCrash } from './incident-card.js';
import { drawTouchdown } from './finale.js';

/* The systems first, the tables they read further down: this file
 * is ordered so its opening declarations are the work it does. */

function update(dt) {
  time += dt;
  if (shotMode) {
    /* Deterministic screenshot freeze: the staged state is the whole
     * simulation, so no input, dynamics or encounter can fire however long
     * the page sits before capture; only the presentation clock (water,
     * beams, birds, propeller phase) keeps moving. The dusk frame pins even
     * that clock, because its subject is an instant: 23.205 is measured, with
     * the lighthouse beam crossing the cabin 13 px off axis inside a 40 px
     * band, the eruption surge at 0.99, and world.js phasing the ash
     * lightning to the same second. Live flight keeps the real clock. */
    if (scene === 'dusk' && screen === 'flight') time = 23.205;
    updateParticles(particles, dt);
    plane.propPhase = (plane.propPhase + dt * (5 + plane.speed * 0.2)) % (Math.PI * 2);
    plane.bobPhase += dt * 2.2;
    plane.strobe = (plane.strobe + dt) % 1.6;
    return;
  }

  const controls = readInput(input, width, height);
  /* The handbook outranks every screen: reading holds the flight
   * still, the way the chart does, and the book closes back to
   * wherever it was opened from because it never changed it. */
  if (handleHandbookKeys(handbook, controls, time, (t) => { sr.textContent = t; })) return;
  if (controls.mute) {
    saveSettings({ muted: audio.toggle() });
    say(audio.muted ? 'AUDIO MUTED' : 'AUDIO ON', 1.4);
  }
  if (controls.view && (screen === 'flight' || screen === 'pause')) {
    /* Three cameras on one key: the scene cameras the route chooses, the true
     * chase behind the wing, and the cockpit. Chase comes first because it's
     * what a player reaching for C mid-flight usually wants, and the message
     * names the next stop. */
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
    /* Reading the chart holds the flight still, the way pausing does: the
     * lamplight keeps breathing off the presentation clock, but the aeroplane
     * waits for its pilot. Tab, N, Esc, P, Enter and Backspace all put the
     * paper away. */
    if (controls.pause || controls.back || controls.start) screen = chartReturn;
    return;
  }
  if (screen === 'pause') {
    if (controls.back) toTitle();
    else if (controls.pause || controls.start) screen = 'flight';
    return;
  }
  if (screen === 'touchdown') {
    /* Signed, still on the strip: the card waits for the pilot, and
       the half second before it listens keeps a key pressed during
       the rollout from skipping the moment. */
    touchdownTimer += dt;
    plane.propPhase = (plane.propPhase + dt * 3) % (Math.PI * 2);
    plane.strobe = (plane.strobe + dt) % 1.6;
    updateParticles(particles, dt);
    if (controls.back) toTitle();
    else if (touchdownTimer > 0.5 && (controls.start || controls.drop || controls.interact)) {
      toFlightLog();
    }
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
      recorder = createFlightRecorder();
      screen = 'flight';
      say('TOWED HOME  ·  FIFTY SECONDS THE POORER, THE DELIVERIES KEPT', 3.6, true);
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

  recordFlightSample(recorder, plane, mission, physics);
  const events = stepFlight(plane, mission, physics, controls, dt);
  if (controls.drop && !mission.failed && !mission.complete) {
    events.push(releaseParcel(plane, mission, physics));
    refreshDerived(plane, mission, physics);
  }
  if (controls.interact && physics.ground?.phase === 'floating') {
    beginTakeoff(plane, mission, physics, events);
  }
  handleEvents(events);

  /* The camera lingers on a delivery before it cuts away: without the hold, a
   * crate down near a gate switches the world to the ring on the same frame
   * and the celebration never gets seen. 2.8 s of base scene, then the normal
   * hysteresis picks the flight back up. */
  const prevScene = scene;
  const hitPhase = deliveryHitPhase(particles);
  /* And it lingers a beat longer for the choice the delivery leaves behind.
   * While hud.js is pricing a ring ahead of the nose, the base camera keeps
   * the fork in frame -- cutting to the gate before the pilot has decided
   * whether she's flying to it would make the decision for her. The gate
   * camera earns the cut when the crate arms, when the gate falls behind the
   * wing, or when she's plainly committed: inside 230 m, or lined up within
   * 130 ft of the gate's height. Sunset only, because the fork is painted
   * there. */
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
  /* The noon reef, flown rather than visited. The Express leaves in full
   * daylight and its first two stops are the coral lagoon, so until Tern
   * Island has its crate the base camera is lagoon.js's: track-up over a real
   * map of the reef, the drop predictor's mark on the water, her shadow
   * racing the sandbars. Gates still cut to the ring camera, and the moment
   * the second crate is down the route turns north into the sunset. The
   * celebration belongs to the reef too, including Tern's own: a hit still
   * running at exactly two deliveries can only be Tern Island's, and the
   * sunset takes the frame when the cheering ends, not instead of it. Nothing
   * about the simulation changes up here; it's a camera and an hour of the
   * day. */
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
  /* The finale, reached by flying it. Once the last crate is down, being
   * above 320 ft puts her over the sea fog in aurora.js's scene -- the
   * curtain in storm, the festival's lanterns rising through the deck -- and
   * she stays up there until she descends below 230 ft, when the landing
   * camera claims the frame. Altitude decides, not distance, and the gap
   * between the two numbers is the hysteresis that keeps a pilot cruising
   * just over the deck from flickering between two skies. A camera and a sky,
   * not a cutscene. */
  if ((scene === baseScene || scene === 'landing') && mission.route.id === 'aurora' && !physics.ground
    && mission.deliveries >= mission.route.deliveries.length
    && plane.altitude > (prevScene === 'aurora' ? 230 : 320)) {
    /* Both numbers sit at the fog's actual tops, around 200 ft: any higher
     * and the finale would exist only for pilots who climbed away from the
     * route, and the descent that is the scene's whole point would hand over
     * halfway down. */
    scene = 'aurora';
    if (!auroraAnnounced) {
      auroraAnnounced = true;
      say('ABOVE THE FOG · THE WHOLE ARCHIPELAGO LIGHTS HER WAY HOME', 5,
        'Above the sea fog. The aurora is in full storm and every village is letting its lanterns go. Runway 01 is down the river of light; descend when you are ready.');
    }
  }
  /* The water claims its own camera, and it claims it last, because being on
   * the sea outranks every opinion the other scenes have. Three ways in, all
   * of them the simulation's own state: the ground state says water (the
   * departure run, a splashdown's rollout, sitting afloat, the takeoff after
   * it); the launch is still holding the climb she just left the water in; or
   * she's low, slow and sinking over open sea well away from the strip, which
   * is a water approach whatever the pilot calls it. Runway 01's flare is
   * excluded -- that moment belongs to the landing camera and the grader --
   * and hysteresis on the approach entry keeps a low pass from flickering. */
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
  /* The strip claims the ending (finale.js): contact on a finished
     route cuts to the rollout camera, the ground model decelerates
     her past the lamps, and the card appears when it signs the log
     at walking pace. A fuel stop doesn't get this camera -- the
     deliveries have to be done, the same test physics.js signs on. */
  if (physics.ground?.kind === 'runway'
    && ['rollout', 'signed'].includes(physics.ground.phase)
    && mission.deliveries >= mission.route.deliveries.length) {
    scene = 'touchdown';
  }
  if (plane.stall && !physics.ground) audio.warning('stall');

  if (mission.complete && screen === 'flight') {
    if (!resultSaved) { saveResult(mission); resultSaved = true; }
    // the card first, in the camera that watched her land
    screen = 'touchdown';
    scene = 'touchdown';
    touchdownTimer = 0;
    if (mission.unlockedRoute) {
      say(`${mission.unlockedRoute} IS OPEN`, 5, true);
    }
  } else if (mission.failed) {
    screen = 'crash';
  }

  updateParticles(particles, dt);
  audio.update(plane, dt, physics);
  /* The clearance watch and the channel queue. Flying only, like
   * the audio: pause and the chart hold the frequency still along
   * with the aeroplane. */
  updateRadio(radio, dt, plane, mission, physics);
  if (messageTimer > 0) messageTimer -= dt;
  else message = '';
  if (handoverTimer > 0) handoverTimer -= dt;
  else handover = '';
}

function handleEvents(events) {
  for (const event of events) {
    /* The ground hears the same event list the particles and the sound do,
     * and answers the ones it could actually know about. Live flight only, so
     * no staged frame can carry a call it didn't earn. */
    radioHear(radio, event, plane, mission, physics);
    noteRecorderEvent(recorder, event, mission);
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
        /* The whole award, handed over intact: what the crate scored, how
         * wide it landed, which village it was for, plus the combo and parcel
         * count as they stood when it came down, because both move on within
         * seconds. */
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
        /* The launch keeps her for the first seconds of the climb, spray
         * still falling off the steps. A strip departure keeps the landing
         * world; there's no water in it. */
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
        buildIncidentReport(recorder, plane, mission, physics);
        audio.warning('crash', event.reason, physics.ground?.kind === 'water');
        eventParticles(particles, { type: 'splashdown', x: 0.5, y: 0.77 });
        sr.textContent = `Incident report. ${recorder.report.title}. ${recorder.report.causes.join('. ')}. ${recorder.report.savedBy}.`;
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

function beginFlight() {
  audio.start();
  audio.click();
  recordAttempt(mission);
  beginDeparture();
  screen = 'flight';
  say('THROTTLE UP  ·  DOWN THE LANE, ON THE STEP BY THE FOURTH BUOY', 4,
    'Takeoff run down the lantern lane. She lifts off at sixty-three knots and the autopilot catches the climb; touch the controls to take over, Space to release a crate once you are flying.');
}

/* Onward: the harbour and the full ledger. */
function toFlightLog() {
  audio.click();
  screen = 'complete';
  scene = 'dusk';
  sr.textContent = `The flight log. ${mission.stars} stars, score ${mission.score}. `
    + 'Enter for the next route, Space to fly this one again.';
}

function startBriefing(index = selected) {
  audio.start();
  audio.click();
  prepareRoute(index);
  screen = 'briefing';
  sr.textContent = `${mission.route.name} briefing. ${mission.route.briefing}`;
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

/* The quiet line under the heading tape: where the crate would land if you
 * let go now, or how the approach is shaping. The predictor talking,
 * trustworthy exactly as far as the gusts allow. */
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
    return `LANTERN GATE ${Math.round(ring.distanceM)}M${vertical}`;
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

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  /* world.js hands the HUD a short whitelist -- message, bearing, the falling
   * crate, the ring burst -- and none of the simulation below survives that
   * list, so the physics state rides on the aeroplane itself, the way
   * refreshDerived already mirrors buffet and ground speed there. Rehung
   * every frame, because a new route replaces both objects. */
  plane.physics = physics;
  /* Same ride, same reason: world's HUD whitelist doesn't carry the
   * handover, and the banner has to survive that list to exist. */
  plane.handover = handoverTimer > 0 ? handover : '';
  plane.radio = radio;   // the strip rides the aeroplane for the same reason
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
    cardIn: shotMode ? 1 : 1 - (1 - Math.min(1, touchdownTimer / 0.5)) ** 2,
    handover: plane.handover,
  };
  if (screen === 'touchdown') {
    drawTouchdown(ctx, width, height, frameState);
  } else if (view === 'cockpit' && (screen === 'flight' || screen === 'pause')) {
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
  } else if (scene === 'touchdown' && (screen === 'flight' || screen === 'pause')) {
    drawTouchdown(ctx, width, height, frameState);
    if (screen === 'pause') drawPause(ctx, width, height);
  } else {
    drawWorld(ctx, width, height, frameState);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (screen === 'crash') drawIncidentReport(ctx, width, height, recorder.report, time);
  if (handbook.open) drawPilotHandbook(ctx, width, height, handbook, time);
  requestAnimationFrame(frame);
}

const canvas = document.querySelector('#flight');
const ctx = canvas.getContext('2d', { alpha: false });
const sr = document.querySelector('#sr');
const input = createInput(canvas);
const audio = createAudio();
const radio = createRadio(audio);   // Harbor Tower and the village grounds, radio.js
let recorder = createFlightRecorder();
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
/* The handover gets its own channel, because the message line couldn't carry
 * it: hud.js gives a level-2 warning the strip, and a shear event in the same
 * substep would overwrite the text, so the approach with weather in it never
 * told the pilot the autopilot had let go. */
let handover = '';
let handoverTimer = 0;
let resultSaved = false;
let chartReturn = 'title';   // where closing the postal chart lands you
let loadChoice = 'fuel';     // the briefing's one real decision, below
let auroraAnnounced = false; // the finale names itself once per flight
let lagoonAnnounced = false; // and so does the noon reef
let sprayHold = 0;           // seconds the launch keeps her after liftoff
let touchdownTimer = 0;      // seconds since the log was signed on the strip

let plane = createAircraft();
let mission = createMission(selected);
let physics = createPhysicsState(mission.route);
const particles = createParticles();
const handbook = createPilotHandbook();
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

/* Screenshot staging: one flight, photographed five times */

const shotScenes = {
  title: 'title', flight: 'flight', ring: 'ring', landing: 'landing',
  dusk: 'dusk', cockpit: 'flight', complete: 'complete',
  chart: 'chart', dawn: 'dawn', aurora: 'aurora', lagoon: 'lagoon', spray: 'spray',
  chase: 'flight', touchdown: 'touchdown',
};
/* An unknown ?shot= isn't an error: shotMode stays false and the game opens
 * on the live title. */
const shotMode = Boolean(requestedShot && shotScenes[requestedShot]);

/* The Express frames come from a single replayed flight, not from independent
 * poses: each event goes through the same deliverParcel / passRing /
 * gradeLanding / finishMission a live run uses, the combo clock runs between
 * events exactly as it does in the air, and a screenshot simply stops the
 * replay at its moment. The score, the parcel count and the clock therefore
 * move the right way across the set, and no frame quotes money the flight
 * hadn't earned yet. */
const AURORA_FLIGHT = [
  { at: 24, kind: 'delivery', missM: 34 },   // Lumen Bay, doorstep
  { at: 36, kind: 'ring', ring: 0, quality: 0.80 },
  { at: 49, kind: 'delivery', missM: 28 },   // Tern Island, dropped high
  { at: 76, kind: 'ring', ring: 1, quality: 0.74 },
  /* 8 m, so deliverParcel grades Starling BULLSEYE by its own thresholds
   * (inside 20 m) and the money follows the metres: +1,510 here, 4,900 on the
   * card, 7,186 from Moss onward. */
  { at: 98, kind: 'delivery', missM: 8 },    // Starling Point, bullseye
  /* The last ring and Moss Harbor sit early enough that the leg home has the
   * half minute it needs to be flown instead of teleported; both gaps stay
   * well inside the combo window, so the money doesn't change. */
  { at: 107, kind: 'ring', ring: 3, quality: 0.68 },
  { at: 114, kind: 'delivery', missM: 44 },  // Moss Harbor, last of the mail
];
/* The Dawn Run gets the same treatment, because the live briefing is this
 * route's -- the only one where the extra crate costs anything worth weighing
 * -- so the log that settles that crate has to be this route's too. The dawn
 * frame stops the replay at 172 s with Northlight's crate still falling; the
 * complete frame lets the same flight finish, and one array read by both
 * keeps the dawn HUD and the ledger the same money. */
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

/* The combo a delivery board may honestly quote. The scoring chain counts
 * rings as well as parcels, which is right for money and wrong for a board
 * that says PARCEL 3 OF 4 above COMBO x5, so the label reads clean
 * first-attempt deliveries in a row off the delivery log instead. The points
 * still carry the full chain's multiplier. */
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

/* The Express replay, allowed to land -- shared by the touchdown
 * frame and ?debug=rollout, so the photograph and the live test are
 * one flight. The flare station is the landing frame's own (172 s,
 * 68 ft, 58 kt, 40% tanks, 6% damage); hud.js's forecast becomes
 * the touchdown and scoreLanding pays it at contact. */
function replayExpressToContact() {
  replayFlight(AURORA_FLIGHT, 172);
  const f = runwayFrame(mission.route);
  plane.x = f.cx - f.dirX * 150 + f.rightX * 6;
  plane.y = f.cy - f.dirY * 150 + f.rightY * 6;
  plane.autopilot = false; plane.altitude = 68; plane.speed = 58;
  plane.throttle = 0.24; plane.heading = 8; plane.bank = 3;
  plane.pitch = 6; plane.verticalSpeed = -1.1;
  plane.parcel = false; plane.fuel = 0.40; plane.damage = 0.06;
  physics.parcel.status = 'empty';
  physics.approachTrack = { time: 24, stableTime: 21, established: true, handedBack: true };
  refreshDerived(plane, mission, physics);
  const forecast = landingForecast(plane, mission, physics);
  plane.fuel -= (0.0015 + 0.0050 * plane.throttle ** 2) * forecast.graded.secondsToContact;
  advanceClock(mission, 172 + forecast.graded.secondsToContact);
  scoreLanding(mission, forecast.graded);
  return forecast;
}

/* Her state on the strip, nose settled, as the ground model leaves it. */
function placeOnStrip(alongM, speedKt, phase) {
  const f = runwayFrame(mission.route);
  plane.x = f.cx + f.dirX * (alongM ?? 0) + f.rightX * 6;
  plane.y = f.cy + f.dirY * (alongM ?? 0) + f.rightY * 6;
  plane.heading = 8; plane.altitude = f.elevation; plane.speed = speedKt;
  plane.throttle = 0.08; plane.bank = 0; plane.pitch = 1;
  plane.verticalSpeed = 0; plane.grounded = true; plane.gearDown = true;
  plane.parcel = false; plane.autopilot = false;
  physics.ground = { kind: 'runway', phase, timer: 0, surfaceFt: f.elevation };
  physics.parcel.status = 'empty';
}

if (shotMode) {
  time = 18.4; // fixed phase: birds, beams and glitter start inside the frame
  scene = shotScenes[requestedShot];
  selected = scene === 'dusk' ? 2
    : (scene === 'title' || scene === 'dawn' || scene === 'complete' || scene === 'spray') ? 0 : 1;
  mission = createMission(selected);
  physics = createPhysicsState(mission.route);

  if (scene === 'touchdown') {
    /* The clock runs the rollout at updateGround's 9.5 kt/s and
       finishMission signs -- a few seconds past par, because the
       last ring spent the cushion. The screen is the live one. */
    const forecast = replayExpressToContact();
    advanceClock(mission, mission.elapsed + (58 - 7) / 9.5);
    finishMission(mission, plane);
    placeOnStrip(forecast.graded.alongM, 7, 'signed');
    screen = 'touchdown';
  } else if (scene === 'complete') {
    scene = 'dusk';
    /* The log settles the flight the briefing started: the Dawn Run, where
     * the extra crate was weighed against five seconds of cushion past par,
     * so the one decision the game asks for before departure has a visible
     * ending. The replay pauses on short final at 195, poses a real approach
     * to runway 01 (approachTrack included, because stableFraction is
     * graded), and reads hud.js's forecast in the air, since a projection
     * from the rollout would grade an aeroplane that has already landed. She
     * took the extra crate and never needed it, which is why the pier has a
     * sealed spare and the ledger a settlement line worth the fuel it
     * displaced. */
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
      /* Starling Point's arrival: the most accurate drop of the four, the
       * only one inside the red middle of the canvas, and the frame where the
       * delivery game actually shows a delivery. Nothing here is staged for
       * the camera that a live flight doesn't do -- the replay runs the same
       * events through the same scoring, the hit goes through
       * eventParticles() with the entry that scoring wrote, and world.js
       * reads the celebration's phase back off this same clock. Fuel sits
       * between the ring frame's 71% and short final's 40%, where the leg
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
      /* The station is solved from the replay's own clock. The last ring
       * stands 293 m short of Moss Harbor and almost on the line to it, so a
       * station 365 m back along 046 degrees from that ring puts Moss 650 m
       * away at 054, both choices ahead of the nose. The clock then flies
       * itself: 365 m at ninety knots is the eight seconds to the ring at
       * 107, 293 m more the seven to Moss's crate at 114. */
      placePlane(0.3303, 0.4792);
      plane.autopilot = false;
      /* Climb power at 880 ft, because that is what the aeroplane in the
       * picture is doing -- 910 feet a minute up through a banked turn,
       * winching the next crate. The unedited fuel projection gives 118
       * seconds of endurance against the 104 the rest of the route needs, and
       * 300 ft to gain in 365 m doesn't fit the leg at the planning climb, so
       * the card prices a real fork: fourteen seconds spare against a climb
       * that spends ten of them. Pitching hard for the gate in the actual
       * physics still puts her through it at 107 s a little low, which is the
       * 0.68 quality the replay claims. */
      plane.altitude = 880; plane.speed = 90; plane.throttle = 0.95;
      /* -15 degrees of bank: enough to read as a climbing turn away from the
       * crate without the chase camera's yaw turning the wing into a blade.
       * The station itself doesn't move, because terrain.js composes the
       * delivery arc's hook anchor against it. */
      plane.pitch = 8; plane.bank = -15; plane.verticalSpeed = 4.6;
      plane.fuel = 0.63; plane.heading = 46; plane.parcel = false;
      plane.damage = 0;
      physics.parcel.status = 'winching';
      physics.parcel.timer = 2.1;   // three seconds, less the nine-tenths
      /* The shutter sits at 2.8 s, the real fifth of a second where the fork
       * is the only subject: the celebration board's life ends there, the
       * choice card finished rising at 2.35, and the next crate doesn't arm
       * until 3.0. She flies the interval rather than posing through it --
       * her own ground track and speed, the vertical speed already on the
       * gauge, the burn rate the projection is quoting -- so every figure
       * follows without being told: the ring closes 365 m to 282, Moss 650 to
       * 566, she gains 29 ft to 909. */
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
      /* Six seconds before the cockpit frame, from behind the wing: the same
       * replay stopped at 70 s instead of 76, which puts her 290 m short of
       * the second ring along the line she's about to fly through it, so the
       * two photographs are one approach. The armed crate is the decision in
       * the frame -- the predictor says it would land wide from up here, so
       * the ring first and the drop after it is the line the replay actually
       * took. Nothing in chase.js knows any of this; it photographs the state
       * it's handed, exactly as it does live on C. */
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
      /* The ring frame's own instant from the other seat: 76 s, 1,266 ft,
       * just through the second ring, same position, heading and ledger as
       * the chase view. */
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
      /* Short final in the flare: 68 ft, nose up, power coming off, tracking
       * runway 01 with every parcel delivered and the tanks at 40% after
       * three rings and a shear. The station is 759 m from the aurora
       * frame's, which is twenty-four seconds at 61 knots over the ground,
       * and the autopilot handed her back below 185 ft, as it does live, so
       * this landing is the pilot's. The Express keeps this frame, because
       * the shear on final is that route's weather. */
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
      /* A different evening, and a worse one: the mountain has just blown,
       * the Volcano Final started on 70% tanks, the ridge sink has already
       * bent something, and the last parcel is still aboard with the light
       * going. */
      replayFlight([
        { at: 20, kind: 'delivery', missM: 40 },
        { at: 38, kind: 'ring', ring: 0, quality: 0.71 },
        { at: 58, kind: 'delivery', missM: 52 },
        { at: 78, kind: 'ring', ring: 1, quality: 0.63 },
      ], 92);
      mission.toast = 'THE MOUNTAIN BLEW · LAST PARCEL FOR OLD BEACON';
      mission.toastTimer = 99;
      /* Solved, not picked: 620 m from Old Beacon on the reciprocal of 106
       * degrees, so the heading on the tape is the true bearing to the stop.
       * The heading itself doesn't move, because terrain's and world's dusk
       * cameras both drift from 106 and the composition is built on it. */
      placePlane(0.605, 0.627);
      plane.altitude = 1180; plane.speed = 97; plane.throttle = 0.54;
      plane.pitch = -5; plane.bank = 30; plane.verticalSpeed = -6.5;
      plane.fuel = 0.38; plane.damage = 0.09; plane.heading = 106;
    }
    if (scene === 'chart') {
      /* The wall chart unrolled mid-route, at the ring frame's own instant --
       * 76 s in, two villages delivered, two rings taken -- so the paper
       * shows exactly what the pilot who pressed Tab at that second would
       * see. Nothing on it is decoration the ledger can't back up. */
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
      /* The Dawn Run four stops old, four seconds after she threaded the
       * third ring and let Northlight's crate go on the way through, so one
       * dashed line runs from the ring she's still in, through the bloomed
       * canopy, to the canvas and the people who came down for it. The
       * station is solved the way dusk's is -- 330 m out on the reciprocal of
       * 038 degrees -- so the tape, the target chip and the painting all
       * agree about where Northlight is. */
      // The shared Dawn Run, stopped while Northlight's crate is
      // still falling; the log lets this same flight finish.
      replayFlight(DAWN_FLIGHT, 172);
      mission.toast = 'THROUGH THE LANTERN GATE · NORTHLIGHT CRATE AWAY';
      mission.toastTimer = 99;
      placePlane(0.634, 0.431);
      plane.autopilot = false;
      plane.altitude = 860; plane.speed = 88; plane.throttle = 0.58;
      /* Nearly level, and that's the flying: steep bank walks both wingtips
       * into narrower chords of the gate's upright ellipse and spends the
       * clearance it looks as if it's buying. Nine degrees keeps the turn in
       * the frame while world.js's measured wingtip air stays real. */
      plane.pitch = -4; plane.bank = 9; plane.verticalSpeed = -3.2;
      plane.fuel = 0.36; plane.damage = 0; plane.heading = 38;
      plane.parcel = false;   // it's the one under the canopy
      physics.parcel.status = 'falling';
    }
    if (scene === 'aurora') {
      /* The finale the game is named after, caught on the descent at a time
       * the aeroplane could actually have flown to. The clock is solved off
       * the chart's coordinates -- 365 m to the last ring, 293 m more to Moss
       * Harbor, then 1,540 m home in thirty-four seconds, 88 knots over the
       * ground with the 335-degree wind behind her -- and fuel is the same
       * chain priced with the physics burn, so 63% in the flight frame
       * becomes 47% here and the flare's 40% sits on one line. The station is
       * 880 m short of the strip's centre and 200 m west of the centreline;
       * 268 ft is two feet off the game's own glidepath there, so the
       * two-and-two PAPIs below stay true. */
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
      /* The same Express flight, ten hours of story earlier. Lumen Bay has
       * its mail, the first ring is behind her, and the shutter stops the
       * shared replay at 46 s, three seconds before Tern Island's crate comes
       * down 28 m out -- she let it go high, which is why the ledger says
       * what it says. The parcel carries its real world position and height,
       * because lagoon.js draws the crate, its shadow and hers from the
       * physics rather than from a pose. */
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
      /* The one frame that isn't staged at all: it's stepped. The briefing
       * chose the extra crate, beginDeparture() puts her on waterLane()'s
       * lane taxiing, and stepFlight runs in its own sixtieths until she's
       * making 58.6 knots -- on the step, four knots short of flying, the
       * fourth buoy abeam. Every number in the frame is therefore the
       * simulation's, and a player who presses Enter at the briefing and
       * touches nothing is looking at this exact second. */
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

/* ?debug=rollout: the ending in seconds, for testing what no
 * screenshot can prove. Same replay to the same contact, then
 * staging stops -- the live loop decelerates her, finishMission
 * signs, the card slides in, Enter opens the log. resultSaved
 * starts true so a test can't write itself into a player's log. */
if (!shotMode && params.get('debug') === 'rollout') {
  prepareRoute(1);
  const forecast = replayExpressToContact();
  placeOnStrip(forecast.graded.alongM, 58, 'rollout');
  resultSaved = true;
  screen = 'flight';
  scene = 'touchdown';
  refreshDerived(plane, mission, physics);
}

if (!shotMode && params.get('debug')?.startsWith('crash')) {
  prepareRoute(1);
  stageDebugCrash(params.get('debug'), plane, mission, physics);
  resultSaved = true; screen = 'flight'; refreshDerived(plane, mission, physics);
}

/* Screens */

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
  /* Each route flies over its own country -- the Dawn Run's ice fjord, the
   * Volcano Final's eruption, the Express's sunset. Rings and the landing
   * still cut to their own cameras, because those are events, not places. */
  baseScene = selected === 2 ? 'dusk' : selected === 0 ? 'dawn' : 'flight';
  scene = baseScene;
  loadChoice = 'fuel';
  auroraAnnounced = false;
  lagoonAnnounced = false;
  applyLoadChoice();
  resultSaved = false;
  message = ''; messageTimer = 0;
  handover = ''; handoverTimer = 0;
  touchdownTimer = 0;
  resetRadio(radio);
  recorder = createFlightRecorder();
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

/* The departure is flown. startFlight still parks her in the air for the
 * briefing's backdrop, but the route begins on the lane south of the home
 * quay, taxiing at fourteen knots, and physics.js's own ground state flies
 * the run: through the hump, on the step past fifty, off at sixty-three, the
 * autopilot catching the climb unless the pilot's hands are already on the
 * controls. The lane points at the first village, so the pars didn't need
 * forgiving, and the ground state burns no fuel, so the briefing's endurance
 * arithmetic didn't either. burnAvg starts at a taxiing engine's average
 * rather than at nothing; left null, the projection reads full takeoff power
 * as the whole flight's burn and greets the player with a red fuel warning
 * seven seconds in. */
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

/* The loop */

canvas.addEventListener('pointerdown', (event) => {
  if (screen === 'touchdown') {
    if (touchdownTimer > 0.5) toFlightLog();
    return;
  }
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
  /* The click target comes from the layout that draws the pill, not from
   * coordinates copied here and left to drift. */
  const b = titleButtonBounds(width, height);
  if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
    startBriefing();
  }
});

/* The postal chart's key is Tab, with N as a spare for keyboards that guard
 * their Tab; M has muted the audio since the first build. It opens from the
 * title, the briefing, the flight and the pause, and always closes back to
 * wherever it was opened from. Screenshot mode never hears it. */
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
