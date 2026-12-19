import { solveTwoLink } from "./two-link.js";
import { Vector3 as V, Quaternion as Q } from "three";
import { clamp, rad } from "./rig.js";

// All limits are animation limits, in the palm frame. Flexed knuckles
// have less lateral freedom. The last hinge follows the middle hinge
// loosely so an extended finger can still have a slightly curved tip.
export function limitDigit(k, a) {
  const base = clamp(a.Base, (k ? -10 : 4) * rad, (k ? 82 : 69) * rad);
  const middle = clamp(a.Middle, 0, (k ? 100 : 58) * rad);
  const tip = clamp(
    a.Tip,
    0,
    Math.min(
      k ? 70 * rad : 68 * rad,
      k ? middle * 0.82 + 13 * rad : middle + 39 * rad,
      (k ? 218 : 164) * rad - base - middle,
    ),
  );
  const freedom = 1 - 0.68 * clamp(base / (80 * rad), 0, 1);
  const spread = k
    ? clamp(
        a.Spread,
        [0, -8, -11, -15, -27][k] * rad * freedom,
        [0, 25, 12, 9, 6][k] * rad * freedom,
      )
    : clamp(a.Spread, (16 - 17 * base) * rad, 58 * rad);
  return { Base: base, Middle: middle, Tip: tip, Spread: spread };
}

// Squared minimum separation between two finite bone axes. Project onto
// the other segment again when the closest point lies beyond an end.
const u = new V(),
  v = new V(),
  w = new V();
export function segmentDistanceSq(a, b, c, d, closest, normal) {
  u.subVectors(b, a);
  v.subVectors(d, c);
  w.subVectors(a, c);
  const uu = u.lengthSq(),
    vv = v.lengthSq(),
    uv = u.dot(v),
    uw = u.dot(w),
    vw = v.dot(w);
  const det = uu * vv - uv * uv;
  let s = det > 1e-15 ? clamp((uv * vw - vv * uw) / det, 0, 1) : 0;
  const t = vv ? clamp((vw + s * uv) / vv, 0, 1) : 0;
  if (uu) s = clamp((t * uv - uw) / uu, 0, 1);
  if (closest) closest.copy(a).addScaledVector(u, s);
  w.addScaledVector(u, s).addScaledVector(v, -t);
  if (normal) normal.copy(w);
  return w.lengthSq();
}

const chainsRadius = (k, m) =>
  (0.009 - 0.001 * m) * (k === 0 ? 1.18 : k === 4 ? 0.84 : 1);
const bases = [1, 6, 11, 16, 21];
// Capsule clearance in metres, tapered toward the fingertips. Allow
// soft tissue contact and exclude the shared web at the thumb root.
export function handContacts(bind, wrist) {
  const chains = bases.map((base, k) => {
    const start = wrist + base;
    const points = bind.slice(start, start + 4).map((p) => p.clone());
    const links = points.slice(1).map((p, m) => p.clone().sub(points[m]));
    const radius = [0, 1, 2].map((m) => chainsRadius(k, m));
    return { points, links, radius };
  });
  const palm = [6, 11, 16, 21].map((i) =>
    [0.23, 0.83].map((t) => bind[wrist].clone().lerp(bind[wrist + i], t)),
  );
  const q = new Q();
  const source = chains.map(() => [new Q(), new Q(), new Q()]);
  const release = [0, 0, 0, 0, 0];
  const collide = [0, 0, 0, 0, 0];
  // Search from the requested rotations toward an open reference pose
  // only on colliding chains. Forward kinematics uses actual SOMA lengths.
  return (rotations, open, strength) => {
    if (!strength) return;
    release.fill(0);
    for (let k = 0; k < 5; k++)
      for (let m = 0; m < 3; m++) source[k][m].copy(rotations[k][m]);
    for (let pass = 0; pass < 9; pass++) {
      for (const [k, { points, links }] of chains.entries()) {
        q.identity();
        for (let m = 0; m < 3; m++) {
          const rot = rotations[k][m]
            .copy(source[k][m])
            .slerp(open[k][m], release[k]);
          q.multiply(rot);
          points[m + 1].copy(links[m]).applyQuaternion(q).add(points[m]);
        }
      }
      collide.fill(0);
      for (let k = 0; k < 5; k++) {
        const a = chains[k];
        for (let i = k ? 0 : 1; i < 3; i++) {
          const p = a.points[i],
            end = a.points[i + 1];
          if (i === 2)
            for (const [root, knuckle] of palm) {
              const r = 0.011 + a.radius[i];
              const d2 = segmentDistanceSq(p, end, root, knuckle);
              if (d2 < r * r)
                collide[k] = Math.max(collide[k], 1 - d2 / (r * r));
            }
          for (let j = k + 1; j < 5; j++) {
            const b = chains[j];
            for (let l = 0; l < 3; l++) {
              const r = (a.radius[i] + b.radius[l]) * 0.93;
              const d2 = segmentDistanceSq(
                p,
                end,
                b.points[l],
                b.points[l + 1],
              );
              if (d2 < r * r) {
                const depth = 1 - d2 / (r * r);
                collide[k] = Math.max(collide[k], depth);
                collide[j] = Math.max(collide[j], depth);
              }
            }
          }
        }
      }
      if (!collide.some(Boolean)) break;
      for (let k = 0; k < 5; k++)
        if (collide[k])
          release[k] = Math.min(
            strength,
            release[k] + strength * collide[k] * 0.22,
          );
    }
  };
}

