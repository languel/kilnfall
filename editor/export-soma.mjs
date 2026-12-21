// node editor/export-soma.mjs OUTPUT [Unstill public/figures directory]
// Keep only the sculpture surfaces. Rebuild all skeletons from MotionBricks,
// without copying Kimodo's bind matrices or any of the embedded performances.
import fs from "node:fs";
import {
  Matrix4,
  Quaternion,
  Vector3,
  BufferGeometry,
  BufferAttribute,
} from "three";
import { soma77 } from "./soma77.js";
import assert from "node:assert/strict";
const [, , out, figures] = process.argv;
const json = (path) => JSON.parse(fs.readFileSync(path));
const { bind, layout } = json("public/soma_body.json"),
  sk = json("public/skeleton.json");
assert.deepEqual(sk.joint_names, soma77);
const rest = soma77.map((_, i) =>
  new Matrix4().fromArray(
    bind[i].map((v, k) => (k % 4 === 3 ? Number(k === 15) : v)),
  ),
);
const license = fs.readFileSync("SOMA-LICENSE.txt", "utf8");
const credit =
  "Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. MotionBricks SOMA rig, Apache-2.0. Converted by Improteca and Kilnfall to metres, triangulated, four influences per vertex, exported as glTF. https://github.com/NVlabs/motionbricks/blob/v0.2.0/LICENSE";
