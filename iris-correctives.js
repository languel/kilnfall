import { BufferGeometry, Float32BufferAttribute } from "three";

// Iris-specific soft-tissue offsets in bind space, in metres. They are
// secondary shapes driven by combinations of tracked facial actions.
// Keep these outside the 51 portable channels used for interchange.
export function addCorrectives(mesh) {
  const g = mesh.geometry,
    positions = g.getAttribute("position");
  const scratch = new BufferGeometry();
  scratch.setIndex(g.index);
  const source = positions.clone();
  scratch.setAttribute("position", source);
  scratch.computeVertexNormals();
  const restNormals = scratch.attributes.normal.clone();
  const drivers = [];
  function shape(name, displace, drive) {
    const delta = new Float32BufferAttribute(
      new Float32Array(positions.count * 3),
      3,
    );
    delta.name = name;
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i),
        y = positions.getY(i),
        z = positions.getZ(i);
      if (y < 1.51 || y > 1.75 || z < 0.085) continue;
      const gaussian = (cx, cy, w, h) =>
        Math.exp(-(((x - cx) / w) ** 2 + ((y - cy) / h) ** 2));
      const [dx, dy, dz] = displace(x, y, z, gaussian);
      const weight = Math.min(1, (z - 0.085) / 0.042);
      delta.setXYZ(i, dx * weight, dy * weight, dz * weight);
      source.setXYZ(i, x + weight * dx, y + weight * dy, z + weight * dz);
    }
    const slot = g.morphAttributes.position.push(delta) - 1;
    if (g.morphAttributes.normal) {
      scratch.computeVertexNormals();
      const normal = scratch.attributes.normal.clone();
      for (let i = 0; i < normal.array.length; i++)
        normal.array[i] -= restNormals.array[i];
      g.morphAttributes.normal.push(normal);
    }
    drivers.push({ slot, drive });
  }
  for (const side of ["Left", "Right"]) {
    const sign = side === "Left" ? 1 : -1;
    shape(
      "cheekLift" + side,
      (x, y, z, mask) => {
        const lift = mask(sign * 0.042, 1.614, 0.022, 0.018);
        const crease = mask(
          sign * (0.024 - (y - 1.592) * 0.4),
          1.598,
          0.0055,
          0.016,
        );
        const corner = mask(sign * 0.031, 1.583, 0.009, 0.008);
        return [
          sign * (0.0018 * lift - 0.0009 * crease),
          0.003 * lift,
          0.004 * lift - 0.0024 * crease - 0.0018 * corner,
        ];
      },
      (v) => Math.sqrt(v("mouthSmile" + side) * v("cheekSquint" + side)),
    );
    shape(
      "browCompression" + side,
      (x, y, z, mask) => {
        const tissue = mask(sign * 0.017, 1.673, 0.013, 0.014);
        const crease = mask(sign * 0.009, 1.682, 0.0035, 0.014);
        return [
          -sign * 0.0016 * tissue,
          -0.001 * tissue,
          0.002 * tissue - 0.0015 * crease,
        ];
      },
      (v) => v("browDown" + side) * (1 - v("browInnerUp")),
    );
  }
  shape(
    "lipRound",
    (x, y, z, mask) => {
      const lip = mask(0, 1.582, 0.022, 0.013);
      return [-0.13 * x * lip, 0, 0.0045 * lip];
    },
    (v) =>
      Math.min(1, v("mouthPucker") + v("mouthFunnel") * 0.65) *
      (1 - 0.6 * v("jawOpen")),
  );
  shape(
    "chinTension",
    (x, y, z, mask) => {
      const chin = mask(0, 1.553, 0.026, 0.014);
      return [0, 0.0026 * chin, 0.003 * chin];
    },
    (v) =>
      Math.min(
        1,
        v("mouthShrugLower") +
          0.5 * (v("mouthPressLeft") + v("mouthPressRight")),
      ),
  );
  for (const { slot } of drivers) {
    mesh.morphTargetDictionary[g.morphAttributes.position[slot].name] = slot;
    mesh.morphTargetInfluences[slot] = 0;
  }
  return (value, amount) => {
    for (const { slot, drive } of drivers)
      mesh.morphTargetInfluences[slot] = amount ? amount * drive(value) : 0;
  };
}
