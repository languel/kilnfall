import {
  limitDigit,
  segmentDistanceSq,
  handClearance,
  clearChest,
} from "./hand-constraints.js";
import assert from "node:assert/strict";
import { shoulderDrive, shoulderShapes } from "./shoulder-shapes.js";
import { faceShapes } from "./face.js";
import {
  BufferAttribute,
  BufferGeometry,
  Quaternion,
  Vector3 as V,
} from "three";
import { retarget } from "./motion.js";
import { reflectPose } from "./input.js";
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
function render(curl, pose = rest, separation = 100, clearance = false) {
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
    fingers(i, b, parent, pose, { ...settings, relax: curl, separation });
    bones.push(b);
    points.push(bind[i].clone().applyQuaternion(b.quaternion).add(b.position));
    if (p >= 0)
      close(points[i].distanceTo(points[p]), bind[i].distanceTo(bind[p]));
  });
  if (clearance) {
    // Place a synthetic chest surface against the left fingertips.
    const center = points[28].clone();
    const trunk = part(center.x, center.y - 0.12, center.z - 0.115);
    handClearance(bind)(
      bones,
      points,
      { torso: trunk, head: part(0, 3, 0) },
      1,
    );
    parents.forEach((parent, i) => {
      if (parent >= 0)
        close(
          points[i].distanceTo(points[parent]),
          bind[i].distanceTo(bind[parent]),
        );
    });
    assert.ok(points[28].z > center.z);
  }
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
render(0, rest, 100, true);
const crooked = limitDigit(1, {
  Base: 90 * rad,
  Middle: 0,
  Tip: 80 * rad,
  Spread: 25 * rad,
});
assert.ok(crooked.Tip <= 13 * rad && crooked.Spread < 10 * rad);
const crossed = { ...rest };
for (const side of ["L", "R"]) {
  crossed[side + "confidence"] = 1;
  for (let k = 0; k < 5; k++) crossed[side + "finger" + k + "Trust"] = 1;
  crossed[side + "finger1Spread"] = -25 * rad;
  crossed[side + "finger2Spread"] = 25 * rad;
}
const unsafe = render(0, crossed, 0),
  safe = render(0, crossed);
