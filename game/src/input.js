/* Hands on the aeroplane: keyboard, pointer, touch and gamepad,
 * one shape out.
 *
 * readInput() returns the same control object whatever the pilot is
 * holding — analogue bank/pitch/throttle demands plus edge-triggered
 * actions — so physics never asks where a demand came from, and the
 * autopilot can produce exactly the same shape when it's flying.
 *
 * The edges matter more than they look. The first version deleted a
 * key from the held set to consume it, which meant the operating
 * system's key repeat happily re-added it thirty times a second:
 * holding Space released parcels as fast as the winch allowed, and
 * holding P strobed the pause screen. Presses now live in their own
 * set, filled only on a genuine first keydown.
 *
 * A touch pilot gets a floating stick under one thumb and a handful
 * of honest buttons under the other, built the first time a finger
 * lands and put away again the moment a keyboard speaks. The
 * buttons only press the same keys a keyboard would — RELEASE is
 * Space, ▶ is Enter — so every screen that already listens for
 * those keys works on a phone without knowing a phone exists.
 */

/* The systems first, the tables they read further down: this file
 * is ordered so its opening declarations are the work it does. */

export function createInput(canvas) {
  const state = {
    keys: new Set(),          // held right now
    keyOrder: [],             // held axis keys, oldest first (last one wins)
    pressed: new Set(),       // went down since the last read
    mouse: { down: false, id: null, kind: 'mouse', x: 0, y: 0, downX: 0, downY: 0, downAt: 0, engaged: false },
    pointer: { x: 0, y: 0, down: false },
    bank: 0, pitch: 0, throttle: 0, throttleSet: null,
    drop: false, start: false, pause: false, mute: false,
    interact: false, autopilot: false, view: false, back: false,
    select: 0,                // -1/+1 route selection on the title
    usingPointer: false,
    gamepadButtons: null,     // null until a pad has been seen once
    touchThrottle: 0,         // held THR buttons, -1/0/+1
    touchControls: null,      // the overlay, built on first touch
  };

  const keydown = (e) => {
    /* Cmd/Ctrl chords belong to the browser and the operating
     * system, and macOS won't even deliver the keyup for a letter
     * released under Cmd — registering one would leave it held for
     * the rest of the flight. Control itself is ours (it's the
     * throttle coming back), so only Meta walks away unheard. */
    if (e.metaKey) return;
    const key = canonicalKey(e);
    /* Every key the game uses is kept from the browser, not just
     * the scrollers. Control is a flying control here, which meant
     * a pilot easing the throttle back on final and reaching for P
     * got the print dialog, S got Save Page and D got a bookmark.
     * Ctrl+W still closes the tab — no page may argue with that
     * one, which is half of why R/F fly the same throttle. */
    if (GAME_KEYS.has(key)) e.preventDefault();
    if (!e.repeat && !state.keys.has(key)) {
      state.pressed.add(key);
      state.keyOrder.push(key);
    }
    state.keys.add(key);
    state.usingPointer = false;
    if (state.touchControls) state.touchControls.root.style.display = 'none';
  };
  const keyup = (e) => {
    const key = canonicalKey(e);
    state.keys.delete(key);
    state.keyOrder = state.keyOrder.filter((k) => k !== key);
  };
  /* A pilot who alt-tabs mid-turn shouldn't return to an aeroplane
   * still holding the turn they left in. A hidden tab gets the
   * same mercy: blur doesn't always fire when a phone switches
   * apps or a laptop lid comes down, and the keys it swallows
   * would otherwise still be down on return. */
  const blur = () => {
    state.keys.clear();
    state.keyOrder = [];
    state.pressed.clear();   // a press queued before the alt-tab isn't news on return
    state.mouse.down = false;
    state.mouse.id = null;
    state.mouse.engaged = false;
    state.pointer.down = false;
    state.touchThrottle = 0;
    hideTouchStick(state);
  };
  const visibility = () => { if (document.hidden) blur(); };

  const place = (e, into) => {
    const rect = canvas.getBoundingClientRect();
    into.x = e.clientX - rect.left;
    into.y = e.clientY - rect.top;
  };
  const pointerdown = (e) => {
    /* The left button flies; the right one was flying too, behind
     * its own context menu, and the middle one scrolled. A second
     * pointer doesn't take the stick either — one finger owns it
     * until it lifts, which is what leaves the other thumb free
     * for the throttle and the winch. */
    if (e.button !== 0) return;
    if (e.pointerType === 'touch') showTouchControls(state, canvas);
    if (state.mouse.down) return;
    try { canvas.setPointerCapture?.(e.pointerId); } catch { /* already gone */ }
    state.mouse.down = true;
    state.mouse.id = e.pointerId;
    state.mouse.kind = e.pointerType || 'mouse';
    state.pointer.down = true;
    state.usingPointer = true;
    place(e, state.mouse); place(e, state.pointer);
    state.mouse.downX = state.mouse.x; state.mouse.downY = state.mouse.y;
    state.mouse.downAt = Date.now(); state.mouse.engaged = false;
  };
  const pointermove = (e) => {
    if (state.mouse.down && e.pointerId !== state.mouse.id) return;
    place(e, state.pointer);
    if (state.mouse.down) {
      place(e, state.mouse);
      if (state.mouse.kind === 'touch') moveTouchStick(state);
    }
  };
  /* Up and cancel are the same sentence. Cancel wasn't listened
   * for at all, so a phone call, a system gesture or the browser
   * reclaiming a touch left the stick held at the finger's last
   * position — and the hold-to-engage timer then handed that
   * ghost the aeroplane for as long as the flight lasted. */
  const pointerend = (e) => {
    if (e.pointerId !== state.mouse.id) return;
    state.mouse.down = false; state.mouse.id = null;
    state.mouse.engaged = false; state.pointer.down = false;
    hideTouchStick(state);
  };
  const contextmenu = (e) => e.preventDefault();

  window.addEventListener('keydown', keydown);
  window.addEventListener('keyup', keyup);
  window.addEventListener('blur', blur);
  document.addEventListener('visibilitychange', visibility);
  canvas.addEventListener('pointerdown', pointerdown);
  canvas.addEventListener('pointermove', pointermove);
  canvas.addEventListener('contextmenu', contextmenu);
  window.addEventListener('pointerup', pointerend);
  window.addEventListener('pointercancel', pointerend);
  state.destroy = () => {
    window.removeEventListener('keydown', keydown);
    window.removeEventListener('keyup', keyup);
    window.removeEventListener('blur', blur);
    document.removeEventListener('visibilitychange', visibility);
    canvas.removeEventListener('pointerdown', pointerdown);
    canvas.removeEventListener('pointermove', pointermove);
    canvas.removeEventListener('contextmenu', contextmenu);
    window.removeEventListener('pointerup', pointerend);
    window.removeEventListener('pointercancel', pointerend);
    state.touchControls?.root.remove();
    state.touchControls = null;
  };
  return state;
}

