import { confirmHand, chinSupport } from "./contact.js";
import { faceKeys } from "./channels.js";
import { fingerKeys } from "./digits.js";
import { Vector3 as V } from "three";
import { clamp, sides } from "./rig.js";
const unit = (x) => clamp(x, 0, 1);
const distance = (a, b, aspect) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);

// MediaPipe reports handedness classification, not localization accuracy.
// Use it for assignment only. Estimate geometric quality separately.
export function associate(image, w, hands, aspect, history, time) {
  const d = (a, b) => distance(a, b, aspect);
  // A side view foreshortens the shoulders, but a forearm is still
  // roughly half the length of the torso.
  const torso =
    Math.min(w[23].visibility, w[24].visibility) > 0.55
      ? (d(image[11], image[23]) + d(image[12], image[24])) / 2
      : 0;
  const reach = clamp(
    Math.max(d(image[11], image[12]) * 0.75, torso * 0.5),
    0.11,
    0.58,
  );
  const candidates = hands.filter(
    (h) =>
      h.size >= 6 &&
      h.wrist.x >= 0 &&
      h.wrist.x <= 1 &&
      h.wrist.y >= 0 &&
      h.wrist.y <= 1,
  );
  function cost(i, h) {
    if (!h) return 0.82;
    const a = image[15 + i],
      elbow = image[13 + i],
      prev = history[i];
    const vis = w[15 + i].visibility;
    const proximity = Math.min(2, d(a, h.wrist) / reach);
    const side = h.side === (i ? "Left" : "Right") ? 0 : 1;
    // Unmirrored camera pixels. The hand model assumes selfie input.
    const sideWeight = unit((h.sideScore - 0.5) * 2);
    const continuity =
      prev && time >= prev.time && time - prev.time < 290
        ? Math.min(1.5, d(prev, h.wrist) / reach)
        : null;
    const span = d(elbow, h.wrist) / reach;
    if (w[13 + i].visibility > 0.52 && span > 1.95) return 4;
    if (vis < 0.45 && continuity === null && sideWeight < 0.45) return 1;
    // If the wrist is clearly localized, favor the crop's source wrist
    // over an inconsistent selfie classification at the crossing.
    // Crossed palms can invert both handedness labels. If the body can
    // distinguish the wrists, let proximity outweigh the stale assignment.
    const other = image[16 - i];
    const separated = unit((d(a, other) / reach - 0.28) / 0.5);
    const localized =
      unit((vis - 0.55) / 0.35) * separated * unit((0.75 - proximity) / 0.45);
    const slotPenalty = h.slot != null && h.slot !== i ? 0.28 * vis : 0;
    return (
      slotPenalty +
      proximity * vis ** 2 * 0.95 +
      side * sideWeight * (0.55 - 0.48 * localized) +
      (continuity === null ? 0 : continuity * (0.47 - 0.32 * localized)) +
      (w[13 + i].visibility > 0.46
        ? Math.max(0, span - 1.12) * w[13 + i].visibility * 0.82
        : 0) +
      (vis < 0.48 ? 0.34 : 0)
    );
  }
  let best = Infinity,
    match = [];
  for (const a of [null, ...candidates])
    for (const b of [null, ...candidates]) {
      if (a && b && d(a.wrist, b.wrist) < 0.017) continue;
      const score = cost(0, a) + cost(1, b);
      if (score < best) {
        best = score;
        match = [a, b];
      }
    }
  return match;
}
// The wrist constrains a circle of possible elbows. Choose a bend toward
// the last measured elbow, fading to a down-and-out bend in camera space.
// Only the wrist's screen position is observed. Depth remains approximate.
function estimateArm(w, image, i, wrist, quality, scale, aspect, memory, time) {
  const shoulder = w[11 + i],
    origin = image[11 + i];
  const upper = 0.289,
    lower = 0.27;
  const recent =
    time >= memory.measuredAt ? unit(1 - (time - memory.measuredAt) / 450) : 0;
  const target = new V(
    (wrist.x - origin.x) * aspect * scale,
    (wrist.y - origin.y) * scale,
    -0.19,
  );
  if (target.length() > 0.73) return null;
  if (recent && memory.depth != null)
    target.z += recent * (memory.depth - target.z);
  const reach = clamp(target.length(), 0.175, upper + lower - 0.005);
  const axis = target.normalize();
  if (!axis.lengthSq()) return null;
  const along = (upper * upper - lower * lower + reach * reach) / (2 * reach);
  const radius = Math.sqrt(upper * upper - along * along);
  const pole = new V(i ? -0.52 : 0.52, 1, 0.15).normalize();
  if (recent) pole.lerp(memory.bend, recent);
  pole.addScaledVector(axis, -pole.dot(axis));
  if (pole.lengthSq() < 0.001)
    pole.set(Math.abs(axis.z) > 0.9 ? 1 : 0, 0, 1).cross(axis);
  const bend = pole.setLength(radius).addScaledVector(axis, along);
  const end = axis.multiplyScalar(reach);
  const confidence = Math.min(shoulder.visibility, 0.48 + quality * 0.17);
  for (const k of ["x", "y", "z"]) {
    w[13 + i][k] = shoulder[k] + bend[k];
    w[15 + i][k] = shoulder[k] + end[k];
  }
  w[13 + i].visibility = confidence;
  w[15 + i].visibility = quality;
  const project = (v) => ({
    x: origin.x + v.x / (aspect * scale),
    y: origin.y + v.y / scale,
  });
  return [origin, project(bend), project(end)];
}