// The proxy capsule in MuJoCo is narrower than the visible rib cage.
// Solve in the torso frame, where +Z is forward even during a full turn.
function chestLift(p, radius) {
  // Rounded front shell in metres, widening from the waist to the ribs.
  const half = 0.022 + 0.033 * clamp((p.y - 0.08) / 0.15, 0, 1);
  const dx = Math.max(0, Math.abs(p.x) - half);
  const dy = p.y - clamp(p.y, 0.01, 0.265);
  const r = 0.118 + radius;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r * r || p.z >= r || p.z <= -0.05) return 0;
  // Fade at the sides and back so a resting arm or a reach behind the
  // back doesn't get pulled around the front of the character.
  const z = Math.sqrt(r * r - d2);
  return (
    Math.max(0, z - p.z) *
    clamp(z / 0.065, 0, 1) *
    clamp((p.z + 0.05) / 0.07, 0, 1)
  );
}

export function clearChest(bind, bones, points, torso, wrist, strength) {
  const inv = torso.q.clone().invert();
  const local = (p) => p.clone().sub(torso.p).applyQuaternion(inv);
  const start = local(points[wrist]);
  if (
    start.y < -0.34 ||
    start.y > 0.65 ||
    Math.abs(start.x) > 0.48 ||
    start.z > 0.43
  )
    return;
  const elbow = local(points[wrist - 1]);
  const sample = new V();
  let lift = chestLift(start, 0.033);
  function forearmLift() {
    let depth = 0;
    for (const t of [0.2, 0.4, 0.6, 0.8]) {
      sample.lerpVectors(start, elbow, t);
      depth = Math.max(depth, chestLift(sample, 0.033 + 0.012 * t));
    }
    return depth;
  }
  lift = Math.max(lift, forearmLift());
  for (const base of bases) {
    for (let i = 0; i < 4; i++) {
      sample
        .copy(points[wrist + base + i])
        .sub(torso.p)
        .applyQuaternion(inv);
      lift = Math.max(lift, chestLift(sample, i ? 0.009 : 0.018));
      if (!i) lift = Math.max(lift, chestLift(sample.lerp(start, 0.5), 0.024));
    }
  }
  if (lift < 0.0001) return;
  const pivot = points[wrist].clone();
  const forward = new V(0, 0, 1).applyQuaternion(torso.q);
  const segment = (i) => ({ p: points[i], q: bones[i].quaternion });
  const shoulder = segment(wrist - 2),
    joint = segment(wrist - 1),
    hand = segment(wrist);
  const target = pivot.clone();
  // The elbow follows only part of the wrist displacement. Recheck the
  // sleeve after IK, bounding additional travel for unreachable poses.
  const limit = lift + 0.025;
  for (let pass = 0; pass < 4; pass++) {
    target.copy(pivot).addScaledVector(forward, lift * strength);
    solveTwoLink(shoulder, joint, hand, target);
    if (lift >= limit) break;
    start.copy(hand.p).sub(torso.p).applyQuaternion(inv);
    elbow.copy(joint.p).sub(torso.p).applyQuaternion(inv);
    const residual = forearmLift();
    if (residual < 0.0001) break;
    lift = Math.min(limit, lift + residual);
  }
  for (let i = wrist - 2; i < wrist; i++)
    bones[i].position
      .copy(bind[i])
      .applyQuaternion(bones[i].quaternion)
      .negate()
      .add(points[i]);
  // Translate the whole articulated hand together, retaining its grasp.
  const shift = points[wrist].clone().sub(pivot);
  for (let i = wrist; i <= wrist + 24; i++) {
    if (i !== wrist) points[i].add(shift);
    bones[i].position.add(shift);
  }
}

