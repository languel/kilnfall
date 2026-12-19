import { faceContact, fitFace } from "./face-contact.js";
import { Vector3 as V, Quaternion as Q } from "three";
import { armTarget, clamp, rad, sides } from "./rig.js";
import { handRig } from "./hands.js";

const X = new V(1, 0, 0),
  Y = new V(0, 1, 0),
  Z = new V(0, 0, 1);
const turn = (axis, degrees) => new Q().setFromAxisAngle(axis, degrees * rad);
const tips = [4, 8, 12, 16, 20];

// Use a palm-relative distance. Never pair held hands or extrapolated tips.
export function nearTips(solved, aspect, height, previous) {
  const hands = solved.matched;
  if (
    !hands?.[0] ||
    !hands[1] ||
    !solved.states.every((s) => s === "21 points") ||
    !sides.every(
      (s) =>
        solved.confidence[s + "curl"] > 0.46 &&
        solved.confidence[s + "lift"] > 0.46,
    )
  )
    return;
  const size = Math.min(...hands.map((h) => h.size));
  if (
    !(size > 32) ||
    hands.some((h) => h.quality < 0.65 || h.size > size * 1.85)
  )
    return;
  const valid = (v) => v.x > 0 && v.y > 0 && v.x < 1 && v.y < 1;
  let best = 0.62,
    pair;
  for (const i of tips)
    for (const j of tips) {
      const a = hands[0].points[i],
        b = hands[1].points[j];
      if (!valid(a) || !valid(b)) continue;
      if (
        ![i, j].every(
          (id, k) =>
            solved.p[sides[k] + "finger" + (id / 4 - 1) + "Trust"] > 0.7,
        )
      )
        continue;
      const distance =
        (Math.hypot((a.x - b.x) * aspect, a.y - b.y) * height) / size;
      // Prefer the existing contact until another pair is clearly closer.
      const same = previous?.[0] === i / 4 - 1 && previous[1] === j / 4 - 1;
      const score = distance - (same ? 0.14 : 0);
      if (distance < 0.68 && score < best) {
        best = score;
        pair = {
          digits: [i / 4 - 1, j / 4 - 1],
          weight: clamp(((same ? 0.68 : 0.62) - distance) / 0.33, 0, 1),
        };
      }
    }
  return pair;
}

