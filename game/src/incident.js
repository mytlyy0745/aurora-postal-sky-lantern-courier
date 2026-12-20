/* The flight recorder, and the report when a route ends badly. Every failure wore one card -- "a rough landing"
 * -- level into a mountain, stalled through windshear, or afloat
 * with dry tanks. checkContact prices  * sink, speed and bank against hard limits. This samples four
 * times a second, keeps twelve seconds and every notable event,
 * then judges the end against them. The card draws only this. */

const SEA = { sink: 3.2, speed: 84, bank: 16 }, STRIP = { sink: 4, speed: 94, bank: 30 };
const NOTABLE = {
  stall: 'STALL', shear: 'WINDSHEAR', bounce: 'BOUNCED',
  skip: 'HARD SKIP', 'fuel-plan': 'FUEL PLAN WON’T MAKE IT',
  'fuel-critical': 'TANKS CRITICAL', 'fuel-empty': 'ENGINE OUT',  'night-warning': 'ONE MINUTE OF LIGHT',
  floating: 'AFLOAT ON THE SEA',
};

export const createFlightRecorder = () => ({ samples: [], events: [], last: -1, report: null });

export function recordFlightSample(rec, plane, mission, physics) {
  if (mission.elapsed - rec.last < 0.25) return;
  rec.last = mission.elapsed;
  rec.samples.push({
    t: mission.elapsed, alt: plane.altitude, terrain: physics.terrainFt || 0,
    speed: plane.speed, vs: plane.verticalSpeed, bank: plane.bank,
    fuel: plane.fuel, damage: plane.damage, stall: Boolean(plane.stall),
    shear: physics.wind?.shearKt || 0,
  });
  if (rec.samples.length > 48) rec.samples.shift();
}

export const noteRecorderEvent = (rec, e, m) => NOTABLE[e.type] && rec.events.push({ t: m.elapsed, label: NOTABLE[e.type] });

const ago = (n, t) => n - t < 1.5 ? 'AT THE END' : `${Math.round(n - t)}S BEFORE`;
const row = (label, value, text, limit, limitText) => ({
  label, text, limitText, frac: limit ? value / limit : 0, over: limit ? value > limit : false,
});

