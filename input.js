import { guideChin } from "./chin.js";
import { fuseWrists, reliability, independentHands } from "./fusion.js";
import { rest, wrapDegrees, rad } from "./rig.js";
import { retarget } from "./motion.js";
import { expression } from "./face.js";
import { handTargets, handSign } from "./hands.js";

// A high kick foreshortens one leg. Measure both segments relative to
// torso length, allowing a bent leg when the other leg is well resolved.
function clearLegs(image, w, aspect) {
  const distance = (a, b) =>
    Math.hypot((image[a].x - image[b].x) * aspect, image[a].y - image[b].y);
  const torso = (distance(11, 23) + distance(12, 24)) / 2;
  const spans = [0, 1].map(
    (i) => distance(23 + i, 25 + i) + distance(25 + i, 27 + i),
  );
  return (
    Math.min(w[27].visibility, w[28].visibility) > 0.68 &&
    Math.min(...spans) > Math.max(0.05, torso * 0.32) &&
    Math.max(...spans) > torso * 0.7
  );
}

// World points may be confident even when the joint lies outside the frame.
export function solveInput(
  data,
  mirror,
  previous,
  history = [],
  estimate = true,
) {
  const { pose, image, face } = data;
  const w = pose?.map((v, i) => {
    const a = image[i];
    const inside = a.x >= 0 && a.x <= 1 && a.y >= 0 && a.y <= 1;
    // A visible elbow's centre can graze the frame while both endpoints
    // remain well measured. Fade that narrow margin instead of dropping the arm.
    if (
      !inside &&
      (i === 13 || i === 14) &&
      a.visibility > 0.85 &&
      v.visibility > 0.85 &&
      [image[i - 2], image[i + 2]].every(
        (j) =>
          j.visibility > 0.75 && j.x >= 0 && j.x <= 1 && j.y >= 0 && j.y <= 1,
      )
    ) {
      const outside = Math.max(-a.x, a.x - 1, -a.y, a.y - 1);
      return {
        ...v,
        visibility:
          Math.min(a.visibility, v.visibility) *
          Math.max(0, 1 - outside / 0.06),
      };
    }
    return {
      ...v,
      visibility: inside ? Math.min(v.visibility, a.visibility) : 0,
    };
  });
  const ok = (...ids) => ids.every((i) => w?.[i].visibility > 0.46);
  // Hips are often visible in a seated crop. A guessed knee below
  // the frame is not evidence of a step, squat or change of root depth.
  const visibleLeg = [0, 1].map(
    (i) =>
      ok(23 + i, 25 + i, 27 + i) &&
      Math.min(w[25 + i].visibility, w[27 + i].visibility) > 0.62,
  );
  const legs = visibleLeg.filter(Boolean).length;
  // Require bilateral evidence at acquisition. Keep a recent full-body
  // track through short single-leg occlusions, never through a full crop.
  const support = (history[0] ??= {});
  const now = data.time ?? 0;
  const frame = data.mediaTime == null ? now : data.mediaTime * 1000;
  if (!data.preview && frame < support.frame) {
    support.legFrames = 0;
    delete support.fullAt;
  }
  support.frame = frame;
  if (legs === 2 && ok(23, 24)) {
    if (!support.legFrames) support.startFrame = frame;
    support.legFrames = (support.legFrames || 0) + 1;
    // A paused preview may have only a short run after reacquisition.
    // Require two distinct frames and visible, extended leg chains before
    // accepting the selected frame early. Live acquisition stays stricter.
    const span = Math.abs(frame - support.startFrame);
    const clearPreview =
      data.finalPreview &&
      support.legFrames >= 2 &&
      span >= 60 &&
      clearLegs(image, w, data.aspect);
    if ((support.legFrames >= 3 && span >= 200) || clearPreview)
      support.fullAt = now;
  } else support.legFrames = 0;
  // A previously established dancer can briefly graze the bottom edge.
  // Keep the thighs driven by visible knees, never by off-screen ankles.
  const edge = [0, 1].map(
    (i) =>
      ok(23 + i, 25 + i) &&
      image[27 + i].y > 0.96 &&
      image[27 + i].y < 1.07 &&
      image[27 + i].visibility > 0.55,
  );
  const supported = legs > 0 || edge.every(Boolean);
  if (!supported || now < support.fullAt) delete support.fullAt;
  const hips = ok(23, 24) && supported && now - support.fullAt < 450,
    shoulders = ok(11, 12);
  if (w)
    for (let i = 23; i < w.length; i++) {
      const side = (i - 25) % 2;
      if (!hips || (i >= 25 && !visibleLeg[side] && !(i <= 26 && edge[side])))
        w[i].visibility = 0;
    }
  // Occlusion can swap both sides for one frame. Suppress isolated
  // half-turns before they reach the wrist association and leg solvers.
  if (hips) {
    const yaw =
      ((mirror ? -1 : 1) * Math.atan2(w[23].z - w[24].z, w[23].x - w[24].x)) /
      rad;
    const since = frame - support.headingAt;
    const prior = (previous ?? rest).pelvisYaw;
    const delta = wrapDegrees(yaw - prior);
    // In a back-facing spin the tracker can suddenly label the back as
    // the front for several samples. Require measured rotation into profile
    // and a contradictory hip axis. Coast briefly through this ambiguity
    // without reassigning the wrists. Never predict on missing body data.
    const entering = wrapDegrees(prior) * Math.sign(support.rate);
    if (
      since > 0 &&
      since < 160 &&
      entering > 75 &&
      entering < 155 &&
      Math.abs(support.rate) > 0.14 &&
      Math.abs(delta) > 100 &&
      delta * support.rate < 0
    )
      support.bridge ??= support.headingAt;
    if (
      since > 0 &&
      since < 160 &&
      frame - support.bridge <= 360 &&
      Math.abs(delta) > 78
    ) {
      const step =
        Math.sign(support.rate) *
        Math.min(0.32, Math.abs(support.rate)) *
        since;
      support.headingAt = frame;
      return {
        p: { ...previous, pelvisYaw: prior + step },
        portrait: false,
        travel: false,
        label: "Turning · estimated",
        states: ["held", "held"],
        confidence: { pelvisYaw: 0.7 },
        stats: [],
      };
    }
    delete support.bridge;
    // A fast reversal in a single sample can also put the next reading
    // on the wrong side of the +/-180 boundary. Check it against recent motion.
    const reversal =
      delta * support.rate < 0 &&
      Math.abs(support.rate) > 0.08 &&
      Math.abs(delta) > Math.max(40, since * 0.72);
    if (
      since >= 0 &&
      since < 125 &&
      (Math.abs(delta) > 100 || reversal) &&
      !support.suspect
    ) {
      support.suspect = true;
      return null;
    }
    support.rate =
      since > 0 && since < 220
        ? 0.6 * (support.rate || 0) + (0.4 * delta) / since
        : 0;
    support.suspect = false;
    support.headingAt = frame;
  } else {
    delete support.headingAt;
    delete support.bridge;
  }
  const { found, stats } = w
    ? fuseWrists(data, w, history, estimate)
    : { found: independentHands(data, history), stats: [] };
  let p = w && retarget(w, mirror, previous);
  const handOnly = !p && !face && found.some(Boolean);
  const poseOnly = data.handSource === "off";
  if (
    !p &&
    !face &&
    !handOnly &&
    history.some((h) => h?.digits || h?.coarse || h?.arm?.lift !== undefined)
  ) {
    const held = { ...rest };
    const states = handTargets(held, null, [], mirror, history, poseOnly);
    armMemory(held, null, mirror, history);
    return { missing: true, p: held, states };
  }
  if (!p && !face && !handOnly) return null;
  if (!p) p = { ...rest };
  if (!hips) {
    for (const side of ["L", "R"])
      for (const joint of ["hip", "knee", "spread", "twist", "toe", "footYaw"])
        p[side + joint] = rest[side + joint];
    p.squat = p.pelvisRoll = p.pelvisYaw = 0;
  }
  const states = handTargets(
    p,
    w,
    found,
    mirror,
    history,
    poseOnly,
    data.aspect,
  );
  for (const [i, status] of stats.entries()) {
    if (status.nearBody === undefined || !status.hand) continue;
    const s = (i === 0) !== mirror ? "L" : "R";
    softenFreeArm(p, s, status.nearBody, status.hand);
  }
  const eyes = face?.points?.slice(1, 3);
  const pixels = eyes
    ? Math.hypot((eyes[0].x - eyes[1].x) * data.aspect, eyes[0].y - eyes[1].y) *
      data.height
    : 0;
  const quality = eyes
    ? Math.min(1, Math.max(0.15, (pixels - 6) / 24))
    : face
      ? 1
      : 0;
  const confidence = reliability(w, quality, mirror, found);
  const bodyLook = p.look,
    bodyNod = p.nod;
  expression(p, face, mirror, data.measurement);
  if (face) {
    p.look = bodyLook + (p.look - bodyLook) * quality;
    p.nod = bodyNod + (p.nod - bodyNod) * quality;
  }
  if (!face && ok(0, 7, 8)) {
    // Roll from projected ears is more stable than depth for a small face.
    const dx = (image[7].x - image[8].x) * data.aspect;
    const dy = image[7].y - image[8].y;
    if (Math.abs(dx) * data.height > 12) {
      const roll = ((mirror ? 1 : -1) * Math.atan(dy / dx)) / rad;
      p.tilt = Math.max(-24, Math.min(24, roll - p.lean));
      confidence.tilt = confidence.look;
    }
  }
  for (const [i, status] of stats.entries()) {
    if (status.chin)
      guideChin(p, (i === 0) !== mirror ? "L" : "R", status.contactWeight);
  }
  armMemory(p, w, mirror, history);

  const label = hips
    ? ["Hips tracked", "One leg tracked", "Both legs tracked"][legs]
    : shoulders
      ? "Shoulders tracked"
      : face
        ? "Face tracked"
        : handOnly
          ? "Hands tracked"
          : "Partial pose";
  return {
    p,
    label,
    confidence,
    stats,
    states,
    quality,
    matched: mirror ? [found[1], found[0]] : found,
    acquiringLegs: !hips && legs === 2,
    portrait: !hips,
    travel: hips && shoulders,
  };
}

