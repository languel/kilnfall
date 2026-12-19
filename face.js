import { faceChannels } from "./channels.js";
import {
  Euler,
  Matrix4,
  Float32BufferAttribute,
  Vector3,
  Quaternion,
} from "three";
import { clamp, rad, wrapDegrees } from "./rig.js";
export const neutralFace = {
  tilt: 0,
  jaw: 0,
  blinkL: 0,
  blinkR: 0,
  smileL: 0,
  smileR: 0,
  browL: 0,
  browR: 0,
  pucker: 0,
};
export function expression(p, face, mirror, measurement) {
  Object.assign(p, neutralFace);
  faceChannels(p, face?.scores, mirror);
  if (!face) return;
  const e = new Euler().setFromRotationMatrix(
    new Matrix4().extractRotation(new Matrix4().fromArray(face.matrix)),
    "YXZ",
  );
  const sign = mirror ? -1 : 1;
  p.look = clamp(
    wrapDegrees((sign * e.y) / rad - p.turn - p.pelvisYaw),
    -60,
    60,
  );
  p.nod = clamp(e.x / rad - p.bend, -28, 36);
  p.tilt = clamp((sign * e.z) / rad - p.lean, -27, 27);
  const v = (key) => clamp(face.scores[key] || 0, 0, 1);
  // The SOMA jaw opens about 39 mm at full drive. Compare that to
  // the measured lip gap in units of the outer eye span (~90 mm).
  const opening = clamp(
    ((measurement?.metrics?.gap ?? 0) - 0.012) * 2.35,
    0,
    0.82,
  );
  const missing =
    Math.max(0, opening - v("jawOpen")) * (measurement?.quality ?? 0);
  p.jaw = v("jawOpen") + missing;

  p.pucker = v("mouthPucker");
  for (const s of ["L", "R"]) {
    const side = (s === "L") !== mirror ? "Left" : "Right";
    p["blink" + s] = clamp((v("eyeBlink" + side) - 0.06) * 1.4, 0, 1);
    p["smile" + s] =
      v("mouthSmile" + side) * (1 - 0.68 * clamp(missing / 0.18, 0, 1));
    p["brow" + s] = clamp(
      0.55 * v("browInnerUp") + v("browOuterUp" + side) - v("browDown" + side),
      -1,
      1,
    );
  }
}
// SOMA's minimal mesh has a jaw but no expression targets. Create soft
// displacements in this specific mesh's bind coordinates (metres).
export function faceShapes(geometry) {
  const pos = geometry.attributes.position;
  const keys = Object.keys(neutralFace).slice(2);
  const shapes = keys.map(() => new Float32Array(pos.count * 3));
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    if (y < 1.54 || y > 1.72 || z < 0.052) continue;
    const side = x > 0 ? 0 : 1;
    const mask = (cx, cy, w, h) =>
      Math.exp(-(((Math.abs(x) - cx) / w) ** 2 + ((y - cy) / h) ** 2)) *
      clamp((z - 0.052) / 0.016, 0, 1);
    const lid = mask(0.031, 1.648, 0.016, 0.012);
    shapes[side][i * 3 + 1] = clamp(1.647 - y, -0.009, 0.005) * lid;
    const corner = mask(0.024, 1.578, 0.021, 0.016);
    shapes[2 + side][i * 3] = Math.sign(x) * 0.006 * corner;
    // Smooth the midline and share the lift across the lip instead of
    // pulling two independent peaks up from a stationary centre.
    const blend = clamp(0.5 + x / 0.032, 0, 1);
    const lift =
      0.007 *
      mask(0, 1.578, 0.046, 0.018) *
      (0.42 + 0.85 * (1 - Math.exp(-(x * x) / 0.00032)));
    shapes[2][i * 3 + 1] = blend * lift;
    shapes[3][i * 3 + 1] = (1 - blend) * lift;
    shapes[4 + side][i * 3 + 1] = 0.009 * mask(0.031, 1.67, 0.028, 0.012);
    const lips = mask(0, 1.58, 0.025, 0.012);
    shapes[6][i * 3] = -0.36 * x * lips;
    shapes[6][i * 3 + 2] = 0.007 * lips;
  }
  geometry.morphTargetsRelative = true;
  geometry.morphAttributes.position = shapes.map(
    (a) => new Float32BufferAttribute(a, 3),
  );
  return (mesh, p, gain) =>
    keys.forEach(
      (key, i) => (mesh.morphTargetInfluences[i] = clamp(p[key] * gain, -1, 1)),
    );
}
export function jawBone(b, parent, pivot, angle) {
  b.quaternion
    .copy(parent.quaternion)
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), angle));
  b.position
    .copy(pivot)
    .applyQuaternion(parent.quaternion)
    .add(parent.position)
    .sub(pivot.clone().applyQuaternion(b.quaternion));
}
