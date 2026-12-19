import { Vector3 } from "three";

// Compose in camera space. A small gesture stays inside the shot. Once
// movement carries the subject past the inner margin, pan until it settles
// comfortably inside again. The outer margin protects against abrupt cuts.
// Approximate subject half-extents (metres), plus space around the silhouette.
const margins = {
  face: [0.105, 0.183],
  upper: [0.32, 0.45],
  full: [0.72, 1.08],
  hand: [0.112, 0.112],
};
export function cameraFraming() {
  const moving = new Set();
  let ready = false;
  function axis(key, offset, room, dt) {
    const distance = Math.abs(offset);
    if (distance <= room * 0.46) moving.delete(key);
    if (distance > room * 0.83) moving.add(key);
    if (!moving.has(key)) return 0;
    const pan = (distance - room * 0.38) * -Math.expm1(-dt / 0.16);
    return Math.sign(offset) * Math.max(pan, distance - room);
  }
  return {
    reset() {
      moving.clear();
      ready = false;
    },
    compose(subject, center, rotation, width, height, dt, framing = "face") {
      if (!ready) {
        ready = true;
        return subject.clone();
      }
      const delta = new Vector3()
        .subVectors(subject, center)
        .applyQuaternion(rotation.clone().invert());
      const [across, above] = margins[framing];
      const x = Math.max(0.006, Math.min(width * 0.52, width - across));
      const y = Math.max(0.006, Math.min(height * 0.28, height - above));
      return new Vector3(
        axis("x", delta.x, x, dt),
        axis("y", delta.y, y, dt),
        axis("z", delta.z, Math.max(0.4, height * 0.6), dt),
      )
        .applyQuaternion(rotation)
        .add(center);
    },
  };
}