export function readInput(state, width, height) {
  /* The last key down wins its axis. Opposite keys used to cancel,
   * and a quick reversal always overlaps — nobody lifts A before
   * D lands — so every correction through level spent its first
   * tenth of a second asking for nothing while she centred the
   * wing the pilot was trying to put down the other way. Lifting
   * the newer key hands the axis straight back to the one still
   * held, which is what a stick does without being asked. */
  state.bank = axis(state, ['ArrowLeft', 'a'], ['ArrowRight', 'd']);
  state.pitch = axis(state, ['ArrowDown', 's'], ['ArrowUp', 'w']);
  state.throttle = axis(state, ['Control', 'f'], ['Shift', 'r']);
  if (state.touchThrottle) state.throttle = state.touchThrottle;

  /* Number keys are throttle detents — idle, approach, cruise, full —
   * because holding Shift to a number you can see on the gauge is a
   * worse interface than asking for the number. */
  state.throttleSet = null;
  for (const [key, value] of [['1', 0.08], ['2', 0.38], ['3', 0.68], ['4', 1]]) {
    if (hit(state, key)) state.throttleSet = value;
  }

  if (state.mouse.down && state.mouse.kind === 'touch') {
    /* A finger gets a floating stick, not the mouse's absolute
     * map. Absolute asked a thumb to cover the aeroplane to fly
     * level and read a comfortable grip on the left of the screen
     * as a standing bank to port; here wherever the thumb lands
     * is neutral, a drag of about a third of the short edge is
     * full deflection, and a tap or a double-tap asks for exactly
     * nothing, so neither can disconnect the autopilot or disturb
     * the aim before a release. The stick shows itself once the
     * drag is real (moveTouchStick) and follows the thumb. */
    const m = state.mouse;
    if (!m.engaged && Math.hypot(m.x - m.downX, m.y - m.downY) > 12) m.engaged = true;
    if (m.engaged) {
      const reach = Math.min(width, height) * 0.30;
      const [x, y] = stickDeadzone((m.x - m.downX) / reach, (m.y - m.downY) / reach, 0.08);
      state.bank = x;
      state.pitch = -y;
    }
  } else if (state.mouse.down) {
    /* A press isn't a grab (v62, measured). The pointer used to own
     * the stick from the first frame of any press, at whatever
     * attitude the press happened to land on — and releasing a crate
     * with the mouse is a double-click, so the first click of every
     * mouse drop disconnected the autopilot and hauled the aeroplane
     * toward the cursor for the third of a second before the crate
     * left. Clicking low and right of centre, the natural place to
     * click while watching a pad slide under the nose, arrived at
     * the release banked 15° and sinking: the mouse punished the
     * one action it was asked for, and no care with the second click
     * could buy the aim back. A press now has to mean it — dragged
     * sixteen pixels, or simply held past the double-click window —
     * before it takes the aeroplane, which leaves clicks, taps and
     * double-clicks with nothing to disturb and a real drag in
     * charge inside a frame or two of moving.
     *
     * Dragging still flies toward the pointer, with the neutral
     * point a little below centre where the aeroplane sits, and a
     * small deadzone now sits on that point the way one always sat
     * on the gamepad's stick. Without it there was no place a finger
     * could rest: thirty pixels right of the courier was a standing
     * bank demand, twenty below her a standing descent, and the
     * trim in aircraft.js never got its chance because the demand
     * was never actually nought. The deadzone rescales rather than
     * clips, so full deflection is still full deflection. */
    const m = state.mouse;
    if (!m.engaged && (Math.hypot(m.x - m.downX, m.y - m.downY) > 16
      || Date.now() - m.downAt > 380)) m.engaged = true;
    if (m.engaged) {
      state.bank = deadzone(clamp1((m.x - width * 0.5) / (width * 0.32)), 0.07);
      state.pitch = deadzone(clamp1(-(m.y - height * 0.58) / (height * 0.32)), 0.07);
    }
  }

  state.drop = hit(state, ' ');
  state.start = hit(state, 'Enter');
  state.pause = hit(state, 'p', 'Escape');
  state.mute = hit(state, 'm');
  state.interact = hit(state, 'e');
  state.autopilot = hit(state, 'h');
  state.view = hit(state, 'c', 'v');
  state.back = hit(state, 'Backspace');
  state.handbook = hit(state, 'b', '?');   // the pilot's handbook, anywhere
  state.select = (hit(state, 'ArrowRight', 'd') ? 1 : 0)
    - (hit(state, 'ArrowLeft', 'a') ? 1 : 0);
  state.pressed.clear();

  const pad = readGamepad(state);
  if (pad?.active) {
    if (pad.bank || pad.pitch) { state.bank = pad.bank; state.pitch = pad.pitch; }
    if (pad.throttle) state.throttle = pad.throttle;
    for (const k of ['drop', 'autopilot', 'view', 'interact', 'start', 'pause']) {
      state[k] = state[k] || pad[k];
    }
    state.select = state.select || pad.select;
  }
  return state;
}


