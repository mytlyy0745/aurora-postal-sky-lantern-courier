/* The radio: Harbor Tower on 121.50 and the village ground stations.
 *
 * The cockpit has carried a COM 1 stack reading 121.50 all along,
 * and until now nothing on the other end of it ever spoke except
 * scenery — a tower card the cockpit derived for its own frame.
 * This file is the station itself. It listens to the same event
 * list main.js already turns into particles and sound (a crate
 * down, a shear, the tanks running dry, a bounce), plus one piece
 * of geometry no event covers, the aeroplane arriving on final
 * where a landing clearance means something. Nothing here invents
 * a moment, and nothing invents a number either: every wind,
 * distance, bearing, sink rate and reserve in a call is read off
 * the simulation at the second the event fired, which is the only
 * reason a pilot should believe any of it. The shear call even
 * does the cockpit's arithmetic — the wind above the layer is what
 * the layer left plus what it took — because two instruments
 * telling two weathers is how a frame gets caught lying.
 *
 * One voice at a time, the way a frequency actually works. A call
 * that's talking keeps the channel; routine traffic waits in a
 * one-deep queue and goes stale after a few seconds rather than
 * reporting a position the aeroplane has left, while a shear, dry
 * tanks or a clearance step on whatever was being said, because
 * that's what those calls are for. The squelch in audio.js marks
 * the start of every transmission, so the ear knows a person is
 * talking before the eye finds the strip.
 *
 * The strip itself stays in its place: last in the HUD's
 * notification stack, under the dangers and the decisions, in the
 * radio's own amber rather than the interface's brass. The cockpit
 * keeps its own tower card — it has a radio stack and a cord to
 * plug into — so this strip serves the scene cameras and the chase
 * view, which had no way to hear anybody at all. Screenshot staging
 * never feeds this file an event, so a staged frame can't carry a
 * call its frozen state didn't earn.
 */
import { clamp } from './palette.js';
import { bearingTo, runwayFrame, terrainHeightAt } from './physics.js';
import { roundRect } from './instruments.js';

const CALLSIGN = 'Aurora Seven';
const TOWER = 'HARBOR TOWER';
/* Routine traffic, traffic that changes a decision, and the calls
 * that step on both. Numbers rather than names because the queue
 * compares them constantly and nobody reads them. */
const ROUTINE = 1, ADVISORY = 2, URGENT = 3;

export function createRadio(audio) {
  return {
    audio,
    current: null,      // {station, text, priority, age, duration}
    pending: null,      // one queued call, with the clock it arrived on
    cleared: false,     // landing clearance given for this approach
    log: [],            // every call that actually transmitted, for QA
  };
}

/* A new route is a new frequency: yesterday's clearance and a call
 * still hanging in the air don't follow her to the briefing. */
export function resetRadio(radio) {
  radio.current = null;
  radio.pending = null;
  radio.cleared = false;
  radio.log.length = 0;
}

/* The event list, heard the way the ground hears it. main.js calls
 * this for every event it handles and the switch simply doesn't
 * answer the ones nobody on the ground could know about — a stall
 * is the wing's business, a ring is the lanterns', and a winch
 * re-arming is nobody's but the pilot's. */
export function radioHear(radio, event, plane, mission, physics) {
  const call = callFor(event, plane, mission, physics);
  if (event.type === 'go-around' || event.type === 'bounce') radio.cleared = false;
  if (call) transmit(radio, call, mission.elapsed);
}

/* Time passes, a queued call gets its turn or goes stale, and the one piece
 * of geometry the event list doesn't cover gets watched: the aeroplane
 * established toward the strip with the mail done. The clearance reads the
 * approach the simulation already computed, and the latch resets when she's
 * plainly not on that approach any more, so a circuit earns a fresh one. The
 * gate is generous about the centreline on purpose -- a manual final two
 * hundred metres wide is still a final. */
export function updateRadio(radio, dt, plane, mission, physics) {
  const a = physics.approach;
  const onFinal = !physics.ground && a
    && (a.phase === 'final' || a.phase === 'flare')
    && a.distanceM < 920 && a.distanceM > 200 && a.alongM < 60 && Math.abs(a.crossM) < 320;
  if (onFinal && !radio.cleared) {
    radio.cleared = true;
    const cross = Math.round(a.crosswindKt);
    const across = Math.abs(cross) >= 3
      ? `, ${Math.abs(cross)} across from the ${cross > 0 ? 'left' : 'right'}` : '';
    transmit(radio, {
      station: TOWER, priority: URGENT,
      text: `${CALLSIGN}, runway 01 cleared to land. Wind ${windText(physics.wind)}${across}, ${Math.round(a.distanceM)} metres.`,
    }, mission.elapsed);
  } else if (radio.cleared && (!a || a.distanceM > 1300 || a.phase === 'enroute')) {
    radio.cleared = false;
  }

  if (radio.current) {
    radio.current.age += dt;
    if (radio.current.age >= radio.current.duration) radio.current = null;
  }
  if (!radio.current && radio.pending) {
    /* Eight seconds is a long time at ninety knots. A call that
     * waited longer than that describes an aeroplane that has
     * moved on, so it doesn't get said late and wrong. */
    if (mission.elapsed - radio.pending.at <= 8) start(radio, radio.pending.call);
    radio.pending = null;
  }
}

