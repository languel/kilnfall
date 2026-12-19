import assert from "node:assert/strict";
import { Vector3 as V } from "three";
import { solveInput } from "./input.js";
import { rest } from "./rig.js";
import { measureDigits, palmFrame, digitRotations } from "./digits.js";
const h = [new V()];
for (const x of [0.05, 0.03, 0, -0.025, -0.05])
  for (const y of [0.07, 0.11, 0.14, 0.16]) h.push(new V(x, y, 0));
const points = h.map(({ x, y }) => ({ x: 0.5 + x, y: 0.5 - y }));
const open = h.map((v) => v.clone());
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-5, x + " vs " + y);
h[7].set(0.03, 0.11, -0.03);
h[8].set(0.03, 0.11, -0.05);
const measured = measureDigits(h, 1, points);
near(measured[1].Base, 0);
near(measured[1].Middle, Math.PI / 2);
near(measured[1].Tip, 0);
near(measured[2].Middle, 0);
const hand = {
  world: h.map(({ x, y, z }) => ({ x, y: -y, z: -z })),
  points,
  sideScore: 0.98,
  side: "Right",
  size: 45,
  wrist: points[0],
};
const frame = { hands: [hand] };
for (const mirror of [true, false]) {
  const { p, label } = solveInput(frame, mirror, rest);
  assert.equal(label, "Hands tracked");
  const s = mirror ? "R" : "L";
  near(p[s + "finger1Middle"], Math.PI / 2);
  near(p[s + "finger2Middle"], 0);
  assert.equal(p[s + "finger1Trust"], 1);
}
const p = solveInput(frame, false, rest).p;
const orient = digitRotations(
  palmFrame(...[0, 5, 9, 17].map((i) => open[i]), 1),
  open.slice(5, 9),
  1,
);
const q = orient(0, p, "Lfinger1").multiply(orient(1, p, "Lfinger1"));
near(new V(0, 1, 0).applyQuaternion(q).z, -1);
h[8].set(0.03, 0.09, -0.03);
near(measureDigits(h, 1, points)[1].Tip, (78 * Math.PI) / 180);
h[8].copy(h[7]);
assert.equal(measureDigits(h, 1, points)[1], null);
console.log(
  "Hand-only capture, isolated knuckles, mirror, tip limit and collapsed segment passed",
);

// Require distinct, coherent detections for a cropped hand. Its last trusted
// articulation and wrist orientation survive missing and weak samples.
const history = [];
const take = (time, hands, mirror = false, handTime = time) =>
  solveInput(
    { handTime, time, hands, aspect: 1, height: 600 },
    mirror,
    rest,
    history,
  );
assert.equal(take(0, [hand]), null);
assert.equal(take(16, [hand], false, 0), null);
const live = take(48, [hand]);
assert.equal(live.states[0], "21 points");
const lost = take(900, []);
assert.equal(lost.states[0], "held");
near(lost.p.Lfinger1Middle, Math.PI / 2);
const weakHand = {
  ...hand,
  size: 12,
  world: open.map((v) => ({ x: v.x, y: -v.y, z: -v.z })),
};
take(930, [weakHand]);
const weak = take(980, [weakHand]);
near(weak.p.Lfinger1Middle, Math.PI / 2);
const flipped = take(1200, [], true);
near(flipped.p.Rfinger1Middle, live.p.Lfinger1Middle);
near(flipped.p.Racrossx, -live.p.Lacrossx);
assert.equal(flipped.states[1], "held");
import { reflectPose } from "./input.js";
const reflected = reflectPose(live.p);
near(reflected.Rfinger1Middle, flipped.p.Rfinger1Middle);
near(reflectPose(reflected).Lacrossx, live.p.Lacrossx);
import { chinSupport } from "./contact.js";
const contact = {};
const ref = {
  face: {
    chin: { x: 0.5, y: 0.45 },
    points: [{}, { x: 0.46, y: 0.32 }, { x: 0.54, y: 0.32 }],
  },
  aspect: 1,
  time: 0,
};
const prop = {
  quality: 0.9,
  points: Array(21).fill(ref.face.chin),
  wrist: { x: 0.51, y: 0.55 },
};
assert.equal(chinSupport(contact, ref, prop, prop.wrist, 1), null);
ref.time = 105;
assert.ok(chinSupport(contact, ref, prop, prop.wrist, 1));
ref.time = 225;
ref.face.chin.x += 0.02;
near(chinSupport(contact, ref, null, {}, 0).x, 0.53);
assert.equal(chinSupport(contact, ref, null, { x: 0.55, y: 0.8 }, 1), null);
assert.equal(chinSupport(contact, ref, null, {}, 0), null);
console.log(
  "Stable entry, dropout, weak reacquisition, mirrored hold and chin release passed",
);

const folded = structuredClone(hand);
folded.world = open.map(({ x, y, z }) => ({ x, y: -y, z: -z }));
folded.points = points.map(({ x, y }) => ({ x, y, z: 0 }));
folded.points[7] = { x: 0.53, y: 0.39, z: 0.03 };
folded.points[8] = { x: 0.53, y: 0.39, z: 0.05 };
folded.size = 80;
const corrected = solveInput({ hands: [folded], aspect: 1 }, false, rest).p;
assert.ok(corrected.Lfinger1Middle > 1);
near(corrected.Lfinger2Middle, 0);

import { gatherDigits } from "./hands.js";
{
  const image = open.map((v) => v.clone());
  const angles = Array.from({ length: 5 }, () => ({
    Trust: 1,
    Base: 1.1,
    Middle: 0.85,
    Spread: -0.22,
  }));
  angles[2].Base = 0;
  image[7].x = image[8].x = 0.1;
  const isolated = { ...angles[1] };
  gatherDigits(angles, image, 1);
  assert.deepEqual(angles[1], isolated);
  assert.equal(angles[2].Base, 0);
  for (const k of [3, 4]) {
    assert.ok(angles[k].Base > 1.3 && angles[k].Middle > 1.2);
    assert.ok(Math.abs(angles[k].Spread) < 0.1);
  }
}
