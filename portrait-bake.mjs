// Bake diffuse visibility from the neutral SOMA surface. Use a deterministic
// orthographic depth pass over the head from a Fibonacci sphere of directions.
import { readFileSync, writeFileSync } from "node:fs";
import { BufferGeometry, BufferAttribute } from "three";

const { layout } = JSON.parse(readFileSync("public/soma_body.json"));
const buf = readFileSync("public/soma_body.bin");
const attr = (Type, { offset, length }) =>
  new Type(buf.buffer, buf.byteOffset + offset, length);
const pos = attr(Float32Array, layout.position),
  idx = attr(Uint32Array, layout.index);
const geom = new BufferGeometry();
geom.setAttribute("position", new BufferAttribute(pos, 3));
geom.setIndex(new BufferAttribute(idx, 1));
geom.computeVertexNormals();
const n = geom.attributes.normal.array;
const count = pos.length / 3,
  size = 512;
const depth = new Float32Array(size * size);
const x = new Float32Array(count),
  y = x.slice(),
  z = x.slice(),
  lit = x.slice(),
  total = x.slice();
const region = [],
  tris = [];
for (let i = 0; i < count; i++) if (pos[3 * i + 1] > 1.32) region.push(i);
for (let i = 0; i < idx.length; i += 3)
  if (pos[3 * idx[i] + 1] > 1.36) tris.push(idx[i], idx[i + 1], idx[i + 2]);
const samples = 144;
for (let s = 0; s < samples; s++) {
  const h = 1 - (2 * (s + 0.5)) / samples,
    r = Math.sqrt(1 - h * h),
    a = s * 2.39996323,
    c = Math.cos(a),
    d = Math.sin(a);
  depth.fill(-1000);
  for (const i of region) {
    const X = pos[i * 3] * 1200,
      Y = (pos[i * 3 + 1] - 1.59) * 1200,
      Z = pos[i * 3 + 2] * 1200;
    x[i] = 256 + X * c - Z * d;
    y[i] = 256 + Y * r - h * (X * d + Z * c);
    z[i] = Y * h + r * (X * d + Z * c);
  }
  for (let j = 0; j < tris.length; j += 3) {
    const i = tris[j],
      u = tris[j + 1],
      v = tris[j + 2];
    const ax = x[i],
      ay = y[i],
      bx = x[u] - ax,
      by = y[u] - ay,
      cx = x[v] - ax,
      cy = y[v] - ay;
    const det = bx * cy - by * cx;
    if (det < 0.001) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(ax, x[u], x[v]))),
      x1 = Math.min(size - 1, Math.max(ax, x[u], x[v]));
    const y0 = Math.max(0, Math.ceil(Math.min(ay, y[u], y[v]))),
      y1 = Math.min(size - 1, Math.max(ay, y[u], y[v]));
    for (let py = y0; py <= y1; py++)
      for (let px = x0; px <= x1; px++) {
        const du = ((px - ax) * cy - (py - ay) * cx) / det,
          dv = ((py - ay) * bx - (px - ax) * by) / det;
        if (du < 0 || dv < 0 || du + dv > 1) continue;
        const k = py * size + px;
        depth[k] = Math.max(
          depth[k],
          z[i] + du * (z[u] - z[i]) + dv * (z[v] - z[i]),
        );
      }
  }
  for (const i of region) {
    const cos = n[i * 3] * r * d + n[i * 3 + 1] * h + n[i * 3 + 2] * r * c;
    if (cos <= 0) continue;
    total[i] += cos;
    if (depth[Math.round(x[i]) + size * Math.round(y[i])] < z[i] + 0.85 / cos)
      lit[i] += cos;
  }
}
writeFileSync(
  "public/portrait.bin",
  Uint8Array.from(total, (weight, i) =>
    Math.round(255 * (weight && pos[3 * i + 1] > 1.42 ? lit[i] / weight : 1)),
  ),
);
