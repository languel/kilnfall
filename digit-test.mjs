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
