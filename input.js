import { guideChin } from "./chin.js";
import { fuseWrists, reliability, independentHands } from "./fusion.js";
import { rest } from "./rig.js";
import { retarget } from "./motion.js";
import { expression } from "./face.js";
import { handTargets, handSign } from "./hands.js";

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
  if (frame < support.frame) {
    support.legFrames = 0;
    delete support.fullAt;
  }
  support.frame = frame;
  if (legs === 2 && ok(23, 24)) {
    if (!support.legFrames) support.startFrame = frame;
    support.legFrames = (support.legFrames || 0) + 1;
    if (support.legFrames >= 3 && frame - support.startFrame >= 200)
      support.fullAt = now;
  } else support.legFrames = 0;
  if (!legs || now < support.fullAt) delete support.fullAt;
  const hips = ok(23, 24) && legs > 0 && now - support.fullAt < 450,
    shoulders = ok(11, 12);
  if (w)
    for (let i = 23; i < w.length; i++) {
      if (!hips || (i >= 25 && !visibleLeg[(i - 25) % 2])) w[i].visibility = 0;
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
    p.squat = p.pelvisYaw = 0;
  }
  const states = handTargets(p, w, found, mirror, history, poseOnly);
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
  expression(p, face, mirror);
  if (face) {
    p.look = bodyLook + (p.look - bodyLook) * quality;
    p.nod = bodyNod + (p.nod - bodyNod) * quality;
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
        if (data.face || (previousFace && now - lastFace < 150)) {
          p.look = Math.max(-60, Math.min(60, p.look + p.turn + p.pelvisYaw));
          p.nod = Math.max(-28, Math.min(36, p.nod + p.bend));
          p.tilt = Math.max(-27, Math.min(27, p.tilt + p.lean - lean));
        }
        p.turn = p.bend = p.pelvisYaw = 0;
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
    } else if (/^(lean|look|turn|pelvisYaw|tilt)$/.test(key))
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
