import { clamp, sides } from "./rig.js";
const unit = (x) => clamp(x, 0, 1);
const distance = (a, b, aspect) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);

// MediaPipe reports handedness classification, not localization accuracy.
// Use it for assignment only. Estimate geometric quality separately.
export function associate(image, w, hands, aspect, history, time) {
  const d = (a, b) => distance(a, b, aspect);
  const reach = clamp(d(image[11], image[12]) * 0.75, 0.11, 0.58);
  const candidates = hands.filter(
    (h, j) =>
      h.size >= 6 &&
      h.wrist.x >= 0 &&
      h.wrist.x <= 1 &&
      h.wrist.y >= 0 &&
      h.wrist.y <= 1 &&
      !hands.slice(0, j).some((o) => d(h.wrist, o.wrist) < 0.017),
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
      prev && time - prev.time < 290
        ? Math.min(1.5, d(prev, h.wrist) / reach)
        : null;
    const span = d(elbow, h.wrist) / reach;
    if (w[13 + i].visibility > 0.52 && span > 1.95) return 4;
    if (vis < 0.45 && continuity === null && sideWeight < 0.45) return 1;
    return (
      proximity * vis ** 2 * 0.95 +
      side * sideWeight * 0.55 +
      (continuity === null ? 0 : continuity * 0.47) +
      Math.max(0, span - 1.12) * w[13 + i].visibility * 0.82 +
      (vis < 0.48 ? 0.34 : 0)
    );
  }
  let best = Infinity,
    match = [];
  for (const a of [null, ...candidates])
    for (const b of [null, ...candidates]) {
      if (a && a === b) continue;
      const score = cost(0, a) + cost(1, b);
      if (score < best) {
        best = score;
        match = [a, b];
      }
    }
  return match;
}
export function fuseWrists(data, w, history) {
  const { image, hands = [], aspect, time = 0 } = data;
  const found = associate(image, w, hands, aspect, history, time);
  const span = distance(image[11], image[12], aspect);
  const scale = clamp(
    Math.hypot(w[11].x - w[12].x, w[11].y - w[12].y) / Math.max(0.03, span),
    0.32,
    6,
  );
  const stats = [];
  for (let i = 0; i < 2; i++) {
    const hand = found[i],
      joint = w[15 + i],
      elbow = w[13 + i];
    const status = (stats[i] = { pose: joint.visibility, hand: 0, weight: 0 });
    if (!hand) continue;
    history[i] = { ...hand.wrist, time };
    const visible =
      hand.points.filter((v) => v.x >= 0 && v.x <= 1 && v.y >= 0 && v.y <= 1)
        .length / 21;
    const quality = unit((hand.size - 4) / 25) * visible;
    status.hand = quality;
    found[i] = { ...hand, quality };
    if (elbow.visibility < 0.4 || w[11 + i].visibility < 0.4 || quality < 0.26)
      continue;
    const strength = quality ** 2 / (quality ** 2 + 3 * joint.visibility ** 2);
    const alpha = unit(strength * quality * 1.28);
    const e = image[13 + i];
    let x = (hand.wrist.x - e.x) * aspect * scale,
      y = (hand.wrist.y - e.y) * scale;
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
  });
  for (const key of [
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
      q[s + k] = found[i]?.quality ?? fore * 0.4;
  });
  return q;
}

// User smoothing is the baseline. Only less reliable channels get extra lag.
export function response(key, ms, confidence, adapt) {
  const uncertainty = adapt * (1 - unit(confidence)) ** 2;
  const base = /finger|swing|across|confidence/.test(key)
    ? Math.max(ms, 95)
    : /blink|jaw|smile|pucker|brow/.test(key)
      ? Math.min(ms, 32)
      : ms;
  return { uncertainty, ms: base + 160 * uncertainty };
}
