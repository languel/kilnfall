import {
  measureDigits,
  digitRotations,
  palmFrame,
  fingerKeys,
} from "./digits.js";
import { Vector3 as V, Quaternion as Q } from "three";
import { rad, clamp, sides } from "./rig.js";

const vec = (v, mirror) => new V(mirror ? -v.x : v.x, -v.y, -v.z);
const vertical = new V(0, 1, 0);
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
// Store unmirrored hand observations per anatomical source side. A reflected
// rotation axis changes its y/z signs, a reflected direction changes x.
export function handSign(key) {
  return ["swingy", "swingz", "acrossx"].includes(key) ? -1 : 1;
}
const handKeys = [
  ...fingerKeys,
  "finger0",
  "finger1",
  "finger2",
  "finger3",
  "finger4",
  "swingx",
  "swingy",
  "swingz",
  "acrossx",
  "acrossy",
  "acrossz",
  "confidence",
];
export function handTargets(p, w, found, mirror, history, poseOnly = false) {
  // Store wrist axes in the performer's frame. During occlusion the
  // cached palm should turn with the pelvis, even across a full spin.
  const localYaw = (mirror ? 1 : -1) * p.pelvisYaw * rad;
  return sides.map((s, j) => {
    const i = mirror ? 1 - j : j;
    const memory = (history[i] ??= {});
    const get = (k) => vec(w[k + i], false);
    const valid = (...ids) => ids.every((k) => w?.[k + i].visibility > 0.5);
    const hand = found[i];
    let state = "waiting",
      palm;
    let last = memory.digits;
    if (hand && !poseOnly && hand.quality >= 0.26) {
      const h = hand.world.map((v) => vec(v, false));
      const angles = measureDigits(h, i ? -1 : 1, hand.points);
      const usable = angles.filter((a) => a && a.Trust >= 0.55).length;
      if (usable >= 2) {
        const strength = ratio((hand.quality - 0.24) / 0.64);
        const next = {
          ...last,
          confidence: last
            ? last.confidence + (strength - last.confidence) * 0.4
            : strength,
        };
        const coarse = curls(h);
        for (const [k, values] of angles.entries()) {
          const name = "finger" + k;
          if (!values || values.Trust < 0.55) continue;
          // Partial or small detections can update a good pose slowly, but
          // must never erase a reliable joint with an occluded fingertip.
          const alpha = last
            ? ratio((hand.quality - 0.22) / 0.5) * values.Trust
            : 1;
          if (last && hand.quality < 0.42 && memory.bestQuality > 0.7) continue;
          const set = (key, v) => {
            next[key] = key in next ? next[key] + (v - next[key]) * alpha : v;
          };
          set(name, coarse[k]);
          for (const part of ["Base", "Middle", "Tip", "Spread"])
            set(name + part, values[part]);
          set(name + "Trust", values.Trust * strength);
        }
        if (!last || hand.quality >= 0.42 || memory.bestQuality <= 0.7) {
          const across = h[5]
            .clone()
            .sub(h[17])
            .normalize()
            .applyAxisAngle(vertical, localYaw);
          for (const k of ["x", "y", "z"])
            next["across" + k] = across[k] * next.confidence;
          palm = h[9].clone().sub(h[0]);
          memory.bestQuality = hand.quality;
          last = memory.digits = next;
          state = "21 points";
        }
      }
    } else if (poseOnly && valid(13, 15, 17, 19)) {
      const length = get(15).distanceTo(get(13));
      palm = get(17).add(get(19)).multiplyScalar(0.5).sub(get(15));
      if (length > 0.08 && palm.length() > 0.02) {
        const bend = ratio((0.46 - palm.length() / length) / 0.29);
        last = memory.coarse = { confidence: 0.33 };
        for (let k = 0; k < 5; k++) last["finger" + k] = bend;
        state = "body";
      }
    }
    if (poseOnly) last = memory.coarse;
    // Large, coherent body landmarks can steer a wrist while the
    // hand model is absent. Never read individual curls from those points.
    if (
      !palm &&
      !poseOnly &&
      !(last?.confidence > 0.65) &&
      valid(13, 15, 17, 19)
    ) {
      const mid = get(17).add(get(19)).multiplyScalar(0.5).sub(get(15));
      const fore = get(15).sub(get(13));
      if (
        mid.length() > 0.05 &&
        mid.length() < 0.18 &&
        fore.angleTo(mid) < 1.25
      ) {
        last = { ...last };
        const axis = fore
          .clone()
          .cross(mid)
          .applyAxisAngle(vertical, localYaw)
          .normalize()
          .multiplyScalar(Math.min(0.6, fore.angleTo(mid)));
        for (const k of ["x", "y", "z"])
          last["swing" + k] = 0.65 * axis[k] + 0.35 * (last["swing" + k] || 0);
        if (!memory.digits) state = "body";
      }
    }
    if (last && palm && valid(13, 15)) {
      const fore = get(15).sub(get(13)).normalize();
      const angle = fore.angleTo(palm);
      if (angle < 1.45) {
        const swing = new V()
          .crossVectors(fore, palm)
          .applyAxisAngle(vertical, localYaw)
          .normalize()
          .multiplyScalar(Math.min(angle, 0.76) * last.confidence);
        for (const k of ["x", "y", "z"]) last["swing" + k] = swing[k];
      }
    }
    for (const key of handKeys)
      p[s + key] = (last?.[key] ?? 0) * (mirror ? handSign(key) : 1);
    if (last && state === "waiting") state = "held";
    return state;
  });
}
// SOMA skinning matrices are displacements in bind space. Rotate around each
// knuckle after applying the parent's deformation so adjacent joints stay joined.
export function handRig(bind, pelvis = new Q()) {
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
    const neutral = new Q().setFromUnitVectors(direction, axis(-1, 0));
    const vector = (p, name) =>
      new V(...["x", "y", "z"].map((a) => p[s + name + a])).applyQuaternion(
        pelvis,
      );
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
            const open = (c.fan / 100) * (1 - bend);
            // The bind mesh is already curled. Specify absolute joint angles
            // in the palm frame instead of adding a second bend on top.
            q.multiply(
              orient(
                m,
                {
                  Base: rad * bend * 62,
                  Middle: rad * bend * 86,
                  Tip: rad * bend * 54,
                  Spread: rad * open * [0, 17, 4, -9, -22][k],
                },
                "",
              ),
            );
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
