/* The aeroplane herself: her state, how she answers the stick, and
 * the title diorama. physics.js owns the sky — position, energy,
 * stall, weather, the runway — and input.js owns the keys. */
import { clamp } from './palette.js';

/* One object every system reads; the simulation mirrors its
 * aerodynamics back onto these fields for the renderers. */
export function createAircraft() {
  return {
    x: 0, y: 0, heading: 42, altitude: 1650, speed: 86, throttle: .68,
    bank: 0, pitch: 0, verticalSpeed: 0, fuel: 1, parcel: true,
    propPhase: 0, bobPhase: 0, damage: 0, stall: false, grounded: false,
    autopilot: true, waterContact: 0, strobe: 0, trim: 0,
  };
}

/* A starting pose for the title and screenshot scenes. A live route
 * doesn't come through here — physics.js starts it off the quay. */
export function setFlightScene(plane, scene = 'flight') {
  plane.autopilot = true;
  plane.heading = scene === 'landing' ? 8 : scene === 'ring' ? 38 : scene === 'dusk' ? 218 : 42;
  plane.altitude = scene === 'landing' ? 460 : scene === 'ring' ? 1280 : scene === 'dusk' ? 1750 : 1450;
  plane.speed = scene === 'landing' ? 64 : 92;
  plane.throttle = scene === 'landing' ? .48 : .72;
  plane.x = 0;
  plane.y = 0;
  plane.bank = 0;
  plane.pitch = 0;
  plane.fuel = 1;
  plane.parcel = true;
}

/* Control response: the stick asks, she follows a beat behind, and
 * that lag is what makes her a floatplane rather than a cursor.
 * physics.js calls this for bank, pitch and throttle smoothing, then
 * puts speed, height, heading, fuel and stall back before its
 * aerodynamics run — the trajectory has exactly one owner. The
 * simple updates between still drive prop phase and the dry-tank cap. */
export function flightDynamics(plane, controls, dt) {
  const p = plane;
  const step = Math.min(dt, .05);
  p.bankTarget = controls.bank;
  p.pitchTarget = controls.pitch;
  p.throttleTarget = controls.throttle;
  p.bank += (p.bankTarget * 32 - p.bank) * Math.min(1, step * 2.9);
  /* She holds an attitude the way a trimmed aeroplane does, and
   * this used to be the one place she didn't (v54, measured rather
   * than felt). Pitch answered and centred at the same 2.5/s, so
   * the nose was back at nought four tenths of a second after the
   * key came up — while the flight path in physics.js needs about
   * half a second more to follow it. On final that made the flare
   * a timing trick instead of a manoeuvre: there was no attitude
   * between full climb and level that a keyboard could actually
   * hold, a 0.4 s tap peaked at 8° and had already given it back
   * before the sink responded, and the autopilot's handover at
   * 185 ft levelled the nose by itself if the pilot's hands were
   * a beat late. Asking still answers at full rate, at any speed
   * the authority in physics.js allows; letting go now eases
   * toward trim over about a second and a half, which is long
   * enough to tap in six degrees and watch the sink settle, and
   * short enough that she never wanders off climbing on her own.
   * Bank keeps its old centring on purpose: a wing that stayed
   * down would keep turning her, and nobody asked for that. The
   * autopilot barely notices — it flies a climb rate with a
   * standing demand, so it's almost never asking for nought. */
  const pitchRate = Math.abs(p.pitchTarget) > 0.03 ? 2.5 : 0.7;
  p.pitch += (p.pitchTarget * 16 - p.pitch) * Math.min(1, step * pitchRate);
  p.throttle = clamp(p.throttle + p.throttleTarget * step * .32, 0, 1);
  const lift = clamp((p.speed - 32) / 68, 0, 1.35);
  const acceleration = (p.throttle * .46 - .12 - (p.speed > 115 ? .10 : 0)) * step * 18;
  p.speed = clamp(p.speed + acceleration, 0, 145);
  p.heading = (p.heading + p.bank * .15 * step * (p.speed / 75) + 360) % 360;
  p.verticalSpeed = p.pitch * 3.2 + (lift - .72) * 2.4;
  p.altitude = clamp(p.altitude + p.verticalSpeed * step * 18, 0, 9500);
  p.stall = p.speed < 43 && p.altitude > 40;
  p.fuel = Math.max(0, p.fuel - step * (.0014 + p.throttle * .0018));
  p.propPhase = (p.propPhase + step * (5 + p.speed * .2)) % (Math.PI * 2);
  p.bobPhase += step * 2.2;
  p.strobe = (p.strobe + step) % 1.6;
  p.damage = clamp(p.damage, 0, 1);
  if (p.fuel <= 0) p.throttle = Math.min(p.throttle, .22);
  return p;
}

/* The attract diorama behind the title, flown on sines. It stays a
 * diorama on purpose: the simulation starts when a route does. */
export function autoFlight(plane, mission, dt, scene = 'flight') {
  const t = mission.elapsed;
  plane.autopilot = true;
  // On final she tracks the centreline with a wing held down into the
  // crosswind the windsock is showing, nose up in a shallow flare;
  // dead level photographed as a parked aeroplane lined up with a
  // ruler, and a correction doesn't come out before touchdown. The
  // ring holds a committed roll for the same reason — level is the
  // one attitude that reads as a sticker inside a hoop.
  plane.bank = scene === 'flight' ? (-11 + Math.sin(t * .25) * 8) : scene === 'ring' ? (10 + Math.sin(t * .25) * 6) : scene === 'landing' ? (2.5 + Math.sin(t * .25) * 1.2) : Math.sin(t * .25) * 12;
  plane.pitch = scene === 'landing' ? 2.5 + Math.sin(t * .18) * .8 : Math.sin(t * .18) * 1.5;
  plane.heading = (scene === 'dusk' ? 216 : scene === 'landing' ? 8 : 40 + Math.sin(t * .12) * 7 + 360) % 360;
  plane.throttle = scene === 'landing' ? .47 : .69;
  plane.speed = scene === 'landing' ? 62 : 88 + Math.sin(t * .4) * 2;
  const returnFlight = scene === 'landing' && mission.deliveries >= mission.route.deliveries.length;
  plane.altitude = scene === 'landing' ? (returnFlight ? 64 + Math.sin(t * .22) * 2 : 430 + Math.sin(t * .22) * 15) : scene === 'ring' ? 1300 + Math.sin(t * .3) * 20 : 1460 + Math.sin(t * .2) * 26;
  plane.verticalSpeed = returnFlight ? -.7 : Math.cos(t * .2) * 2;
  plane.propPhase += dt * 20;
  plane.bobPhase += dt * 2;
  plane.strobe = (plane.strobe + dt) % 1.6;
}
