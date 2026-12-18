import assert from "node:assert/strict";
import { idleMotion } from "./idle.js";
import { rest } from "./rig.js";

const idle = idleMotion();
const source = {
  ...rest,
  Llift: 100,
  Rlift: 86,
  Lcurl: 90,
  look: 32,
  Lknee: 64,
  pelvisYaw: 240,
  jaw: 0.8,
};
idle.observe(source, { Llift: 1, Rlift: 1, Lcurl: 1, Lknee: 1 }, true);
assert.deepEqual(idle.step(source, 0.1), source);
const partial = { ...source, Llift: 1, look: -10 };
for (let i = 0; i < 50; i++) {
  idle.observe(partial, { Llift: 0.05, Rlift: 0.9, look: 0.9 }, false);
  idle.step(partial, 0.05);
}
const frame = { ...idle.step(partial, 0) };
assert.equal(frame.look, -10);
assert.equal(frame.Rlift, 86);
assert.ok(Math.abs(frame.Llift - rest.Llift) < 1);
assert.equal(frame.Lknee, rest.Lknee);
assert.equal(frame.pelvisYaw, 240);
assert.equal(frame.jaw, 0);
assert.deepEqual(idle.step(partial, 0), frame);
let peak = 0;
for (let i = 0; i < 100; i++) {
  const p = idle.step(partial, 0.025);
  const lab = {
    solved: {
      face_eyeBlinkLeft: 0.7,
      face_eyeBlinkRight: 0,
      face_jawOpen: 0.6,
    },
  };
  idle.applyFace(lab);
  assert.equal(lab.solved.face_eyeBlinkLeft, lab.solved.face_eyeBlinkRight);
  assert.equal(lab.solved.face_jawOpen, 0);
  peak = Math.max(peak, p.blinkL);
}
assert.ok(peak > 0.9);
assert.notEqual(idle.step(partial, 0).nod, frame.nod);
idle.observe(source, { Llift: 0.95 }, true);
assert.ok(idle.step(source, 0.01).Llift < 20);
assert.equal(idle.step(source, 0.16).Llift, 100);
idle.reset();
assert.equal(idle.step(rest, 2, true).bend, 0);
console.log(
  "Partial loss, grounded idle, paired blinks, hold and reacquisition passed",
);
idle.reset();
idle.observe(source, {}, true, { measurement: { pixels: 140 } });
const image = [];
image[7] = { x: 0.52, y: 0.4 };
image[8] = { x: 0.48, y: 0.4 };
idle.observe(rest, { look: 0.9, turn: 0.9 }, false, {
  image,
  aspect: 1.3,
  height: 480,
});
assert.ok(
  idle.step(rest, 0.04).jaw < 0.02,
  "release a close-up expression across a cut",
);
