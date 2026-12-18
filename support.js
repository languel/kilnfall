import { clamp } from "./rig.js";

// Estimate support in the source clock, before smoothing and the leg drives.
// Y grows down in the image. A rise is positive in metres.
function sample(image, time, scale) {
  const visible = (i) => {
    const p = image[i];
    return p?.visibility > 0.52 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
  };
  if (![11, 12, 23, 24].every(visible)) return null;
  const feet = [0, 1].map((i) => {
    const ankle = image[27 + i];
    if (
      !visible(25 + i) ||
      !ankle ||
      ankle.visibility < 0.52 ||
      ankle.x < 0 ||
      ankle.x > 1 ||
      ankle.y < 0 ||
      ankle.y > 1.07
    )
      return null;
    // At a crop boundary the edge is only a lower bound on foot depth.
    // Never infer a new contact or toe direction from offscreen points.
    return {
      ankle: Math.min(1, ankle.y),
      heel: visible(29 + i) ? image[29 + i].y : null,
      toe: visible(31 + i) ? image[31 + i].y : null,
      clipped: !visible(27 + i),
    };
  });
  return {
    feet,
    time,
    scale,
    hips: (image[23].y + image[24].y) / 2,
    shoulders: (image[11].y + image[12].y) / 2,
  };
}
const grounded = () => ({ phase: "Grounded", height: 0, release: [0, 0] });
export function supportTracker() {
  let history = [],
    launch,
    motion = grounded();
  function reset() {
    history = [];
    launch = null;
    motion = grounded();
  }
  function observe(image, time, scale, pose) {
    const point = sample(image, time, scale);
    if (point && pose)
      point.heading = Math.atan2(
        pose[23].z - pose[24].z,
        pose[23].x - pose[24].x,
      );
    const dt = time - history.at(-1)?.time;
    if (!point || dt <= 0 || dt > 0.25) reset();
    if (!point) return;
    history = history.filter((f) => time - f.time <= 0.24);
    history.push(point);
    const base = history.find((f) => time - f.time <= 0.135);
    const elapsed = time - base.time;
    motion = grounded();
    if (elapsed < 0.025 && !launch) return;
    const rise = (a, b) => (a - b) * scale;
    // Keep the last weight-bearing end of a rolling foot planted. Once
    // both ends rise, release before the delayed rig ankle leaves the floor.
    motion.release = point.feet.map((foot, i) => {
      const old = base.feet[i];
      if (elapsed < 0.025 || !foot || !old || foot.clipped || old.clipped)
        return 0;
      const ankle = rise(old.ankle, foot.ankle);
      const edges = ["toe", "heel"]
        .filter((k) => old[k] != null && foot[k] != null)
        .map((k) => rise(old[k], foot[k]));
      // A missing toe could still be supporting the entire foot.
      if (foot.toe == null || old.toe == null) return 0;
      const travel = Math.min(ankle, ...edges);
      return (
        clamp((travel - 0.012) / 0.025, 0, 1) *
        clamp((travel / elapsed - 0.1) / 0.24, 0, 1)
      );
    });
    if (!point.feet.every(Boolean)) {
      launch = null;
      return;
    }
    const lowest = (f) => Math.max(...f.feet.map((p) => p.ankle));
    function liftFrom(f) {
      // Use the lower foot, even if the supporting side changed in a kick.
      const ankles = rise(lowest(f), lowest(point));
      const hips = rise(f.hips, point.hips),
        shoulders = rise(f.shoulders, point.shoulders);
      let clearance = ankles;
      for (const k of ["toe", "heel"]) {
        // A single visible support toe is enough to veto lift, even
        // when the other toe is cropped. Ignore an elevated swing foot.
        const low = (q) => Math.max(...q.feet.map((p) => p[k] ?? -Infinity));
        const start = low(f),
          end = low(point);
        if (
          Number.isFinite(start) &&
          Number.isFinite(end) &&
          rise(lowest(f), start) < 0.04
        )
          clearance = Math.min(clearance, rise(start, end) + 0.012);
      }
      return { clearance, hips, shoulders };
    }
    if (!launch) {
      const prior = history.filter(
        (f) => time - f.time >= 0.04 && f.feet.every(Boolean),
      );
      const floor = prior.sort((a, b) => lowest(b) - lowest(a))[0];
      if (!floor || point.feet.some((f) => f.clipped)) return;
      const { clearance, hips, shoulders } = liftFrom(floor);
      // A sudden change of leg separation usually means a kick or a
      // mislabeled ankle. Reject large changes unless both legs rose.
      const separation = (f) =>
        Math.abs(f.feet[0].ankle - f.feet[1].ankle) * scale;
      if (
        separation(point) > 0.17 &&
        point.feet.some((p, i) => rise(floor.feet[i].ankle, p.ankle) < 0.04)
      )
        return;
      if (Math.abs(separation(point) - separation(floor)) > 0.16) return;
      // In profile a raised knee can obscure the supporting ankle. Require
      // similar heights before trusting a jump from this view.
      if (Math.abs(Math.cos(point.heading)) < 0.55 && separation(point) > 0.11)
        return;
      // A rapid pivot changes which leg is visible and can make both
      // ankles appear to rise. Require a larger clearance in that case.
      const turning = prior.some(
        (f) => Math.cos(f.heading - point.heading) < 0.65,
      );
      if (
        clearance < (turning ? 0.2 : 0.055) ||
        hips < 0.065 ||
        shoulders < 0.055 ||
        Math.abs(hips - shoulders) > 0.12 ||
        Math.abs(scale / floor.scale - 1) > 0.14 ||
        Math.min(hips, shoulders) / (time - floor.time) < 0.43
      )
        return;
      launch = { floor, time, peak: 0 };
    }
    const { clearance, hips, shoulders } = liftFrom(launch.floor);
    const age = time - launch.time;
    const height = clamp(Math.min(clearance, hips, shoulders), 0, 0.5);
    if (
      height < 0.019 ||
      age > 0.6 ||
      (launch.landing && height > launch.previous + 0.025)
    ) {
      motion.phase = "Landing";
      launch = null;
      history = [point];
      return;
    }
    launch.peak = Math.max(launch.peak, height);
    motion.phase =
      age === 0
        ? "Takeoff"
        : height < launch.peak * 0.65
          ? "Landing"
          : "Airborne";
    launch.landing = motion.phase === "Landing";
    launch.previous = height;
    motion.height = height;
  }
  return {
    reset,
    observe,
    read(mirror) {
      return {
        ...motion,
        release: mirror ? [...motion.release].reverse() : motion.release,
      };
    },
  };
}
