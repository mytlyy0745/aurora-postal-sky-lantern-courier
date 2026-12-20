/* The pilot's handbook: the printed book in the door pocket.
 *
 * B opens it from anywhere — title, briefing, flight, pause — and
 * reading holds the flight still, the way the postal chart does.
 * Four pages, and every number in them is the simulation's own:
 * the 46-knot stall physics.js warns at, the 115-metre delivery
 * radius missions.js grades against, the shear layer under 400 feet
 * on the volcano final. The book exists because the game has more
 * systems than a HUD can teach while you're flying it — throttle
 * detents, a spare crate traded against fuel, damage that leaks —
 * and a pilot who wants the whole picture should be able to read
 * it without leaving the aeroplane. Arrow keys turn pages; B, Esc,
 * P or Enter put the book away.
 */

export function createPilotHandbook() {
  return { open: false, page: 0, openedAt: 0 };
}

/* One call a frame, before the screens: returns true when the book has the
 * pilot's attention, so main.js can hold the flight still. Opening is refused
 * nowhere. */
export function handleHandbookKeys(book, controls, time, announce) {
  if (!book.open) {
    if (!controls.handbook) return false;
    book.open = true;
    book.openedAt = time;
    announce?.(`Pilot's handbook, page ${book.page + 1} of ${HANDBOOK_PAGES.length}: `
      + `${HANDBOOK_PAGES[book.page].title}. Arrow keys turn pages, B closes it.`);
    return true;
  }
  if (controls.select) {
    book.page = Math.max(0, Math.min(HANDBOOK_PAGES.length - 1, book.page + controls.select));
    announce?.(`Page ${book.page + 1}: ${HANDBOOK_PAGES[book.page].title}.`);
  } else if (controls.handbook || controls.pause || controls.start || controls.back) {
    book.open = false;
  }
  return true;
}

export function drawPilotHandbook(ctx, width, height, book, time) {
  if (!book.open) return;
  const page = HANDBOOK_PAGES[book.page];
  /* The book rises into the lamplight rather than popping in; a
   * third of a second is enough to read as a hand lifting it. */
  const lift = Math.min(1, (time - book.openedAt) / 0.32);
  const ease = 1 - (1 - lift) ** 3;
  ctx.save();
  ctx.fillStyle = `rgba(7,11,26,${0.62 * ease})`;
  ctx.fillRect(0, 0, width, height);
  const w = Math.min(width * 0.78, 860);
  const h = Math.min(height * 0.82, 530);
  const x = (width - w) / 2;
  /* The hint gets a footer of its own, and the book centres in what the
   * footer leaves, so at 480 px tall it never prints through the control bar
   * underneath. */
  const footerH = 32;
  const y = (height - footerH - h) / 2 + (1 - ease) * 46;
  drawBookCoverAndPages(ctx, x, y, w, h, book.page);
  const gutter = x + w / 2;
  const pad = Math.max(26, w * 0.055);
  printHandbookPage(ctx, page.left, x + pad, y, gutter - pad * 1.4 - x, h);
  printHandbookPage(ctx, page.right, gutter + pad * 0.7, y, w / 2 - pad * 1.7, h);
  ctx.fillStyle = 'rgba(58,44,28,0.72)';
  ctx.font = '600 11px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(`—  ${book.page * 2 + 2}  ·  ${page.title}  ·  ${book.page * 2 + 3}  —`,
    gutter, y + h - 18);
  /* Opaque, full width, and drawn last: while the book is open this
   * strip replaces whatever control bar the screen underneath was
   * showing, rather than arguing with it. */
  ctx.fillStyle = `rgba(6,10,22,${0.96 * ease})`;
  ctx.fillRect(0, height - footerH, width, footerH);
  ctx.fillStyle = `rgba(214,178,106,${0.35 * ease})`;
  ctx.fillRect(0, height - footerH, width, 1);
  ctx.fillStyle = `rgba(243,228,200,${0.92 * ease})`;
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.fillText('← →  TURN THE PAGE        B / ESC  PUT THE BOOK AWAY',
    width / 2, height - footerH / 2 + 4);
  ctx.restore();
}

/* A cloth cover a few millimetres proud of the paper, the page block
 * stepped on the fore-edge, and a ribbon at the current spread. The
 * tabs down the right edge are the four sections, in the postal
 * service's own colours. */
