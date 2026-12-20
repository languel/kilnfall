import assert from "node:assert/strict";
import load from "@mujoco/mujoco";
import { puppet, rest, rad, dt } from "./rig.js";
import { study, retarget } from "./motion.js";
const rig = puppet(await load());
try {
  let error = 0,
    drift = 0,
    contacts = 0;
  for (const name of ["Reach", "Guard", "Squat", "Rest"]) {
    for (let i = 0; i < 1200; i++) {
      rig.target(study(name, i * dt));
      rig.step();
      const { qpos, xpos, qfrc_applied, ncon } = rig.data;
      contacts += ncon;
      rig.joints.forEach(({ min, max, cap }, j) => {
        assert.ok(Number.isFinite(qpos[j]));
        if (cap) {
          error = Math.max(error, (qpos[j] - max) / rad, (min - qpos[j]) / rad);
          assert.ok(Math.abs(qfrc_applied[j]) <= cap);
        }
      });
      for (const side of ["L", "R"]) {
        const a = 3 * rig.bodies[side + "ankle"];
        drift = Math.max(
          drift,
          Math.hypot(xpos[a + 1] - 0.072, xpos[a + 2] + 0.101),
        );
      }
      if (name === "Squat" && i === 272) assert.ok(qpos[rig.index.drop] > 0.23);
      if (name === "Reach" && i === 272)
        assert.ok(xpos[3 * rig.bodies.Lhand + 1] > 1.8);
    }
  }
  console.log({
    degreesPastSoftLimit: error,
    maxAnchorDriftMm: drift * 1000,
    contacts,
  });
  assert.ok(error < 1);
  assert.ok(drift < 0.001);
  assert.ok(contacts > 0);
  for (const strength of [0.35, 1.6]) {
    for (const damping of [0.5, 1.8]) {
      rig.reset();
      for (let i = 0; i < 2400; i++) {
        rig.target(
          study(
            ["Guard", "Reach", "Squat", "Rest"][Math.floor(i / 150) % 4],
            i * dt,
          ),
        );
        rig.step(strength, damping);
        assert.ok(rig.effort <= 1 && rig.data.qpos.every(Number.isFinite));
      }
      assert.ok(rig.data.time > 9.99);
    }
  }
  const w = Array.from({ length: 33 }, () => ({
    x: 0,
    y: 0,
    z: 0,
    visibility: 1,
  }));
  for (const [i, x, y] of [
    [11, 0.2, 0],
    [12, -0.2, 0],
    [13, 0.2, -0.2],
    [15, 0.2, -0.4],
    [14, -0.2, 0.2],
    [16, -0.2, 0.4],
    [23, 0.1, 0.5],
    [24, -0.1, 0.5],
  ])
    Object.assign(w[i], { x, y });
  assert.ok(retarget(w, false).Llift > 170);
  assert.equal(retarget(w, false).Llift, retarget(w, true).Rlift);
  // One hip abducts and one knee bends. The opposite leg must stay
  // independent, including when the preview is mirrored.
  rig.setTracking(true);
  assert.deepEqual([...rig.data.eq_active], [0, 0]);
  const place = (id, x, y, z = 0) => Object.assign(w[id], { x, y, z });
  place(25, 0.405, 0.805);
  place(27, 0.705, 1.105);
  place(26, -0.1, 0.93);
  place(28, -0.1, 1.35);
  const ankle = (side, axis) =>
    rig.data.xpos[3 * rig.bodies[side + "ankle"] + axis];
  const settle = (mirrored) => {
    rig.target(retarget(w, mirrored));
    for (let i = 0; i < 360; i++) rig.step(1.6, 0.52);
  };
  for (const mirror of [false, true]) {
    settle(mirror);
    const high = mirror ? "R" : "L",
      low = mirror ? "L" : "R";
    assert.ok(ankle("L", 0) - ankle("R", 0) > 0.69);
    assert.ok(ankle(high, 1) - ankle(low, 1) > 0.16);
  }
  place(25, 0.1, 0.5, -0.43);
  place(27, 0.1, 0.91, -0.43);
  settle(false);
  assert.ok(rig.data.qpos[rig.index.Lknee] > 60 * rad);
  assert.ok(rig.data.qpos[rig.index.Rknee] < 5 * rad);
  const prev = retarget(w, false);
  w[27].visibility = 0;
  assert.ok(retarget(w, false, prev).Lknee < prev.Lknee);
  rig.setTracking(false);
  assert.deepEqual([...rig.data.eq_active], [1, 1]);
  assert.ok(Math.abs(ankle("L", 0) - 0.157) < 1e-5);
  w[11].visibility = 0;
  assert.ok(retarget(w, false));
  w.forEach((pt) => (pt.visibility = 0));
  assert.equal(retarget(w, false), null);
  rig.target(rest);
} finally {
  rig.dispose();
}

