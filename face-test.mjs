import assert from "node:assert/strict";
import { Matrix4, Quaternion, Vector3 } from "three";
import { cameraFraming } from "./camera-framing.js";
import {
  measureFace,
  orientScores,
  neutralReference,
  refine,
  faceFilter,
  faceContinuity,
} from "./face-solve.js";
import { fields, liveLinkCSV, headAngles } from "./live-link.js";
import { channels } from "./channels.js";
import { renderCurves } from "./face-lab.js";

const mesh = new Float32Array(478 * 3).fill(0.5);
for (const [i, x, y] of [
  [33, 0.3, 0.4],
  [263, 0.7, 0.4],
  [362, 0.6, 0.4],
  [133, 0.4, 0.4],
  [10, 0.5, 0.15],
  [152, 0.5, 0.85],
  [159, 0.35, 0.38],
  [145, 0.35, 0.42],
  [386, 0.65, 0.38],
  [374, 0.65, 0.42],
  [468, 0.35, 0.4],
  [473, 0.65, 0.4],
  [105, 0.35, 0.3],
  [334, 0.65, 0.3],
  [61, 0.39, 0.65],
  [291, 0.61, 0.65],
  [13, 0.5, 0.65],
  [14, 0.5, 0.65],
  [1, 0.5, 0.56],
])
  mesh.set([x, y, 0.5], 3 * i);
const sample = {
  face: {
    mesh,
    scores: { jawOpen: 0.02 },
    matrix: new Matrix4().makeRotationY(0.23).toArray(),
  },
  time: 0,
  height: 720,
  aspect: 1,
};
sample.measurement = measureFace(sample);
const neutral = neutralReference([sample]);
assert.ok(neutral);
assert.equal(
  neutralReference([{ ...sample, measurement: { quality: 0 } }]),
  null,
);
const move = structuredClone(sample);
move.face.mesh[14 * 3 + 1] += 0.08;
move.face.mesh[152 * 3 + 1] += 0.06;
move.face.mesh[386 * 3 + 1] = move.face.mesh[374 * 3 + 1];
move.face.mesh[291 * 3 + 1] -= 0.04;
move.face.mesh[473 * 3] += 0.015;
const m = (move.measurement = measureFace(move));
const s = refine({}, m, neutral);
assert.ok(s.eyeBlinkLeft > 0.65 && s.eyeBlinkRight < 0.01 && s.jawOpen > 0.2);
assert.ok(s.mouthSmileLeft > s.mouthSmileRight && s.cheekSquintLeft > 0);
assert.equal(orientScores(s, true).eyeBlinkRight, s.eyeBlinkLeft);
assert.ok(
  Math.abs(
    refine({ jawOpen: 0.1, mouthClose: 0.8 }, null, null).mouthClose - 0.1,
  ) < 1e-6,
);
assert.equal(refine({}, m, neutral, 0, 0).jawOpen, 0);
// Representative proportions from the unmirrored close-up, before calibration.
const wink = {
  quality: 1,
  metrics: {
    ...sample.measurement.metrics,
    gap: 0.018,
    cornerLeft: 0.022,
    cornerRight: -0.017,
    lidLeft: 0.21,
    lidRight: 0.359,
  },
};
const eyes = { eyeBlinkLeft: 0.36, eyeBlinkRight: 0.05 };
const mouth = {
  mouthSmileLeft: 0.175,
  mouthSmileRight: 0.085,
  mouthDimpleLeft: 0.15,
};
const expression = refine({ ...eyes, ...mouth }, wink, null, 0.85, 0.85);
assert.ok(expression.eyeBlinkLeft > 0.7 && expression.eyeBlinkRight < 0.1);
assert.ok(expression.mouthSmileLeft > 0.36 && expression.mouthSmileLeft < 0.66);
assert.ok(expression.mouthSmileRight > 0.1 && expression.mouthSmileRight < 0.2);
assert.equal(
  orientScores(expression, true).mouthSmileRight,
  expression.mouthSmileLeft,
);
assert.equal(refine(eyes, wink, null).mouthSmileLeft, 0);
assert.equal(
  refine(mouth, wink, null).mouthSmileLeft,
  refine({ ...eyes, ...mouth }, wink, null).mouthSmileLeft,
);
assert.equal(
  refine(mouth, { ...wink, quality: 0 }, null).mouthSmileLeft,
  refine(mouth, wink, null, 0).mouthSmileLeft,
);
assert.equal(
  refine(mouth, wink, null, 0, 0).mouthSmileLeft,
  mouth.mouthSmileLeft,
);
const speech = {
  ...wink,
  metrics: {
    ...wink.metrics,
    gap: 0.22,
    cornerLeft: 0.055,
    cornerRight: 0.055,
  },
};
assert.equal(refine({ mouthDimpleLeft: 0.1 }, speech, null).mouthSmileLeft, 0);
assert.equal(refine({ mouthSmileRight: 1 }, wink, null).mouthSmileRight, 1);

