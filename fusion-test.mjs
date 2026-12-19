import assert from "node:assert/strict";
import { fuseWrists, associate, response } from "./fusion.js";
import { solveInput } from "./input.js";
import { rest } from "./rig.js";
const image = Array.from({ length: 33 }, () => ({
  x: 0.5,
  y: 0.5,
  visibility: 0,
}));
const place = (i, x, y, visibility = 1) =>
  Object.assign(image[i], { x, y, visibility });
place(11, 0.67, 0.25);
place(12, 0.33, 0.25);
place(13, 0.66, 0.61);
place(14, 0.34, 0.61);
place(15, 0.8, 0.63, 0.09);
place(16, 0.2, 0.63, 0.11);
const pose = image.map((p) => ({ ...p, x: p.x - 0.5, y: p.y - 0.5, z: 0 }));
function hand(x, side) {
  const wrist = { x, y: 0.48 };
  return {
    wrist,
    side,
    sideScore: 0.98,
    size: 50,
    points: Array(21).fill(wrist),
    world: Array.from({ length: 21 }, (_, i) => ({
      x: i * 0.001,
      y: -i * 0.004,
      z: 0,
    })),
  };
}
const left = hand(0.4, "Right"),
  right = hand(0.6, "Left");
const data = { pose, image, hands: [right, left], aspect: 1, time: 10 };
const w = structuredClone(pose),
  history = [];
const fused = fuseWrists(data, w, history);
assert.ok(w[15].x < 0 && w[16].x > 0);
assert.ok(fused.stats[0].weight > 0.9);
const solved = solveInput(data, false, rest);
assert.ok(solved.p.Lcurl > 40 && solved.p.Rcurl > 40);
assert.ok(solved.confidence.Lcurl > 0.9);
const uncertain = { ...left, sideScore: 0.51 };
assert.ok(!associate(image, pose, [uncertain], 1, [], 20).some(Boolean));
assert.equal(associate(image, pose, [uncertain], 1, history, 20)[0], uncertain);
const weak = solveInput({ ...data, hands: [] }, false, rest);
assert.ok(weak.confidence.Lcurl < 0.2);
assert.equal(response("curl", 70, 0.95, 0).ms, 70);
assert.ok(response("curl", 70, 0.1, 1).ms > response("curl", 70, 0.95, 1).ms);
assert.ok(response("curl", 70, 0.1, 1).uncertainty > 0.7);
console.log(
  "Crossed wrists, ambiguous identity and confidence response passed",
);

const hidden = structuredClone(data);
for (const id of [13, 14]) hidden.image[id].y = 1.2;
const recovered = solveInput(hidden, false, rest);
for (const s of ["L", "R"]) {
  assert.ok(recovered.p[s + "curl"] > 45 && recovered.p[s + "curl"] <= 145);
  assert.ok(
    recovered.confidence[s + "lift"] > 0.46 &&
      recovered.confidence[s + "lift"] < 0.7,
  );
}
const raw = structuredClone(pose);
raw[13].visibility = raw[14].visibility = 0;
const masked = fuseWrists(hidden, raw, history);
const length = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
for (const i of [0, 1]) {
  assert.ok(Math.abs(length(raw[11 + i], raw[13 + i]) - 0.289) < 1e-6);
  assert.ok(Math.abs(length(raw[13 + i], raw[15 + i]) - 0.27) < 1e-6);
  assert.ok(
    Math.abs(masked.stats[i].estimate[2].x - [left, right][i].wrist.x) < 1e-6,
  );
}
const single = { ...hidden, hands: [left] };
const mirror = solveInput(single, true, rest);
assert.ok(mirror.confidence.Rlift > 0.46 && !mirror.confidence.Llift);
assert.equal(solveInput(single, true, rest, [], false).confidence.Rlift, 0);
assert.equal(
  solveInput({ ...hidden, hands: [uncertain] }, false, rest).confidence.Llift,
  0,
);
assert.equal(
  solveInput({ ...hidden, hands: [{ ...left, size: 8 }] }, false, rest)
    .confidence.Llift,
  0,
);
const visibleWrist = structuredClone(hidden);
visibleWrist.image[15].visibility = visibleWrist.pose[15].visibility = 1;
visibleWrist.hands = [];
assert.ok(solveInput(visibleWrist, false, rest).stats[0].estimate);
visibleWrist.image[11].visibility = 0;
assert.equal(solveInput(visibleWrist, false, rest), null);
console.log("Cropped elbows, reach limits, wrist-only input and mirror passed");

import { Matrix4 } from "three";
import { guideChin } from "./chin.js";
const face = {
  points: [{}, { x: 0.46, y: 0.12 }, { x: 0.54, y: 0.12 }],
  chin: { x: 0.5, y: 0.205 },
  matrix: new Matrix4().toArray(),
  scores: {},
};
const support = hand(0.53, "Right");
support.wrist = { x: 0.53, y: 0.285 };
support.points = Array(21).fill(face.chin);
for (const mirror of [true, false]) {
  const memory = [];
  let last = rest;
  function frame(time, hands) {
    const s = solveInput(
      { ...hidden, face, hands, time, handTime: time, height: 640 },
      mirror,
      last,
      memory,
    );
    last = s.p;
    return s;
  }
  assert.ok(!frame(0, [support]).stats[0].chin);
  frame(50, [support]);
  const touching = frame(280, [support]);
  assert.ok(touching.stats[0].chin);
  assert.ok(touching.stats[0].contactWeight > 0.6);
  assert.ok(frame(410, []).stats[0].chin);
  const key = (mirror ? "R" : "L") + "curl";
  const before = last[key];
  const gone = frame(1110, []);
  assert.ok(!gone.stats[0].chin);
  assert.equal(gone.p[key], before);
}
const chinPose = { ...rest };
for (const s of ["L", "R"]) guideChin(chinPose, s, 1);
for (const k of ["lift", "roll", "curl", "sweep"]) {
  assert.ok(Number.isFinite(chinPose["L" + k]));
  assert.ok(Math.abs(chinPose["L" + k] - chinPose["R" + k]) < 1e-5);
}
console.log(
  "Chin approach, mirrored contact, brief occlusion and arm hold passed",
);