import { solveInput } from "./input.js";
import { Matrix4 } from "three";
const face = {
  matrix: new Matrix4().makeRotationY(0.3).toArray(),
  scores: { jawOpen: 0.68, eyeBlinkLeft: 0.95, mouthSmileRight: 0.7 },
};
const head = solveInput({ face }, false, rest);
assert.equal(head.label, "Face tracked");
assert.equal(head.p.jaw, 0.68);
assert.ok(head.p.look > 15 && head.p.blinkL > 0.9);
const reversed = solveInput({ face }, true, rest);
assert.equal(reversed.p.look, -head.p.look);
assert.equal(reversed.p.blinkR, head.p.blinkL);
const body = Array.from({ length: 33 }, (_, i) => ({
  x: i % 2 ? 0.3 : -0.3,
  y: 0,
  z: 0,
  visibility: 1,
}));
const image = body.map((_, i) => ({
  x: i % 2 ? 0.7 : 0.3,
  y: i >= 23 ? 1.3 : 0.5,
  visibility: 1,
}));
const cropped = solveInput({ pose: body, image, aspect: 1 }, false, rest);
assert.equal(cropped.label, "Shoulders tracked");
assert.equal(cropped.travel, false);
assert.equal(cropped.p.Lknee, 0);
assert.equal(solveInput({}, true, rest), null);
console.log(
  "Face-only, mirrored expression and cropped shoulder inputs passed",
);

import { channels, calibratedFace, morphWeight } from "./channels.js";
import { settings } from "./controls.js";
assert.equal(new Set(channels).size, 51);
const expressions = {
  ...face,
  scores: {
    eyeLookInLeft: 0.45,
    mouthLeft: 0.3,
    browOuterUpRight: 0.6,
    jawOpen: 0.75,
  },
};
const calibrated = calibratedFace(expressions, {
  jawOpen: 0.5,
  mouthLeft: 0.3,
});
assert.equal(calibrated.scores.jawOpen, 0.5);
assert.equal(calibrated.scores.mouthLeft, 0);
assert.equal(expressions.scores.jawOpen, 0.75);
const swapped = solveInput({ face: expressions }, true, rest);
assert.equal(swapped.p.face_eyeLookInRight, 0.45);
assert.equal(swapped.p.face_mouthRight, 0.3);
assert.equal(swapped.p.face_browOuterUpLeft, 0.6);
assert.equal(
  morphWeight(swapped.p, "eyeLookInRight", { ...settings, gaze: 0 }),
  0,
);
assert.ok(morphWeight(swapped.p, "jawOpen", settings) > 0.7);
assert.ok(
  channels.every(
    (k) =>
      Number.isFinite(swapped.p["face_" + k]) &&
      swapped.confidence["face_" + k] === 1,
  ),
);
console.log(
  "All 51 facial channels, eye direction, asymmetric mirroring and neutral reference passed",
);

// A continuous world turn crosses +/-180 repeatedly without winding up
// the spine. The physics hinge must follow in both mirror modes.
{
  const spin = puppet(await load());
  spin.setTracking(true);
  try {
    for (const mirror of [false, true]) {
      spin.reset();
      let current = rest;
      for (let degrees = 0; degrees <= 1080; degrees += 10) {
        const w = Array.from({ length: 33 }, () => ({
          x: 0,
          y: 0,
          z: 0,
          visibility: 0,
        }));
        for (const k of [11, 12, 23, 24]) {
          const angle = (degrees + (k < 23 ? 18 : 0)) * rad;
          const side = k % 2 ? 0.14 : -0.14;
          w[k] = {
            x: side * Math.cos(angle),
            z: side * Math.sin(angle),
            y: k < 23 ? -0.4 : 0,
            visibility: 1,
          };
        }
        current = retarget(w, mirror, current);
        const sign = mirror ? -1 : 1;
        assert.ok(Math.abs(current.pelvisYaw - sign * degrees) < 0.001);
        assert.ok(Math.abs(current.turn - sign * 18) < 0.001);
        spin.target(current);
        for (let i = 0; i < 6; i++) spin.step();
        const yaw = spin.data.qpos[spin.index.pelvisYaw] / rad;
        assert.ok(Math.abs(yaw - current.pelvisYaw) < 85);
      }
      for (let i = 0; i < 240; i++) spin.step();
      assert.ok(
        Math.abs(
          spin.data.qpos[spin.index.pelvisYaw] / rad - current.pelvisYaw,
        ) < 1,
      );
    }
  } finally {
    spin.dispose();
  }
}
console.log(
  "Three full revolutions with independent torso twist and mirroring passed",
);