const uint = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};
fs.mkdirSync(out, { recursive: true });
let aPose;
function exportRig(name, meshOnly = false) {
  const gltf = {
    asset: {
      version: "2.0",
      generator: "Kilnfall SOMA77",
      copyright: credit,
      extras: { license },
    },
    scene: 0,
    scenes: [{ nodes: [0, 77] }],
    nodes: [],
    skins: [],
    accessors: [],
    buffers: [],
    bufferViews: [],
  };
  const chunks = [];
  let size = 0;
  function view(data) {
    const offset = size;
    chunks.push(data, Buffer.alloc((4 - (data.length % 4)) % 4));
    size += (data.length + 3) & ~3;
    return (
      gltf.bufferViews.push({
        buffer: 0,
        byteOffset: offset,
        byteLength: data.length,
      }) - 1
    );
  }
  function acc(data, meta) {
    return gltf.accessors.push({ ...meta, bufferView: view(data) }) - 1;
  }
  if (meshOnly) {
    gltf.scenes[0].nodes = [0];
    gltf.nodes.push({ name, mesh: 0 });
    delete gltf.skins;
    gltf.asset = { version: "2.0", generator: "Kilnfall" };
  } else {
    for (const [i, joint] of soma77.entries()) {
      const p = sk.parents[i],
        m = p < 0 ? rest[i] : rest[p].clone().invert().multiply(rest[i]);
      const t = new Vector3(),
        q = new Quaternion();
      m.decompose(t, q, new Vector3());
      gltf.nodes.push({
        name: joint,
        translation: t.toArray(),
        rotation: q.normalize().toArray(),
      });
      if (p >= 0) (gltf.nodes[p].children ??= []).push(i);
    }
    const inverse = new Float32Array(
      rest.flatMap((m) => m.clone().invert().toArray()),
    );
    gltf.skins.push({
      joints: soma77.map((_, i) => i),
      skeleton: 0,
      inverseBindMatrices: acc(Buffer.from(inverse.buffer), {
        componentType: 5126,
        count: 77,
        type: "MAT4",
      }),
    });
    gltf.nodes.push({ name, mesh: 0, skin: 0 });
  }
  const attributes = {},
    primitive = { attributes, material: 0 };
  gltf.meshes = [{ primitives: [primitive] }];
  if (name === "soma77") {
    const data = fs.readFileSync("public/soma_body.bin");
    const array = (key, Type) =>
      new Type(
        data.buffer,
        data.byteOffset + layout[key].offset,
        layout[key].length,
      );
    const geo = new BufferGeometry()
      .setAttribute(
        "position",
        new BufferAttribute(array("position", Float32Array), 3),
      )
      .setIndex(new BufferAttribute(array("index", Uint32Array), 1));
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    const add = (a, type, width, componentType = 5126, extra = {}) =>
      acc(Buffer.from(a.buffer, a.byteOffset, a.byteLength), {
        count: a.length / width,
        type,
        componentType,
        ...extra,
      });
    attributes.POSITION = add(geo.attributes.position.array, "VEC3", 3, 5126, {
      min: geo.boundingBox.min.toArray(),
      max: geo.boundingBox.max.toArray(),
    });
    attributes.NORMAL = add(geo.attributes.normal.array, "VEC3", 3);
    attributes.JOINTS_0 = add(array("skinIndex", Uint16Array), "VEC4", 4, 5123);
    attributes.WEIGHTS_0 = add(array("skinWeight", Float32Array), "VEC4", 4);
    primitive.indices = add(geo.index.array, "SCALAR", 1, 5125);
    gltf.materials = [
      {
        pbrMetallicRoughness: {
          baseColorFactor: [0.83, 0.067, 0.026, 1],
          metallicFactor: 0,
          roughnessFactor: 0.59,
        },
      },
    ];
  } else {
    const b = fs.readFileSync(figures + "/" + name + ".glb"),
      end = 20 + b.readUInt32LE(12),
      src = JSON.parse(b.subarray(20, end));
    assert.deepEqual(
      src.skins[0].joints.map((i) => src.nodes[i].name),
      soma77,
    );
    assert.equal(src.meshes[0].primitives.length, 1);
    const read = (id) => {
      const v = src.bufferViews[id],
        start = end + 8 + (v.byteOffset || 0);
      assert(!v.byteStride);
      return b.subarray(start, start + v.byteLength);
    };
    const copy = (id) => {
      const a = src.accessors[id];
      return acc(read(a.bufferView), a);
    };
    const p = src.meshes[0].primitives[0];
    const ids = src.accessors[p.attributes.JOINTS_0],
      weights = src.accessors[p.attributes.WEIGHTS_0];
    assert.equal(weights.componentType, 5126);
    const indices = read(ids.bufferView),
      values = read(weights.bufferView);
    const stride = ids.componentType === 5123 ? 2 : 1;
    for (let i = 0; i < ids.count * 4; i++)
      if (values.readFloatLE(4 * i) === 0)
        indices.fill(0, i * stride, (i + 1) * stride);
    // Two sculptures were carved in a T pose. Transform their mesh into
    // Aril's A pose first, since the Unstill and MotionBricks bone axes differ.
    const ibm = read(
      src.accessors[src.skins[0].inverseBindMatrices].bufferView,
    );
    const matrices = soma77.map((_, i) =>
      new Matrix4().fromArray(
        new Float32Array(ibm.buffer, ibm.byteOffset + i * 64, 16),
      ),
    );
    if (name === "aril") aPose = matrices.map((m) => m.clone().invert());
    if (name === "brijn" || name === "mannequin") {
      const transforms = matrices.map((m, i) => aPose[i].clone().multiply(m));
      for (const key of ["POSITION", "NORMAL"]) {
        const meta = src.accessors[p.attributes[key]],
          data = read(meta.bufferView);
        const xyz = new Float32Array(
          data.buffer,
          data.byteOffset,
          meta.count * 3,
        );
        const min = new Vector3(Infinity, Infinity, Infinity),
          max = min.clone().negate();
        for (let i = 0; i < meta.count; i++) {
          const result = new Vector3();
          for (let j = 4 * i; j < 4 * i + 4; j++) {
            const w = values.readFloatLE(j * 4);
            if (!w) continue;
            const matrix = transforms[indices.readUIntLE(j * stride, stride)];
            const v = new Vector3().fromArray(xyz, 3 * i);
            result.addScaledVector(
              key === "NORMAL"
                ? v.transformDirection(matrix)
                : v.applyMatrix4(matrix),
              w,
            );
          }
          if (key === "NORMAL") result.normalize();
          result.toArray(xyz, 3 * i);
          min.min(result);
          max.max(result);
        }
        if (meta.min) meta.min = min.toArray();
        if (meta.max) meta.max = max.toArray();
      }
    }
    for (const [k, v] of Object.entries(p.attributes)) {
      if (meshOnly && /^(JOINTS|WEIGHTS)_/.test(k)) continue;
      attributes[k] = copy(v);
    }
    primitive.indices = copy(p.indices);
    gltf.materials = src.materials;
    if (src.images) {
      gltf.images = src.images.map((im) => ({
        ...im,
        bufferView: view(read(im.bufferView)),
      }));
      gltf.textures = src.textures;
    }
    const sculpture =
      "Original sculpture by Unstill. CC0 1.0 Universal https://creativecommons.org/publicdomain/zero/1.0/";
    gltf.asset.copyright = meshOnly ? sculpture : sculpture + " " + credit;
    gltf.asset.extras = {
      ...gltf.asset.extras,
      meshLicense: "CC0-1.0",
      ...(!meshOnly && { rigLicense: "Apache-2.0" }),
    };
  }
  gltf.buffers.push({ byteLength: size });
  const doc = Buffer.from(JSON.stringify(gltf)),
    header = Buffer.concat([doc, Buffer.alloc((4 - (doc.length % 4)) % 4, 32)]);
  fs.writeFileSync(
    out +
      (meshOnly ? "/cc0/" : "/") +
      (name === "soma77" ? name : "unstill-" + name) +
      ".glb",
    Buffer.concat([
      Buffer.from("glTF"),
      uint(2),
      uint(28 + header.length + size),
      uint(header.length),
      Buffer.from("JSON"),
      header,
      uint(size),
      Buffer.from("BIN\0"),
      ...chunks,
    ]),
  );
}
exportRig("soma77");
if (figures) {
  fs.mkdirSync(out + "/cc0", { recursive: true });
  for (const n of ["aril", "axis", "brijn", "cinder", "lattice", "mannequin"]) {
    exportRig(n);
    exportRig(n, true);
  }
}
