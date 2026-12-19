import { Vector3 as V, Quaternion as Q } from "three";
import { clamp } from "./rig.js";

function rotateSegment(body, from, to) {
  body.q.premultiply(
    new Q().setFromUnitVectors(from.normalize(), to.normalize()),
  );
}
// Two-link correction on the visible skeleton. Keep the pole in the original
// bend plane and bound extension so contacts cannot stretch the limb.
export function solveTwoLink(root, joint, end, target) {
  const first = joint.p.clone().sub(root.p),
    second = end.p.clone().sub(joint.p);
  const a = first.length(),
    b = second.length();
  const line = target.clone().sub(root.p);
  const d = clamp(line.length(), Math.abs(a - b) + 0.005, a + b - 0.0008);
  line.normalize();
  // Carry the previous joint bend direction into the target plane.
  const previous = first.clone().add(second).normalize();
  const pole = first
    .clone()
    .projectOnPlane(previous)
    .applyQuaternion(new Q().setFromUnitVectors(previous, line));
  if (pole.length() < 0.004)
    pole.set(0, 0, 1).applyQuaternion(root.q).projectOnPlane(line);
  const along = (a * a - b * b + d * d) / (2 * d);
  const upper = line
    .clone()
    .multiplyScalar(along)
    .addScaledVector(
      pole.normalize(),
      Math.sqrt(Math.max(0, a * a - along * along)),
    );
  const lower = line.multiplyScalar(d).sub(upper);
  joint.p.copy(root.p).add(upper);
  end.p.copy(joint.p).add(lower);
  rotateSegment(root, first, upper);
  rotateSegment(joint, second, lower);
}
