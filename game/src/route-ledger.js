/* The route ledger: what the log already knows, printed where the
 * choice is made.
 *
 * The title cards sold the place and the par, and kept everything
 * else to themselves. A sealed route said LOCKED without saying
 * what opens it, three routes whose weather runs from a 9-knot
 * dawn to a 19-knot volcano on 70% tanks looked equally friendly,
 * and a courier who had signed the Dawn Run for 9,387 got three
 * star sockets as the whole record of it. The briefing repeated
 * the omission: chart, conditions, manifest, load — and nothing
 * about the pilot standing in front of it.
 *
 * So each card now carries the two pieces of paper a route would
 * really carry. A luggage tag tied to the poster's corner states
 * the weather in the simulation's own numbers, and a perforated
 * waybill stub along the foot of the plate states the log: the
 * best score and home time when there are any, a blank page when
 * there aren't, and the signature that opens a sealed route. The
 * briefing gets the same stub at full width, because the record
 * a pilot is chasing belongs beside the load they're choosing.
 *
 * Nothing here invents a number. The tag reads route.weather and
 * route.startFuel; the stub reads the sanitized progress object
 * loadProgress() already returns (routes[id].bestScore / bestTime
 * / stars / attempts / completions / bestLanding), and every
 * absent field prints as an absence rather than a zero.
 *
 * The paper, ink and red match incident-card.js and the handbook
 * — cream stock, navy ink, postal red — so the first screen
 * finally belongs to the same set as the book and the forms.
 */

const PAPER = '#f3e7cb';
const PAPER_SHADE = '#d9c9a6';
const INK = '#26304a';
const FAINT = 'rgba(38,48,74,.62)';
const RED = '#a63d2f';
const NAVY_CLOTH = '#233154';

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const points = (n) => Math.round(n).toLocaleString('en-US');

/* Difficulty is the weather, summed the way a pilot feels it: the
 * wind itself, what the gusts add, the shear waiting on final,
 * and the tanks the day left you. The Dawn Run sums to 17, the
 * Express to 30, the Final to 50 — the labels only name gaps
 * that are already there, so retuning a route's weather retunes
 * its tag without anyone editing this file. */
export function routeCharacter(route) {
  const w = route.weather || {};
  const load = (w.windKt || 0) + (w.gustKt || 0) + (w.shearKt || 0)
    + (1 - (route.startFuel ?? 1)) * 20;
  const word = load < 22 ? 'GENTLE' : load < 38 ? 'WORKING' : 'SEVERE';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const parts = [word, `${dirs[Math.round((w.windFrom || 0) / 45) % 8]} ${w.windKt} KT`];
  /* One warning, the one that shapes the flight: short tanks outrank
   * the shear, because the shear is a moment and the tanks are the
   * whole route. */
  if ((route.startFuel ?? 1) < 1) parts.push(`TANKS ${Math.round(route.startFuel * 100)}%`);
  else if ((w.shearKt || 0) >= 6) parts.push(`SHEAR ${w.shearKt}`);
  return { word, load, label: parts.join(' · ') };
}

/* The log's line for one route, in the four states a route can
 * honestly be in. `previousName` is the route whose signature
 * opens this one — missions.saveResult unlocks exactly the next
 * route on a completion, so that sentence is the rule, not a
 * paraphrase of it. */
export function routeLogLine(route, progress, unlocked, previousName) {
  if (!unlocked) {
    return { text: `SEALED — SIGN THE ${previousName || 'PREVIOUS ROUTE'} TO OPEN`, sealed: true };
  }
  const r = progress?.routes?.[route.id] || null;
  const best = r?.bestScore || 0;
  if (!r || (!best && !r.attempts)) {
    return { text: 'NOT FLOWN YET · LOG PAGE BLANK', blank: true };
  }
  if (!r.completions) {
    return {
      text: best
        ? `BEST ${points(best)} · NOT SIGNED YET`
        : `${r.attempts} ${r.attempts === 1 ? 'ATTEMPT' : 'ATTEMPTS'} · NOT SIGNED YET`,
    };
  }
  const parts = [`BEST ${points(best)}`];
  if (r.bestTime) parts.push(`HOME ${clock(r.bestTime)}`);
  if (r.bestLanding) parts.push(`${r.bestLanding} LANDING`);
  return { text: parts.join(' · '), stars: r.stars || 0 };
}

function fitFont(ctx, text, maxW, size, weight = 'bold') {
  let s = size;
  ctx.font = `${weight} ${s}px monospace`;
  while (ctx.measureText(text).width > maxW && s > 7.5) {
    s -= 0.5;
    ctx.font = `${weight} ${s}px monospace`;
  }
  return s;
}

/* Cream stock with a perforated top edge and the airmail chevrons
 * at the left end, at the size a stub can honestly wear them. */