export function handQuality(hand) {
  const visible =
    hand.points.filter((v) => v.x >= 0 && v.x <= 1 && v.y >= 0 && v.y <= 1)
      .length / 21;
  return unit((hand.size - 4) / 25) * visible;
}
export function independentHands(data, history) {
  const hands = data.hands || [];
  const found = [];
  for (const h of hands) {
    if (h.sideScore < 0.72) continue;
    const i = h.side === "Right" ? 0 : 1;
    const quality = handQuality(h);
    if (quality > Math.max(0.25, found[i]?.quality || 0))
      found[i] = { ...h, quality };
  }
  return [0, 1].map((i) =>
    confirmHand(found[i], (history[i] ??= {}), data, true),
  );
}
// Close-range depth estimates can flatten a raised forearm. Recover its
// visible projection in shoulder-width units, retaining the measured depth
// branch and fitting both segments to the rig before solving joint angles.
function projectArms(w, image, aspect, span) {
  if (span < 0.085 || Math.min(w[11].visibility, w[12].visibility) < 0.7)
    return;
  const frontal =
    Math.abs(w[11].x - w[12].x) /
    Math.max(0.001, new V().subVectors(w[11], w[12]).length());
  const scale = (0.322 * frontal) / span;
  for (const i of [0, 1]) {
    const joints = [11 + i, 13 + i, 15 + i];
    const trust =
      unit((Math.min(...joints.map((k) => w[k].visibility)) - 0.5) / 0.35) *
      unit((frontal - 0.63) / 0.28);
    if (!trust) continue;
    const [a, b, c] = joints.map((k) => new V().copy(w[k]));
    const end = a.clone();
    for (const [j, length] of [0.289, 0.27].entries()) {
      const start = image[joints[j]],
        target = image[joints[j + 1]];
      const dir = (j ? c.clone().sub(b) : b.clone().sub(a)).normalize();
      const x = ((target.x - start.x) * aspect * scale) / length,
        y = ((target.y - start.y) * scale) / length;
      const depth = Math.sqrt(Math.max(0.015, 1 - x * x - y * y));
      const screen = new V(
        x,
        y,
        clamp(dir.z / 0.25, -1, 1) * depth,
      ).normalize();
      end.addScaledVector(
        dir.lerp(screen, trust * (j ? 0.85 : 0.56)).normalize(),
        length,
      );
      if (j === 1) {
        // Keep the pose model's palm vector relative to its corrected wrist.
        for (const k of [17 + i, 19 + i, 21 + i])
          if (w[k])
            for (const axis of ["x", "y", "z"])
              w[k][axis] += end[axis] - c[axis];
      }
      Object.assign(w[joints[j + 1]], { x: end.x, y: end.y, z: end.z });
    }
  }
}