/* One frequency, one voice. An urgent call steps on the routine
 * one mid-sentence, the way a real tower would; everything else
 * waits, and the queue holds only the most important thing waiting
 * because a backlog of chatter helps nobody land. */
function transmit(radio, call, at) {
  if (!radio.current || call.priority > radio.current.priority) {
    /* Stepped on is stepped on. The first version re-queued the
     * interrupted call to finish it later, and a simulated Volcano
     * Final had Old Beacon confirm its crate three times, once
     * after every urgent call that cut it off. */
    start(radio, call);
  } else if (!radio.pending || call.priority >= radio.pending.call.priority) {
    radio.pending = { call, at };
  }
}

function start(radio, call) {
  /* Reading time, not a fixed timer: a clearance with a wind and a
   * distance in it earns longer than a crate confirmation. */
  radio.current = {
    ...call, age: 0,
    duration: clamp(2.4 + call.text.length * 0.028, 3.4, 6),
  };
  radio.log.push(`${call.station}: ${call.text}`);
  radio.audio?.radioCall?.(call.priority >= URGENT);
}

/* What the ground says, and the numbers it says it with */

const pad3 = (deg) => String(Math.round(((deg % 360) + 360) % 360)).padStart(3, '0');
const dist = (m) => (m < 1000 ? `${Math.round(m)} metres` : `${(m / 1000).toFixed(1)} kilometres`);

/* The wind as a tower reports it. physics.js keeps the gust as its
 * own component of the speed, so the mean is the remainder — the
 * same subtraction the cockpit does for the shear, applied to the
 * gust, because "9 gusting 9" isn't weather. */
function windText(wind) {
  const kt = Math.max(0, Math.round(wind.speedKt));
  const mean = Math.max(0, Math.round(wind.speedKt - (wind.gustKt || 0)));
  return kt - mean >= 3
    ? `${pad3(wind.fromDeg)} at ${mean}, gusting ${kt}`
    : `${pad3(wind.fromDeg)} at ${kt}`;
}

/* Where home is from wherever she actually is, for the calls where
 * the navigator is still pointing at a village and the pilot needs
 * the strip instead. */
function homeLeg(plane, mission) {
  const f = runwayFrame(mission.route);
  return {
    distanceM: Math.hypot(f.thresholdX - plane.x, f.thresholdY - plane.y),
    bearing: bearingTo(plane.x, plane.y, f.thresholdX, f.thresholdY),
  };
}