/* A pad flies this aeroplane well: left stick is the stick, triggers
 * and the right stick share the throttle, and the face buttons take
 * the winch, the autopilot and the view. Buttons are edge-detected
 * against last frame, for the same reason keys are. */
function readGamepad(state) {
  const pad = typeof navigator !== 'undefined'
    ? [...(navigator.getGamepads?.() || [])].find((g) => g && g.connected) : null;
  if (!pad) { state.gamepadButtons = null; return null; }
  const [lx = 0, ly = 0, , ry = 0] = pad.axes;
  const button = (i) => Boolean(pad.buttons[i]?.pressed);
  /* The first frame a pad is seen only takes its portrait. A button
   * already down when the pad woke, paired or came back from a
   * dropped connection used to read as a fresh press — the winch
   * letting a crate go because a controller reconnected is not an
   * input anyone made. */
  const seen = state.gamepadButtons !== null;
  const edge = (i) => seen && button(i) && !state.gamepadButtons[i];
  /* Triggers rest a little open on any pad that has lived, and the
   * throttle is a rate here, so four percent of resting trigger
   * wasn't a small demand — it was the throttle creeping the whole
   * time the left stick was busy. The first six percent is the
   * spring's, rescaled so a full squeeze is still full. */
  const trigger = (i) => {
    const v = pad.buttons[i]?.value || 0;
    return v < 0.06 ? 0 : (v - 0.06) / 0.94;
  };
  const throttle = clamp1(trigger(7) - trigger(6) - deadzone(ry, 0.2));
  /* One round deadzone for the stick instead of one per axis. Two
   * square ones ate the diagonals twice — a gentle climbing turn,
   * the exact demand a delivery circuit is made of, arrived weaker
   * and bent toward whichever axis was larger. The radius is the
   * old 0.14, so a push along one axis feels exactly as it did. */
  const [sx, sy] = stickDeadzone(lx, ly, 0.14);
  const out = {
    bank: sx,
    pitch: -sy,
    throttle,
    drop: edge(0), autopilot: edge(1), view: edge(2), interact: edge(3),
    start: edge(9), pause: edge(8),
    select: (edge(15) ? 1 : 0) - (edge(14) ? 1 : 0),
    /* The throttle counts as holding the pad (v62). Activity used
     * to mean the left stick or a pressed button, so the right
     * stick on its own — the documented way to work the throttle
     * while the left hand is still — read as an idle pad and was
     * dropped whole, and a trigger squeezed partway, below the
     * browser's idea of pressed, went the same way. It only ever
     * worked if the pilot happened to be steering at the time. */
    active: Math.abs(sx) + Math.abs(sy) > 0
      || Math.abs(throttle) > 0.02
      || pad.buttons.some((b) => b.pressed),
  };
  state.gamepadButtons = pad.buttons.map((b) => b.pressed);
  return out;
}