// Predict each fingertip in pelvis space using the same guarded shoulder
// commands and hand rotations as the renderer. No bones are translated.
export function pairSolver(bind) {
  const hands = handRig(bind);
  const fixes = [14, 42].map((i) =>
    new Q().setFromUnitVectors(
      bind[i]
        .clone()
        .sub(bind[i - 1])
        .normalize(),
      new V(0, -1, 0),
    ),
  );
  function endpoint(p, c, j, digit) {
    const s = sides[j],
      sign = j ? -1 : 1,
      wrist = j ? 42 : 14;
    const cmd = {};
    armTarget(cmd, p, s, c);
    const torso = turn(Y, p.turn)
      .multiply(turn(Z, p.lean))
      .multiply(turn(X, p.bend));
    const clav = torso.clone().multiply(turn(Z, sign * cmd[s + "raise"]));
    const shoulder = new V(0.145 * sign, -0.027, -0.055)
      .applyQuaternion(clav)
      .add(new V(0.016 * sign, 0.379, 0.042).applyQuaternion(torso));
    const sweep = clav.clone().multiply(turn(Y, -sign * cmd[s + "sweep"]));
    const arm = sweep
      .clone()
      .multiply(turn(Z, sign * cmd[s + "lift"]))
      .multiply(turn(Y, sign * cmd[s + "roll"]));
    const elbow = new V(0, -0.289, 0).applyQuaternion(arm).add(shoulder);
    const fore = arm.clone().multiply(turn(X, -clamp(p[s + "curl"], 1, 145)));
    const point = new V(0, -bind[wrist].distanceTo(bind[wrist - 1]), 0)
      .applyQuaternion(fore)
      .add(elbow);
    const q = fore.multiply(fixes[j]);
    let parent = {
      quaternion: q,
      position: point.sub(bind[wrist].clone().applyQuaternion(q)),
    };
    const first = wrist + 1 + 5 * digit;
    for (const i of [wrist, first, first + 1, first + 2]) {
      const b = { quaternion: parent.quaternion.clone(), position: new V() };
      hands(i, b, parent, p, c);
      parent = b;
    }
    const tip = bind[first + 3]
      .clone()
      .applyQuaternion(parent.quaternion)
      .add(parent.position);
    const axes = [
      [
        s + "sweep",
        Y.clone().applyQuaternion(clav).multiplyScalar(-sign),
        shoulder,
      ],
      [
        s + "lift",
        Z.clone().applyQuaternion(sweep).multiplyScalar(sign),
        shoulder,
      ],
      [
        s + "roll",
        Y.clone().applyQuaternion(arm).multiplyScalar(sign),
        shoulder,
      ],
      [s + "curl", X.clone().applyQuaternion(arm).negate(), elbow],
    ];
    return { tip, axes };
  }
  function fit(start, c, pair) {
    if (!pair || !c.pairing) return;
    const p = { ...start };
    let weight = (pair.weight * c.pairing * c.gesture) / 10000;
    if (!weight) return;
    // Aim near the ends of the distal bones. Final capsule clearance
    // in the renderer separates the pads after the physics step.
    const spacing = 0.008;
    let best = Infinity,
      result;
    for (let step = 0; step < 8; step++) {
      const ends = pair.digits.map((k, j) => endpoint(p, c, j, k));
      const gap = ends[1].tip.clone().sub(ends[0].tip);
      const distance = gap.length();
      if (!Number.isFinite(distance)) return;
      if (step === 0) {
        // Projected overlap alone is weak evidence across a large depth gap.
        weight *= clamp((0.31 - distance) / 0.11, 0, 1);
        if (!weight) return;
      }
      if (distance >= best) break;
      best = distance;
      result = { ...p };
      if (distance < spacing + 0.001) break;
      gap.multiplyScalar((distance - spacing) / distance);
      // Damped Jacobian transpose. Limit travel from the original
      // observation so a passing overlap cannot pull distant arms together.
      for (const [j, { tip, axes }] of ends.entries()) {
        const columns = axes.map(([, axis, root]) =>
          axis.cross(tip.clone().sub(root)),
        );
        const norm = columns.reduce((n, v) => n + v.lengthSq(), 0.015);
        for (const [i, [key]] of axes.entries()) {
          const delta = ((j ? -1 : 1) * gap.dot(columns[i])) / (norm * rad);
          p[key] = clamp(p[key] + delta, start[key] - 15, start[key] + 15);
        }
      }
    }
    for (const s of sides)
      for (const joint of ["lift", "roll", "sweep", "curl"]) {
        const key = s + joint;
        start[key] += weight * (result[key] - start[key]);
      }
  }
  // Filter only the extra arm rotation due to contact. The observed
  // pose, finger articulation and final capsule clearance stay independent.
  const keys = sides.flatMap((s) =>
    ["lift", "roll", "sweep", "curl"].map((j) => s + j),
  );
  const correction = new Float64Array(keys.length);
  let digits, lastTime, lastSeen, sample, confirmed;
  const faces = [{}, {}];
  function reset() {
    faces[0] = {};
    faces[1] = {};
    digits = lastTime = lastSeen = sample = undefined;
    confirmed = false;
    correction.fill(0);
  }
  function track(solved, c, data, mirror) {
    const { time, aspect, height, handTime = time } = data;
    if ((!c.pairing && !c.faceReach) || !c.gesture || !solved.matched) {
      reset();
      return;
    }
    if (time < lastTime || time - lastTime > 250) reset();
    const dt = clamp(time - (lastTime ?? time - 33), 0, 80);
    lastTime = time;
    if (time - lastSeen > 150) {
      digits = undefined;
      confirmed = false;
    }
    const contacts = faces.map((state, j) => {
      if (time - state.time > 150) faces[j] = state = {};
      const hit =
        c.faceReach && faceContact(solved, data, j, mirror, state.digit);
      if (!hit) return;
      // A signing hand can roll between fingertips during one continuous
      // touch. Confirm proximity of the hand independently of digit identity.
      if (state.time !== undefined && state.sample !== handTime)
        state.ready = true;
      Object.assign(state, { time, sample: handTime, digit: hit.digit });
      hit.weight *=
        ((c.faceReach * c.gesture) / 10000) *
        (state.ready || data.finalPreview ? 1 : 0.25);
      return hit;
    });
    // A weak projected overlap near a cheek must not cancel a clear
    // two-hand sign. Fade the pair as facial contact takes precedence.
    const faceWeight = Math.max(...contacts.map((hit) => hit?.weight ?? 0));
    const pair =
      c.pairing &&
      faceWeight < 0.65 &&
      nearTips(solved, aspect, height, digits);
    if (pair) pair.weight *= 1 - clamp((faceWeight - 0.15) / 0.5, 0, 1);
    const raw = solved.p;
    const target = { ...raw };
    if (pair) {
      const same = digits?.every((k, j) => pair.digits[j] === k);
      if (!same) confirmed = false;
      else if (handTime !== sample) confirmed = true;
      digits = pair.digits;
      lastSeen = time;
      sample = handTime;
      // A paused seek represents a settled pose, even on the first
      // frame of a touch. Live acquisition needs independent evidence.
      if (data.finalPreview) confirmed = true;
      if (!confirmed) pair.weight *= 0.18;
      fit(target, c, pair);
    }
    contacts.forEach((hit, j) => {
      if (!hit) return;
      fitFace(target, c, j, hit, endpoint);
      const s = sides[j];
      const joints = ["lift", "sweep", "roll", "curl"];
      if (!joints.some((key) => target[s + key] !== raw[s + key])) return;
      solved.confidence[s + "faceReach"] = hit.weight;
      // The idle controller also uses these per-joint confidence values.
      for (const key of joints)
        solved.confidence[s + key] = Math.max(
          solved.confidence[s + key] ?? 0,
          hit.weight,
        );
    });
    const snap = data.finalPreview;
    // Bridge a momentary loss of contact evidence before easing out.
    const elapsed =
      !pair && confirmed ? clamp(time - lastSeen - 50, 0, dt) : dt;
    const alpha = 1 - Math.exp(-elapsed / (pair ? 45 : 65));

    for (const [i, key] of keys.entries()) {
      const side = i < 4 ? 0 : 1;
      const reaching = contacts[side] || time - faces[side].time < 180;
      const limit = dt * (reaching ? 0.21 : 0.068);
      const wanted = target[key] - raw[key];
      const since = time - faces[side].time;
      const gain = contacts[side]
        ? 1 - Math.exp(-dt / 34)
        : !pair && faces[side].ready && since < 110
          ? 1 - Math.exp(-clamp(since - 45, 0, dt) / 65)
          : alpha;
      const step = (wanted - correction[i]) * gain;
      correction[i] = snap
        ? wanted
        : correction[i] + clamp(step, -limit, limit);
      raw[key] += correction[i];
    }
  }
  return { fit, endpoint, track, reset };
}