function paperStub(ctx, x, y, w, h, radius = 0) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.clip();
  const stock = ctx.createLinearGradient(0, y, 0, y + h);
  stock.addColorStop(0, PAPER);
  stock.addColorStop(1, PAPER_SHADE);
  ctx.fillStyle = stock;
  ctx.fillRect(x, y, w, h);
  // Airmail chevrons, red and navy, down the left end only.
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i % 2 ? NAVY_CLOTH : RED;
    const cx = x + 3 + i * 6;
    ctx.beginPath();
    ctx.moveTo(cx, y + h);
    ctx.lineTo(cx + 5, y);
    ctx.lineTo(cx + 9, y);
    ctx.lineTo(cx + 4, y + h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  // Perforation: punched holes where the stub would tear away.
  ctx.save();
  ctx.fillStyle = 'rgba(10,18,36,.55)';
  for (let px = x + 24; px < x + w - 6; px += 7) {
    ctx.beginPath();
    ctx.arc(px, y + 0.5, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/* The luggage tag: cream card, punched hole, string, hung at a
 * slight angle in the poster's lower corner where the painting
 * has already gone quiet. It replaces nothing — the chip still
 * says which route this is, the tag says what it's like. */
export function drawRouteTag(ctx, x, y, w, sceneH, route, unlocked) {
  const { label, word } = routeCharacter(route);
  ctx.save();
  ctx.font = 'bold 9.5px monospace';
  const tagW = Math.min(w - 16, ctx.measureText(label).width + 30);
  const tagH = 17;
  const tx = x + w - tagW - 8;
  const ty = y + sceneH - tagH - 6;
  ctx.translate(tx + tagW / 2, ty + tagH / 2);
  ctx.rotate(-0.025);
  ctx.translate(-tagW / 2, -tagH / 2);
  ctx.shadowColor = 'rgba(3,7,20,.55)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = unlocked ? PAPER : '#e4d6b8';
  ctx.beginPath();
  // Tag shape: squared foot, clipped shoulder at the hole end.
  ctx.moveTo(8, 0);
  ctx.lineTo(tagW - 3, 0);
  ctx.quadraticCurveTo(tagW, 0, tagW, 3);
  ctx.lineTo(tagW, tagH - 3);
  ctx.quadraticCurveTo(tagW, tagH, tagW - 3, tagH);
  ctx.lineTo(8, tagH);
  ctx.lineTo(0, tagH / 2);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.strokeStyle = 'rgba(38,48,74,.35)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  // Punched hole with its brass eyelet, and a breath of string.
  ctx.strokeStyle = 'rgba(120,96,58,.8)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(9, tagH / 2);
  ctx.quadraticCurveTo(2, tagH / 2 - 7, -4, tagH / 2 - 10);
  ctx.stroke();
  ctx.fillStyle = '#c9a35f';
  ctx.beginPath(); ctx.arc(10, tagH / 2, 3.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#26304a';
  ctx.beginPath(); ctx.arc(10, tagH / 2, 1.7, 0, Math.PI * 2); ctx.fill();
  /* The word carries the colour — teal for a gentle morning, red
   * for the volcano — and the numbers stay ink, because numbers
   * are information and the word is the warning. */
  const colour = word === 'SEVERE' ? RED : word === 'WORKING' ? '#9a6a1d' : '#2a6f6a';
  fitFont(ctx, label, tagW - 24, 9.5);
  ctx.textAlign = 'left';
  ctx.fillStyle = colour;
  ctx.fillText(word, 19, tagH / 2 + 3.4);
  ctx.fillStyle = INK;
  ctx.fillText(label.slice(word.length), 19 + ctx.measureText(word).width, tagH / 2 + 3.4);
  ctx.restore();
}

/* The waybill stub along the plate's foot. Ink on cream is the
 * highest contrast on the card, which is right for the one line
 * that changes as the pilot flies — everything else on the card
 * was printed before they arrived. */
export function drawRouteStub(ctx, x, y, w, h, route, progress, unlocked, previousName) {
  const stubH = 17;
  const sy = y + h - stubH;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 11);
  ctx.clip();
  paperStub(ctx, x, sy, w, stubH);
  ctx.restore();
  const line = routeLogLine(route, progress, unlocked, previousName);
  ctx.save();
  ctx.textAlign = 'left';
  fitFont(ctx, line.text, w - 34, 10);
  ctx.fillStyle = line.sealed ? RED : line.blank ? FAINT : INK;
  ctx.fillText(line.text, x + 26, sy + stubH / 2 + 3.6);
  ctx.restore();
  return stubH;
}

/* The briefing's copy of the stub, full panel width, with the
 * stars typed in because the briefing has no star pill of its
 * own. A blank page says so in the same place a record would
 * sit, so a first flight and a rematch read as the same form. */
export function drawBriefingLog(ctx, x, y, w, h, route, progress) {
  const line = routeLogLine(route, progress, true, null);
  const r = progress?.routes?.[route.id];
  ctx.save();
  paperStub(ctx, x, y, w, h, 4);
  ctx.strokeStyle = 'rgba(38,48,74,.30)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, 4);
  ctx.stroke();
  ctx.textAlign = 'left';
  ctx.fillStyle = FAINT;
  ctx.font = 'bold 8.5px monospace';
  ctx.fillText("COURIER'S LOG", x + 26, y + h / 2 + 3.2);
  const labelW = ctx.measureText("COURIER'S LOG").width;
  const stars = r?.completions
    ? '★'.repeat(r.stars || 0) + '☆'.repeat(3 - (r.stars || 0)) + '  '
    : '';
  const text = stars + line.text;
  fitFont(ctx, text, w - 40 - labelW, 10.5);
  ctx.fillStyle = line.blank ? FAINT : INK;
  ctx.fillText(text, x + 34 + labelW, y + h / 2 + 3.6);
  ctx.restore();
}