// In the image, test the palm and tips against a shoulder-width torso
// and an eye-scaled head. Proximity is a priority cue, never a depth lock.
export function bodyProximity({ image, face, aspect }, hand) {
  const left = image[11],
    right = image[12];
  const span = distance(left, right, aspect);
  const torso =
    span > 0.075 && Math.min(left.visibility, right.visibility) > 0.55;
  const eyes = face?.points?.slice(1, 3);
  const width = eyes?.length === 2 ? distance(...eyes, aspect) : 0;
  let near = 0;
  for (const k of [4, 8, 9, 12, 16, 20]) {
    const a = hand.points[k];
    if (!a || a.x < 0 || a.x > 1 || a.y < 0 || a.y > 1) continue;
    if (width > 0.025) {
      const center = {
        x: (eyes[0].x + eyes[1].x) / 2,
        y: (eyes[0].y + eyes[1].y) / 2 + 0.32 * width,
      };
      near = Math.max(
        near,
        unit((1.48 - distance(a, center, aspect) / width) / 0.55),
      );
    }
    if (torso) {
      const x = ((a.x - (left.x + right.x) / 2) * aspect) / span;
      const y = (a.y - (left.y + right.y) / 2) / span;
      const down = clamp(y, 0, 1.42);
      const shift =
        Math.min(image[23].visibility, image[24].visibility) > 0.5
          ? ((image[23].x + image[24].x - left.x - right.x) * aspect * 0.5) /
            span
          : 0;
      const d = Math.hypot(x - (shift * down) / 1.42, y - down);
      near = Math.max(near, unit((0.72 - d) / 0.32));
    }
  }
  return near;
}