// In close-ups, keep the spine supported independently of the eyes and jaw.
// Accept only sustained, bilateral motion. The neck absorbs the remaining
// rotation so the face keeps the orientation measured by the tracker.
export function portraitAnchor() {
  let originEdge,
    progress = 0,
    previousTime,
    candidate = 0,
    count = 0;
  let kind,
    origin,
    lastFace = -Infinity,
    previousFace;
  return {
    reset() {
      originEdge = previousTime = undefined;
      progress = candidate = count = 0;
      kind = origin = previousFace = null;
      lastFace = -Infinity;
    },
    apply(solved, data, mirror, now, mode = "outline") {
      const { p, label } = solved;
      if (data.face) {
        lastFace = now;
        previousFace = data.face;
      } else if (previousFace && now - lastFace < 150)
        expression(p, previousFace, mirror);
      if (mode !== "follow") {
        const edge = data.outline;
        const elapsed =
          previousTime === undefined
            ? 0
            : Math.max(0, Math.min(100, now - previousTime));
        previousTime = now;
        let status = "Torso fixed";
        if (mode === "outline") {
          status = "Holding torso";
          if (data.face && edge?.confidence >= 0.46) {
            originEdge ??= edge;
            const scale = edge.width / originEdge.width;
            const displacement =
              (edge.center - originEdge.center) / originEdge.width;
            if (scale > 0.68 && scale < 1.45 && Math.abs(displacement) < 0.64) {
              const target =
                Math.sign(displacement) *
                Math.min(7, Math.max(0, Math.abs(displacement) - 0.055) * 24);
              count = Math.abs(target - candidate) < 1.25 ? count + 1 : 1;
              candidate = target;
              if (count >= 3)
                progress +=
                  (target - progress) * (1 - Math.exp(-elapsed / 320));
              status =
                "Neck outline · " + Math.round(edge.confidence * 100) + "%";
            }
          }
        }
        const lean = mode === "fixed" ? 0 : progress * (mirror ? 1 : -1);
        if (
          data.face ||
          (previousFace && now - lastFace < 150) ||
          solved.confidence?.look > 0.46
        ) {
          p.look = Math.max(-60, Math.min(60, p.look + p.turn + p.pelvisYaw));
          p.nod = Math.max(-28, Math.min(36, p.nod + p.bend));
          p.tilt = Math.max(-27, Math.min(27, p.tilt + p.lean - lean));
        }
        p.turn = p.bend = p.pelvisRoll = p.pelvisYaw = 0;
        p.lean = lean;
        return status;
      }
      const shoulders = label === "Shoulders tracked";
      const pair = shoulders
        ? [data.image[11], data.image[12]]
        : data.face?.points.slice(1, 3);
      if (!pair) return;
      const [a, b] = pair;
      const width = Math.abs(a.x - b.x);
      if (width < 0.04) return;
      const midpoint = (a.x + b.x) * 0.5;
      if (kind !== shoulders) {
        kind = shoulders;
        origin = { midpoint, width };
      }
      const displacement =
        ((midpoint - origin.midpoint) / origin.width) *
        (shoulders ? 0.36 : 0.065);
      const shift =
        Math.max(-12, Math.min(12, displacement * 75)) * (mirror ? 1 : -1);
      p.lean = Math.max(-22, Math.min(22, p.lean + shift));
      p.tilt = Math.max(-27, Math.min(27, p.tilt - shift));
    },
  };
}

