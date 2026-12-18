import assert from "node:assert/strict";
import { Quaternion, Vector3 as V } from "three";
import { footSolver } from "./feet.js";
import { settings } from "./controls.js";
import { assignHands, curls, handRig } from "./hands.js";
import { puppet, rest, rad } from "./rig.js";
import load from "@mujoco/mujoco";
import { readFileSync } from "node:fs";

const foot = footSolver();
const part = (x, y, z) => ({ p: new V(x, y, z), q: new Quaternion() });
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-6, x + " vs " + y);
function sample(x, h = 0, plant = 100) {
  const f = { pelvis: part(0, 0.8, 0) };
  for (const [s, a] of [
    ["L", 1],
    ["R", -1],
  ]) {
    f[s + "hip"] = part(a * 0.1, 0.84, 0);
    f[s + "knee"] = part(a * 0.1, 0.456, 0.16);
    f[s + "ankle"] = part(
      a * 0.1 + (s === "L" ? x : 0),
      0.072 + (s === "L" ? h : 0),
      0,
    );
  }
  const a = f.Lhip.p.distanceTo(f.Lknee.p),
    b = f.Lankle.p.distanceTo(f.Lknee.p);
  foot.apply(f, true, rest, { ...settings, plant }, 1 / 60);
  close(f.Lhip.p.distanceTo(f.Lknee.p), a);
  close(f.Lankle.p.distanceTo(f.Lknee.p), b);
  return f.Lankle.p;
}
for (let i = 0; i < 16; i++) sample(0);
assert.ok(foot.states[0].locked);
for (let i = 0; i < 15; i++) close(sample(i * 0.004).x, 0.1);
sample(0.056, 0.1);
assert.ok(!foot.states[0].locked);
assert.ok(foot.states[1].locked);
close(sample(0.08, 0, 0).x, 0.18);
const image = Array.from({ length: 17 }, (_, i) => ({
  visibility: 1,
  x: i === 15 ? 0.2 : 0.8,
  y: 0.4,
}));
const right = { wrist: { x: 0.79, y: 0.4 } };
const left = { wrist: { x: 0.21, y: 0.4 } };
assert.deepEqual(assignHands(image, [right, left], 1), [left, right]);
const landmarks = Array.from({ length: 21 }, (_, i) => new V(0, i, 0));
close(curls(landmarks)[1], 0);
landmarks[7].set(0, 6, 1);
landmarks[8].set(0, 5, 1);
assert.ok(curls(landmarks)[1] > 0.7);
const read = (file) => JSON.parse(readFileSync("public/" + file));
const parents = read("skeleton.json").parents,
  metadata = read("soma_body.json");
const bind = parents.map((_, i) => new V().fromArray(metadata.bind[i], 12));
const fingers = handRig(bind);
function render(curl) {
  const bones = [],
    points = [];
  parents.forEach((p, i) => {
    const parent = bones[p] || {
      position: new V(),
      quaternion: new Quaternion(),
    };
    const b = {
      position: parent.position.clone(),
      quaternion: parent.quaternion.clone(),
    };
    fingers(i, b, parent, rest, { ...settings, relax: curl });
    bones.push(b);
    points.push(bind[i].clone().applyQuaternion(b.quaternion).add(b.position));
    if (p >= 0)
      close(points[i].distanceTo(points[p]), bind[i].distanceTo(bind[p]));
  });
  return points;
}
const open = render(0),
  closed = render(90);
for (const w of [14, 42]) {
  const tip = w + 14;
  assert.ok(
    closed[w].distanceTo(closed[tip]) < open[w].distanceTo(open[tip]) - 0.025,
  );
}
const r = puppet(await load());
try {
  const high = { ...rest, Llift: 177, Lroll: -90, Rlift: 177, Rroll: -90 };
  const target = (k) => r.goal[r.index[k]] / rad;
  r.target(high, { reach: 125, shrug: 0, guard: 0 });
  close(target("Llift"), 125);
  close(target("Lraise"), 0);
  r.target(high, { reach: 175, shrug: 20, guard: 100 });
  close(target("Lraise"), 20);
  assert.ok(target("Lroll") >= -24 && target("Llift") <= 134);
  close(target("Rraise"), target("Lraise"));
} finally {
  r.dispose();
}
console.log(
  "Contact, release, hand curl, bone length and shoulder tests passed.",
);

// Project the same skeleton from two distances, then verify that mirroring
// changes lateral travel only. The pinhole focal length is one frame height.
import { travelTracker } from "./travel.js";
const travel = travelTracker();
const body = Array.from({ length: 33 }, (_, i) => ({
  x: i % 2 ? 0.1 : -0.1,
  y: i < 23 ? -0.45 : i < 25 ? 0 : i < 27 ? 0.4 : 0.8,
  z: 0,
  visibility: 1,
}));
function observe(x, distance, i) {
  const image = body.map((p) => ({
    x: 0.5 + (p.x + x) / distance,
    y: 0.5 + p.y / distance,
    visibility: 1,
  }));
  travel.observe(image, body, 1, i / 24);
}
observe(0.1, 4, 0);
close(travel.offset(false).z, 0);
for (let i = 1; i <= 72; i++) observe(0.47, 3, i);
close(travel.offset(false).x, 0.37);
close(travel.offset(false).z, 1);
close(travel.offset(true).x, -0.37);
close(travel.offset(true, 0).z, 0);
travel.zero();
close(travel.offset(true).z, 0);
travel.reset();
assert.ok(!travel.calibrated);
console.log("Scene travel, mirroring and recenter tests passed.");

// A planted forefoot stays still when the heels rise. Both legs
// retain their lengths and the lock follows the pad, not the ankle.
{
  const solver = footSolver();
  function rise(toe, heelLift = 100) {
    const f = { pelvis: part(0, 0.84, 0) };
    for (const [s, x] of [
      ["L", 0.1],
      ["R", -0.1],
    ]) {
      f[s + "hip"] = part(x, 0.84, 0);
      f[s + "knee"] = part(x, 0.456, 0.16);
      f[s + "ankle"] = part(x, 0.072, 0);
    }
    solver.apply(
      f,
      true,
      { ...rest, Ltoe: toe, Rtoe: toe },
      { ...settings, plant: 100, heelLift },
      1 / 60,
    );
    const foot = f.Lankle;
    const ball = new V(0.026, -0.05, 0.13).applyQuaternion(foot.q).add(foot.p);
    close(ball.y, 0.022);
    close(ball.z, 0.13);
    close(f.Lknee.p.distanceTo(foot.p), Math.hypot(0.384, 0.16));
    return foot.p.y;
  }
  for (let i = 0; i < 15; i++) close(rise(20), 0.072);
  for (let i = 27; i < 48; i++) rise(i);
  assert.ok(rise(48) > 0.13);
  assert.equal(solver.states[0].type, "toe");
  assert.ok(solver.states.every((s) => s.locked));
  close(rise(48, 0), 0.072);
}
console.log("Planted forefoot pivot and heel lift passed");
