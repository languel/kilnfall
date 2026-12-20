import * as T from "three";
import { faceShapes } from "./face.js";
import { shoulderShapes } from "./shoulder-shapes.js";

// Both the capture viewport and the editor use the same skin and bind pose.
export async function createSoma(base = "./") {
  const [m, sk, buf] = await Promise.all(
    ["soma_body.json", "skeleton.json", "soma_body.bin"].map(async (f) => {
      const r = await fetch(base + f);
      return f.endsWith("bin") ? r.arrayBuffer() : r.json();
    }),
  );
  const geom = new T.BufferGeometry();
  for (const [attr, a] of Object.entries(m.layout)) {
    const Type = {
      uint16: Uint16Array,
      uint32: Uint32Array,
      float32: Float32Array,
    }[a.type];
    const data = new T.BufferAttribute(
      new Type(buf, a.offset, a.length),
      attr === "index" ? 1 : attr === "position" ? 3 : 4,
    );
    if (attr === "index") geom.setIndex(data);
    else geom.setAttribute(attr, data);
  }
  geom.computeVertexNormals();
  const expressions = faceShapes(geom);
  shoulderShapes(geom);
  const mesh = new T.SkinnedMesh(
    geom,
    new T.MeshStandardMaterial({
      color: 0xeb492c,
      roughness: 0.59,
      fog: false,
    }),
  );
  const bones = sk.parents.map(() => new T.Bone());
  const bind = bones.map((b, i) => new T.Vector3().fromArray(m.bind[i], 12));
  // Each bone stores a world-space displacement from the original SOMA bind pose.
  bones.forEach((b) => mesh.add(b));
  // Keep the clay model monochrome, with a recessed shadow behind
  // the moving lips so the aperture reads clearly against the skin.
  const cavity = new T.Mesh(
    new T.SphereGeometry(1, 24, 16),
    new T.MeshBasicMaterial({ color: 0x5d190f }),
  );
  cavity.position.set(0, 1.575, 0.052);
  cavity.scale.set(0.028, 0.022, 0.029);
  bones[6].add(cavity);
  mesh.bind(new T.Skeleton(bones));
  mesh.frustumCulled = false;
  return { mesh, bones, bind, sk, expressions };
}