for (const w of [14, 42]) {
  const gap = (pts) =>
    Math.sqrt(
      segmentDistanceSq(pts[w + 6], pts[w + 9], pts[w + 11], pts[w + 14]),
    );
  assert.ok(gap(unsafe) < 0.01 && gap(safe) > 0.011);
}
console.log(
  "Finger limits, bilateral contact, wrist clearance and length preservation passed",
);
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
  // Only the contacting arm should see extra drive.
  function impulse(reach) {
    r.reset(rest, settings);
    r.target(
      { ...rest, Llift: rest.Llift + 5, Rlift: rest.Rlift + 5 },
      settings,
    );
    r.step(1, 1, {}, true, reach);
    return ["Llift", "Rlift"].map((key) => r.data.qfrc_applied[r.index[key]]);
  }
  const normal = impulse({}),
    boosted = impulse({ Llift: 1 });
  assert.ok(boosted[0] > normal[0]);
  close(normal[1], boosted[1]);
  // Force the thighs and shins inward. Check actual separation after
  // settling rather than relying on the contact counter alone.
  r.setTracking(true);
  r.target({ ...rest, Lspread: -24, Rspread: -24 });
  for (let i = 0; i < 240; i++) r.step();
  const gap = (part) =>
    r.data.xpos[3 * r.bodies["L" + part]] -
    r.data.xpos[3 * r.bodies["R" + part]];
  assert.ok(r.data.ncon >= 2);
  assert.ok(gap("knee") > 0.135);
  assert.ok(gap("ankle") > 0.095);
  // McCracken, 15.1 s. Opposite hip and shoulder heights used to be
  // carried entirely by the lumbar hinge even with both hips visible.
  const w = Array.from({ length: 33 }, () => ({
    x: 0,
    y: 0,
    z: 0,
    visibility: 0,
  }));
  for (const [i, x, y, z] of [
    [11, -178, -457, -138],
    [12, -363, -225, -214],
    [23, 75, -47, 4],
    [24, -77, 47, -3],
    [25, 228, 187, -159],
    [26, -154, 372, -52],
    [27, 324, 597, -38],
    [28, -191, 713, 42],
  ]) {
    w[i] = { x: x / 1000, y: y / 1000, z: z / 1000, visibility: 1 };
  }
  function solve(p, hipTilt) {
    r.reset(p, { ...settings, hipTilt });
    const frame = {};
    for (const [name, i] of Object.entries(r.bodies)) {
      const q = r.data.xquat,
        j = 4 * i;
      frame[name] = {
        p: new V().fromArray(r.data.xpos, 3 * i),
        q: new Quaternion(q[j + 1], q[j + 2], q[j + 3], q[j]),
      };
    }
    frame.pelvis.heading = new Quaternion().setFromAxisAngle(
      new V(0, 1, 0),
      p.pelvisYaw * rad,
    );
    footSolver().apply(frame, true, p, settings, 0);
    return frame;
  }
  for (const mirror of [false, true]) {
    const p = retarget(w, mirror);
    close(p.pelvisRoll, mirror ? -18 : 18);
    close(reflectPose(p).pelvisRoll, -p.pelvisRoll);
    const level = solve(p, 0);
    close(target("pelvisRoll"), 0);
    const tilted = solve(p, 100);
    assert.ok(Math.abs(target("lean")) < 13);
    assert.ok(Math.abs(tilted.Lhip.p.y - tilted.Rhip.p.y) > 0.06);
    close(tilted.torso.q.angleTo(level.torso.q), 0);
    for (const s of ["L", "R"]) {
      const ankle = s + "ankle";
      close(tilted[ankle].p.distanceTo(level[ankle].p), 0);
      close(tilted[ankle].q.angleTo(level[ankle].q), 0);
    }
  }
  w[23].visibility = 0.2;
  close(retarget(w, false).pelvisRoll, 0);
  console.log(
    "Shot put pelvic tilt, mirror, torso orientation and ankle preservation passed",
  );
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
travel.reset(true);
assert.ok(travel.calibrated && !travel.positioned);
observe(0.89, 3, 400);
assert.ok(travel.positioned);
close(travel.offset(false).x, 0.79);
travel.reset(true);
observe(0.1, 4, 0);
close(travel.offset(false).x, 0);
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