export function buildIncidentReport(rec, plane, mission, physics) {
  const reason = mission.failReason || 'water';
  const now = mission.elapsed, s = rec.samples;
  const before = s.at(-1) || { damage: 0, terrain: 0 };
  const early = s.find((x) => now - x.t <= 6) || before;
  const sink = Math.max(0, -plane.verticalSpeed);
  const onStrip = reason === 'airframe' && (physics.terrainFt || 0) >= 55;
  const lim = onStrip ? STRIP : SEA;
  const impact = reason !== 'night' && (reason !== 'fuel' || sink > 0.4);
  const stalled = s.some((x) => x.stall && now - x.t < 5);
  const shearKt = Math.max(0, ...s.filter((x) => now - x.t < 8).map((x) => x.shear));
  const lightLeft = mission.route.duration - now;
  const left = mission.route.deliveries.length - mission.deliveries;
  const rows = impact ? [
    row('SINK AT CONTACT', sink, `${sink.toFixed(1)} M/S · ${Math.round(sink * 197)} FT/MIN`,
      lim.sink, `${onStrip ? 'STRIP' : 'FLOATS'} TAKE ${lim.sink.toFixed(1)}`),
    row('SPEED', plane.speed, `${Math.round(plane.speed)} KT`, lim.speed, `LIMIT ${lim.speed}`),
    row('BANK', Math.abs(plane.bank), `${Math.round(Math.abs(plane.bank))}° ${plane.bank < 0 ? 'LEFT' : 'RIGHT'}`,
      lim.bank, `LIMIT ${lim.bank}°`),
    row('DAMAGE CARRIED IN', before.damage, `${Math.round(before.damage * 100)}% → ${Math.round(plane.damage * 100)}%`,
      0.78, 'SHE QUITS AT 78%'),
  ] : [
    row('TANKS', 1 - plane.fuel, `${Math.round(plane.fuel * 100)}%`, 1, plane.fuel <= 0 ? 'DRY' : 'REMAINING'),
    row('LIGHT LEFT', Math.max(0, -lightLeft) + (lightLeft <= 0 ? 1 : 0),
      lightLeft <= 0 ? 'NONE' : `${Math.floor(lightLeft / 60)}:${String(Math.max(0, Math.round(lightLeft % 60))).padStart(2, '0')}`,
      1, 'UNTIL THE FESTIVAL'),
    row('DAMAGE', plane.damage, `${Math.round(plane.damage * 100)}%`, 0.78, 'SHE QUITS AT 78%'),
  ];
  if (reason === 'terrain') rows[0] = row('GROUND HERE', physics.terrainFt, `${Math.round(physics.terrainFt)} FT`, plane.altitude, `SHE WAS AT ${Math.round(plane.altitude)} FT`);
  const causes = [];
  if (reason === 'terrain') {
    const rose = (physics.terrainFt || 0) - early.terrain, fell = early.alt - plane.altitude;
    causes.push(s.length < 8 ? 'NO TIME TO SEE IT COMING' : rose > fell + 60
      ? `THE GROUND ROSE ${Math.round(rose)} FT INTO A LEVEL AEROPLANE`
      : `DOWN ${Math.round(Math.max(0, fell))} FT IN SIX SECONDS, INTO THE ISLAND`);
  }
  if (stalled) causes.push('STALLED AT THE END — NOSE DOWN FIRST');
  if (shearKt > 2.5) causes.push(`SHEAR TOOK ${shearKt.toFixed(0)} KT ON FINAL`);
  if (plane.fuel <= 0 && impact) causes.push('THE ENGINE WAS ALREADY SILENT — THIS WAS A GLIDE');
  if (impact && sink > lim.sink) causes.push(`${(sink / lim.sink).toFixed(1)}× THE SINK THE ${onStrip ? 'GEAR' : 'FLOATS'} ARE BUILT FOR`);
  if (impact && Math.abs(plane.bank) > lim.bank) causes.push('ONE FLOAT TOOK IT ALL');
  if (before.damage >= 0.3 && impact) causes.push(`ALREADY ${Math.round(before.damage * 100)}% BROKEN BEFORE THIS`);
  if (!causes.length) causes.push(reason === 'night'
    ? `NOT ENOUGH DAY — ${left} CRATE${left === 1 ? '' : 'S'} STILL ABOARD`
    : 'THE MARGINS WENT TOGETHER');
  const savedBy = reason === 'terrain'
    ? `${Math.max(100, Math.round(((physics.terrainFt || 0) - plane.altitude + 120) / 10) * 10)} FT HIGHER CLEARS HER`
    : impact ? `SINK UNDER ${lim.sink.toFixed(1)} M/S${onStrip ? '' : ', WINGS NEARLY LEVEL,'} AND THIS IS A LANDING`
    : reason === 'fuel' ? 'A FUEL STOP PUTS 25S ON THE CLOCK; THE TOW TAKES 50S'
    : 'ONE FEWER GATE, HOME IN DAYLIGHT';
    const afterTow = lightLeft - 50;
  rec.report = {
    reason, title: mission.failDetail || 'A ROUGH LANDING',
    stamp: { water: 'DITCHED', terrain: 'TERRAIN', airframe: 'AIRFRAME', fuel: 'DRY TANKS', night: 'AFTER DARK' }[reason] || 'DOWN',
    recoverable: mission.recoverable, rows, causes: causes.slice(0, 3), savedBy,
    chain: rec.events.slice(-4).map((e) => ({ when: ago(now, e.t), label: e.label })),
    profile: s, elapsed: now, distanceM: physics.approach?.distanceM ?? null,
    mail: { done: mission.deliveries, total: mission.route.deliveries.length, score: mission.score, left },
    // recoverAtHarbour's clamps: tanks up to 55%, damage down to 45%
    tow: { lightAfter: afterTow, beatsDark: afterTow > 0,
      tight: afterTow > 0 && afterTow < left * 45 + 40,
      fuelAfter: Math.max(plane.fuel, 0.55), damageAfter: Math.min(plane.damage, 0.45) },
    route: mission.route.name,
  };
  return rec.report;
}
