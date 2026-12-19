import { Vector3 as V, Quaternion as Q, Euler, Matrix3 } from "three";
import { clamp, rad, sides } from "./rig.js";

// MediaPipe indices in image order and SOMA pad centres in millimetres
// relative to the neck pivot. Include clearance for the fingertip.
const anchors = [
  [127, 356, 79, 192, 103],
  [234, 454, 82, 170, 91],
  [93, 323, 77, 150, 106],
  [132, 361, 74, 130, 103],
  [58, 288, 70, 110, 91],
  [172, 397, 57, 93, 101],
  [70, 300, 56, 215, 133],
  [105, 334, 32, 216, 145],
  [33, 263, 49, 191, 137],
  [133, 362, 17, 191, 148],
  [50, 280, 46, 157, 145],
  [61, 291, 26, 121, 154],
  [10, 10, 0, 252, 139],
  [168, 168, 0, 187, 157],
  [1, 1, 0, 151, 181],
  [13, 13, 0, 123, 163],
  [17, 17, 0, 114, 161],
  [18, 18, 0, 106, 158],
  [200, 200, 0, 98, 156],
  [199, 199, 0, 91, 155],
  [152, 152, 0, 80, 149],
];
const rotation = (x, y, z) =>
  new Q().setFromEuler(new Euler(x * rad, y * rad, z * rad, "YZX"));
export function faceContact(solved, data, j, mirror, prior) {
  const { face, measurement, aspect, height } = data;
  const m = face?.mesh,
    hand = solved.matched?.[j],
    s = sides[j],
    p = solved.p;
  if (
    !m ||
    !hand ||
    !(measurement?.quality > 0.45) ||
    measurement.pixels < 38 ||
    solved.states[j] !== "21 points" ||
    hand.quality < 0.65 ||
    hand.size < 32 ||
    !(solved.confidence[s + "lift"] > 0.25) ||
    data.time - data.handTime > 120
  )
    return;
  const scale = height / measurement.pixels;
  let best = 0.34,
    result;
  for (let k = 0; k < 5; k++) {
    const a = hand.points[4 * k + 4];
    if (
      !(p[s + "finger" + k + "Trust"] > 0.7) ||
      a.x <= 0 ||
      a.x >= 1 ||
      a.y <= 0 ||
      a.y >= 1
    )
      continue;
    let nearest = Infinity,
      total = 0;
    const goal = new V();
    for (const [left, right, x, y, z] of anchors) {
      for (const sign of x ? [-1, 1] : [1]) {
        const id = sign === 1 ? right : left;
        const d =
          Math.hypot((a.x - m[3 * id]) * aspect, a.y - m[3 * id + 1]) * scale;
        if (!(d < 0.58)) continue;
        nearest = Math.min(nearest, d);
        const w = Math.exp((-d * d) / 0.044);
        goal.addScaledVector(new V((mirror ? -sign : sign) * x, y, z), w);
        total += w;
      }
    }
    // Prefer extended fingers over folded ones overlapping the jaw in projection.
    const score =
      nearest + 0.12 * p[s + "finger" + k] - (prior === k ? 0.07 : 0);
    if (score >= best || !total) continue;
    best = score;
    goal
      .multiplyScalar(0.001 / total)
      .applyQuaternion(rotation(p.nod, p.look, p.tilt))
      .add(new V(0, 0.408, -0.009))
      .applyQuaternion(rotation(p.bend, p.turn, p.lean));
    result = {
      digit: k,
      goal,
      weight:
        clamp((0.34 - nearest) / 0.16, 0, 1) *
        hand.quality *
        measurement.quality,
    };
  }
  return result;
}

// Damped least squares in task space. Differentiate through shoulder
// limits and wrist alignment so the elbow can yield to the fingertip.
export function fitFace(p, c, j, contact, endpoint) {
  const { goal, digit, weight } = contact;
  const original = { ...p },
    q = { ...p };
  const keys = ["lift", "sweep", "roll", "curl"].map((key) => sides[j] + key);
  const tip = () => endpoint(q, c, j, digit).tip;
  let best = Infinity,
    amount = weight;
  for (let step = 0; step < 8; step++) {
    const current = tip(),
      gap = goal.clone().sub(current),
      distance = gap.length();
    if (!Number.isFinite(distance) || distance >= best) break;
    if (!step) amount *= clamp((0.34 - distance) / 0.12, 0, 1);
    if (!amount) break;
    best = distance;
    for (const key of keys)
      p[key] = original[key] + amount * (q[key] - original[key]);
    if (distance < 0.003) break;
    const columns = keys.map((key) => {
      const old = q[key],
        delta = key.endsWith("curl") ? -1 : 1;
      q[key] = old + delta;
      const column = tip()
        .sub(current)
        .multiplyScalar(1 / (delta * rad));
      q[key] = old;
      return column;
    });
    const normal = new Matrix3().multiplyScalar(0.0064);
    for (const v of columns)
      for (let a = 0; a < 3; a++)
        for (let b = 0; b < 3; b++)
          normal.elements[3 * a + b] += v.getComponent(a) * v.getComponent(b);
    gap.applyMatrix3(normal.invert());
    for (const [i, key] of keys.entries()) {
      q[key] = clamp(
        q[key] + clamp(columns[i].dot(gap) / rad, -9, 9),
        original[key] - 32,
        original[key] + 32,
      );
      if (i === 3) q[key] = clamp(q[key], 1, 145);
    }
  }
}