// Image points in metres per frame height. A toe pivot, a single kick
// and a squat must not be mistaken for both feet leaving the floor.
import { supportTracker } from "./support.js";
{
  const tracker = supportTracker();
  const frame = (
    t,
    torso,
    left,
    right,
    toe = left,
    hideRightToe = false,
    yaw = 0,
  ) => {
    const obs = Array.from({ length: 33 }, () => ({
      visibility: 1,
      x: 0.5,
      y: 0.5,
    }));
    for (const i of [0, 1]) {
      const foot = i ? right : left;
      obs[11 + i].y = 0.24 - torso;
      obs[23 + i].y = 0.49 - torso;
      obs[25 + i].y = 0.68 - foot;
      obs[27 + i].y = 0.86 - foot;
      obs[29 + i].y = 0.89 - foot;
      obs[31 + i].y = 0.9 - (i ? foot : toe);
    }
    if (hideRightToe) obs[32].visibility = 0;
    obs[23].x += 0.1 * Math.cos(yaw);
    obs[23].z = 0.1 * Math.sin(yaw);
    obs[24].z = 0;
    tracker.observe(obs, t, 1, obs);
    return tracker.read(false);
  };
  frame(0, 0, 0, 0);
  const pivot = frame(0.08, 0.07, 0.06, 0, 0);
  close(pivot.height, 0);
  close(pivot.release[0], 0);
  const kick = frame(0.16, 0.09, 0.18, 0);
  close(kick.height, 0);
  assert.ok(kick.release[0] > 0.9);
  close(tracker.read(true).release[0], 0);
  assert.equal(tracker.read(true).release[1], kick.release[0]);
  frame(0.24, -0.1, 0, 0);
  close(frame(0.32, 0, 0, 0).height, 0);
  const jump = frame(0.4, 0.1, 0.1, 0.1);
  assert.equal(jump.phase, "Takeoff");
  close(jump.height, 0.1);
  assert.equal(frame(0.48, 0.15, 0.15, 0.15).phase, "Airborne");
  assert.equal(frame(0.56, 0.05, 0.05, 0.05).phase, "Landing");
  close(frame(0.64, 0, 0, 0).height, 0);
  close(frame(0.1, 0.12, 0.12, 0.12).height, 0);
  tracker.reset();
  close(tracker.read().height, 0);
  frame(0, 0, 0, 0, 0, true);
  close(frame(0.1, 0.09, 0.08, 0.08, 0, true).height, 0);
  tracker.reset();
  frame(0, 0, 0, 0);
  close(frame(0.1, 0.1, 0.1, 0.1, 0.1, false, Math.PI / 2).height, 0);
}
{
  const solver = footSolver();
  function step(height = 0, release = [0, 0], options = {}) {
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
      rest,
      { ...settings, ...options },
      1 / 60,
      [1, 1],
      1,
      { height, release },
    );
    return f;
  }
  for (let i = 0; i < 15; i++) step();
  assert.ok(solver.states.every((s) => s.locked));
  step(0, [1, 0], { pushOff: 0 });
  assert.ok(solver.states[0].locked);
  step(0, [1, 0]);
  assert.ok(!solver.states[0].locked && solver.states[1].locked);
  for (let i = 0; i < 12; i++) step(0.14);
  const air = step(0.14);
  assert.ok(solver.states.every((s) => !s.locked));
  assert.ok(air.Lankle.clearance > 0.13 && air.Rankle.clearance > 0.13);
  close(air.pelvis.p.y - 0.84, air.Lankle.clearance);
  for (let i = 0; i < 30; i++) step();
  assert.ok(solver.states.every((s) => s.locked));
  close(step(0.1, [0, 0], { jump: 0 }).Lankle.clearance, 0);
  // Move the stale left anchor into the right shin. IK must yield.
  solver.states[0].anchor.x = -0.07;
  step(0, [0, 0], { plant: 100, release: 24 });
  assert.ok(!solver.states[0].locked);
}
console.log(
  "Foot release, airborne clearance, landing and lock conflicts passed",
);

import { nearTips, pairSolver } from "./hand-pair.js";
{
  const pose = {
    ...rest,
    Llift: 79.2,
    Lsweep: 54.83,
    Lroll: 28.21,
    Lcurl: 116.38,
    Rlift: 47.8,
    Rsweep: 30.73,
    Rroll: 6.52,
    Rcurl: 110.58,
    Lfinger0Trust: 1,
    Rfinger0Trust: 1,
  };
  const sample = {
    p: pose,
    states: ["21 points", "21 points"],
    confidence: { Llift: 1, Rlift: 1, Lcurl: 1, Rcurl: 1 },
    matched: [0.3, 0.7].map((x) => ({
      quality: 1,
      size: 70,
      points: Array.from({ length: 21 }, (_, i) => ({
        x: i === 4 ? 0.5 : x,
        y: 0.5,
      })),
    })),
  };
  const pair = nearTips(sample, 1, 1080);
  assert.deepEqual(pair, { digits: [0, 0], weight: 1 });
  sample.states[0] = "held";
  assert.equal(nearTips(sample, 1, 1080), undefined);
  sample.states[0] = "21 points";
  sample.matched[0].points[4].x = 0.3;
  assert.equal(nearTips(sample, 1, 1080), undefined);
  const solver = pairSolver(bind);
  const gap = (p) =>
    solver
      .endpoint(p, settings, 0, 0)
      .tip.distanceTo(solver.endpoint(p, settings, 1, 0).tip);
  const fitted = { ...pose };
  solver.fit(fitted, { ...settings, pairing: 0 }, pair);
  assert.deepEqual(fitted, pose);
  solver.fit(fitted, settings, pair);
  console.log("Thumb spacing", gap(pose), gap(fitted));
  assert.ok(gap(fitted) < gap(pose) * 0.5);
  for (const key of Object.keys(pose))
    if (fitted[key] !== pose[key])
      assert.ok(Math.abs(fitted[key] - pose[key]) <= 15.00001);
  const distant = { ...rest };
  solver.fit(distant, settings, pair);
  assert.deepEqual(distant, rest);

  sample.matched[0].points[4].x = 0.505;
  sample.matched[0].points[8].x = 0.5;
  pose.Lfinger1Trust = 1;
  assert.deepEqual(nearTips(sample, 1, 1080).digits, [1, 0]);
  assert.deepEqual(nearTips(sample, 1, 1080, [0, 0]).digits, [0, 0]);
  sample.matched[0].points[8].x = 0.3;
  const track = (time, extras = {}) => {
    const p = { ...pose };
    solver.track({ ...sample, p }, settings, {
      time,
      height: 1080,
      aspect: 1,
      ...extras,
    });
    return p;
  };
  const first = track(0);
  assert.ok(gap(first) > gap(pose) * 0.75);
  assert.ok(gap(track(33, { handTime: 0 })) > gap(pose) * 0.75);
  for (let t = 66; t < 330; t += 33) track(t);
  const steady = track(330);
  assert.ok(gap(steady) < 0.02);
  sample.states[0] = "held";
  assert.deepEqual(track(363), steady);
  for (let t = 396; t <= 858; t += 33) track(t);
  assert.ok(Math.abs(gap(track(891)) - gap(pose)) < 0.001);
  sample.states[0] = "21 points";
  solver.reset();
  assert.ok(gap(track(0, { finalPreview: true })) < 0.02);
  sample.states[0] = "held";
  assert.deepEqual(track(500), pose);
  console.log(
    "Contact preference, acquisition, dropout, release and seek passed",
  );
}