const step = faceFilter(),
  options = { geometry: 1, coupling: 1 };
const a = step(move, neutral, options);
assert.equal(
  step({ time: 120 }, neutral, options).solved.jawOpen,
  a.solved.jawOpen,
);
assert.deepEqual(step({ time: 5000 }, neutral, options), a);
const accept = faceContinuity();
assert.ok(accept(sample));
const cut = structuredClone(sample);
cut.face.matrix = new Matrix4().makeRotationY(1.2).toArray();
for (let i = 0; i < cut.face.mesh.length; i++)
  cut.face.mesh[i] = 0.5 + 0.18 * (cut.face.mesh[i] - 0.5);
for (const time of [80, 120, 180, 240]) assert.ok(!accept({ ...cut, time }));
assert.ok(!accept({ time: 290 }));
assert.ok(accept({ ...sample, time: 880 }));
for (const time of [1010, 1110, 1210, 1310])
  assert.ok(!accept({ ...cut, time }));
assert.ok(accept({ ...cut, time: 1410 }));
const gap = renderCurves(
  [
    { data: move, at: 0 },
    { data: { epoch: 1 }, at: 2 },
  ],
  neutral,
  options,
  true,
);
assert.deepEqual(gap[0].head, gap[1].head);
assert.deepEqual(gap[0].scores, gap[1].scores);
assert.ok(Math.abs(headAngles(sample.face.matrix, true)[0] + 0.23) < 1e-6);
const frames = renderCurves(
  [
    { at: 0, data: sample },
    { at: 1, data: move },
    { at: 2, data: sample },
  ],
  neutral,
  options,
  true,
);
assert.equal(fields.length, 61);
for (const key of channels)
  assert.ok(fields.includes(key[0].toUpperCase() + key.slice(1)));
const csv = liveLinkCSV(frames)
  .trim()
  .split("\r\n")
  .map((l) => l.split(","));
assert.equal(csv.length, 122);
assert.equal(csv[61][0], "00:00:01:00.000");
// A single asymmetric frame with no supporting scores must stay paired.
assert.equal(
  csv[61][csv[0].indexOf("EyeBlinkRight")],
  csv[61][csv[0].indexOf("EyeBlinkLeft")],
);
const eyesStep = faceFilter();
const observe = (time, quality = 1, metrics = wink.metrics) =>
  eyesStep(
    { face: { scores: eyes }, measurement: { quality, metrics }, time },
    null,
    options,
  ).solved;
const sync = (f) =>
  assert.ok(Math.abs(f.eyeBlinkLeft - f.eyeBlinkRight) < 0.01);
sync(observe(0));
sync(observe(40));
observe(80);
assert.ok(observe(145).eyeBlinkLeft > 0.65);
assert.ok(eyesStep({ time: 335 }, null, options).solved.eyeBlinkLeft > 0.65);
const released = eyesStep(
  { time: 395, image: Array(13).fill({ visibility: 1 }) },
  null,
  options,
).solved;
sync(released);
assert.ok(released.eyeBlinkLeft < 0.35);
sync(observe(400, 0.1));
sync(observe(550, 0.1));
sync(observe(700, 1, { ...wink.metrics, lidLeft: 0.36 }));

