import { rest } from "./rig.js";
import { retarget } from "./motion.js";
import { expression } from "./face.js";
import { handTargets } from "./hands.js";

// World points may be confident even when the joint lies outside the frame.
export function solveInput(data, mirror, previous) {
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
  let p = w && retarget(w, mirror, previous);
  if (p) handTargets(p, w, image, data.hands || [], data.aspect, mirror);
  else if (face) p = { ...rest };
  else return null;
  expression(p, face, mirror);
  const legs = [0, 1].filter((i) => ok(23 + i, 25 + i, 27 + i)).length;
  const label = hips
    ? ["Hips tracked", "One leg tracked", "Both legs tracked"][legs]
    : shoulders
      ? "Shoulders tracked"
      : face
        ? "Face tracked"
        : "Partial pose";
  return { p, label, portrait: !hips, travel: hips && shoulders };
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
