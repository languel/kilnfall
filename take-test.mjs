import assert from "node:assert/strict";
import { Take, framing, limit } from "./take.js";

const take = new Take();
const frame = (time) => ({
  time,
  hands: [],
  image: [
    { x: 0.3, y: 0.2 },
    { x: 0.55, y: 0.8 },
    { x: 0.01, y: 0.02, visibility: 0.2 },
  ],
});
take.append(frame(200));
take.append(frame(450));
assert.equal(take.ready, false);
take.lastTime = null;
take.append(frame(4000));
take.append(frame(4250));
assert.ok(take.duration < 0.54 && take.ready);
assert.equal(take.read(0).time, 200);
assert.equal(take.read(0.2), undefined);
assert.equal(take.read(0.25).time, 450);
assert.equal(take.read(0.3).time, 4000);
assert.equal(take.read(0.6).time, 4250);
assert.equal(take.read(1), undefined);
take.cursor = 0;
assert.equal(take.read(0).time, 200);
assert.ok(Math.abs(framing(take.frames).height - 0.6) < 1e-6);
assert.equal(take.append(frame(17000)), true);
assert.equal(take.duration, limit);
take.clear();
assert.equal(take.duration, 0);
assert.equal(take.read(1), undefined);
console.log(
  "Take timing, pause, bounds, rewind, automatic stop and clear passed",
);