assert.ok(
  csv
    .slice(1)
    .every(
      (row) =>
        row.length === 63 &&
        row.slice(1).every((x) => Number.isFinite(Number(x))),
    ),
);
console.log(
  "Personalized face geometry, coupling, mirroring, dropout and 61-column Live Link payload passed",
);

// A moving mouth and moving eye midpoint are not torso landmarks.
const { portraitAnchor } = await import("./input.js");
const anchor = portraitAnchor();
const solvePortrait = (
  time,
  center,
  mode = "outline",
  confidence = 0.92,
  mirror = false,
) => {
  const p = {
    lean: 4,
    tilt: 8,
    turn: 12,
    look: 5,
    bend: 3,
    nod: 8,
    pelvisYaw: -2,
  };
  const frame = {
    face: {
      points: [{}, { x: 0.24 + time * 0.00015 }, { x: 0.52 + time * 0.00015 }],
    },
    outline: { center, width: 0.3, confidence },
  };
  anchor.apply({ p, label: "Face tracked" }, frame, mirror, time, mode);
  assert.equal(p.look, 15);
  assert.equal(p.nod, 11);
  assert.ok(Math.abs(p.tilt + p.lean - 12) < 1e-7);
  assert.equal(p.turn, 0);
  return p.lean;
};
for (let t = 0; t < 500; t += 30)
  assert.equal(Math.abs(solvePortrait(t, 0.5 + 0.004 * Math.cos(t))), 0);
for (let t = 510; t < 1000; t += 30) solvePortrait(t, 0.58);
const leaned = solvePortrait(1000, 0.58);
assert.ok(leaned < -2);
assert.equal(solvePortrait(1040, 0.36, "outline", 0.12), leaned);
assert.equal(solvePortrait(1090, 0.36, "outline", 0.12, true), -leaned);
assert.equal(solvePortrait(1130, 0.7, "fixed"), 0);
console.log(
  "Portrait dead zone, supported motion, weak outline hold, mirror and fixed torso passed",
);

// GNM evidence is per feature. A noisy lip must not suppress a clear lid.
const edge = structuredClone(sample);
const g = (edge.face.gnm = new Float32Array(729 * 3));
for (const [slot, id] of [
  [546, 33],
  [175, 263],
  [186, 362],
  [557, 133],
  [170, 386],
  [179, 386],
  [541, 159],
  [550, 145],
  [226, 13],
  [233, 14],
  [135, 291],
  [510, 61],
])
  g.set([mesh[id * 3], mesh[id * 3 + 1], 1], slot * 3);
g[233 * 3 + 1] += 0.08;
const measured = measureFace(edge).metrics;
assert.deepEqual(measureFace(edge, 0), sample.measurement);
assert.ok(measureFace(edge, 0.4).metrics.gap < measured.gap);
assert.ok(measureFace(edge, 1).metrics.gap > measured.gap);
assert.ok(
  measured.gap > 0.15 && measured.lidLeft < 0.08 && measured.lidRight > 0.35,
);
g[233 * 3 + 2] = 50;
assert.equal(measureFace(edge).metrics.gap, 0);
assert.ok(measureFace(edge).metrics.lidLeft < 0.08);
g[546 * 3] = 0.05;
assert.deepEqual(measureFace(edge), sample.measurement);

