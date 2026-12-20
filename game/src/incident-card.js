/* The incident report, drawn as the form the harbour office would
 * actually file: airmail border, typed figures, a red stamp that
 * says which ending this was. Everything on it comes from
 * incident.js and the recorder behind that -- the profile is the
 * last twelve seconds of real altitude over real terrain, the bars
 * carry the limit the physics judged against, and the tow is priced
 * in the light it would leave, because Space used to walk a pilot
 * straight into a recovery that landed after dark. */

const INK = '#26304a', FAINT = 'rgba(38,48,74,.62)', RED = '#b0403a';
const TEAL = '#2a6f6a', PAPER = '#f4e7cb', RULE = 'rgba(38,48,74,.22)';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const clock = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.round(Math.max(0, s) % 60)).padStart(2, '0')}`;

function wrap(ctx, text, x, y, w, lh, max = 3) {
  const words = text.split(' '); let line = '', n = 0;
  for (const word of words) {
    if (ctx.measureText(`${line} ${word}`).width > w && line) {
      ctx.fillText(line, x, y + n * lh); line = word; n++;
      if (n >= max) return y + n * lh;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line && n < max) { ctx.fillText(line, x, y + n * lh); n++; }
  return y + n * lh;
}

function label(ctx, text, x, y) {
  ctx.fillStyle = FAINT; ctx.font = 'bold 10px monospace'; ctx.textAlign = 'left';
  ctx.fillText(text, x, y);
  ctx.strokeStyle = RULE; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x, y + 6); ctx.lineTo(x + ctx.measureText(text).width, y + 6); ctx.stroke();
}

/* Twelve seconds of altitude over the ground she crossed. The
 * terrain fill is the recorder's own terrainFt, so a mountain
 * rising into a level aeroplane and a descent into flat sea look
 * like the different accidents they are. Stall samples tick red. */
function drawProfile(ctx, r, x, y, w, h) {
  const s = r.profile;
  ctx.save();
  ctx.fillStyle = 'rgba(38,48,74,.07)'; ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = RULE; ctx.strokeRect(x + .5, y + .5, w - 1, h - 1);
  if (s.length < 2) {
    ctx.fillStyle = FAINT; ctx.font = '10px monospace'; ctx.textAlign = 'center';
    ctx.fillText('RECORDER HAD BARELY STARTED', x + w / 2, y + h / 2); ctx.restore(); return;
  }
  const t0 = s[0].t, t1 = Math.max(s[s.length - 1].t, t0 + 1);
  const top = Math.max(...s.map((p) => Math.max(p.alt, p.terrain))) * 1.18 + 40;
  const px = (p) => x + 8 + (p.t - t0) / (t1 - t0) * (w - 16);
  const py = (ft) => y + h - 6 - clamp(ft / top, 0, 1) * (h - 16);
  ctx.beginPath(); ctx.moveTo(x + 8, y + h - 6);
  for (const p of s) ctx.lineTo(px(p), py(Math.max(0, p.terrain)));
  ctx.lineTo(x + w - 8, y + h - 6); ctx.closePath();
  ctx.fillStyle = 'rgba(70,92,86,.5)'; ctx.fill();
  ctx.strokeStyle = TEAL; ctx.lineWidth = 2.2; ctx.beginPath();
  s.forEach((p, i) => (i ? ctx.lineTo(px(p), py(p.alt)) : ctx.moveTo(px(p), py(p.alt))));
  ctx.stroke();
  ctx.strokeStyle = RED; ctx.lineWidth = 1.6;
  for (const p of s) if (p.stall) {
    ctx.beginPath(); ctx.moveTo(px(p), py(p.alt) - 7); ctx.lineTo(px(p), py(p.alt) + 7); ctx.stroke();
  }
  const end = s[s.length - 1], ex = px(end), ey = py(end.alt);
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(ex - 6, ey - 6); ctx.lineTo(ex + 6, ey + 6);
  ctx.moveTo(ex + 6, ey - 6); ctx.lineTo(ex - 6, ey + 6); ctx.stroke();
  ctx.fillStyle = FAINT; ctx.font = '9px monospace'; ctx.textAlign = 'left';
  ctx.fillText(`${Math.round(top)} FT`, x + 6, y + 13);
  ctx.textAlign = 'right'; ctx.fillText('SEA / GROUND', x + w - 6, y + h - 9);
  ctx.restore();
}

export function drawIncidentReport(ctx, w, h, r, time = 0) {
  if (!r) return;
  ctx.save();
  ctx.fillStyle = 'rgba(7,12,28,.66)'; ctx.fillRect(0, 0, w, h);
  const pw = Math.min(800, w * .94), ph = Math.min(612, h * .96);
  const x = (w - pw) / 2, y = (h - ph) / 2, u = pw / 800;
  ctx.translate(x, y); ctx.scale(u, ph / 612);
  ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 34; ctx.shadowOffsetY = 10;
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, 800, 612);
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  /* Airmail chevrons, clipped to the sheet. */
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, 800, 612); ctx.clip();
  for (let i = -2; i < 40; i++) {
    ctx.fillStyle = i % 2 ? RED : '#2c4a7c';
    for (const [bx, by, rot] of [[i * 26, 0, 0], [i * 26, 600, 0], [0, i * 26, 1], [788, i * 26, 1]]) {
      ctx.save(); ctx.translate(bx, by); if (rot) ctx.rotate(Math.PI / 2);
      ctx.transform(1, 0, -.6, 1, 0, 0); ctx.fillRect(0, 0, 13, 12); ctx.restore();
    }
  }
  ctx.restore();
  ctx.strokeStyle = RULE; ctx.strokeRect(20.5, 20.5, 759, 571);

  ctx.textAlign = 'left'; ctx.fillStyle = FAINT; ctx.font = 'bold 11px monospace';
  ctx.fillText('AURORA POSTAL  ·  HARBOUR OFFICE  ·  INCIDENT REPORT', 44, 52);
  ctx.fillStyle = INK; ctx.font = `bold ${r.title.length>30?24:30}px Georgia,serif`;
  ctx.fillText(r.title, 44, 90, 548);
  ctx.font = '11px monospace'; ctx.fillStyle = FAINT;
  ctx.fillText(`${r.route}   ·   ${clock(r.elapsed)} INTO THE ROUTE`
    + (r.distanceM != null ? `   ·   ${Math.round(r.distanceM)} M FROM RUNWAY 01` : ''), 44, 114);

  /* The stamp: which ending, before a single figure is read. */
  ctx.save(); ctx.translate(688, 76); ctx.rotate(-.13 + Math.sin(time * .4) * .004);
  ctx.strokeStyle = RED; ctx.lineWidth = 3; ctx.strokeRect(-78, -26, 156, 52);
  ctx.lineWidth = 1; ctx.strokeRect(-72, -20, 144, 40);
  ctx.fillStyle = RED; ctx.textAlign = 'center';
  ctx.font = `bold ${r.stamp.length > 9 ? 19 : 24}px monospace`;
  ctx.fillText(r.stamp, 0, 2);
  ctx.font = '8px monospace'; ctx.fillText('AURORA SEVEN · FLOATPLANE', 0, 16);
  ctx.restore();

  label(ctx, 'THE LAST TWELVE SECONDS', 44, 148);
  drawProfile(ctx, r, 44, 162, 348, 148);
  label(ctx, 'HOW IT HAPPENED', 44, 342);
  ctx.font = '11px monospace';
  if (!r.chain.length) {
    ctx.fillStyle = FAINT; ctx.textAlign = 'left';
    ctx.fillText('THE RECORDER WAS QUIET. NO STALL,', 44, 370);
    ctx.fillText('NO SHEAR, NO WARNING — JUST THE END.', 44, 388);
  }
  r.chain.forEach((e, i) => {
    const cy = 370 + i * 26;
    ctx.strokeStyle = RULE; ctx.beginPath();
    ctx.moveTo(52, cy - 4); ctx.lineTo(52, cy + (i < r.chain.length - 1 ? 20 : 2)); ctx.stroke();
    ctx.fillStyle = RED; ctx.beginPath(); ctx.arc(52, cy - 4, 3.4, 0, 7); ctx.fill();
    ctx.fillStyle = FAINT; ctx.textAlign = 'left'; ctx.font = '9px monospace';
    ctx.fillText(e.when, 68, cy - 7);
    ctx.fillStyle = INK; ctx.font = 'bold 11px monospace';
    ctx.fillText(e.label, 68, cy + 7, 324);
  });

  label(ctx, r.rows[0]?.label === 'SINK AT CONTACT' ? 'AT CONTACT, AGAINST THE LIMITS' : 'AS SHE STOPPED', 428, 148);
  r.rows.forEach((row, i) => {
    const ry = 176 + i * 42;
    ctx.textAlign = 'left'; ctx.fillStyle = FAINT; ctx.font = '9px monospace';
    ctx.fillText(row.label, 428, ry);
    ctx.textAlign = 'right'; ctx.font = '9px monospace'; ctx.fillText(row.limitText, 756, ry);
    ctx.fillStyle = row.over ? RED : INK; ctx.font = 'bold 15px monospace';
    ctx.fillText(row.text, 756, ry + 17);
    ctx.fillStyle = 'rgba(38,48,74,.14)'; ctx.fillRect(428, ry + 8, 122, 7);
    ctx.fillStyle = row.over ? RED : TEAL;
    ctx.fillRect(428, ry + 8, 122 * clamp(row.frac / 1.6, 0, 1), 7);
    ctx.fillStyle = INK; ctx.fillRect(428 + 122 / 1.6 - 1, ry + 5, 2, 13); // the limit itself
  });

  let cy = 176 + r.rows.length * 42 + 8;
  label(ctx, 'WHAT THE RECORDER SAYS', 428, cy); cy += 24;
  ctx.font = '11px monospace'; ctx.textAlign = 'left';
  for (const c of r.causes) {
    ctx.fillStyle = RED; ctx.fillText('▸', 428, cy);
    ctx.fillStyle = INK; cy = wrap(ctx, c, 446, cy, 310, 15, 2) + 7;
  }
  ctx.fillStyle = 'rgba(42,111,106,.13)';
  ctx.fillRect(428, cy + 2, 328, 52);
  ctx.fillStyle = TEAL; ctx.font = 'bold 9px monospace';
  ctx.fillText('WOULD HAVE SAVED HER', 442, cy + 20);
  ctx.fillStyle = INK; ctx.font = 'bold 10.5px monospace';
  wrap(ctx, r.savedBy, 442, cy + 37, 302, 14, 2);

  /* The mail, then the decision with its real price on it. */
  ctx.strokeStyle = RULE; ctx.beginPath(); ctx.moveTo(44, 516); ctx.lineTo(756, 516); ctx.stroke();
  ctx.fillStyle = INK; ctx.font = 'bold 12px monospace'; ctx.textAlign = 'left';
  ctx.fillText(`MAIL  ${r.mail.done}/${r.mail.total} DELIVERED — THE VILLAGES KEEP WHAT THEY GOT`, 44, 540);
  ctx.textAlign = 'right'; ctx.fillText(`SCORE ${r.mail.score}`, 756, 540);
  const tow = !r.recoverable ? 'NO TOW FOR THIS ONE — SHE ISN’T FLOATING'
    : !r.tow.beatsDark ? 'THE TOW LANDS AFTER DARK. IT WOULD NOT COUNT.'
    : `TOW: −50S · BACK UP WITH TANKS ${Math.round(r.tow.fuelAfter * 100)}%, DAMAGE ${Math.round(r.tow.damageAfter * 100)}% · ${clock(r.tow.lightAfter)} OF LIGHT FOR ${r.mail.left} CRATE${r.mail.left === 1 ? '' : 'S'}${r.tow.tight ? ' — TIGHT' : ''}`;
  ctx.textAlign = 'left'; ctx.fillStyle = r.recoverable && r.tow.beatsDark ? TEAL : RED;
  ctx.font = 'bold 11px monospace'; ctx.fillText(tow, 44, 562, 712);
  ctx.fillStyle = INK; ctx.font = 'bold 12px monospace';
  ctx.fillText(r.recoverable
    ? 'SPACE  TAKE THE TOW        ENTER  FLY IT AGAIN        ⌫  TITLE'
    : 'SPACE / ENTER  FLY IT AGAIN        ⌫  TITLE', 44, 584);
  ctx.restore();
}

/* ?debug=crash-sea / crash-terrain / crash-night: puts a live
 * aeroplane where the real physics will finish the job in seconds,
 * recorder running, so the report can be tested as a player earns
 * it rather than staged. Same spirit as ?debug=rollout. */
export function stageDebugCrash(kind, plane, mission, physics) {
  mission.elapsed = 150; mission.deliveries = 2; mission.score = 1840;
  physics.ground = null; plane.autopilot = false; plane.grounded = false;
  plane.fuel = .42; plane.damage = .35;
  if (kind === 'crash-night') {
    mission.elapsed = mission.route.duration - .3;
    plane.altitude = 700; plane.speed = 82; plane.verticalSpeed = 0;
  } else if (kind === 'crash-terrain') {
    plane.x = 792; plane.y = 1180; plane.heading = 0; // into the volcano
    plane.altitude = 420; plane.pitch = 0; plane.throttle = .7; plane.speed = 88; plane.verticalSpeed = -1; plane.bank = 8;
  } else {
    plane.x = 2400; plane.y = 2800; plane.altitude = 260; plane.speed = 47; plane.verticalSpeed = -3;
    plane.bank = 20; plane.pitch = 10; plane.throttle = .1;
  }
}