export function fuseWrists(data, w, history, estimate = true) {
  const { image, hands = [], aspect, time = 0 } = data;
  const found = associate(image, w, hands, aspect, history, time);
  const span = distance(image[11], image[12], aspect);
  const scale = clamp(
    Math.hypot(w[11].x - w[12].x, w[11].y - w[12].y) / Math.max(0.03, span),
    0.32,
    6,
  );
  const stats = [];
  const cropped = Math.min(w[23].visibility, w[24].visibility) <= 0.46;
  if (cropped) projectArms(w, image, aspect, span);
  for (let i = 0; i < 2; i++) {
    const joint = w[15 + i],
      elbow = w[13 + i];
    const status = (stats[i] = { pose: joint.visibility, hand: 0, weight: 0 });
    const shoulder = w[11 + i],
      memory = (history[i] ??= {});
    if (shoulder.visibility > 0.6 && elbow.visibility > 0.66) {
      memory.bend = new V().subVectors(elbow, shoulder).normalize();
      memory.measuredAt = time;
      memory.depth =
        joint.visibility > 0.65
          ? clamp(joint.z - shoulder.z, -0.48, -0.08)
          : null;
    }
    const raw = found[i];
    const hand = (found[i] = confirmHand(
      raw && { ...raw, quality: handQuality(raw) },
      memory,
      data,
      cropped,
    ));
    if (hand) {
      status.hand = hand.quality;
      if (hand.quality >= 0.4) Object.assign(memory, hand.wrist, { time });
    }
    if (shoulder.visibility <= 0.46) continue;
    const support =
      cropped &&
      estimate &&
      chinSupport(memory, data, hand, image[15 + i], joint.visibility);
    status.chin = !!support;
    if (support) {
      const hold = memory.support;
      status.contactWeight = 0.82 * unit((time - hold.start - 65) / 170);
    }
    const anchor = hand?.wrist || support;
    const quality = support ? Math.max(0.76, status.hand) : status.hand;
    const strength = quality
      ? quality ** 2 / (quality ** 2 + 3 * joint.visibility ** 2)
      : 0;
    const base = unit(strength * quality * 1.28);
    const near = hand ? bodyProximity(data, hand) : 0;
    status.nearBody = near;
    const reliable = unit((quality - 0.52) / 0.4) * (hand?.response ?? 0);
    const alpha = base + Math.max(0, 0.8 - base) * near * reliable;
    if (elbow.visibility <= 0.46 || (support && elbow.visibility < 0.65)) {
      if (
        !estimate ||
        span < 0.055 ||
        w[12 - i].visibility <= 0.46 ||
        Math.max(quality, joint.visibility) < 0.6
      )
        continue;
      const raw = image[15 + i];
      const weight = quality < 0.4 ? 0 : joint.visibility <= 0.46 ? 1 : alpha;
      const wrist = weight
        ? {
            x: raw.x + weight * (anchor.x - raw.x),
            y: raw.y + weight * (anchor.y - raw.y),
          }
        : raw;
      status.estimate = estimateArm(
        w,
        image,
        i,
        wrist,
        Math.max(quality, joint.visibility),
        scale,
        aspect,
        memory,
        time,
      );
      if (status.estimate) status.weight = weight;
      continue;
    }
    if (quality < 0.26) continue;
    const e = image[13 + i];
    let x = (anchor.x - e.x) * aspect * scale,
      y = (anchor.y - e.y) * scale;
    const length = clamp(
      Math.hypot(joint.x - elbow.x, joint.y - elbow.y, joint.z - elbow.z),
      0.235,
      0.32,
    );
    const shrink = Math.min(1, length / Math.max(0.001, Math.hypot(x, y)));
    x *= shrink;
    y *= shrink;
    // Hand depth is wrist-relative. Reconstruct missing depth using the
    // forearm length and favor a wrist in front during occlusion.
    const z =
      (joint.visibility > 0.65 && joint.z > elbow.z ? 1 : -1) *
      Math.sqrt(Math.max(0, length * length - x * x - y * y));
    for (const [k, delta] of Object.entries({ x, y, z }))
      joint[k] += alpha * (elbow[k] + delta - joint[k]);
    joint.visibility = Math.max(joint.visibility, quality);
    status.weight = alpha;
  }
  return { found, stats };
}
export function reliability(w, face, mirror, found) {
  const q = {},
    score = (...ids) => Math.min(...ids.map((i) => w?.[i].visibility || 0));
  const head = Math.max(face, score(0, 7, 8)),
    body = score(11, 12);
  Object.assign(q, {
    nod: head,
    look: head,
    tilt: face,
    lean: body,
    bend: score(11, 12, 23, 24),
    turn: body,
    pelvisYaw: score(23, 24),
    pelvisRoll: score(23, 24),
  });
  for (const key of [
    ...faceKeys,
    "jaw",
    "blinkL",
    "blinkR",
    "smileL",
    "smileR",
    "browL",
    "browR",
    "pucker",
  ])
    q[key] = face;
  sides.forEach((s, j) => {
    const i = mirror ? 1 - j : j;
    const arm = score(11 + i, 13 + i),
      fore = score(13 + i, 15 + i),
      leg = score(23 + i, 25 + i),
      knee = score(25 + i, 27 + i);
    for (const k of ["raise", "sweep", "lift"]) q[s + k] = arm;
    for (const k of ["curl", "roll"]) q[s + k] = fore;
    for (const k of ["hip", "spread"]) q[s + k] = leg;
    for (const k of ["knee", "twist", "toe", "footYaw"]) q[s + k] = knee;
    for (const k of [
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
    ])
      q[s + k] = found[i]?.response ?? found[i]?.quality ?? fore * 0.4;
  });
  return q;
}

// User smoothing is the baseline. Only less reliable channels get extra lag.
export function response(key, ms, confidence, adapt) {
  const uncertainty = adapt * (1 - unit(confidence)) ** 2;
  const base = /finger|swing|across|confidence/.test(key)
    ? Math.max(28, Math.min(ms, 75))
    : /^face_|blink|jaw|smile|pucker|brow/.test(key)
      ? Math.min(ms, 32)
      : /^[LR](lift|sweep|roll|curl)$/.test(key)
        ? ms * (1 - 0.45 * adapt * unit(confidence))
        : ms;
  return { uncertainty, ms: base + 160 * uncertainty };
}
