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
