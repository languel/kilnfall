import { Vector3 as V, Quaternion as Q } from "three";

const rad = Math.PI / 180;
const limit = (v, min, max) => Math.min(max * rad, Math.max(min * rad, v));
const delta = (a, b) => new V().subVectors(b, a);
export const fingerKeys = Array.from({ length: 5 }, (_, i) =>
  ["Base", "Spread", "Middle", "Tip", "Trust"].map(
    (name) => "finger" + i + name,
  ),
).flat();

// The camera basis is irrelevant once the landmarks are in a palm frame.
// +side points toward the thumb, +inside into the closing palm.
export function palmFrame(wrist, index, middle, pinky, sign) {
  const along = delta(wrist, middle).normalize();
  const side = delta(pinky, index).projectOnPlane(along).normalize();
  const inside = along.clone().cross(side).multiplyScalar(sign);
  return { along, side, inside };
}

export function measureDigits(h, sign, points) {
  const { along, side, inside } = palmFrame(h[0], h[5], h[9], h[17], sign);
  const width = h[5].distanceTo(h[17]);
  if (inside.lengthSq() < 0.9 || width < 0.015) return [];
  return [1, 5, 9, 13, 17].map((base, k) => {
    const links = [0, 1, 2].map((i) => delta(h[base + i], h[base + i + 1]));
    if (
      links.some((l) => l.length() < width * 0.065 || l.length() > width * 1.25)
    )
      return null;
    const [a, b, c] = links.map((l) => l.normalize());
    // Keep the base's side-to-side sweep independent from flexion.
    const pitch = Math.atan2(a.dot(inside), a.dot(along));
    const spread = Math.asin(Math.max(-1, Math.min(1, a.dot(side))));
    const inView = points
      .slice(base, base + 4)
      .filter((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1).length;
    return {
      Base: limit(pitch, k ? -14 : -18, k ? 86 : 76),
      Spread: limit(spread, k ? -29 : -25, k ? 29 : 68),
      Middle: limit(a.angleTo(b), 0, k ? 108 : 65),
      Tip: limit(b.angleTo(c), 0, k ? 78 : 80),
      Trust: (inView / 4) ** 2,
    };
  });
}

// Build local rotations relative to the character's own bind directions.
// Project each distal hinge onto the plane of its flexion to avoid lateral
// kinks from noisy depth. The thumb bends across the palm.
export function digitRotations(frame, chain, k) {
  const { along, inside, side } = frame;
  const [a, b, c] = [0, 1, 2].map((i) =>
    delta(chain[i], chain[i + 1]).normalize(),
  );
  const bend = k ? inside : side.clone().negate();
  const axis = a.clone().cross(bend).normalize();
  const signed = (v, w) => Math.atan2(axis.dot(v.clone().cross(w)), v.dot(w));
  const offsets = [0, signed(a, b), signed(b, c)];
  return (m, p, key) => {
    if (m)
      return new Q().setFromAxisAngle(
        axis,
        p[key + (m === 1 ? "Middle" : "Tip")] - offsets[m],
      );
    const pitch = p[key + "Base"],
      spread = p[key + "Spread"];
    const target = along
      .clone()
      .multiplyScalar(Math.cos(pitch))
      .addScaledVector(inside, Math.sin(pitch))
      .multiplyScalar(Math.cos(spread))
      .addScaledVector(side, Math.sin(spread));
    return new Q().setFromUnitVectors(a, target.normalize());
  };
}
