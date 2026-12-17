import { fuseWrists, reliability, independentHands } from "./fusion.js";
import { rest } from "./rig.js";
import { retarget } from "./motion.js";
import { expression } from "./face.js";
import { handTargets } from "./hands.js";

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
  const hips = ok(23, 24),
    shoulders = ok(11, 12);
  const { found, stats } = w
    ? fuseWrists(data, w, history, estimate)
    : { found: independentHands(data.hands), stats: [] };
  let p = w && retarget(w, mirror, previous);
  const handOnly = !p && !face && found.some(Boolean);
  if (!p && !face && !handOnly) return null;
  if (!p) p = { ...rest };
  handTargets(p, w, image, data.hands || [], data.aspect, mirror, found);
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
  const legs = [0, 1].filter((i) => ok(23 + i, 25 + i, 27 + i)).length;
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
    quality,
    portrait: !hips,
    travel: hips && shoulders,
  };
}

// With no floor reference use a stable shoulder midpoint, or the eyes if the
// shoulders disappear. Calibrate each anchor independently to avoid jumps.
export function portraitAnchor() {
  let kind,
    origin,
    lastFace = -Infinity,
    previousFace;
  return {
    reset() {
      kind = origin = previousFace = null;
      lastFace = -Infinity;
    },
    apply(solved, data, mirror, now) {
      const { p, label } = solved;
      if (data.face) {
        lastFace = now;
        previousFace = data.face;
      } else if (previousFace && now - lastFace < 150)
        expression(p, previousFace, mirror);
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
