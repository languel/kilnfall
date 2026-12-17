import { Vector3 as V } from "three";
import { clamp, rad } from "./rig.js";
const X = new V(1, 0, 0),
  Y = new V(0, 1, 0),
  Z = new V(0, 0, 1);

// When face and hand agree on contact, bias the arm toward a point just
// below the character's chin. Solve to the knuckles by including the palm
// in the forearm length. This supplies joint targets, never moves the mesh.
export function guideChin(p, side, weight) {
  if (!(weight > 0)) return;
  const sign = side === "L" ? 1 : -1;
  const upper = 0.289,
    lower = 0.35;
  const goal = new V(0, 0.081, 0.146)
    .applyAxisAngle(X, p.nod * rad)
    .applyAxisAngle(Z, p.tilt * rad)
    .applyAxisAngle(Y, p.look * rad)
    .add(new V(-sign * 0.146, 0.034, 0.021));
  const length = clamp(goal.length(), 0.204, 0.6);
  const axis = goal.normalize();
  const along =
    (length * length + upper * upper - lower * lower) / (2 * length);
  const pole = new V(0, -1, 0)
    .applyAxisAngle(Z, rad * sign * p[side + "lift"])
    .applyAxisAngle(Y, -rad * sign * p[side + "sweep"])
    .lerp(new V(0.1 * sign, -0.95, 0.28), 0.5);
  pole.projectOnPlane(axis);
  if (pole.lengthSq() < 0.001) return;
  const arm = pole
    .setLength(Math.sqrt(upper * upper - along * along))
    .addScaledVector(axis, along);
  const fore = axis.multiplyScalar(length).sub(arm).normalize();
  arm.normalize();
  const lift = Math.acos(clamp(-arm.y, -1, 1)) / rad;
  const sweep = clamp(Math.atan2(arm.z, sign * arm.x) / rad, -48, 112);
  const curl = arm.angleTo(fore) / rad;
  fore
    .applyAxisAngle(Y, sign * sweep * rad)
    .applyAxisAngle(Z, -sign * lift * rad);
  const roll = clamp(Math.atan2(sign * fore.x, fore.z) / rad, -92, 86);
  for (const [key, v] of Object.entries({ lift, sweep, curl, roll }))
    p[side + key] += weight * (v - p[side + key]);
}
