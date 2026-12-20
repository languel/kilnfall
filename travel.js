import { supportTracker } from "./support.js";
import { clamp } from "./rig.js";

// Weak perspective. Ratios of projected metre lengths to normalized image
// lengths estimate metres per image height. Ignore short or occluded spans.
const spans = [
  [11, 23],
  [12, 24],
  [11, 25],
  [12, 26],
  [11, 27],
  [12, 28],
  [23, 27],
  [24, 28],
];
export function measure(image, pose, aspect) {
  if (![11, 12, 23, 24].every((i) => image[i]?.visibility > 0.46)) return null;
  const ratios = [];
  for (const [i, j] of spans) {
    if (image[j]?.visibility < 0.5 || pose[j]?.visibility < 0.5) continue;
    const pixels = Math.hypot(
      (image[i].x - image[j].x) * aspect,
      image[i].y - image[j].y,
    );
    const metres = Math.hypot(pose[i].x - pose[j].x, pose[i].y - pose[j].y);
    const scale = metres / pixels;
    if (metres > 0.26 && pixels > 0.045 && scale > 0.45 && scale < 14)
      ratios.push(scale);
  }
  if (ratios.length < 2) return null;
  ratios.sort((a, b) => a - b);
  const scale =
    (ratios[Math.floor((ratios.length - 1) / 2)] +
      ratios[Math.floor(ratios.length / 2)]) /
    2;
  const u = ((image[23].x + image[24].x) * 0.5 - 0.5) * aspect;
  return { scale, u };
}
export function travelTracker() {
  const contact = supportTracker();
  let origin,
    current,
    lastTime,
    history = [];
  let ankles = [[], []];
  function reset(keepOrigin = false) {
    contact.reset();
    if (!keepOrigin) current = origin = null;
    lastTime = null;
    history = [];
    ankles = [[], []];
  }
  reset();
  function observe(image, pose, aspect, time) {
    const m = measure(image, pose, aspect);
    if (!m) return contact.reset();
    contact.observe(image, time, m.scale, pose);
    const dt = clamp(time - lastTime, 1 / 120, 0.15);
    if (lastTime === null) current = m;
    if (!origin) origin = m;
    lastTime = time;
    history.push(m.scale);
    if (history.length > 3) history.shift();
    const sorted = [...history].sort((a, b) => a - b);
    const goal = sorted[Math.floor(sorted.length / 2)];
    const diff = goal - current.scale;
    const filtered =
      current.scale +
      clamp(diff * (1 - Math.exp(-dt / 0.14)), -3.5 * dt, 3.5 * dt);
    current = {
      scale: filtered,
      u: current.u + (m.u - current.u) * (1 - Math.exp(-dt / 0.055)),
    };
    for (let i = 0; i < 2; i++) {
      const a = image[27 + i],
        trail = ankles[i];
      if (a.visibility < 0.46 || a.x < 0 || a.x > 1 || a.y < 0 || a.y > 1) {
        trail.length = 0;
        continue;
      }
      const toe = image[31 + i],
        heel = image[29 + i];
      const usable = (p) =>
        p?.visibility > 0.55 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
      trail.push({
        x: a.x,
        y: a.y,
        time,
        toe: usable(toe) ? toe : null,
        heel: usable(heel) ? heel : null,
      });
      while (trail.length > 1 && time - trail[0].time > 0.85) trail.shift();
    }
  }
  function offset(mirror, depth = 1) {
    if (!origin) return { x: 0, z: 0 };
    // A nominal focal length of one image height. Scale is not calibrated.
    return {
      x:
        (mirror ? -1 : 1) *
          (current.u * current.scale - origin.u * origin.scale) || 0,
      z: (origin.scale - current.scale) * depth,
    };
  }
  function support(mirror, aspect, pivots = []) {
    return [0, 1].map((i) => {
      const path = ankles[mirror ? 1 - i : i];
      const end = path.at(-1);
      if (!end) return null;
      const start = path.find((p) => end.time - p.time <= 0.14);
      const dt = end.time - start.time;
      if (dt < 0.04) return null;
      // Compare the same landmark across the entire window, including
      // the first frame after a change from flat support to toe support.
      const key = pivots[i]?.type;
      const usePivot =
        (key === "toe" || key === "heel") && start[key] && end[key];
      const a = usePivot ? start[key] : start,
        b = usePivot ? end[key] : end;
      const speed =
        (Math.hypot((a.x - b.x) * aspect, a.y - b.y) * current.scale) / dt;
      return clamp((0.46 - speed) / 0.33, 0, 1);
    });
  }
  return {
    reset,
    observe,
    offset,
    contact: contact.read,
    resetContact: contact.reset,
    support,
    get positioned() {
      return lastTime !== null;
    },
    get calibrated() {
      return !!origin;
    },
    get ankles() {
      return ankles;
    },
    zero() {
      if (current) origin = current;
    },
  };
}
export const trailColors = ["#0b9988", "#8353da"];