// MuJoCo carries a rigid palm proxy on each forearm. Check the actual
// skinned finger chains after wrist rotation as well. Rotate the whole
// hand about its wrist, preserving finger lengths and grasp shape.
export function handClearance(bind) {
  const closest = new V(),
    normal = new V(),
    arm = new V(),
    push = new V(),
    rotation = new Q(),
    axis = new V();
  const fingers = bases.flatMap((base, k) =>
    [0, 1, 2].map((m) => [base + m, chainsRadius(k, m)]),
  );
  const chestA = new V(),
    chestB = new V(),
    skull = new V();
  function local(point, body, y, z = 0) {
    return point.set(0, y, z).applyQuaternion(body.q).add(body.p);
  }
  return (bones, points, frame, strength) => {
    if (!strength) return;
    for (const wrist of [14, 42])
      clearChest(bind, bones, points, frame.torso, wrist, strength);
    local(chestA, frame.torso, 0.06);
    local(chestB, frame.torso, 0.275);
    local(skull, frame.head, 0.17, 0.04);
    for (const wrist of [14, 42]) {
      const other = 56 - wrist,
        pivot = points[wrist];
      const nearby = pivot.distanceToSquared(points[other]) < 0.41 ** 2;
      let weight = 0;
      push.set(0, 0, 0);
      function check(a, b, c, d, r) {
        const d2 = segmentDistanceSq(a, b, c, d, closest, normal);
        if (d2 >= r * r || d2 < 1e-12) return;
        const depth = r - Math.sqrt(d2);
        arm.subVectors(closest, pivot);
        // Project the separation impulse onto rotation about the wrist.
        const scale = depth / (Math.sqrt(d2) * Math.max(0.004, arm.lengthSq()));
        push.addScaledVector(arm.cross(normal), scale * depth);
        weight += depth;
      }
      for (const [i, r] of fingers) {
        const a = points[wrist + i],
          b = points[wrist + i + 1];
        check(a, b, chestA, chestB, 0.122 + r);
        check(a, b, skull, skull, 0.104 + r);
        check(a, b, points[other - 1], points[other], 0.037 + r);
        if (!nearby) continue;
        for (const j of [6, 11, 16, 21])
          check(a, b, points[other], points[other + j], 0.014 + r);
        for (const [j, r2] of fingers)
          check(
            a,
            b,
            points[other + j],
            points[other + j + 1],
            0.93 * (r + r2),
          );
      }
      if (!weight) continue;
      axis.subVectors(pivot, points[wrist - 1]).normalize();
      push.projectOnPlane(axis);
      const angle = Math.min(9 * rad, push.length() / weight) * strength;
      if (angle < 0.0001) continue;
      rotation.setFromAxisAngle(push.normalize(), angle);
      for (let i = wrist; i <= wrist + 24; i++) {
        const bone = bones[i];
        if (i !== wrist)
          points[i].sub(pivot).applyQuaternion(rotation).add(pivot);
        bone.quaternion.premultiply(rotation);
        bone.position
          .copy(bind[i])
          .applyQuaternion(bone.quaternion)
          .negate()
          .add(points[i]);
      }
    }
  };
}