/* The HUD splits this on '·' and takes each group's last word as the
 * action, so every hint has to end in exactly one verb. */
export function inputHint() {
  return 'WASD FLY   ·   SHIFT/CTRL THROTTLE   ·   SPACE RELEASE   ·   H AUTOPILOT   ·   P PAUSE   ·   M AUDIO';
}


/* The phone's half of the cockpit.
 *
 * Touch used to end at the briefing, and it's worth saying plainly
 * how: dragging flew her and tapping picked a route and a load, but
 * beginning the flight asked for Enter or Space, the throttle asked
 * for Shift, and taking off from the sea again asked for E. No
 * amount of tapping could produce any of those, so the game a phone
 * could reach was a title screen with a load choice on it.
 *
 * The fix stays inside this file because the shape out was already
 * right. Buttons press the same canonical keys the keyboard does —
 * RELEASE is Space, so it begins a flight from the briefing, lets a
 * crate go in the air, flies the route again from the log and calls
 * the tow from a crash, all because those screens already agreed
 * what Space means. ▶ is Enter, ❚❚ is P, AP is H, C walks the
 * cameras, E takes her off the sea, and THR +/− are held rather
 * than tapped, the way Shift and F are. Route and load are still
 * picked by tapping the cards themselves, which main.js always
 * allowed. The handbook and the postal chart aren't here: their
 * pages and pans want selection keys, and half a book is worse
 * than an honest absence.
 *
 * Nothing exists until a finger lands — no overlay in a screenshot,
 * none for a mouse, none for a pad — and a keypress puts it away,
 * so a hybrid laptop gets whichever hands it last used. */
function showTouchControls(state, canvas) {
  if (!state.touchControls) state.touchControls = buildTouchControls(state, canvas);
  state.touchControls.root.style.display = 'block';
}

function buildTouchControls(state, canvas) {
  const root = document.createElement('div');
  root.dataset.touchControls = '1';
  root.style.cssText = 'position:fixed;inset:0;z-index:5;pointer-events:none;'
    + 'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;'
    + 'user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent';
  const skin = 'pointer-events:auto;touch-action:none;position:absolute;'
    + 'display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer;'
    + 'background:rgba(13,20,44,.52);color:#f3e4c8;'
    + 'border:1px solid rgba(243,228,200,.5);border-radius:14px;'
    + 'font:600 13px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.08em;';
  const press = (el, down, up) => {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      try { el.setPointerCapture?.(e.pointerId); } catch { /* already gone */ }
      el.style.background = 'rgba(163,61,47,.72)';
      down(e);
    });
    const end = (e) => { el.style.background = 'rgba(13,20,44,.52)'; up?.(e); };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  };
  const button = (label, css, down, up) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = label;
    el.setAttribute('aria-label', label);
    el.style.cssText = skin + css;
    press(el, down, up);
    root.appendChild(el);
    return el;
  };
  const key = (k) => () => state.pressed.add(k);

  // The small row: begin, pause, autopilot, camera, off the sea.
  [['▶', 'Enter'], ['❚❚', 'p'], ['AP', 'h'], ['C', 'c'], ['E', 'e']]
    .forEach(([label, k], i) => button(label,
      `top:6px;right:${8 + (4 - i) * 48}px;width:42px;height:42px`, key(k)));
  /* The winch and the throttle ride above the speed gauge rather
   * than over it — both bottom corners are instruments on a phone,
   * and a RELEASE button sitting on the knots would trade the one
   * number the approach is flown by for the button that ends it. */
  button('RELEASE', 'right:14px;bottom:126px;width:86px;height:86px;border-radius:50%;'
    + 'font-size:11px;border-color:rgba(255,200,117,.75)', key(' '));
  // Throttle above it, held like Shift and F; lifting either centres it.
  const hold = (v) => [() => { state.touchThrottle = v; },
    () => { if (state.touchThrottle === v) state.touchThrottle = 0; }];
  button('THR +', 'right:18px;bottom:270px;width:78px;height:46px', ...hold(1));
  button('THR −', 'right:18px;bottom:218px;width:78px;height:46px', ...hold(-1));

  // The floating stick's portrait: a ring where the thumb landed, a
  // knob where it is. Hidden until the drag is real, so taps on
  // cards don't flash controls over the title.
  const ring = document.createElement('div');
  ring.style.cssText = 'position:absolute;width:116px;height:116px;border-radius:50%;display:none;'
    + 'border:1px solid rgba(243,228,200,.45);background:rgba(13,20,44,.22);transform:translate(-50%,-50%)';
  const knob = document.createElement('div');
  knob.style.cssText = 'position:absolute;width:50px;height:50px;border-radius:50%;display:none;'
    + 'border:1px solid rgba(255,200,117,.8);background:rgba(243,228,200,.28);transform:translate(-50%,-50%)';
  root.append(ring, knob);
  (canvas.parentElement || document.body).appendChild(root);
  return { root, ring, knob };
}