// A seated crop can produce a short burst of convincing phantom ankles.
{
  const memory = [];
  const sample = structuredClone({ ...data, hands: [] });
  for (let i = 23; i <= 28; i++) {
    const y = 0.54 + 0.18 * Math.floor((i - 23) / 2);
    Object.assign(sample.image[i], { y, visibility: 1, x: i % 2 ? 0.6 : 0.4 });
    Object.assign(sample.pose[i], {
      y: y - 0.5,
      visibility: 1,
      x: i % 2 ? 0.1 : -0.1,
    });
  }
  const track = (time) => solveInput({ ...sample, time }, false, rest, memory);
  for (const t of [0, 50, 100, 150]) assert.equal(track(t).travel, false);
  sample.image[27].y = 1.01;
  assert.equal(track(300).portrait, true);
  sample.image[27].y = 0.9;
  for (const t of [400, 500, 600]) track(t);
  const full = track(650);
  assert.equal(full.travel, true);
  const previewHistory = [];
  const inspect = (mediaTime, finalPreview) =>
    solveInput(
      { ...sample, preview: true, finalPreview, mediaTime },
      false,
      rest,
      previewHistory,
    );
  assert.equal(inspect(0.08, false).travel, false);
  assert.equal(inspect(0.08, true).travel, false);
  assert.equal(inspect(0, true).travel, true);
  sample.image[27].y = sample.image[28].y = 1.025;
  assert.equal(track(675).label, "Hips tracked");
  assert.equal(solveInput(sample, false, rest, []).portrait, true);
  sample.image[27].y = sample.image[28].y = 1.1;
  const seated = track(700);
  assert.equal(seated.travel, false);
  assert.equal(seated.p.Lhip, rest.Lhip);
  assert.equal(seated.p.Rhip, rest.Rhip);
}

// Rapid rotation through profile, then a short, contradictory frontal
// reading while the performer shows their back. Mirror the whole sequence.
for (const mirror of [false, true]) {
  const memory = [],
    sample = structuredClone({ ...data, hands: [] });
  for (let i = 23; i <= 28; i++) {
    Object.assign(sample.image[i], { visibility: 1, y: 0.5 + (i - 23) * 0.07 });
    Object.assign(sample.pose[i], { visibility: 1, y: (i - 23) * 0.07 });
  }
  let prior = rest,
    time = 0;
  const turn = (degrees) => {
    const a = (degrees * Math.PI) / 180;
    for (const i of [11, 12, 23, 24]) {
      const side = i % 2 ? 0.15 : -0.15;
      Object.assign(sample.pose[i], {
        x: side * Math.cos(a),
        z: side * Math.sin(a),
      });
    }
    time += 70;
    const result = solveInput({ ...sample, time }, mirror, prior, memory);
    if (result?.p) prior = result.p;
    return result;
  };
  for (const d of [0, 0, 0, 0, 25, 48, 71, 101]) turn(d);
  assert.equal(turn(-12).label, "Turning · estimated");
  for (const d of [-20, -55, -70, -89, -61, -31, 0]) turn(d);
  assert.ok(Math.abs(prior.pelvisYaw - (mirror ? -360 : 360)) < 1);
}

// Both selfie labels disagree with the clearly separated ASL wrists.
const palms = structuredClone(image);
Object.assign(palms[15], { x: 0.6, y: 0.76, visibility: 0.97 });
Object.assign(palms[16], { x: 0.41, y: 0.61, visibility: 0.98 });
const high = hand(0.35, "Right"),
  low = hand(0.66, "Left");
high.wrist.y = 0.64;
low.wrist.y = 0.76;
assert.deepEqual(
  associate(
    palms,
    palms,
    [high, low],
    1,
    [
      { ...high.wrist, time: 10 },
      { ...low.wrist, time: 10 },
    ],
    90,
  ),
  [low, high],
);

const edge = structuredClone(data);
edge.hands = [];
edge.image[15].visibility = edge.pose[15].visibility = 1;
edge.image[13].x = 1.003;
assert.ok(solveInput(edge, false, rest, [], false).confidence.Llift > 0.8);
edge.image[13].x = 1.09;
assert.equal(solveInput(edge, false, rest, [], false).confidence.Llift, 0);

import { bodyProximity } from "./fusion.js";
import { softenFreeArm } from "./input.js";
{
  const torso = { image, aspect: 1 };
  assert.equal(bodyProximity(torso, hand(0.5, "Left")), 1);
  assert.equal(bodyProximity(torso, hand(0.96, "Left")), 0);
  const arm = { ...rest, Lcurl: 145, Lroll: 86, Lsweep: 105, Lswingx: 0.7 };
  const near = { ...arm },
    free = { ...arm };
  softenFreeArm(near, "L", 1, 0.85);
  softenFreeArm(free, "L", 0, 0.85);
  assert.deepEqual(near, arm);
  for (const k of ["Lcurl", "Lroll", "Lsweep", "Lswingx"])
    assert.ok(free[k] < arm[k]);
  assert.equal(free.Rlift, arm.Rlift);
  console.log("Free arm resistance and torso priority passed");
}