// Retain the last observed arm when a crop loses its reference points.
// A visible elbow may still drive the upper arm with a hidden wrist.
function armMemory(p, w, mirror, history) {
  for (const [j, s] of ["L", "R"].entries()) {
    const i = mirror ? 1 - j : j;
    const memory = (history[i] ??= {});
    const arm = (memory.arm ??= {});
    const upper = w?.[11 + i].visibility > 0.46 && w[13 + i].visibility > 0.46;
    for (const k of ["lift", "sweep", "roll", "curl"]) {
      const seen =
        upper && (k === "lift" || k === "sweep" || w[15 + i].visibility > 0.46);
      if (seen) arm[k] = p[s + k];
      else if (k in arm) p[s + k] = arm[k];
    }
  }
}

// Swap cached targets immediately too, including while the video is held.
export function reflectPose(p) {
  const out = { ...p };
  for (const key in p) {
    if (key.startsWith("L") || key.startsWith("R")) {
      const k = key.slice(1);
      out[(key[0] === "L" ? "R" : "L") + k] = p[key] * handSign(k);
    } else if (/^(lean|look|turn|pelvisYaw|pelvisRoll|tilt)$/.test(key))
      out[key] = -p[key];
    else if (/^face_.*(Left|Right)$/.test(key))
      out[
        key.replace(/(Left|Right)$/, (v) => (v === "Left" ? "Right" : "Left"))
      ] = p[key];
    else if (/^(smile|blink|brow)[LR]$/.test(key))
      out[key.slice(0, -1) + (key.endsWith("L") ? "R" : "L")] = p[key];
  }
  return out;
}

// Soft resistance in free space. Leave the central range and reliable
// hand shapes alone, and yield smoothly as a hand approaches the body.
export function softenFreeArm(p, s, near, quality) {
  const free = (1 - near) * (1 - 0.5 * quality);
  for (const [key, threshold] of [
    ["curl", 120],
    ["roll", 66],
    ["sweep", 88],
  ]) {
    const k = s + key,
      v = p[k];
    p[k] -= Math.sign(v) * Math.max(0, Math.abs(v) - threshold) * free * 0.7;
  }
  const keys = ["swingx", "swingy", "swingz"].map((k) => s + k);
  const angle = Math.hypot(...keys.map((k) => p[k]));
  if (angle > 0.38)
    for (const k of keys) p[k] *= 1 - (free * (angle - 0.38)) / angle;
}
