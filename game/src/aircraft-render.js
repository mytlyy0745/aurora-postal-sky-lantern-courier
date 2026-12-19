/* Cream-and-crimson twin-float courier, drawn from a low chase camera.
   Layered vector painting: soft shadow, gradient wing with panel detail,
   riveted fuselage, glass canopy with a visible pilot, glowing instruments,
   braced twin floats, a blurred propeller disc, navigation lights and a
   swaying paper-lantern parcel. Every save() is paired with a restore()
   in the same function so no transform or shadow state can leak. */
import { COLORS, clamp } from './palette.js';
import { drawExhaust } from './particles.js';

const CREAM_HI = '#fff6dd';
const CREAM = '#f7e8c8';
const CREAM_LO = '#e2cda3';
const RED_HI = '#d96a63';
const RED = '#b4484d';
const RED_LO = '#8a2f3e';
const INK = 'rgba(74,58,52,.85)';
const PANEL_LINE = 'rgba(105,84,66,.45)';

/* ------------------------------------------------------------------ */
/* Whole aircraft                                                      */
/* ------------------------------------------------------------------ */

export function drawAircraft(ctx, w, h, plane, time, options = {}) {
  // A low chase camera gives the courier room to read as the hero object.
  // Anchors are tuned against the 1280x480 screenshot frame: the airframe
  // sits about 40px higher than the first pass, so the lantern parcel,
  // its tassel and the whole warm halo stay inside the picture with the
  // sea shadow still visible underneath. In the ring scene the plane is
  // centred on the gate, which terrain.js locks at 0.55w / 0.40h with
  // a 0.155w x 0.275h lantern ellipse and no camera drift. Scaled down
  // a touch and staged low, the wingtips just kiss the rim while the
  // fuselage and lantern thread the lower third, instead of the whole
  // aircraft hanging off the ring's lower-left edge.
  const scene = options.scene || 'flight';
  const sceneScale = scene === 'ring' ? 0.79 : 1;
  const scale = clamp(h / 330, 1.02, 1.58) * (options.scale || 1) * sceneScale;
  const anchors = {
    title: [0.39, 0.585], flight: [0.38, 0.572], ring: [0.545, 0.505],
    landing: [0.54, 0.575], dusk: [0.42, 0.578],
  };
  const anchor = anchors[scene] || anchors.flight;
  const cx = w * anchor[0] + Math.sin(plane.bobPhase * .55) * 3;
  const cy = h * anchor[1] + Math.sin(plane.bobPhase) * 2;

  // The water shadow lives on the sea, not on the airframe: it keeps its
  // own distance below the plane, shrinks with perspective and slides
  // away from the low sun on the right, whatever the plane is doing.
  if (options.shadow !== false) drawWaterShadow(ctx, w, h, cx, cy, scale, scene, plane, time);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((-plane.bank * Math.PI) / 210);
  ctx.scale(scale, scale);
  ctx.translate(0, plane.pitch * 1.2);
  // Three-quarter chase view rather than a plan view: a slight shear
  // swings the near tail toward the viewer on the right while the nose
  // falls away to the left, and the vertical squash foreshortens the
  // fuselage the way a camera behind and slightly above it would.
  ctx.transform(1, 0, 0.13, 0.85, 0, 0);

  // Painter's order for a high-wing floatplane seen from behind: floats
  // and their bracing first, then the fuselage with its lit right side,
  // the lift struts, the wing riding over the cabin roof, and finally
  // the tail, which is nearest the camera and overlaps everything else.
  drawFloats(ctx);
  drawFuselage(ctx, plane);
  drawSidePerspective(ctx, plane, scene);
  drawWingStruts(ctx, plane);
  drawCowling(ctx);
  drawCockpit(ctx, time);
  drawWing(ctx, plane);
  drawTail(ctx, plane);
  drawRegistration(ctx);
  drawPropeller(ctx, plane, time);
  drawRimLight(ctx, plane);
  drawNavigationLights(ctx, plane);
  drawParcel(ctx, plane, time);
  drawExhaust(ctx, -32, 2, time);

  ctx.restore();
}