import { expression as somaExpression } from "./face.js";
import { rest } from "./rig.js";
{
  const vowel = {
    ...sample.face,
    scores: { jawOpen: 0.055, mouthSmileLeft: 0.53, mouthSmileRight: 0.34 },
  };
  const observed = {
    ...sample.measurement,
    quality: 1,
    metrics: { ...sample.measurement.metrics, gap: 0.127 },
  };
  const p = { ...rest };
  somaExpression(p, vowel, true, observed);
  assert.ok(p.jaw > 0.24 && p.smileR < 0.25);
  somaExpression(p, vowel, true, { ...observed, quality: 0 });
  assert.equal(p.jaw, 0.055);
  assert.equal(p.smileR, 0.53);
  assert.ok(
    refine(vowel.scores, observed, null).mouthSmileLeft <
      refine(vowel.scores, null, null).mouthSmileLeft,
  );
  console.log(
    "Visible lip gap overrides weak jaw evidence without suppressing unmeasured smiles",
  );
}

// Closed mouth with little corner rise, as in Flat palm at 2.2 s.
{
  const scores = {
    jawOpen: 0.02,
    mouthSmileLeft: 0.63,
    mouthSmileRight: 0.6,
    mouthPressLeft: 0.27,
  };
  const measurement = {
    quality: 1,
    metrics: {
      ...sample.measurement.metrics,
      gap: 0.003,
      cornerLeft: 0.003,
      cornerRight: 0.027,
    },
  };
  const data = { time: 0, face: { scores }, measurement };
  const direct = faceFilter()(data, null, {
    geometry: 0.85,
    coupling: 0.85,
    corrections: 0,
  });
  assert.equal(direct.solved.mouthSmileLeft, scores.mouthSmileLeft);
  assert.equal(direct.solved.jawOpen, scores.jawOpen);
  const solved = faceFilter()(data, null, {
    geometry: 0.85,
    coupling: 0.85,
    corrections: 1,
  });
  assert.ok(
    solved.solved.mouthSmileLeft < 0.6 && solved.solved.mouthSmileRight < 0.6,
  );
  const lifted = {
    ...measurement,
    metrics: { ...measurement.metrics, cornerLeft: 0.08, cornerRight: 0.08 },
  };
  assert.ok(refine(scores, lifted, null).mouthSmileLeft > 0.7);
}

// Gestures can cross the frame without dragging the camera. A travelling
// subject must stay inside the available room even on a cut or a resize.
for (const yaw of [0, Math.PI / 2]) {
  const shot = cameraFraming();
  const rotation = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw);
  const origin = new Vector3(0, 1.6, 0);
  let center = new Vector3();
  function frame(x, y, halfWidth = 0.225, dt = 1 / 60) {
    const head = new Vector3(x, y, 0).applyQuaternion(rotation).add(origin);
    center = shot.compose(head, center, rotation, halfWidth, 0.243, dt);
    const offset = head.sub(center).applyQuaternion(rotation.clone().invert());
    assert.ok(Math.abs(offset.x) <= halfWidth - 0.105 + 1e-6);
    assert.ok(Math.abs(offset.y) <= 0.060001);
  }
  frame(0, 0);
  for (let i = 0; i < 360; i++)
    frame(0.09 * Math.sin(i / 40), 0.025 * Math.sin(i / 25));
  assert.deepEqual(center, origin);
  frame(0.11, 0);
  assert.ok(center.distanceTo(origin) > 0 && center.distanceTo(origin) < 0.01);
  const paused = center.clone();
  frame(0.11, 0, 0.225, 0);
  assert.deepEqual(center, paused);
  frame(0.48, -0.22);
  frame(-0.3, 0.1, 0.157);
  shot.reset();
  frame(0, 0);
  assert.deepEqual(center, origin);
}
console.log(
  "Face camera holds gestures and reframes travel, cuts and narrow panes",
);

for (const [framing, radius, gesture] of [
  ["full", 1.22, 0.1],
  ["upper", 0.58, 0.09],
  ["hand", 0.18, 0.035],
]) {
  const shot = cameraFraming();
  const origin = new Vector3();
  const move = (x) =>
    shot.compose(
      new Vector3(x, 0, 0),
      origin,
      new Quaternion(),
      radius,
      radius,
      1 / 60,
      framing,
    );
  move(0);
  assert.deepEqual(move(gesture), origin);
  assert.ok(move(radius).x > 0);
}