function moveTouchStick(state) {
  const t = state.touchControls;
  if (!t) return;
  const m = state.mouse;
  const dx = m.x - m.downX, dy = m.y - m.downY;
  const dist = Math.hypot(dx, dy);
  if (dist <= 12) return;
  const shown = Math.min(dist, 58) / dist;   // the knob stops at the ring; the demand doesn't have to
  t.ring.style.display = t.knob.style.display = 'block';
  t.ring.style.left = `${m.downX}px`; t.ring.style.top = `${m.downY}px`;
  t.knob.style.left = `${m.downX + dx * shown}px`;
  t.knob.style.top = `${m.downY + dy * shown}px`;
}

function hideTouchStick(state) {
  const t = state.touchControls;
  if (t) t.ring.style.display = t.knob.style.display = 'none';
}


/* A key is where it sits, not what it spells (v71, and the stuck
 * climb was real). e.key changes its mind with the modifiers: hold
 * W, reach for Shift to add power, let W go first, and the keyup
 * arrives as 'W' for a set that holds 'w' — she climbed until the
 * pilot happened to tap W again. Shift+1 spelled '!' and lost the
 * idle detent the same way, an input method turned the whole
 * keyboard into 'Process', and an AZERTY pilot's WASD was scattered
 * across the board. e.code names the physical key through all of
 * that, so letters, digits and Space come from the code and only
 * the named keys — arrows, Enter, Escape — still come from e.key,
 * which never lies about them. '?' keeps its spelling, because the
 * handbook was promised to the question mark, not to the slash. */
function canonicalKey(e) {
  if (e.key === '?') return '?';
  const code = e.code || '';
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^(Digit|Numpad)[0-9]$/.test(code)) return code.slice(-1);
  if (code === 'Space') return ' ';
  if (code.startsWith('Shift')) return 'Shift';
  if (code.startsWith('Control')) return 'Control';
  return e.key.length === 1 ? e.key.toLowerCase() : e.key;
}

const GAME_KEYS = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Backspace',
  'w', 'a', 's', 'd', 'r', 'f', 'p', 'm', 'e', 'h', 'c', 'v', 'b', '?',
  '1', '2', '3', '4',
]);


const hit = (state, ...keys) => keys.some((k) => state.pressed.has(k));
const axis = (state, negative, positive) => {
  for (let i = state.keyOrder.length - 1; i >= 0; i--) {
    const k = state.keyOrder[i];
    if (!state.keys.has(k)) continue;
    if (positive.includes(k)) return 1;
    if (negative.includes(k)) return -1;
  }
  return 0;
};
const clamp1 = (v) => Math.max(-1, Math.min(1, v));
const deadzone = (v, z = 0.14) => (Math.abs(v) < z ? 0 : clamp1((v - Math.sign(v) * z) / (1 - z)));
/* The same rescaling deadzone, taken on the stick's length so the
 * direction a thumb or a pad asked for is the direction that
 * arrives, and full deflection is still full in every direction. */
const stickDeadzone = (x, y, z) => {
  const mag = Math.hypot(x, y);
  if (mag < z || mag === 0) return [0, 0];
  const scaled = Math.min(1, (mag - z) / (1 - z)) / mag;
  return [x * scaled, y * scaled];
};
