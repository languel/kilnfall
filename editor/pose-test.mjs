import assert from "node:assert/strict";
import * as T from "three";
import { keyPose, poseAt, move } from "./pose.js";
const actor = new T.Group();
actor.userData.kilnfall = { takes: [], clocks: {} };
const doc = { fps: 30, frameEnd: 150, clips: [] };
const base = Array.from({ length: 77 }, () => [0, 0, 0, 0, 0, 0, 1]).flat();
const point = (a, i) => new T.Vector3().fromArray(a, 7 * i);
for (const end of [14, 42, 69, 74]) {
  const sample = base.slice();
  new T.Vector3(0, 0.7, 0).toArray(sample, 7 * (end - 2));
  new T.Vector3(0, 0.4, 0.05).toArray(sample, 7 * (end - 1));
  new T.Vector3(0, 0.1, 0).toArray(sample, 7 * end);
  const target = new T.Vector3(0.35, 0.59, 0.1);
  const next = move(sample, end, target);
  assert.ok(point(next, end).distanceTo(target) < 1e-6);
  const frames = [
    { at: 0, sample },
    { at: 1, sample: next },
  ];
  const halfway = poseAt({
    takes: [{ id: "a", frames, manual: true }],
    clocks: { a: 0.5 },
  }).sample;
  for (const result of [
    next,
    halfway,
    move(sample, end, new T.Vector3(4, 5, 6)),
  ]) {
    for (const j of [end - 2, end - 1]) {
      const distance = (a) => point(a, j).distanceTo(point(a, j + 1));
      assert.ok(Math.abs(distance(result) - distance(sample)) < 1e-6);
    }
  }
}
const look = { sample: base, character: "soma", color: "#123456" };
const first = keyPose(T, actor, doc, 1, look);
actor.userData.kilnfall = first.data;
const second = keyPose(T, actor, first.doc, 0.5, look);
actor.userData.kilnfall = second.data;
const replace = keyPose(T, actor, second.doc, 0.5, look);
assert.equal(replace.doc.clips.length, 1);
assert.equal(replace.doc.clips[0].start, 0.5);
assert.deepEqual(
  replace.doc.clips[0].tracks[0].keys.map((k) => k.time),
  [0, 0.5],
);
console.log(
  "Two-link reach, limb lengths, pose insertion and replacement passed",
);