function callFor(event, plane, mission, physics) {
  const nav = physics.nav;
  const wind = physics.wind;
  switch (event.type) {
    case 'takeoff': {
      const first = nav ? ` ${nav.name} is ${dist(nav.distanceM)} on ${pad3(nav.bearing)}.` : '';
      return {
        station: TOWER, priority: ROUTINE,
        text: `${CALLSIGN} airborne at ${Math.round(plane.speed)} knots, wind ${windText(wind)}.${first} Good mail run.`,
      };
    }
    case 'delivery-hit': {
      /* The village confirms its own crate, because the village is
       * who picked it up. The metres are the scoring entry's, the
       * same figure the board prints, and the next leg comes off
       * the navigator after the delivery moved it — so the call
       * hands the pilot the one thing the celebration doesn't:
       * where she's going next, and how far. */
      const entry = event.entry;
      const station = `${entry.name.toUpperCase()} GROUND`;
      if (event.allDone) {
        const home = homeLeg(plane, mission);
        return {
          station, priority: ADVISORY,
          text: `${CALLSIGN}, last crate in hand, ${entry.missM} metres from the pad. Runway 01 is ${dist(home.distanceM)} on ${pad3(home.bearing)} — bring her home.`,
        };
      }
      const next = nav ? ` ${nav.name} next, ${dist(nav.distanceM)} on ${pad3(nav.bearing)}.` : '';
      return {
        station, priority: ROUTINE,
        text: `${CALLSIGN}, crate in hand, ${entry.missM} metres from the pad. That's ${mission.deliveries} of ${mission.route.deliveries.length}.${next}`,
      };
    }
    case 'delivery-miss': {
      /* A miss is when the wind report earns its keep: the pilot is
       * about to fly the same drop again. The village saw where the
       * crate stopped, so the call asks the terrain under the parcel
       * itself (updateParcel leaves its x/y there), at the 28-foot
       * waterline the chase camera draws -- a crate 150 metres wide
       * of a low pad is usually dry, and calling them all sea taught
       * pilots not to believe the station. No coordinates, no claim. */
      const crate = physics.parcel;
      const resting = crate && Number.isFinite(crate.x) && Number.isFinite(crate.y);
      const place = !resting ? ''
        : terrainHeightAt(crate.x, crate.y, mission.route) >= 28
          ? ' on the island' : ' in the sea';
      const aside = place === ' on the island' ? 'Dry, at least — pad'
        : place ? "It'll float — pad" : 'Pad';
      return {
        station: `${String(event.target).toUpperCase()} GROUND`, priority: ADVISORY,
        text: `${CALLSIGN}, that one's${place}, ${Math.round(event.missM)} metres wide. ${aside}'s clear, wind ${windText(wind)} down here.`,
      };
    }
    case 'shear': {
      /* The whole subtraction, like the cockpit's call: the wind
       * above the layer is what the layer left plus what it took.
       * The reserve rides along because "go around if you want it"
       * is only useful next to whether the tanks agree. */
      const left = Math.max(0, Math.round(wind.speedKt));
      const above = left + Math.round(event.shearKt);
      const reserve = Math.round(physics.fuel.reserveSec);
      return {
        station: TOWER, priority: URGENT,
        text: `${CALLSIGN}, windshear: ${pad3(wind.fromDeg)} at ${above} above, down to ${left}. Runway 01 is yours — ${reserve >= 0 ? `${reserve} seconds of reserve if you want the circuit` : 'the tanks say this approach'}.`,
      };
    }
    case 'fuel-plan': {
      const home = homeLeg(plane, mission);
      return {
        station: TOWER, priority: ADVISORY,
        text: `${CALLSIGN}, we make you ${Math.abs(Math.round(event.reserveSec))} seconds short at this burn. The strip's ${dist(home.distanceM)} on ${pad3(home.bearing)} and the fuel crew is awake.`,
      };
    }
    case 'fuel-low':
      return {
        station: TOWER, priority: ROUTINE,
        text: `${CALLSIGN}, quarter tanks by our count too. ${Math.round(physics.fuel.enduranceSec)} seconds of endurance, ${Math.round(physics.fuel.neededSec)} to finish with the circuit.`,
      };
    case 'fuel-critical': {
      const home = homeLeg(plane, mission);
      return {
        station: TOWER, priority: URGENT,
        text: `${CALLSIGN}, fuel critical. Runway 01, ${dist(home.distanceM)} on ${pad3(home.bearing)}, wind ${windText(wind)}. The sea counts too.`,
      };
    }
    case 'fuel-empty': {
      const home = homeLeg(plane, mission);
      return {
        station: TOWER, priority: URGENT,
        text: `${CALLSIGN}, we heard the engine go. ${Math.round(plane.altitude)} feet, the strip ${dist(home.distanceM)} on ${pad3(home.bearing)} — glide her somewhere kind, we're watching.`,
      };
    }
    case 'night-warning':
      return {
        station: TOWER, priority: ADVISORY,
        text: `${CALLSIGN}, ${Math.round(event.secondsLeft)} seconds of light. The lanterns go up whether the mail's done or not.`,
      };
    case 'bounce':
      return {
        station: TOWER, priority: ADVISORY,
        text: `${CALLSIGN}, we saw that one — ${event.sinkMs.toFixed(1)} metres a second at the strip. Fly her back on or take the circuit, your call.`,
      };
    case 'go-around': {
      const reserve = Math.round(physics.fuel.reserveSec);
      return {
        station: TOWER, priority: ADVISORY,
        text: `${CALLSIGN} going around, approved. Wind ${windText(wind)}, ${reserve >= 0 ? `${reserve} seconds of reserve` : 'no reserve to spend'} — report final.`,
      };
    }
    case 'floating': {
      const home = homeLeg(plane, mission);
      return {
        station: TOWER, priority: ADVISORY,
        text: `${CALLSIGN}, we have you afloat, ${dist(home.distanceM)} from the strip. Wind ${windText(wind)} when you're ready to leave the sea.`,
      };
    }
    case 'service-done':
      return {
        station: TOWER, priority: ROUTINE,
        text: `${CALLSIGN}, tanks ${Math.round(event.fuel * 100)} percent${event.damage > 0.08 ? `, airframe still ${Math.round(event.damage * 100)} percent bent` : ', patches holding'}. Wind ${windText(wind)} — cleared to go.`,
      };
    case 'landing': {
      /* The tower watched the touchdown, so the tower reads it back while
       * she's still rolling: sink, speed, where on the strip, and the
       * grader's own label, which means the log can't tell a different story
       * a minute later. */
      const g = event.graded;
      const off = Math.round(Math.abs(g.crossM));
      return {
        station: TOWER, priority: ADVISORY,
        text: `${CALLSIGN}, welcome home. ${g.sinkMs.toFixed(1)} metres a second at ${Math.round(g.speedKt)} knots${off >= 8 ? `, ${off} metres ${g.crossM > 0 ? 'right' : 'left'} of centre` : ', on the centreline'} — ${g.label.toLowerCase()}, grade ${g.grade}.`,
      };
    }
    case 'fuel-stop-arrival':
      return {
        station: TOWER, priority: ROUTINE,
        text: `${CALLSIGN} down early at ${Math.round(event.graded.speedKt)} knots. Crew's coming out with the hoses — twenty-five seconds.`,
      };
    default:
      return null;
  }
}