function drawBookCoverAndPages(ctx, x, y, w, h, pageIndex) {
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 42;
  ctx.shadowOffsetY = 16;
  ctx.fillStyle = '#233154';
  roundRect(ctx, x - 10, y - 8, w + 20, h + 16, 10);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.strokeStyle = 'rgba(214,178,106,0.55)';
  ctx.lineWidth = 1.4;
  roundRect(ctx, x - 5, y - 3, w + 10, h + 6, 8);
  ctx.stroke();
  for (let i = 3; i >= 0; i--) {
    ctx.fillStyle = i ? '#d9c9a6' : '#f3e7cb';
    roundRect(ctx, x + i * 1.6, y + i * 1.2, w - i * 3.2, h - i * 2.4, 5);
    ctx.fill();
  }
  const gutter = ctx.createLinearGradient(x + w / 2 - 34, 0, x + w / 2 + 34, 0);
  gutter.addColorStop(0, 'rgba(120,96,58,0)');
  gutter.addColorStop(0.5, 'rgba(120,96,58,0.34)');
  gutter.addColorStop(1, 'rgba(120,96,58,0)');
  ctx.fillStyle = gutter;
  ctx.fillRect(x + w / 2 - 34, y + 4, 68, h - 8);
  ctx.fillStyle = '#a63d2f';
  ctx.fillRect(x + w / 2 - 3, y - 8, 6, h + 34);
  HANDBOOK_PAGES.forEach((p, i) => {
    const ty = y + 56 + i * 74;
    ctx.fillStyle = p.tab;
    roundRect(ctx, x + w + 2, ty, i === pageIndex ? 34 : 24, 58, 4);
    ctx.fill();
    ctx.save();
    ctx.translate(x + w + (i === pageIndex ? 19 : 14), ty + 29);
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = 'rgba(255,246,224,0.95)';
    ctx.font = '700 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(p.tabLabel, 0, 3);
    ctx.restore();
  });
}

/* Headings in the service's serif, body set ragged-right the way a
 * cheap printed manual is, and the key tables ruled with dotted
 * leaders so a thumb can find SPACE without reading the page. */
function printHandbookPage(ctx, blocks, x, y, w, h) {
  let cy = y + 52;
  ctx.textAlign = 'left';
  for (const block of blocks) {
    if (block[0] === 'h') {
      ctx.fillStyle = '#7a2e22';
      ctx.font = '700 19px Georgia, serif';
      ctx.fillText(block[1], x, cy);
      ctx.strokeStyle = 'rgba(122,46,34,0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, cy + 9); ctx.lineTo(x + w, cy + 9); ctx.stroke();
      cy += 34;
    } else if (block[0] === 'k') {
      ctx.font = '700 12.5px system-ui, sans-serif';
      ctx.fillStyle = '#233154';
      ctx.fillText(block[1], x, cy);
      const kw = ctx.measureText(block[1]).width;
      ctx.font = '13px Georgia, serif';
      ctx.fillStyle = '#3d3222';
      const vw = ctx.measureText(block[2]).width;
      ctx.fillText(block[2], x + w - vw, cy);
      ctx.fillStyle = 'rgba(120,96,58,0.55)';
      for (let dx = x + kw + 8; dx < x + w - vw - 8; dx += 7) ctx.fillRect(dx, cy - 2, 2, 2);
      cy += 26;
    } else {
      ctx.font = '14.5px Georgia, serif';
      ctx.fillStyle = '#3d3222';
      for (const line of wrapPrintedText(ctx, block[1], w)) {
        ctx.fillText(line, x, cy);
        cy += 21;
      }
      cy += 9;
    }
    if (cy > y + h - 30) break;
  }
}

function wrapPrintedText(ctx, text, w) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && ctx.measureText(`${line} ${word}`).width > w) { lines.push(line); line = word; }
    else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* The text itself. Nothing here is flavour the code doesn't keep:
 * stall, shear, fuel projection, delivery grades, the load trade,
 * landing bands and the flight log are all described as flown. */