import { faceContact } from "./face-contact.js";
{
  const mesh = new Float32Array(478 * 3).fill(0.9);
  mesh.set([0.32, 0.25, 0], 127 * 3);
  const data = {
    face: { mesh },
    measurement: { quality: 1, pixels: 100 },
    time: 100,
    handTime: 100,
    aspect: 1,
    height: 1000,
    finalPreview: true,
  };
  const points = Array.from({ length: 21 }, () => ({ x: 0.15, y: 0.55 }));
  points[8] = { x: 0.32, y: 0.25 };
  const p = {
    ...rest,
    Llift: 42,
    Lsweep: 52,
    Lroll: 38,
    Lcurl: 145,
    Lfinger1Trust: 1,
  };
  const solved = {
    p,
    matched: [{ quality: 1, size: 100, points }, null],
    states: ["21 points", "held"],
    confidence: { Llift: 0.55 },
  };
  const hit = faceContact(solved, data, 0, true);
  assert.equal(hit.digit, 1);
  assert.ok(hit.goal.x > 0 && faceContact(solved, data, 0, false).goal.x < 0);
  assert.equal(faceContact(solved, { ...data, time: 300 }, 0, true), undefined);
  assert.equal(
    faceContact({ ...solved, states: ["held", "held"] }, data, 0, true),
    undefined,
  );
  const solver = pairSolver(bind);
  const tip = () => solver.endpoint(p, settings, 0, 1).tip;
  const start = tip().distanceTo(hit.goal);
  solver.track(solved, { ...settings, faceReach: 0 }, data, true);
  close(tip().distanceTo(hit.goal), start);
  solver.track(solved, settings, data, true);
  assert.ok(tip().distanceTo(hit.goal) < start * 0.55);
  close(p.Rlift, rest.Rlift);
  assert.ok(p.Lcurl <= 145 && p.Llift <= 74);
  console.log("Temple reach, mirror, stale hand and contact opt-out passed");
}

