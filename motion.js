import { Vector3 as V } from "three";
import { rest, rad, sides, clamp, wrapDegrees } from "./rig.js";
const X = new V(1, 0, 0),
  Y = new V(0, 1, 0),
  Z = new V(0, 0, 1);
export function study(name, t) {
  const p = { ...rest },
    a = Math.sin(t * 1.4),
    b = Math.cos(t * 1.4),
    u = (1 + a) / 2;
  if (name === "Expressions") {
    const phase = t % 7;
    const peak = (at, width) => Math.exp(-(((phase - at) / width) ** 2));
    const smile = peak(1.55, 0.85),
      round = peak(4.9, 0.63);
    const blink = peak(2.7, 0.11) + peak(5.97, 0.12);
    const glance = peak(3.4, 0.54);
    for (const side of ["Left", "Right"]) {
      p["face_mouthSmile" + side] = 0.83 * smile;
      p["face_eyeBlink" + side] = blink;
      p["face_cheekSquint" + side] = 0.45 * smile;
      p["face_browOuterUp" + side] = 0.34 * round;
    }
    p.face_eyeLookOutLeft = p.face_eyeLookInRight = 0.58 * glance;
    p.face_browInnerUp = 0.52 * round;
    p.face_jawOpen = 0.29 * smile + 0.42 * round;
    p.face_mouthFunnel = 0.55 * round;
    p.face_mouthPucker = 0.28 * round;
    p.look = 11 * glance - 6 * smile;
    p.tilt = -4 * smile;
  } else if (name === "Reach") {
    Object.assign(p, {
      Llift: 112 + 50 * a,
      Lsweep: 13 + 12 * b,
      Lroll: -36,
      Lcurl: 25 + 16 * b,
      Rlift: 34 - 17 * a,
      Rcurl: 35 - 16 * a,
      Rsweep: 12,
      Rroll: -30,
      lean: 9 * a,
      turn: 13 * b,
      look: 18 + 12 * b,
      nod: -12 * u,
      squat: 9 - 8 * a,
    });
  } else if (name === "Guard") {
    Object.assign(p, {
      Llift: 68 + 20 * a,
      Lsweep: 59,
      Lroll: 64,
      Lcurl: 70 - 57 * a,
      Rlift: 68 - 20 * a,
      Rsweep: 59,
      Rroll: 64,
      Rcurl: 70 + 57 * a,
      turn: -22 * a,
      look: 19 * a,
      squat: 28 + 6 * b,
      bend: 10,
    });
  } else if (name === "Squat") {
    Object.assign(p, {
      bend: 32 * u,
      squat: 86 * u,
      lean: 0,
      nod: -20 * u,
      Lsweep: 76,
      Rsweep: 76,
      Lcurl: 10,
      Rcurl: 10,
      Llift: 16 + 99 * u,
      Rlift: 16 + 99 * u,
      Lroll: 67,
      Rroll: 67,
    });
  } else {
    p.bend = Math.sin(t * 2) * 0.7;
    p.nod = -p.bend;
  }
  for (const s of sides) {
    p[s + "confidence"] = name === "Rest" ? 0 : 1;
    for (let k = 0; k < 5; k++)
      p[s + "finger" + k] =
        name === "Guard"
          ? 0.83
          : name === "Squat"
            ? 0.13
            : clamp(0.36 - 0.002 * p[s + "lift"] + 0.025 * k, 0, 1);
  }
  return p;
}
// Transform world landmarks to shoulder-local directions, then solve the
// elevation plane, elevation, axial roll and elbow hinge in that order.
export function retarget(w, mirror, prev = rest) {
  const p = { ...prev },
    flip = (i) => (mirror && i ? (i % 2 ? i + 1 : i - 1) : i);
  const at = (i) => {
    const v = w[flip(i)];
    return new V(mirror ? -v.x : v.x, -v.y, -v.z);
  };
  const ok = (...ids) => ids.every((i) => w[flip(i)]?.visibility > 0.46);
  const upper = ok(11, 12),
    lower = ok(23, 24);
  if (!upper && !lower && !ok(0, 7, 8) && !ok(11, 13) && !ok(12, 14))
    return null;
  const shoulders = at(11).add(at(12)).multiplyScalar(0.5);
  const up = shoulders.clone().sub(at(23).add(at(24)).multiplyScalar(0.5));
  const right = at(11).sub(at(12));
  const hips = at(23).sub(at(24));
  p.pelvisYaw = !lower
    ? 0
    : prev.pelvisYaw +
      wrapDegrees(-Math.atan2(hips.z, hips.x) / rad - prev.pelvisYaw);
  // Measure tilt independently of yaw. Suppress small asymmetries,
  // collapsed hip baselines and poorly observed hip pairs.
  const span = Math.hypot(hips.x, hips.z);
  const roll = Math.atan2(hips.y, span) / rad;
  const trust = lower
    ? clamp(
        (Math.min(w[23].visibility, w[24].visibility) - 0.46) / 0.34,
        0,
        1,
      ) * clamp((span - 0.065) / 0.06, 0, 1)
    : 0;
  p.pelvisRoll =
    trust * Math.sign(roll) * clamp((Math.abs(roll) - 3) * 0.69, 0, 18);
  p.turn = !upper
    ? 0
    : clamp(
        wrapDegrees(-Math.atan2(right.z, right.x) / rad - p.pelvisYaw),
        -50,
        50,
      );
  const facing = (p.turn + p.pelvisYaw) * rad;
  up.applyAxisAngle(Y, -facing);
  p.lean = !upper
    ? 0
    : !lower
      ? clamp((Math.atan2(right.y, right.x) / rad) * 0.65, -16, 16)
      : clamp(-Math.atan2(up.x, up.y) / rad, -28, 28);
  p.bend =
    !lower || !upper ? 0 : clamp(Math.atan2(up.z, up.y) / rad - 6, -17, 42);
  const local = (v) =>
    v
      .applyAxisAngle(Y, -facing)
      .applyAxisAngle(Z, -p.lean * rad)
      .applyAxisAngle(X, -p.bend * rad);
  p.nod *= 0.9;
  p.look *= 0.9;
  if (ok(0, 7, 8)) {
    const face = local(at(0).sub(at(7).add(at(8)).multiplyScalar(0.5)));
    p.look = clamp(Math.atan2(face.x, face.z) / rad, -60, 60);
    p.nod = clamp(
      -Math.atan2(face.y, Math.hypot(face.x, face.z)) / rad - 11,
      -26,
      35,
    );
  }
  // Undo pelvis yaw, then solve each thigh and shin independently. SOMA's
  // standing legs already have ~4° of splay and ~16.5° of knee flexion.
  const pelvisLocal = (v) => v.applyAxisAngle(Y, -p.pelvisYaw * rad);
  const relax = (key) => {
    p[key] += 0.085 * (rest[key] - p[key]);
  };
  sides.forEach((s, i) => {
    const a = i ? -1 : 1;
    const thigh = pelvisLocal(at(25 + i).sub(at(23 + i))).normalize();
    if (ok(23 + i, 25 + i) && thigh.lengthSq() > 0.5) {
      const hip = clamp(Math.atan2(thigh.z, -thigh.y) / rad - 3.2, -28, 115);
      const spread = clamp(
        Math.asin(clamp(a * thigh.x, -1, 1)) / rad - 4,
        -24,
        59,
      );
      p[s + "hip"] = hip;
      p[s + "spread"] = spread;
      if (ok(27 + i)) {
        const shin = pelvisLocal(at(27 + i).sub(at(25 + i))).normalize();
        const flex = thigh.angleTo(shin) / rad;
        p[s + "knee"] = clamp(flex - 16.5, -11, 124);
        // A straight leg has no reliable bend plane.
        shin.applyAxisAngle(X, hip * rad).applyAxisAngle(Z, -a * spread * rad);
        const twist = Math.atan2(-a * shin.x + 0.065, -shin.z) / rad;
        p[s + "twist"] = clamp(twist, -32, 48) * clamp((flex - 12) / 26, 0, 1);
      } else {
        relax(s + "knee");
        relax(s + "twist");
      }
    } else for (const key of ["hip", "spread", "knee", "twist"]) relax(s + key);
    if (ok(23 + i, 25 + i, 27 + i, 29 + i, 31 + i)) {
      const foot = pelvisLocal(at(31 + i).sub(at(29 + i)));
      p[s + "footYaw"] = clamp(
        Math.atan2(foot.x, foot.z) / rad - a * 10,
        -42,
        42,
      );
      p[s + "toe"] = clamp(
        -Math.atan2(foot.y, Math.hypot(foot.x, foot.z)) / rad,
        -22,
        48,
      );
    } else {
      relax(s + "footYaw");
      relax(s + "toe");
    }
    if (!ok(11 + i, 13 + i)) {
      for (const key of ["lift", "curl", "sweep", "roll"])
        p[s + key] += 0.08 * (rest[s + key] - p[s + key]);
      return;
    }
    const arm = local(at(13 + i).sub(at(11 + i))).normalize();
    const lift = Math.acos(clamp(-arm.y, -1, 1)) / rad;
    const sweep = clamp(Math.atan2(arm.z, a * arm.x) / rad, -48, 112);
    p[s + "lift"] = lift;
    if (lift > 10 && lift < 163) p[s + "sweep"] = sweep;
    if (!ok(15 + i)) {
      p[s + "curl"] += 0.08 * (rest[s + "curl"] - p[s + "curl"]);
      return;
    }
    const fore = local(at(15 + i).sub(at(13 + i))).normalize();
    const curl = arm.angleTo(fore) / rad;
    p[s + "curl"] = curl;
    if (curl > 14) {
      fore
        .applyAxisAngle(Y, a * p[s + "sweep"] * rad)
        .applyAxisAngle(Z, -a * lift * rad);
      p[s + "roll"] = clamp(Math.atan2(a * fore.x, fore.z) / rad, -92, 86);
    }
  });
  return p;
}
