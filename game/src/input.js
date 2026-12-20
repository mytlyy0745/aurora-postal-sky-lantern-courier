/* Hands on the aeroplane: keyboard, pointer and gamepad, one shape out.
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
 */

const PREVENT = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Backspace',
]);

export function createInput(canvas) {
  const state = {
    keys: new Set(),          // held right now
    pressed: new Set(),       // went down since the last read
    mouse: { down: false, x: 0, y: 0 },
    pointer: { x: 0, y: 0, down: false },
    bank: 0, pitch: 0, throttle: 0, throttleSet: null,
    drop: false, start: false, pause: false, mute: false,
    interact: false, autopilot: false, view: false, back: false,
    select: 0,                // -1/+1 route selection on the title
    usingPointer: false,
    gamepadButtons: [],
  };

  const keydown = (e) => {
    if (PREVENT.has(e.key)) e.preventDefault();
    if (!e.repeat) state.pressed.add(e.key);
    state.keys.add(e.key);
    state.usingPointer = false;
  };
  const keyup = (e) => state.keys.delete(e.key);
  /* A pilot who alt-tabs mid-turn shouldn't return to an aeroplane
   * still holding the turn they left in. */
  const blur = () => {
    state.keys.clear();
    state.pressed.clear();   // a press queued before the alt-tab isn't news on return
    state.mouse.down = false;
    state.pointer.down = false;
  };

  const place = (e, into) => {
    const rect = canvas.getBoundingClientRect();
    into.x = e.clientX - rect.left;
    into.y = e.clientY - rect.top;
  };
  const pointerdown = (e) => {
    canvas.setPointerCapture?.(e.pointerId);
    state.mouse.down = true;
    state.pointer.down = true;
    state.usingPointer = true;
    place(e, state.mouse); place(e, state.pointer);
  };
  const pointermove = (e) => {
    place(e, state.pointer);
    if (state.mouse.down) place(e, state.mouse);
  };
  const pointerup = () => { state.mouse.down = false; state.pointer.down = false; };

  window.addEventListener('keydown', keydown);
  window.addEventListener('keyup', keyup);
  window.addEventListener('blur', blur);
  canvas.addEventListener('pointerdown', pointerdown);
  canvas.addEventListener('pointermove', pointermove);
  window.addEventListener('pointerup', pointerup);
  state.destroy = () => {
    window.removeEventListener('keydown', keydown);
    window.removeEventListener('keyup', keyup);
    window.removeEventListener('blur', blur);
    canvas.removeEventListener('pointerdown', pointerdown);
    canvas.removeEventListener('pointermove', pointermove);
    window.removeEventListener('pointerup', pointerup);
  };
  return state;
}

const held = (state, ...keys) => keys.some((k) => state.keys.has(k));
const hit = (state, ...keys) => keys.some((k) => state.pressed.has(k));
const clamp1 = (v) => Math.max(-1, Math.min(1, v));
const deadzone = (v, z = 0.14) => (Math.abs(v) < z ? 0 : clamp1((v - Math.sign(v) * z) / (1 - z)));

/* A pad flies this aeroplane well: left stick is the stick, triggers
 * and the right stick share the throttle, and the face buttons take
 * the winch, the autopilot and the view. Buttons are edge-detected
 * against last frame, for the same reason keys are. */
function readGamepad(state) {
  const pad = typeof navigator !== 'undefined'
    ? [...(navigator.getGamepads?.() || [])].find((g) => g && g.connected) : null;
  if (!pad) return null;
  const [lx = 0, ly = 0, , ry = 0] = pad.axes;
  const button = (i) => Boolean(pad.buttons[i]?.pressed);
  const edge = (i) => button(i) && !state.gamepadButtons[i];
  const out = {
    bank: deadzone(lx),
    pitch: -deadzone(ly),
    throttle: clamp1((pad.buttons[7]?.value || 0) - (pad.buttons[6]?.value || 0)
      - deadzone(ry, 0.2)),
    drop: edge(0), autopilot: edge(1), view: edge(2), interact: edge(3),
    start: edge(9), pause: edge(8),
    select: (edge(15) ? 1 : 0) - (edge(14) ? 1 : 0),
    active: Math.abs(deadzone(lx)) + Math.abs(deadzone(ly)) > 0
      || pad.buttons.some((b) => b.pressed),
  };
  state.gamepadButtons = pad.buttons.map((b) => b.pressed);
  return out;
}

export function readInput(state, width, height) {
  state.bank = (held(state, 'ArrowLeft', 'a', 'A') ? -1 : 0)
    + (held(state, 'ArrowRight', 'd', 'D') ? 1 : 0);
  state.pitch = (held(state, 'ArrowUp', 'w', 'W') ? 1 : 0)
    - (held(state, 'ArrowDown', 's', 'S') ? 1 : 0);
  state.throttle = (held(state, 'Shift', 'r', 'R') ? 1 : 0)
    - (held(state, 'Control', 'f', 'F') ? 1 : 0);

  /* Number keys are throttle detents — idle, approach, cruise, full —
   * because holding Shift to a number you can see on the gauge is a
   * worse interface than asking for the number. */
  state.throttleSet = null;
  for (const [key, value] of [['1', 0.08], ['2', 0.38], ['3', 0.68], ['4', 1]]) {
    if (hit(state, key)) state.throttleSet = value;
  }

  if (state.mouse.down) {
    /* Dragging flies toward the pointer, with the neutral point a
     * little below centre where the aeroplane sits, so a resting
     * finger on the courier doesn't command a climb. */
    state.bank = clamp1((state.mouse.x - width * 0.5) / (width * 0.32));
    state.pitch = clamp1(-(state.mouse.y - height * 0.58) / (height * 0.32));
  }

  state.drop = hit(state, ' ');
  state.start = hit(state, 'Enter');
  state.pause = hit(state, 'p', 'P', 'Escape');
  state.mute = hit(state, 'm', 'M');
  state.interact = hit(state, 'e', 'E');
  state.autopilot = hit(state, 'h', 'H');
  state.view = hit(state, 'c', 'C', 'v', 'V');
  state.back = hit(state, 'Backspace');
  state.select = (hit(state, 'ArrowRight', 'd', 'D') ? 1 : 0)
    - (hit(state, 'ArrowLeft', 'a', 'A') ? 1 : 0);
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

/* The HUD splits this on '·' and takes each group's last word as the
 * action, so every hint has to end in exactly one verb. */
export function inputHint() {
  return 'WASD FLY   ·   SHIFT/CTRL THROTTLE   ·   SPACE RELEASE   ·   H AUTOPILOT   ·   P PAUSE   ·   M AUDIO';
}