// A 2:1 image with a subject right of center. Mirroring reverses the
// horizontal offset and keeps world scale and vertical alignment intact.
{
  const { fitReference } = await import("./reference.js");
  const { Vector3 } = await import("three");
  const points = [],
    image = [];
  for (const [i, j, x, y] of [
    [11, 12, 0.2, 1.5],
    [12, 40, -0.2, 1.5],
    [23, 67, 0.1, 1],
    [24, 72, -0.1, 1],
  ]) {
    image[i] = { x: 0.75 + x / 4, y: 1 - y / 2, visibility: 1 };
    points[j] = new Vector3(x, y, 0);
  }
  for (const mirror of [false, true]) {
    const fit = fitReference({ image }, points, [], 2, mirror, false);
    assert.ok(Math.abs(fit.height - 2) < 1e-6);
    assert.ok(fit.center.distanceTo(new Vector3(mirror ? 1 : -1, 1, 0)) < 1e-6);
  }
  image[11].visibility = 0;
  assert.equal(fitReference({ image }, points, [], 2, false, false), null);
}

// MediaPipe can report zero visibility on every hand point, unlike body points.
{
  const { referenceGuides } = await import("./reference-guides.js");
  const { Group } = await import("three");
  const plane = new Group();
  const update = referenceGuides(plane);
  const points = Array.from({ length: 21 }, () => ({
    x: 0.25,
    y: 0.6,
    visibility: 0,
  }));
  const data = { hands: [{ points }], image: Array(33).fill(points[0]) };
  for (const mirror of [true, false]) {
    update({ data, mirror, landmarks: true, skeleton: true });
    const visible = plane.children.filter((m) => m.visible);
    assert.equal(visible.length, 2);
    const dots = visible.find((m) => m.isPoints).geometry;
    assert.equal(dots.drawRange.count, 21);
    assert.equal(dots.attributes.position.getX(0), mirror ? 0.25 : -0.25);
  }
  update({ data: null, mirror: false, landmarks: true, skeleton: true });
  assert.ok(plane.children.every((m) => !m.visible));
}

{
  const { alignmentFilter } = await import("./reference.js");
  const { Vector3 } = await import("three");
  const fit = alignmentFilter();
  const goal = (x) => ({
    center: new Vector3(x, 0, 0),
    anchor: new Vector3(),
    height: x + 1,
  });
  const frame = {};
  for (let i = 0; i < 30; i++) fit("fixed", frame, goal(20), 1 / 60, false);
  for (let i = 0; i < 6; i++) fit("fixed", {}, goal(2), 1 / 60, false);
  assert.equal(fit("fixed", {}, goal(8), 0, true).height, 3);
  assert.equal(fit("adaptive", {}, goal(4), 0, true).center.x, 2);
  for (let i = 0; i < 8; i++)
    assert.equal(fit("adaptive", {}, goal(4), 1 / 60, false).center.x, 2);
  const adapted = Array.from({ length: 45 }, () =>
    fit("adaptive", {}, goal(4), 1 / 60, false),
  ).at(-1);
  assert.ok(adapted.center.x > 2 && adapted.center.x < 4);
  assert.equal(fit("follow", {}, goal(7), 0, true).center.x, 7);
  assert.equal(fit("fixed", {}, goal(8), 0, true).center.x, 7);
  const paused = alignmentFilter();
  paused("fixed", {}, goal(1), 0, true);
  assert.equal(paused("fixed", {}, goal(9), 1 / 30, false).center.x, 1);
}

// Off-center calibration pivot, known alignment and a weak outlier.
{
  const { matchAdjustments } = await import("./reference.js");
  const { Vector3 } = await import("three");
  const base = {
    height: 2,
    center: new Vector3(1, 1, 0),
    anchor: new Vector3(0, 1, 0),
  };
  const pairs = [-0.4, 0, 0.4].map((v) => ({
    u: 0,
    v,
    target: new Vector3(1.45, 0.9 + v * 2.5, 0),
    weight: 1,
  }));
  const result = matchAdjustments(base, pairs);
  assert.ok(Math.abs(result.planeX - 10) < 1e-6);
  assert.ok(Math.abs(result.planeY + 5) < 1e-6);
  assert.ok(Math.abs(result.planeScale - 125) < 1e-6);
  assert.equal(matchAdjustments(base, [pairs[0], pairs[0]]), null);
  pairs.push({ u: 0, v: 0, weight: 0.25, target: new Vector3(3, 1, 0) });
  assert.ok(Math.abs(matchAdjustments(base, pairs).planeX - 10) < 1);
}