// Build the corrective against the shipping SOMA mesh, including its
// existing face targets, and check locality and independence of each side.
{
  const geometry = new BufferGeometry();
  const raw = readFileSync("public/soma_body.bin");
  for (const [name, { type, offset, length }] of Object.entries(
    metadata.layout,
  )) {
    const ArrayType = {
      float32: Float32Array,
      uint16: Uint16Array,
      uint32: Uint32Array,
    }[type];
    const data = new ArrayType(raw.buffer, raw.byteOffset + offset, length);
    if (name === "index") geometry.setIndex(new BufferAttribute(data, 1));
    else
      geometry.setAttribute(
        name,
        new BufferAttribute(data, name === "position" ? 3 : 4),
      );
  }
  geometry.computeVertexNormals();
  faceShapes(geometry);
  const { position } = geometry.attributes;
  const restPoints = position.array.slice();
  const faceCount = geometry.morphAttributes.position.length;
  shoulderShapes(geometry);
  assert.deepEqual(position.array, restPoints);
  assert.equal(geometry.morphAttributes.normal.length, faceCount + 2);
  const torso = { q: new Quaternion().setFromAxisAngle(new V(1, 0, 0), 0.6) };
  for (const [side, sign] of [
    ["L", 1],
    ["R", -1],
  ]) {
    const delta = geometry.morphAttributes.position.find(
      (a) => a.name === "deltoid" + side,
    );
    let peak = 0;
    for (let i = 0; i < delta.count; i++) {
      if (!delta.getY(i)) continue;
      assert.ok(position.getX(i) * sign > 0.095 && position.getY(i) > 1.35);
      peak = Math.max(peak, delta.getY(i));
    }
    assert.ok(peak > 0.01 && peak < 0.03);
    function drive(degrees, gain = 1) {
      const q = torso.q
        .clone()
        .multiply(
          new Quaternion().setFromAxisAngle(new V(0, 0, sign), degrees * rad),
        );
      return shoulderDrive({ torso, [side + "arm"]: { q } }, side, gain);
    }
    close(drive(20), 0);
    close(drive(104), 1);
    close(drive(104, 0), 0);
    close(drive(160), 0);
  }
  console.log(
    "SOMA shoulder shapes, lateral reach, independent sides and rest pose passed",
  );
}

// ASL flat palm, 3.776 s. Replay the measured shoulder, elbow and buried
// wrist in torso space on both sides, including a turn past 90 degrees.
for (const wrist of [14, 42]) {
  const sign = wrist === 14 ? 1 : -1;
  const torso = part(0.37, 1.05, -0.25);
  torso.q.setFromAxisAngle(new V(0, 1, 0), sign * 2.3);
  const world = (x, y, z) =>
    new V(x * sign, y, z).applyQuaternion(torso.q).add(torso.p);
  const points = bind.map(() => world(0.01, 0.26, 0.14));
  points[wrist - 2] = world(0.161, 0.352, -0.013);
  points[wrist - 1] = world(0.287, 0.095, 0.028);
  points[wrist] = world(0.05, 0.21, 0.088);
  const bones = points.map((p, i) => ({
    position: p.clone().sub(bind[i]),
    quaternion: new Quaternion(),
  }));
  const before = points.map((p) => p.clone());
  clearChest(bind, bones, points, torso, wrist, 1);
  const depth = points[wrist]
    .clone()
    .sub(torso.p)
    .applyQuaternion(torso.q.clone().invert());
  assert.ok(depth.z >= 0.15 && depth.z < 0.17);
  close(depth.x, sign * 0.05);
  close(depth.y, 0.21);
  close(points[wrist - 2].distanceTo(before[wrist - 2]), 0);
  for (let i = wrist - 2; i < wrist; i++)
    close(
      points[i].distanceTo(points[i + 1]),
      before[i].distanceTo(before[i + 1]),
    );
  for (let i = wrist - 2; i <= wrist + 24; i++) {
    const skinned = bind[i]
      .clone()
      .applyQuaternion(bones[i].quaternion)
      .add(bones[i].position);
    close(skinned.distanceTo(points[i]), 0);
    if (i >= wrist)
      close(
        points[i].distanceTo(points[wrist]),
        before[i].distanceTo(before[wrist]),
      );
  }
  // Reapplying to a clear pose should not keep pushing the arm away.
  const corrected = points[wrist].clone();
  clearChest(bind, bones, points, torso, wrist, 1);
  close(corrected.distanceTo(points[wrist]), 0);
}
console.log("Turned and mirrored ASL wrist clearance passed");