export const HANDBOOK_PAGES = [
  {
    title: 'FLYING HER', tab: '#a63d2f', tabLabel: 'FLYING',
    left: [
      ['h', 'The controls'],
      ['k', 'W A S D / arrows', 'bank and pitch'],
      ['k', 'SHIFT/R · CTRL/F', 'throttle up · down'],
      ['k', '1 2 3 4', 'idle · approach · cruise · full'],
      ['k', 'SPACE', 'release the crate'],
      ['k', 'C', 'scene · chase · cockpit'],
      ['k', 'TAB / N', 'the postal chart'],
      ['k', 'H', 'autopilot'],
      ['k', 'P · M · B', 'pause · audio · this book'],
      ['p', 'A gamepad flies her well — left stick, triggers for the throttle — and dragging with the mouse or a finger banks her toward the pointer.'],
    ],
    right: [
      ['h', 'Energy is the whole game'],
      ['p', 'Climbing bleeds speed and diving buys it back, so every delivery is a trade you make a minute early. She stalls at 46 knots straight and level; bank raises that speed, which is why a steep turn onto final can drop a wing that cruise never threatened.'],
      ['p', 'Buffet comes first, then the nose. Unstalling takes a real push down — the wing reattaches well below the angle that broke it — and a stall held through a turn becomes a spin. Damage raises the stall further and slackens the controls.'],
      ['p', 'The engine spools rather than snapping, so ask for power before you need it, especially in the shear.'],
    ],
  },
  {
    title: 'THE MAIL', tab: '#2e6b62', tabLabel: 'THE MAIL',
    left: [
      ['h', 'Three runs, one day'],
      ['p', 'DAWN RUN — five lights before sunrise, a light north-westerly and the long leg home.'],
      ['p', 'AURORA EXPRESS — four stops into the evening, a working westerly, and the headwind falling away on final.'],
      ['p', 'VOLCANO FINAL — three stops at dusk on 70% tanks, ridge sink off the mountain and a real shear at the strip.'],
      ['p', 'Lantern gates stand above the cruise line on every route — masts, a red beam, village lanterns between them. Threading one is a climb you choose and pay for in fuel and time; the instruments price the detour before you commit.'],
    ],
    right: [
      ['h', 'Putting a crate down'],
      ['p', 'The predictor draws where the crate will actually rest — it falls through the real wind, not a polite one — so release on the marker, not on the village. Inside 20 metres is a BULLSEYE, 50 a DOORSTEP, 85 the VILLAGE GREEN; past 115 the village watched you miss.'],
      ['p', 'Before departure you choose the load: full reserve, or a spare crate that displaces 12% of the tanks. The crate re-arms a miss in two seconds instead of seven, and a sealed crate carried home pays its own bonus. Deliveries and gates build the combo between them; a crate the village watched miss halves it, and so does a bounce on the strip. Going around costs fuel and time, not the chain — dawdling sheds links, and skipping hard off the sea ends it.'],
    ],
  },
  {
    title: 'WEATHER, FUEL, DAMAGE', tab: '#8a6a1f', tabLabel: 'WEATHER',
    left: [
      ['h', 'The air is not scenery'],
      ['p', 'Wind strengthens with height, gusts ride on it, and the terrain itself makes lift on the windward slope and sink behind it — the volcano adds a thermal of its own. Under about 400 feet near the strip the headwind falls away in a shear layer, up to 11 knots on the volcano final, with a downdraft inside it. Carry speed into final and expect to spend it.'],
      ['p', 'The crosswind is printed where you need it, and the PAPI and approach lights tell the truth about the glidepath. A go-around is always allowed; it costs a circuit of fuel, not the route.'],
    ],
    right: [
      ['h', 'Tanks and airframe'],
      ['p', 'The fuel gauge is read against the rest of the route — remaining legs at the ground speed you are making, plus a circuit and a go-around held in reserve — so full throttle can turn "plenty" into "land for fuel" two stops before the needle looks frightening. Landing mid-route for fuel is a plan: the harbour crew puts twenty-five seconds on the clock while they refuel and patch her, and the rollout and climb away cost what they cost.'],
      ['p', 'Hard arrivals bend things. Past a point the damage leaks fuel, the stall speed climbs and the controls go soft; the warnings say so in priority order, loudest first. The sea forgives a proper alighting — she is a floatplane — and an island forgives nothing.'],
    ],
  },
  {
    title: 'SCORE AND THE LOG', tab: '#233154', tabLabel: 'THE LOG',
    left: [
      ['h', 'What a run pays'],
      ['p', 'Deliveries pay for accuracy and for the chain you kept; gates pay for the climb and for how centrally you threaded them; time under par pays by the second, and the daylight deadline is not a suggestion — the festival lanterns are lit whether the mail arrived or not. Fuel still in the tanks and an unbent airframe both count, and the autopilot quietly taxes them, because the courier is you.'],
      ['p', 'The landing is graded on seven things the strip can measure: sink rate, speed, centreline, touchdown point, alignment, bank and how stable the approach was, with bounces counted against you. S is a GREASER. D is THE STRIP CAUGHT YOU.'],
    ],
    right: [
      ['h', 'The flight log'],
      ['p', 'Finishing a route opens the next one, and the log keeps your best score, grade and time for each — it survives the browser closing, and the title screen puts a returning courier back on their last route with their mute setting as they left it.'],
      ['p', 'Failures are written down plainly too: the water, the dark, the tanks. A harbour recovery puts you back in the air with a patched aeroplane and a score that knows what happened.'],
      ['p', 'Fly gently, deliver close, and be home above the sea fog before the aurora does. — The Lantern Archipelago Postal Service'],
    ],
  },
];
