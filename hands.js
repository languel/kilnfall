import {
  measureDigits,
  digitRotations,
  palmFrame,
  fingerKeys,
} from "./digits.js";
import { Vector3 as V, Quaternion as Q } from "three";
import { rad, clamp, sides } from "./rig.js";

const vec = (v, mirror) => new V(mirror ? -v.x : v.x, -v.y, -v.z);
const ratio = (x) => clamp(x, 0, 1);
export function curls(h) {
  const out = [];
  for (const k of [1, 5, 9, 13, 17]) {
    const dir = (j) => h[j].clone().sub(h[j - 1]);
    const base = h[k].clone().sub(h[0]);
    const bend =
      base.angleTo(dir(k + 1)) * 0.7 +
      dir(k + 1).angleTo(dir(k + 2)) +
      dir(k + 2).angleTo(dir(k + 3)) * 0.55;
    out.push(ratio((bend - 0.18) / (k === 1 ? 1.8 : 2.9)));
  }
  return out;
}
// Match by wrist location, independent of camera mirroring or handedness labels.
export function assignHands(image, hands, aspect) {
  const matches = [],
    used = new Set(),
    pairs = [];
  for (const [j, h] of hands.entries()) {
    for (const i of [0, 1]) {
      const w = image[15 + i];
      if (w.visibility < 0.45) continue;
      const dist = Math.hypot((w.x - h.wrist.x) * aspect, w.y - h.wrist.y);
      if (dist < 0.105) pairs.push({ i, j, dist });
    }
  }
  for (const { i, j } of pairs.sort((a, b) => a.dist - b.dist)) {
    if (!matches[i] && !used.has(j)) {
      matches[i] = hands[j];
      used.add(j);
    }
  }
  return matches;
}
export function handTargets(
  p,
  w,
  image,
  hands,
  aspect,
  mirror,
  found = assignHands(image, hands, aspect),
) {
  sides.forEach((s, j) => {
    const i = mirror ? 1 - j : j;
    const get = (k) => vec(w[k + i], mirror);
    const valid = (...ids) => ids.every((k) => w?.[k + i].visibility > 0.5);
    let palm,
      across,
      weight = 0,
      fingers = [0, 0, 0, 0, 0];
    for (const key of fingerKeys) p[s + key] = 0;
    if (found[i]) {
      const h = found[i].world.map((v) => vec(v, mirror));
      fingers = curls(h);
      const digits = measureDigits(h, j ? -1 : 1, found[i].points);
      digits.forEach((angles, k) => {
        if (!angles) return;
        for (const [key, val] of Object.entries(angles))
          p[s + "finger" + k + key] = val;
      });
      palm = h[9].clone().sub(h[0]);
      across = h[5].clone().sub(h[17]);
      weight = found[i].quality ?? 1;
    } else if (valid(13, 15, 17, 19)) {
      const length = get(15).distanceTo(get(13));
      palm = get(17).add(get(19)).multiplyScalar(0.5).sub(get(15));
      if (length > 0.08 && palm.length() > 0.02) {
        const bend = ratio((0.46 - palm.length() / length) / 0.29);
        fingers.fill(bend);
        weight = 0.33;
      }
    }
    p[s + "confidence"] = weight;
    fingers.forEach((v, k) => (p[s + "finger" + k] = v));
    const swing = new V();
    if (weight && valid(13, 15)) {
      const fore = get(15).sub(get(13)).normalize();
      const angle = fore.angleTo(palm);
      if (angle < 1.45)
        swing
          .crossVectors(fore, palm)
          .normalize()
          .multiplyScalar(Math.min(angle, 0.55) * weight);
    }
    for (const a of ["x", "y", "z"]) {
      p[s + "swing" + a] = swing[a];
      p[s + "across" + a] = across?.normalize()[a] || 0;
    }
  });
}
// SOMA skinning matrices are displacements in bind space. Rotate around each
// knuckle after applying the parent's deformation so adjacent joints stay joined.
export function handRig(bind) {
  const joints = new Map();
  for (const [j, s] of sides.entries()) {
    const wrist = j ? 42 : 14,
      sign = j ? -1 : 1;
    const axis = (a, b) =>
      bind[wrist + b]
        .clone()
        .sub(bind[wrist + a])
        .normalize();
    const direction = axis(0, 11),
      thumbSide = axis(21, 6);
    const normal = direction
      .clone()
      .cross(thumbSide)
      .multiplyScalar(sign)
      .normalize();
    const flex = direction.clone().cross(normal).normalize();
    const neutral = new Q().setFromUnitVectors(direction, axis(-1, 0));
    const vector = (p, name) =>
      new V(...["x", "y", "z"].map((a) => p[s + name + a]));
    joints.set(wrist, (q, p, c) => {
      q.multiply(neutral);
      const swing = vector(p, "swing"),
        amount = (swing.length() * c.wrist) / 100;
      if (amount > 0)
        q.premultiply(new Q().setFromAxisAngle(swing.normalize(), amount));
      const d = direction.clone().applyQuaternion(q);
      const measured = vector(p, "across").projectOnPlane(d);
      if (measured.length() > 0.25) {
        const ref = thumbSide
          .clone()
          .applyQuaternion(q)
          .projectOnPlane(d)
          .normalize();
        const angle = Math.atan2(
          ref.clone().cross(measured).dot(d),
          ref.dot(measured),
        );
        const roll =
          ((clamp(angle, -0.86, 0.86) * c.wrist) / 100) *
          ratio((measured.length() - 0.25) / 0.5);
        q.premultiply(new Q().setFromAxisAngle(d, roll));
      }
    });
    for (const [k, base] of [1, 6, 11, 16, 21].entries()) {
      const orient = digitRotations(
        palmFrame(
          bind[wrist],
          bind[wrist + 6],
          bind[wrist + 11],
          bind[wrist + 21],
          sign,
        ),
        bind.slice(wrist + base, wrist + base + 4),
        k,
      );
      const key = s + "finger" + k;
      for (let m = 0; m < 3; m++) {
        joints.set(wrist + base + m, (q, p, c) => {
          const original = q.clone();
          const mix = (c.gesture / 100) * p[s + "confidence"];
          const bend = ratio(
            (((1 - mix) * c.relax) / 100) * [0.58, 0.68, 0.88, 1.08, 1.24][k] +
              mix * p[s + "finger" + k],
          );
          if (k === 0) {
            // Oppose the thumb across the palm, then flex the two short segments.
            const curlAxis = axis(1, 3)
              .cross(thumbSide.clone().negate())
              .normalize();
            q.multiply(
              new Q().setFromAxisAngle(curlAxis, rad * bend * [24, 18, 17][m]),
            );
          } else {
            const open = (c.fan / 100 - 0.38) * (1 - bend);
            if (!m)
              q.multiply(
                new Q().setFromAxisAngle(
                  normal,
                  rad * sign * open * [0, 17, 4, -9, -22][k],
                ),
              );
            const degrees = bend * [60, 79, 43][m] - [6, 9, 4][m];
            q.multiply(new Q().setFromAxisAngle(flex, rad * degrees));
          }
          const detail = ((c.detail ?? 100) / 100) * mix * p[key + "Trust"];
          if (detail > 0) q.slerp(original.multiply(orient(m, p, key)), detail);
        });
      }
    }
  }
  return (i, b, parent, p, c) => {
    const rotate = joints.get(i);
    if (!rotate) return;
    const pivot = bind[i]
      .clone()
      .applyQuaternion(parent.quaternion)
      .add(parent.position);
    rotate(b.quaternion, p, c);
    b.position.copy(bind[i]).applyQuaternion(b.quaternion).negate().add(pivot);
  };
}