/* The strip */

/* One line, last in the stack, in the radio's amber, on the HUD's soft plate
 * a shade darker so cream type survives noon over the lagoon. Type shrinks to
 * fit rather than truncating, because the end of a clearance is where the
 * distance lives. Returns the height it used, so the notification stack can
 * queue it like everything else. */
export function drawRadioStrip(ctx, w, radio, top) {
  const call = radio?.current;
  if (!call) return 0;
  const enter = clamp(call.age / 0.22, 0, 1);
  const exit = clamp((call.duration - call.age) / 0.55, 0, 1);
  const alpha = Math.min(enter, exit);
  if (alpha <= 0) return 0;

  ctx.save();
  ctx.globalAlpha *= alpha;
  const station = `${call.station} · 121.50`;
  let size = 12.5;
  const measure = () => {
    ctx.font = `bold ${size - 2}px monospace`;
    const sw = ctx.measureText(station).width;
    ctx.font = `bold ${size}px monospace`;
    return { sw, tw: ctx.measureText(call.text).width };
  };
  let { sw, tw } = measure();
  while (sw + tw + 82 > w - 24 && size > 9.5) { size -= 0.5; ({ sw, tw } = measure()); }
  const ph = 30;
  const pw = Math.min(w - 24, sw + tw + 82);
  const px = w / 2 - pw / 2;
  const py = top + (1 - enter) * 5;

  ctx.fillStyle = 'rgba(14,20,38,.72)';
  roundRect(ctx, px, py, pw, ph, 9); ctx.fill();
  ctx.strokeStyle = call.priority >= URGENT
    ? 'rgba(255,178,110,.72)' : 'rgba(255,196,130,.38)';
  ctx.lineWidth = 1.1;
  roundRect(ctx, px + 0.5, py + 0.5, pw - 1, ph - 1, 8.5); ctx.stroke();

  /* The TX lamp, breathing the way the cockpit's does — never
   * properly out while somebody is talking. */
  const lampX = px + 16, cy = py + ph / 2;
  const pulse = 0.72 + 0.28 * Math.sin(call.age * 9);
  ctx.fillStyle = `rgba(255,176,96,${pulse})`;
  ctx.shadowColor = 'rgba(255,166,80,.9)';
  ctx.shadowBlur = 7;
  ctx.beginPath(); ctx.arc(lampX, cy, 4, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;

  /* The voice as five bars. Deterministic sines off the call's own
   * age, like the weather — it moves while she talks and it doesn't
   * need a random source to do it. */
  ctx.strokeStyle = 'rgba(255,196,130,.85)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const amp = 2.5 + Math.abs(Math.sin(call.age * 11 + i * 1.7)
      * Math.sin(call.age * 3.1 + i)) * 6.5;
    const bx = px + 28 + i * 5;
    ctx.beginPath(); ctx.moveTo(bx, cy - amp); ctx.lineTo(bx, cy + amp); ctx.stroke();
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.font = `bold ${size - 2}px monospace`;
  ctx.fillStyle = '#ffb35c';
  ctx.fillText(station, px + 58, cy + 0.5);
  ctx.font = `bold ${size}px monospace`;
  ctx.strokeStyle = 'rgba(8,14,32,.62)';
  ctx.lineWidth = 3;
  ctx.strokeText(call.text, px + 66 + sw, cy + 0.5);
  ctx.fillStyle = 'rgba(246,236,212,.97)';
  ctx.fillText(call.text, px + 66 + sw, cy + 0.5);
  ctx.restore();
  return ph + 5;
}
