import {
  BufferAttribute,
  BufferGeometry,
  MathUtils,
  Vector3,
  Quaternion,
} from "three";

// SOMA is bound in an A pose. Build one relative deltoid shape per side
// on the fitted surface, keeping its collar and underarm fixed.
export function shoulderShapes(g) {
  const { position, normal, skinIndex, skinWeight } = g.attributes;
  const positions = (g.morphAttributes.position ??= []);
  g.morphTargetsRelative = true;
  const normals = (g.morphAttributes.normal ??= positions.map(
    () => new BufferAttribute(new Float32Array(normal.array.length), 3),
  ));
  for (const [side, arm] of [
    [1, 12],
    [-1, 40],
  ]) {
    const delta = new BufferAttribute(
      new Float32Array(position.array.length),
      3,
    );
    delta.name = side === 1 ? "deltoidL" : "deltoidR";
    const raised = position.clone();
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i) * side,
        y = position.getY(i);
      if (x < 0.095 || x > 0.29 || y < 1.35 || y > 1.51) continue;
      let w = 0;
      for (let k = 0; k < 4; k++)
        if (skinIndex.array[i * 4 + k] === arm)
          w += skinWeight.array[i * 4 + k];
      if (!w) continue;
      const cap = MathUtils.smoothstep(y + 0.55 * (x - 0.18), 1.39, 1.44);
      const depth = (position.getZ(i) + 0.062) / 0.065;
      // Highest where the upper arm and torso share the vertex. Bias
      // the displacement toward the arm across the top of the deltoid.
      const amplitude =
        0.024 * 4 * w * (1 - w) * cap * Math.exp(-depth * depth);
      const shift = amplitude * (0.46 + (w - 0.45) * 0.85);
      const lift = amplitude * (1 - 0.85 * (w - 0.45));
      delta.setXYZ(i, side * shift, lift, 0);
      raised.setXYZ(
        i,
        position.getX(i) + delta.getX(i),
        y + lift,
        position.getZ(i),
      );
    }
    const target = new BufferGeometry();
    target.setIndex(g.index);
    target.setAttribute("position", raised);
    target.computeVertexNormals();
    const n = target.attributes.normal;
    for (let i = 0; i < n.array.length; i++) n.array[i] -= normal.array[i];
    positions.push(delta);
    normals.push(n);
  }
}

const axis = new Vector3(),
  inverseTorso = new Quaternion();
export function shoulderDrive(frame, side, gain) {
  axis
    .set(0, -1, 0)
    .applyQuaternion(frame[side + "arm"].q)
    .applyQuaternion(inverseTorso.copy(frame.torso.q).invert());
  const angle = (Math.acos(MathUtils.clamp(-axis.y, -1, 1)) * 180) / Math.PI;
  // A forward reach needs much less fill. Fade before the upper arm
  // folds over the shoulder and the corrective would add a second ridge.
  const outward = side === "L" ? axis.x : -axis.x;
  return (
    gain *
    MathUtils.smoothstep(outward, 0.12, 0.76) *
    MathUtils.smoothstep(angle, 52, 103) *
    (1 - MathUtils.smoothstep(angle, 107, 150))
  );
}