function drawWaterShadow(ctx, w, h, cx, cy, scale, scene, plane, time) {
  // Landing brings the shadow up close and dark; cruising scenes keep it
  // far below, small and soft, with the lantern's warm reflection
  // shimmering in the ripples under the parcel.
  const low = scene === 'landing';
  const sy = low ? Math.min(h - 30, cy + 128 * scale) : Math.min(h - 58, cy + 104 * scale + 28);
  const sx = cx - 26 * scale + plane.bank * 0.4;   // sun is right, shadow falls left
  const s = scale * (low ? 0.86 : 0.66);
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(s, s);

  // Soft penumbra the silhouette sits in.
  const halo = ctx.createRadialGradient(0, 4, 6, 0, 4, 150);
  halo.addColorStop(0, `rgba(5,13,29,${low ? 0.46 : 0.36})`);
  halo.addColorStop(0.6, 'rgba(5,13,29,.18)');
  halo.addColorStop(1, 'rgba(5,13,29,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.ellipse(0, 4, 150, 20, 0, 0, Math.PI * 2);
  ctx.fill();

  // Flattened reflection: the wing as a shallow gull bar, tailplane
  // below it, fuselage smudged between them, floats as two dashes.
  ctx.fillStyle = `rgba(7,17,36,${low ? 0.5 : 0.38})`;
  ctx.beginPath();
  ctx.moveTo(-138, -2);
  ctx.quadraticCurveTo(-70, -9, -12, -6);
  ctx.lineTo(12, -6);
  ctx.quadraticCurveTo(70, -9, 138, -2);
  ctx.quadraticCurveTo(70, 2, 12, 3);
  ctx.lineTo(-12, 3);
  ctx.quadraticCurveTo(-70, 2, -138, -2);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(4, 6, 11, 17, 0.1, 0, Math.PI * 2);       // fuselage smudge
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(6, 17, 46, 5, 0, 0, Math.PI * 2);         // tailplane
  ctx.fill();
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(side * 52 + 4, 12, 30, 4.5, side * 0.10, 0, Math.PI * 2);
    ctx.fill();
  }

  // The lantern is the one warm thing on the water: a glowing pool with
  // a short shimmer trail, swaying opposite the parcel.
  if (plane.parcel) {
    const lx = 8 - Math.sin(time * 2.1) * 3;
    const glow = ctx.createRadialGradient(lx, 14, 1, lx, 14, 30);
    glow.addColorStop(0, 'rgba(255,190,96,.55)');
    glow.addColorStop(0.5, 'rgba(255,160,76,.20)');
    glow.addColorStop(1, 'rgba(255,160,76,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.ellipse(lx, 14, 30, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,205,130,.6)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const yy = 9 + i * 5;
      const half = 13 - i * 2.4 + Math.sin(time * 3 + i * 1.7) * 3;
      ctx.beginPath();
      ctx.moveTo(lx - half, yy);
      ctx.lineTo(lx + half, yy);
      ctx.stroke();
    }
  }

  // Ripple glints cutting through the reflection so it reads as water.
  ctx.strokeStyle = 'rgba(150,222,214,.22)';
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  for (let i = 0; i < 7; i++) {
    const yy = -6 + i * 5.5;
    const x0 = -120 + ((i * 47) % 90) + Math.sin(time * 1.4 + i) * 4;
    ctx.beginPath();
    ctx.moveTo(x0, yy);
    ctx.lineTo(x0 + 26 + (i % 3) * 14, yy);
    ctx.moveTo(x0 + 130, yy + 2);
    ctx.lineTo(x0 + 168, yy + 2);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawShadow(ctx) {
  ctx.save();
  // Two stacked ellipses: a wide soft penumbra and a darker core, so the
  // plane reads as floating above the water rather than pasted on it.
  const halo = ctx.createRadialGradient(0, 66, 8, 0, 66, 128);
  halo.addColorStop(0, 'rgba(6,14,30,.34)');
  halo.addColorStop(0.62, 'rgba(6,14,30,.16)');
  halo.addColorStop(1, 'rgba(6,14,30,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.ellipse(0, 66, 128, 17, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(6,14,30,.20)';
  ctx.beginPath();
  ctx.ellipse(0, 65, 92, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  // Faint float reflections.
  ctx.fillStyle = 'rgba(6,14,30,.13)';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(side * 52, 74, 30, 5, side * 0.18, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Wing and tail                                                       */
/* ------------------------------------------------------------------ */

/* Wing planform shared by the lit top surface and the shaded underside
   that peeks out below it. The tips sit only a little below the root:
   from a chase camera a straight high wing reads nearly flat, whereas
   the old deep droop was what made the plane look like a plan view. */
function wingPath(ctx, flap, dy = 0) {
  ctx.beginPath();
  ctx.moveTo(-12, 10 + dy);
  ctx.quadraticCurveTo(-78, 16 + flap * 0.6 + dy, -140, 25 + flap + dy);
  ctx.quadraticCurveTo(-144, 31 + flap + dy, -122, 38 + flap + dy);
  ctx.lineTo(-20, 32 + dy);
  ctx.lineTo(20, 32 + dy);
  ctx.lineTo(122, 38 - flap + dy);
  ctx.quadraticCurveTo(144, 31 - flap + dy, 140, 25 - flap + dy);
  ctx.quadraticCurveTo(78, 16 - flap * 0.6 + dy, 12, 10 + dy);
  ctx.closePath();
}

function drawWing(ctx, plane) {
  const flap = plane.bank * 0.18;
  ctx.save();

  // Shaded underside, offset down so the wing has real thickness and a
  // warm shadowed belly catches the eye between the lift struts.
  const under = ctx.createLinearGradient(0, 14, 0, 46);
  under.addColorStop(0, '#7c4a4c');
  under.addColorStop(0.55, '#5d3a44');
  under.addColorStop(1, '#412c3a');
  ctx.fillStyle = under;
  wingPath(ctx, flap, 6.5);
  ctx.fill();

  // Main wing: one shape riding over the cabin roof, tips flexing with
  // bank. The gradient runs cooler on the left and honeyed on the right,
  // where the low sun is.
  const wing = ctx.createLinearGradient(-140, 8, 140, 40);
  wing.addColorStop(0, '#e8d3b4');
  wing.addColorStop(0.42, CREAM_HI);
  wing.addColorStop(0.78, '#fbe3b6');
  wing.addColorStop(1, '#f3cd97');
  ctx.fillStyle = wing;
  wingPath(ctx, flap);
  ctx.fill();
  ctx.strokeStyle = 'rgba(96,76,60,.55)';
  ctx.lineWidth = 1;
  ctx.stroke();
  // Chord shading: bright leading edge falling to a soft trailing shade.
  ctx.save();
  wingPath(ctx, flap);
  ctx.clip();
  const chord = ctx.createLinearGradient(0, 8, 0, 42);
  chord.addColorStop(0, 'rgba(255,250,230,.55)');
  chord.addColorStop(0.4, 'rgba(255,244,214,0)');
  chord.addColorStop(1, 'rgba(146,104,80,.34)');
  ctx.fillStyle = chord;
  ctx.fillRect(-146, 4, 292, 44);
  ctx.restore();

  // Crimson sunburst stripes sweeping out from the root.
  for (const side of [-1, 1]) {
    const f = side < 0 ? flap : -flap;
    const stripe = ctx.createLinearGradient(side * 26, 0, side * 126, 0);
    stripe.addColorStop(0, RED_HI);
    stripe.addColorStop(1, RED_LO);
    ctx.fillStyle = stripe;
    ctx.beginPath();
    ctx.moveTo(side * 124, 29.5 + f);
    ctx.lineTo(side * 32, 20);
    ctx.lineTo(side * 27, 26);
    ctx.lineTo(side * 119, 35.5 + f);
    ctx.closePath();
    ctx.fill();
    // Thin gold pinstripe under the red.
    ctx.strokeStyle = 'rgba(232,178,92,.85)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(side * 30, 27.5);
    ctx.lineTo(side * 118, 37 + f);
    ctx.stroke();
    // Rounded crimson tip cap.
    ctx.fillStyle = RED;
    ctx.beginPath();
    ctx.moveTo(side * 140, 25 + f);
    ctx.quadraticCurveTo(side * 144, 31 + f, side * 122, 38 + f);
    ctx.lineTo(side * 124, 29.5 + f);
    ctx.closePath();
    ctx.fill();
  }

  // Rib stitching and aileron hinge lines.
  ctx.strokeStyle = PANEL_LINE;
  ctx.lineWidth = 0.8;
  for (const x of [-104, -90, -74, -58, -42, 42, 58, 74, 90, 104]) {
    const f = x < 0 ? flap : -flap;
    ctx.beginPath();
    ctx.moveTo(x, 15 + Math.abs(x) * 0.055 + f * (Math.abs(x) / 140));
    ctx.lineTo(x, 27 + Math.abs(x) * 0.065 + f * (Math.abs(x) / 140));
    ctx.stroke();
  }
  for (const side of [-1, 1]) {
    const f = side < 0 ? flap : -flap;
    ctx.beginPath();
    ctx.moveTo(side * 62, 31.5 + f * 0.45);
    ctx.lineTo(side * 118, 36 + f * 0.9);
    ctx.stroke();
  }

  // Centre section over the cabin: root fairing, panel joints and a
  // brass fuel cap, so the wing visibly sits on top of the fuselage.
  const fairing = ctx.createLinearGradient(-20, 0, 20, 0);
  fairing.addColorStop(0, '#d9bf98');
  fairing.addColorStop(0.5, CREAM_HI);
  fairing.addColorStop(1, '#eac794');
  ctx.fillStyle = fairing;
  ctx.beginPath();
  ctx.moveTo(-19, 13);
  ctx.quadraticCurveTo(0, 8, 19, 13);
  ctx.lineTo(17, 31);
  ctx.quadraticCurveTo(0, 34.5, -17, 31);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = PANEL_LINE;
  ctx.lineWidth = 0.9;
  ctx.stroke();
  ctx.fillStyle = '#b98d4f';
  ctx.beginPath();
  ctx.ellipse(0, 16.5, 3.4, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,240,205,.9)';
  ctx.beginPath();
  ctx.ellipse(-0.8, 15.8, 1.4, 0.8, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawWingStruts(ctx, plane) {
  // Cabane wires from the cabin roof plus the big lift struts running
  // from the lower longerons out to the wing underside — the clearest
  // "high-wing floatplane" cue there is from behind.
  const flap = plane.bank * 0.18;
  ctx.save();
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    const f = side < 0 ? flap : -flap;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(side * 14, 42);
    ctx.lineTo(side * 82, 30 + f * 0.6);
    ctx.moveTo(side * 15, 43);
    ctx.lineTo(side * 64, 27.5 + f * 0.45);
    ctx.stroke();
    // Warm top edge on each strut, stronger toward the sun.
    ctx.strokeStyle = side > 0 ? 'rgba(255,216,160,.85)' : 'rgba(255,238,204,.45)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(side * 14.5, 40.8);
    ctx.lineTo(side * 81.5, 28.9 + f * 0.6);
    ctx.moveTo(side * 15.5, 41.8);
    ctx.lineTo(side * 63.5, 26.5 + f * 0.45);
    ctx.stroke();
    // Jury strut and cross wire between the pair.
    ctx.strokeStyle = 'rgba(72,63,59,.6)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(side * 48, 36.5 + f * 0.3);
    ctx.lineTo(side * 41, 34.5 + f * 0.22);
    ctx.moveTo(side * 16, 44);
    ctx.lineTo(side * 80, 33 + f * 0.6);
    ctx.stroke();
    // Cabane: short N of wires holding the centre section off the roof.
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(side * 9, -2);
    ctx.lineTo(side * 17, 13);
    ctx.moveTo(side * 10, 8);
    ctx.lineTo(side * 18, 13);
    ctx.moveTo(side * 9, -2);
    ctx.lineTo(side * 6, 11);
    ctx.stroke();
    // Strut feet.
    ctx.fillStyle = RED;
    for (const [fx, fy] of [[14, 42], [82, 30 + f * 0.6]]) {
      ctx.beginPath();
      ctx.arc(side * fx, fy, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawTail(ctx, plane) {
  // The tail is nearest the chase camera, so it is drawn last among the
  // flying surfaces and a little large: tailplane with a shaded
  // underside, then the fin standing up out of the rear fuselage with
  // its sunlit right face and crimson rudder cap.
  const flap = plane.bank * 0.09;
  ctx.save();

  const tailPath = (dy = 0) => {
    ctx.beginPath();
    ctx.moveTo(-10, 42 + dy);
    ctx.quadraticCurveTo(-38, 44 + flap * 0.6 + dy, -64, 48 + flap + dy);
    ctx.quadraticCurveTo(-66, 53 + flap + dy, -54, 58.5 + flap + dy);
    ctx.lineTo(-8, 56 + dy);
    ctx.lineTo(8, 56 + dy);
    ctx.lineTo(54, 58.5 - flap + dy);
    ctx.quadraticCurveTo(66, 53 - flap + dy, 64, 48 - flap + dy);
    ctx.quadraticCurveTo(38, 44 - flap * 0.6 + dy, 10, 42 + dy);
    ctx.closePath();
  };
  ctx.fillStyle = '#4c3340';
  tailPath(4.5);
  ctx.fill();
  const stab = ctx.createLinearGradient(-56, 42, 56, 58);
  stab.addColorStop(0, '#e2c9a6');
  stab.addColorStop(0.5, CREAM_HI);
  stab.addColorStop(1, '#f0c992');
  ctx.fillStyle = stab;
  tailPath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(96,76,60,.6)';
  ctx.lineWidth = 1;
  ctx.stroke();
  for (const side of [-1, 1]) {
    const f = side < 0 ? flap : -flap;
    // Crimson tip and elevator hinge.
    ctx.fillStyle = RED;
    ctx.beginPath();
    ctx.moveTo(side * 64, 48 + f);
    ctx.quadraticCurveTo(side * 66, 53 + f, side * 54, 58.5 + f);
    ctx.lineTo(side * 50, 50.5 + f * 0.8);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = PANEL_LINE;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(side * 10, 52);
    ctx.lineTo(side * 52, 56 + f * 0.85);
    ctx.stroke();
    // Tailplane brace down to the rear fuselage.
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(side * 8, 58);
    ctx.lineTo(side * 34, 53.5 + f * 0.6);
    ctx.stroke();
  }

  // Vertical fin: a blade rising toward the viewer, its left face in
  // shade and the right face full of sunset. The dorsal fairing runs
  // forward along the spine to the wing.
  ctx.fillStyle = '#cbb086';
  ctx.beginPath();
  ctx.moveTo(-4.5, 30);
  ctx.quadraticCurveTo(0, 38, 4.5, 30);
  ctx.lineTo(5.5, 46);
  ctx.lineTo(-5.5, 46);
  ctx.closePath();
  ctx.fill();
  const fin = ctx.createLinearGradient(-8, 0, 10, 0);
  fin.addColorStop(0, '#a98a68');
  fin.addColorStop(0.38, '#e8d2ac');
  fin.addColorStop(0.62, '#fbe0b2');
  fin.addColorStop(1, '#eebd85');
  ctx.fillStyle = fin;
  ctx.beginPath();
  ctx.moveTo(-7, 52);
  ctx.quadraticCurveTo(-8, 34, -3.5, 21);
  ctx.quadraticCurveTo(-1, 16.5, 4, 16.8);
  ctx.quadraticCurveTo(8.5, 17.5, 9, 24);
  ctx.lineTo(9.5, 52);
  ctx.quadraticCurveTo(1, 56.5, -7, 52);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,68,56,.75)';
  ctx.lineWidth = 1.1;
  ctx.stroke();
  // Crimson fin cap with a gold rule under it, plus the rudder hinge
  // and trim tab down the trailing edge.
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-7, 52);
  ctx.quadraticCurveTo(-8, 34, -3.5, 21);
  ctx.quadraticCurveTo(-1, 16.5, 4, 16.8);
  ctx.quadraticCurveTo(8.5, 17.5, 9, 24);
  ctx.lineTo(9.5, 52);
  ctx.quadraticCurveTo(1, 56.5, -7, 52);
  ctx.closePath();
  ctx.clip();
  const cap = ctx.createLinearGradient(-8, 0, 10, 0);
  cap.addColorStop(0, RED_LO);
  cap.addColorStop(0.6, RED_HI);
  cap.addColorStop(1, '#e8846a');
  ctx.fillStyle = cap;
  ctx.fillRect(-9, 14, 20, 11);
  ctx.fillStyle = 'rgba(240,190,104,.95)';
  ctx.fillRect(-9, 25, 20, 1.6);
  ctx.restore();
  ctx.strokeStyle = 'rgba(105,84,66,.65)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(4.5, 20);
  ctx.lineTo(5.5, 52);
  ctx.moveTo(5.5, 40);
  ctx.lineTo(9.5, 40);
  ctx.stroke();
  // Lantern roundel on the fin, lit like the parcel below.
  ctx.save();
  ctx.shadowColor = '#ffc763';
  ctx.shadowBlur = 6;
  ctx.fillStyle = '#ffd88a';
  ctx.beginPath();
  ctx.arc(0.5, 33, 3.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(150,96,50,.8)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.arc(0.5, 33, 4.4, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

function drawRimLight(ctx, plane) {
  // Golden-hour rim: the sun sits low on the right of every scene, so
  // right-hand edges burn warm while the left only catches a whisper.
  // Each edge gets a soft halo pass under a bright core, which is what
  // separates the cream airframe from a cream sky at thumbnail size.
  const flap = plane.bank * 0.18;
  ctx.save();
  ctx.lineCap = 'round';
  const edge = (path, halo, core) => {
    ctx.strokeStyle = 'rgba(255,166,84,.50)';
    ctx.lineWidth = halo;
    ctx.shadowColor = 'rgba(255,150,70,.9)';
    ctx.shadowBlur = 11;
    path();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,228,178,.96)';
    ctx.lineWidth = core;
    path();
    ctx.stroke();
  };
  // Right wing leading edge and tip — the strongest line on the plane.
  edge(() => {
    ctx.beginPath();
    ctx.moveTo(10, 10);
    ctx.quadraticCurveTo(78, 16 - flap * 0.6, 140, 25 - flap);
    ctx.quadraticCurveTo(144, 31 - flap, 128, 37 - flap);
  }, 4.4, 1.9);
  // Fuselage right contour, cowling to tail.
  edge(() => {
    ctx.beginPath();
    ctx.moveTo(6, -49);
    ctx.quadraticCurveTo(15, -26, 17.5, 8);
    ctx.quadraticCurveTo(16, 30, 10, 46);
  }, 3.4, 1.5);
  // Fin trailing edge and the right float's deck.
  edge(() => {
    ctx.beginPath();
    ctx.moveTo(4, 16.8);
    ctx.quadraticCurveTo(8.5, 17.5, 9, 24);
    ctx.lineTo(9.5, 50);
  }, 3, 1.4);
  edge(() => {
    ctx.beginPath();
    ctx.moveTo(30, 40);
    ctx.quadraticCurveTo(52, 48, 73, 66);
  }, 3.2, 1.4);
  // Canopy glass catching the sun.
  edge(() => {
    ctx.beginPath();
    ctx.moveTo(2, -35.6);
    ctx.quadraticCurveTo(13.5, -33, 11, -17);
  }, 2.6, 1.2);
  // Left edges: one quiet pass so the silhouette still closes.
  ctx.strokeStyle = 'rgba(255,222,182,.55)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-138, 25 + flap);
  ctx.quadraticCurveTo(-76, 16 + flap * 0.6, -12, 10);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,214,170,.4)';
  ctx.beginPath();
  ctx.moveTo(-30, 40);
  ctx.quadraticCurveTo(-52, 48, -73, 66);
  ctx.stroke();
  ctx.restore();
}

export function drawTailAndWing(ctx, plane) {
  // Kept for callers that still want the flying surfaces in one pass.
  drawWingStruts(ctx, plane);
  drawWing(ctx, plane);
  drawTail(ctx, plane);
}

function drawSidePerspective(ctx, plane, scene) {
  // The camera sits a little to starboard, so the right flank of the
  // cabin is a real wall rather than an outline: a sun-warmed side
  // panel dropping below the roofline, with lit windows, a cabin door
  // and the crimson cheatline running its length. A cooler belly shade
  // on the left closes the hull underneath.
  ctx.save();
  ctx.globalAlpha = scene === 'landing' ? 0.96 : 0.92;

  // Left belly shade.
  ctx.fillStyle = 'rgba(70,54,66,.42)';
  ctx.beginPath();
  ctx.moveTo(-14, -14);
  ctx.quadraticCurveTo(-19, 8, -15, 34);
  ctx.quadraticCurveTo(-11, 44, -5, 47);
  ctx.lineTo(-9, 20);
  ctx.quadraticCurveTo(-11, 0, -14, -14);
  ctx.closePath();
  ctx.fill();

  // Starboard cabin wall.
  const wall = ctx.createLinearGradient(10, -20, 30, 44);
  wall.addColorStop(0, '#f6d9ab');
  wall.addColorStop(0.45, '#e0b98c');
  wall.addColorStop(1, '#a97d63');
  ctx.fillStyle = wall;
  ctx.beginPath();
  ctx.moveTo(12, -24);
  ctx.quadraticCurveTo(26, -12, 27.5, 6);
  ctx.quadraticCurveTo(28, 28, 20, 43);
  ctx.quadraticCurveTo(15, 49, 9, 47);
  ctx.lineTo(15.5, 18);
  ctx.quadraticCurveTo(16.5, -4, 12, -24);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(96,72,60,.65)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Cheatline along the wall, gold rule above it.
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(12, -24);
  ctx.quadraticCurveTo(26, -12, 27.5, 6);
  ctx.quadraticCurveTo(28, 28, 20, 43);
  ctx.quadraticCurveTo(15, 49, 9, 47);
  ctx.lineTo(15.5, 18);
  ctx.quadraticCurveTo(16.5, -4, 12, -24);
  ctx.closePath();
  ctx.clip();
  ctx.strokeStyle = RED;
  ctx.lineWidth = 4.6;
  ctx.beginPath();
  ctx.moveTo(24.5, -16);
  ctx.quadraticCurveTo(27.5, 8, 21, 42);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(240,190,104,.95)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(21.5, -17);
  ctx.quadraticCurveTo(24.5, 8, 18.5, 42);
  ctx.stroke();
  ctx.restore();

  // Cabin windows glowing from inside, foreshortened on the wall.
  for (const [wx, wy] of [[20.5, -8], [21.5, 4], [20.5, 16]]) {
    ctx.save();
    ctx.shadowColor = 'rgba(255,196,104,.9)';
    ctx.shadowBlur = 6;
    ctx.fillStyle = '#ffd9a0';
    ctx.beginPath();
    ctx.ellipse(wx, wy, 2.4, 3.6, 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(96,72,60,.85)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.ellipse(wx, wy, 2.4, 3.6, 0.12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(120,80,60,.55)';
    ctx.beginPath();
    ctx.ellipse(wx + 0.6, wy + 1.2, 1.3, 1.9, 0.12, 0, Math.PI * 2);
    ctx.fill();
  }
  // Cabin door outline with a brass handle, aft of the windows.
  ctx.strokeStyle = 'rgba(96,72,60,.7)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(16.5, 22);
  ctx.quadraticCurveTo(22, 21, 22.5, 27);
  ctx.lineTo(19.5, 41);
  ctx.quadraticCurveTo(15, 42, 14, 38);
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = '#8a6a45';
  ctx.beginPath();
  ctx.arc(20.5, 31, 1.2, 0, Math.PI * 2);
  ctx.fill();
  // Boarding step under the door.
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(18, 44);
  ctx.lineTo(27, 47);
  ctx.stroke();

  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Fuselage, cowling, cockpit                                          */
/* ------------------------------------------------------------------ */

export function drawFuselage(ctx, plane) {
  ctx.save();

  // Cream shell with a cylindrical light falloff.
  const shell = ctx.createLinearGradient(-18, 0, 18, 0);
  shell.addColorStop(0, '#c9b18c');
  shell.addColorStop(0.3, CREAM);
  shell.addColorStop(0.52, CREAM_HI);
  shell.addColorStop(0.78, CREAM);
  shell.addColorStop(1, '#bfa67f');
  ctx.fillStyle = shell;
  ctx.beginPath();
  ctx.moveTo(0, -51);
  ctx.quadraticCurveTo(14, -26, 17, 9);
  ctx.lineTo(9, 40);
  ctx.quadraticCurveTo(0, 48, -9, 40);
  ctx.lineTo(-17, 9);
  ctx.quadraticCurveTo(-14, -26, 0, -51);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(96,76,60,.5)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // Crimson cheatline sweeping down the spine to the tail.
  const red = ctx.createLinearGradient(-12, 0, 12, 0);
  red.addColorStop(0, RED_LO);
  red.addColorStop(0.5, RED_HI);
  red.addColorStop(1, RED_LO);
  ctx.fillStyle = red;
  ctx.beginPath();
  ctx.moveTo(-8, -2);
  ctx.quadraticCurveTo(-11, 18, -10, 35);
  ctx.quadraticCurveTo(0, 45, 10, 35);
  ctx.quadraticCurveTo(11, 18, 8, -2);
  ctx.quadraticCurveTo(0, 3, -8, -2);
  ctx.closePath();
  ctx.fill();
  // Gold pinstripes flanking the cheatline.
  ctx.strokeStyle = 'rgba(232,178,92,.9)';
  ctx.lineWidth = 1;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 10.5, 0);
    ctx.quadraticCurveTo(side * 13, 18, side * 11.5, 34);
    ctx.stroke();
  }

  // Soft side shading for roundness.
  const side = ctx.createLinearGradient(-17, 0, 17, 0);
  side.addColorStop(0, 'rgba(84,68,65,.42)');
  side.addColorStop(0.28, 'rgba(255,255,255,.05)');
  side.addColorStop(0.55, 'rgba(255,255,255,.10)');
  side.addColorStop(1, 'rgba(103,76,70,.34)');
  ctx.fillStyle = side;
  ctx.beginPath();
  ctx.moveTo(-13, -15);
  ctx.quadraticCurveTo(-16, 10, -10, 37);
  ctx.quadraticCurveTo(0, 45, 10, 37);
  ctx.quadraticCurveTo(16, 10, 13, -15);
  ctx.closePath();
  ctx.fill();

  // Spine seam, frame rings and rivet rows.
  ctx.fillStyle = 'rgba(127,95,76,.35)';
  ctx.fillRect(-0.8, 14, 1.6, 23);
  ctx.strokeStyle = PANEL_LINE;
  ctx.lineWidth = 0.7;
  for (let y = -14; y < 34; y += 8) {
    ctx.beginPath();
    ctx.moveTo(-11, y);
    ctx.quadraticCurveTo(0, y + 2, 11, y);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(140,112,84,.85)';
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.arc(s * (12.5 - i * 0.4), -22 + i * 10, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Little round cabin windows catching the light.
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#2c465c';
    ctx.beginPath();
    ctx.arc(s * 12, 2, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,211,.8)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.fillStyle = 'rgba(190,232,230,.85)';
    ctx.beginPath();
    ctx.arc(s * 12 - 0.8, 1.2, 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function drawCowling(ctx) {
  ctx.save();
  // Radial-engine cowling ring around the nose.
  const g = ctx.createLinearGradient(-13, -52, 13, -40);
  g.addColorStop(0, '#7d675a');
  g.addColorStop(0.35, '#e9d7b9');
  g.addColorStop(0.62, '#c8ad87');
  g.addColorStop(1, '#5d4f4c');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(0, -46, 13, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,244,215,.75)';
  ctx.lineWidth = 1;
  ctx.stroke();
  // Dark intake mouth and cylinder bumps.
  ctx.fillStyle = '#26313d';
  ctx.beginPath();
  ctx.ellipse(0, -46.5, 8.5, 3.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(210,190,158,.9)';
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * 10.6, -46 + Math.sin(a) * 4.6, 1.25, 0, Math.PI * 2);
    ctx.fill();
  }
  // Crimson cowling band.
  ctx.strokeStyle = RED;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(0, -43.5, 12.4, 5.2, 0, Math.PI * 0.12, Math.PI * 0.88);
  ctx.stroke();
  ctx.restore();
}

export function drawCockpit(ctx, time) {
  ctx.save();

  // Cockpit tub.
  const tub = ctx.createLinearGradient(0, -36, 0, -6);
  tub.addColorStop(0, '#3d5a70');
  tub.addColorStop(1, '#22384c');
  ctx.fillStyle = tub;
  ctx.beginPath();
  ctx.ellipse(0, -21, 10.5, 15, 0, 0, Math.PI * 2);
  ctx.fill();

  // Pilot: shoulders, head, leather cap, goggles and a fluttering scarf.
  ctx.fillStyle = '#7a4a35';                       // flight jacket
  ctx.beginPath();
  ctx.ellipse(0, -13.5, 6.4, 4.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f0c79b';                       // face
  ctx.beginPath();
  ctx.ellipse(0, -22, 4.6, 5.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#5d3b28';                       // cap
  ctx.beginPath();
  ctx.ellipse(0, -25.6, 4.9, 3.1, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(-4.9, -25.8, 9.8, 1.4);
  ctx.strokeStyle = '#3a2a1e';                     // goggle strap + lenses
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-4.6, -23.4);
  ctx.lineTo(4.6, -23.4);
  ctx.stroke();
  ctx.fillStyle = 'rgba(140,220,222,.9)';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(s * 2.1, -23.4, 1.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#8a6a45';
    ctx.stroke();
  }
  // Scarf streaming in the slipstream, waving with time.
  const wave = Math.sin(time * 9) * 1.6;
  ctx.fillStyle = '#e8b34b';
  ctx.beginPath();
  ctx.moveTo(-3.4, -17.5);
  ctx.quadraticCurveTo(-8.5, -14 + wave, -11.5, -7 + wave * 1.4);
  ctx.quadraticCurveTo(-7.5, -6.5 + wave, -4.2, -11);
  ctx.quadraticCurveTo(-2.4, -14, -1.2, -16.5);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#c98f2e';
  ctx.beginPath();
  ctx.ellipse(0, -17.2, 3.6, 1.7, 0, 0, Math.PI * 2);
  ctx.fill();

  // Glass canopy over the pilot, warm sunset reflection.
  const glass = ctx.createLinearGradient(-11, -34, 11, -8);
  glass.addColorStop(0, 'rgba(150,226,228,.55)');
  glass.addColorStop(0.45, 'rgba(64,142,165,.34)');
  glass.addColorStop(0.8, 'rgba(255,190,120,.30)');
  glass.addColorStop(1, 'rgba(255,214,161,.18)');
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.moveTo(-11, -17);
  ctx.quadraticCurveTo(-13.5, -33, 0, -36);
  ctx.quadraticCurveTo(13.5, -33, 11, -17);
  ctx.lineTo(8, -9.5);
  ctx.lineTo(-8, -9.5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,240,211,.9)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  // Canopy frame mullions and a diagonal shine streak.
  ctx.strokeStyle = 'rgba(255,240,211,.55)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(0, -35.6);
  ctx.lineTo(0, -10);
  ctx.moveTo(-11.4, -22);
  ctx.quadraticCurveTo(0, -19.5, 11.4, -22);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.65)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-7.5, -31);
  ctx.lineTo(-3.5, -19);
  ctx.stroke();

  drawInstrumentPanel(ctx, time);
  ctx.restore();
}

export function drawInstrumentPanel(ctx, time) {
  ctx.save();
  // Glowing dashboard strip at the front of the cockpit.
  const panel = ctx.createLinearGradient(0, -9, 0, -1);
  panel.addColorStop(0, '#1d3448');
  panel.addColorStop(1, '#101f2e');
  ctx.fillStyle = panel;
  ctx.beginPath();
  ctx.roundRect(-9.5, -9, 19, 7.5, 1.6);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,214,150,.55)';
  ctx.lineWidth = 0.7;
  ctx.stroke();

  // Five lit dials with slowly sweeping needles.
  const dialColors = ['#ffd077', '#62dfc5', '#ffd077', '#ff9d7a', '#62dfc5'];
  for (let i = 0; i < 5; i++) {
    const x = -7 + i * 3.5;
    const y = -5.2;
    ctx.save();
    ctx.shadowColor = dialColors[i];
    ctx.shadowBlur = 4;
    ctx.fillStyle = '#0c1826';
    ctx.beginPath();
    ctx.arc(x, y, 1.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = dialColors[i];
    ctx.lineWidth = 0.65;
    ctx.stroke();
    ctx.restore();
    const a = -2.2 + (Math.sin(time * (0.7 + i * 0.23) + i * 1.7) * 0.5 + 0.5) * 2.6;
    ctx.strokeStyle = dialColors[i];
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * 1.15, y + Math.sin(a) * 1.15);
    ctx.stroke();
  }

  // Warm light spilling from the panel onto the coaming.
  ctx.save();
  ctx.shadowColor = '#ffbf66';
  ctx.shadowBlur = 7;
  ctx.fillStyle = 'rgba(255,198,104,.55)';
  ctx.fillRect(-9.5, -9.4, 19, 1);
  ctx.restore();
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Floats, registration, propeller, lights, parcel                     */
/* ------------------------------------------------------------------ */

export function drawFloats(ctx) {
  ctx.save();
  // Dropped clear of the wing: the gap, filled by the cross-braced
  // struts, is what tells the eye the hulls hang below the airframe.
  ctx.translate(0, 7);
  ctx.lineCap = 'round';

  for (const side of [-1, 1]) {
    // Cross-braced struts: two main legs plus diagonal bracing wires.
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    ctx.moveTo(side * 12, 24);
    ctx.lineTo(side * 41, 53);
    ctx.moveTo(side * 19, 27);
    ctx.lineTo(side * 57, 63);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,238,204,.6)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(side * 13, 24);
    ctx.lineTo(side * 41.6, 52.4);
    ctx.moveTo(side * 20, 27);
    ctx.lineTo(side * 57.6, 62.4);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(72,63,59,.55)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(side * 12, 24);
    ctx.lineTo(side * 57, 63);
    ctx.moveTo(side * 19, 27);
    ctx.lineTo(side * 41, 53);
    ctx.stroke();
    // Strut fairing feet.
    ctx.fillStyle = RED;
    for (const [fx, fy] of [[41, 53], [57, 63]]) {
      ctx.beginPath();
      ctx.arc(side * fx, fy, 2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Pontoon hull: pointed bow, stepped underside, tapered stern. A
    // dark copy dropped below the lit deck gives the float its depth —
    // the near side of the hull, in shade, with the step still readable.
    const hullPath = (dy = 0) => {
      ctx.beginPath();
      ctx.moveTo(side * 26, 35 + dy);
      ctx.quadraticCurveTo(side * 52, 44 + dy, side * 75, 67 + dy);
      ctx.quadraticCurveTo(side * 76, 73 + dy, side * 68, 78 + dy);
      ctx.lineTo(side * 47, 73 + dy);
      ctx.lineTo(side * 44, 68 + dy);          // the step
      ctx.lineTo(side * 35, 70 + dy);
      ctx.quadraticCurveTo(side * 24, 54 + dy, side * 26, 35 + dy);
      ctx.closePath();
    };
    const hullSide = ctx.createLinearGradient(0, 40, 0, 88);
    hullSide.addColorStop(0, side > 0 ? '#8a5c58' : '#6b4a56');
    hullSide.addColorStop(1, '#3c2c3e');
    ctx.fillStyle = hullSide;
    hullPath(7);
    ctx.fill();
    // Spray rail along the shaded side.
    ctx.strokeStyle = 'rgba(255,214,170,.45)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(side * 28, 58);
    ctx.quadraticCurveTo(side * 48, 68, side * 68, 80);
    ctx.stroke();

    const hull = ctx.createLinearGradient(0, 34, 0, 80);
    hull.addColorStop(0, CREAM_HI);
    hull.addColorStop(0.55, side > 0 ? '#f6dcb4' : '#f1e2c7');
    hull.addColorStop(1, '#c3a87e');
    ctx.fillStyle = hull;
    hullPath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(133,113,94,.9)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Crimson bow cap and waterline stripe.
    ctx.fillStyle = RED;
    ctx.beginPath();
    ctx.moveTo(side * 57, 50);
    ctx.quadraticCurveTo(side * 69, 59, side * 75, 67);
    ctx.quadraticCurveTo(side * 76, 73, side * 68, 78);
    ctx.lineTo(side * 58, 71);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(180,72,77,.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(side * 28, 52);
    ctx.quadraticCurveTo(side * 46, 61, side * 66, 74);
    ctx.stroke();
    // Deck highlight and cleat.
    ctx.strokeStyle = 'rgba(255,250,226,.85)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(side * 30, 40);
    ctx.quadraticCurveTo(side * 50, 48, side * 68, 63);
    ctx.stroke();
    ctx.fillStyle = '#8a6a45';
    ctx.fillRect(side * 44 - 2, 54, 4, 1.6);
  }

  // Spreader bar linking the two floats under the belly.
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-44, 62);
  ctx.quadraticCurveTo(0, 67, 44, 62);
  ctx.stroke();

  ctx.restore();
}

export function drawRegistration(ctx) {
  ctx.save();
  ctx.fillStyle = '#fff0d1';
  ctx.font = 'bold 7px monospace';
  ctx.save();
  ctx.translate(-112, 31.5);
  ctx.rotate(-0.07);
  ctx.fillText('AP-07', 0, 0);
  ctx.restore();
  ctx.save();
  ctx.translate(92, 31.5);
  ctx.rotate(0.07);
  ctx.fillText('AURORA', 0, 0);
  ctx.restore();
  // Small lantern roundel on each wing root.
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(side * 34, 23.5);
    ctx.strokeStyle = 'rgba(255,240,209,.85)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(0, 0, 4.4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffc763';
    ctx.beginPath();
    ctx.arc(0, 0, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

export function drawPropeller(ctx, plane, time) {
  ctx.save();
  ctx.translate(0, -48);
  // Seen from behind and above, the disc is an ellipse wider than it is
  // tall, and it stands proud of the cowling so the blur reads at
  // screenshot size instead of vanishing into the nose.
  ctx.scale(1.22, 0.94);

  // Translucent blur disc with a warm rim, brightest where the sun
  // catches the blade tips on the right.
  const disc = ctx.createRadialGradient(0, 0, 2, 0, 0, 28);
  disc.addColorStop(0, 'rgba(255,232,190,.06)');
  disc.addColorStop(0.72, 'rgba(255,226,177,.16)');
  disc.addColorStop(0.95, 'rgba(255,206,140,.30)');
  disc.addColorStop(1, 'rgba(255,206,140,0)');
  ctx.fillStyle = disc;
  ctx.beginPath();
  ctx.arc(0, 0, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,239,202,.65)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,196,120,.95)';
  ctx.lineWidth = 2.4;
  ctx.shadowColor = 'rgba(255,170,90,.95)';
  ctx.shadowBlur = 9;
  ctx.beginPath();
  ctx.arc(0, 0, 26, -1.15, 0.85);
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Swept blade arcs trailing the rotation.
  ctx.lineCap = 'round';
  for (const [radius, width, alpha] of [[20, 3.4, 0.5], [15.5, 2.4, 0.34], [10.5, 1.7, 0.24]]) {
    ctx.strokeStyle = `rgba(150,84,72,${alpha})`;
    ctx.lineWidth = width;
    for (const offset of [0, Math.PI]) {
      ctx.beginPath();
      ctx.arc(0, 0, radius, plane.propPhase + offset, plane.propPhase + offset + 1.9);
      ctx.stroke();
    }
  }

  // Two broad blades with cream tips, ghosted by a second offset pair.
  for (const [angle, alpha] of [[plane.propPhase * 0.22, 0.82], [plane.propPhase * 0.22 + 0.55, 0.28]]) {
    ctx.save();
    ctx.rotate(angle);
    ctx.fillStyle = `rgba(84,60,56,${alpha})`;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(0, dir * 16.5, 3.4, 11.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(247,232,200,${alpha})`;
      ctx.beginPath();
      ctx.ellipse(0, dir * 25.5, 2.7, 3.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(84,60,56,${alpha})`;
    }
    ctx.restore();
  }

  // Brass spinner with a glint.
  const spinner = ctx.createRadialGradient(-1.2, -1.4, 0.4, 0, 0, 4.4);
  spinner.addColorStop(0, '#ffe9bb');
  spinner.addColorStop(0.55, '#d9bd91');
  spinner.addColorStop(1, '#9a7c55');
  ctx.fillStyle = spinner;
  ctx.beginPath();
  ctx.arc(0, 0, 4.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  ctx.beginPath();
  ctx.arc(-1.3, -1.5, 1, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export function drawNavigationLights(ctx, plane) {
  ctx.save();

  // Wingtip lights with soft halos: port red, starboard green.
  const lamp = (x, y, color, core) => {
    const halo = ctx.createRadialGradient(x, y, 0, x, y, 13);
    halo.addColorStop(0, color);
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = 9;
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    ctx.beginPath();
    ctx.arc(x - 0.9, y - 0.9, 1, 0, Math.PI * 2);
    ctx.fill();
  };
  lamp(-138, 30, 'rgba(255,80,78,.55)', '#ff5655');
  lamp(138, 30, 'rgba(90,235,190,.5)', '#61e4b9');

  // White tail light on the rudder post, steady.
  lamp(2, 55, 'rgba(255,240,205,.4)', '#fff4d8');

  // Double-flash strobe on the nose.
  if (plane.strobe < 0.11 || (plane.strobe > 0.18 && plane.strobe < 0.26)) {
    ctx.save();
    ctx.shadowColor = '#fff1cf';
    ctx.shadowBlur = 16;
    ctx.fillStyle = '#fff8e6';
    ctx.beginPath();
    ctx.arc(0, -48, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,244,214,.7)';
    ctx.lineWidth = 1;
    for (const a of [0.4, 2.2, 3.6, 5.4]) {
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 5, -48 + Math.sin(a) * 5);
      ctx.lineTo(Math.cos(a) * 9.5, -48 + Math.sin(a) * 9.5);
      ctx.stroke();
    }
  }

  ctx.restore();
}

export function drawParcel(ctx, plane, time) {
  if (!plane.parcel) return;
  ctx.save();
  ctx.translate(0, 62);
  // The crate swings gently against the bank, like a pendulum. The
  // counter-squash keeps the lantern round inside the foreshortened
  // airframe, since it hangs plumb toward the viewer.
  ctx.rotate(clamp(-plane.bank * 0.006, -0.14, 0.14) + Math.sin(time * 2.1) * 0.03);
  ctx.scale(1.08, 1.14);

  // Cargo rack and suspension ropes.
  ctx.fillStyle = 'rgba(20,22,38,.88)';
  ctx.beginPath();
  ctx.roundRect(-17, -6, 34, 3.4, 1.6);
  ctx.fill();
  ctx.strokeStyle = '#796a5b';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-13, -3);
  ctx.lineTo(-11, 6);
  ctx.moveTo(13, -3);
  ctx.lineTo(11, 6);
  ctx.moveTo(0, -3);
  ctx.lineTo(0, 5);
  ctx.stroke();

  // Warm halo so the lantern reads as the brightest thing on the plane.
  const pulse = 0.5 + Math.sin(time * 5) * 0.5;
  const halo = ctx.createRadialGradient(0, 14, 2, 0, 14, 32 + pulse * 5);
  halo.addColorStop(0, 'rgba(255,199,99,.5)');
  halo.addColorStop(0.55, 'rgba(255,170,80,.18)');
  halo.addColorStop(1, 'rgba(255,170,80,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 14, 37, 0, Math.PI * 2);
  ctx.fill();

  // Paper lantern body with vertical ribs.
  ctx.save();
  ctx.shadowColor = '#ffc763';
  ctx.shadowBlur = 15 + pulse * 7;
  const paper = ctx.createRadialGradient(-3, 10, 1, 0, 14, 15);
  paper.addColorStop(0, '#fff3cf');
  paper.addColorStop(0.5, '#f6c96e');
  paper.addColorStop(1, '#d98e3c');
  ctx.fillStyle = paper;
  ctx.beginPath();
  ctx.ellipse(0, 14, 12.5, 9.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(160,96,44,.55)';
  ctx.lineWidth = 0.9;
  for (const rx of [-8.5, -4.5, 0, 4.5, 8.5]) {
    ctx.beginPath();
    ctx.ellipse(0, 14, Math.abs(rx) + 0.6, 9.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.ellipse(0, 14, 12.5, 9.5, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,227,165,.95)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Wooden crate frame around the lantern, crimson ribbon cross.
  ctx.strokeStyle = '#7c5a38';
  ctx.lineWidth = 2;
  ctx.strokeRect(-12.5, 4.5, 25, 19);
  ctx.fillStyle = RED;
  ctx.fillRect(-1.1, 4.5, 2.2, 19);
  ctx.fillRect(-12.5, 13, 25, 2);
  // Bright heart of the flame.
  ctx.fillStyle = '#fff8e2';
  ctx.beginPath();
  ctx.ellipse(0, 14, 3.2, 4.2, 0, 0, Math.PI * 2);
  ctx.fill();
  // Tassel under the crate.
  ctx.strokeStyle = '#e8b34b';
  ctx.lineWidth = 1.1;
  for (const dx of [-3, 0, 3]) {
    ctx.beginPath();
    ctx.moveTo(dx, 23.5);
    ctx.quadraticCurveTo(dx + Math.sin(time * 6 + dx) * 1.2, 27, dx, 29.5);
    ctx.stroke();
  }

  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Helpers kept for other screens                                      */
/* ------------------------------------------------------------------ */

export function aircraftScale(height) {
  return height / 480;
}

export function aircraftSilhouette(ctx, scale = 1) {
  ctx.save();
  ctx.scale(scale, scale);
  // Same outline as the hero plane, flat cream with a crimson spine,
  // for use as a logo / map marker.
  const body = ctx.createLinearGradient(0, -48, 0, 58);
  body.addColorStop(0, CREAM_HI);
  body.addColorStop(1, CREAM_LO);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, -48);
  ctx.lineTo(12, 12);
  ctx.lineTo(135, 39);
  ctx.lineTo(125, 49);
  ctx.lineTo(15, 32);
  ctx.lineTo(9, 45);
  ctx.lineTo(42, 57);
  ctx.lineTo(0, 50);
  ctx.lineTo(-42, 57);
  ctx.lineTo(-9, 45);
  ctx.lineTo(-15, 32);
  ctx.lineTo(-125, 49);
  ctx.lineTo(-135, 39);
  ctx.lineTo(-12, 12);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = RED;
  ctx.beginPath();
  ctx.moveTo(-5, -6);
  ctx.lineTo(5, -6);
  ctx.lineTo(4, 44);
  ctx.lineTo(0, 49);
  ctx.lineTo(-4, 44);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffc763';
  ctx.beginPath();
  ctx.arc(0, 56, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// COLORS is part of the shared palette contract; referencing it here keeps
// the import meaningful for bundlers that tree-shake unused names.
void COLORS;
