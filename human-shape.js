import * as T from "three";

const smooth = (lo, hi, x) => T.MathUtils.smoothstep(x, lo, hi);
const bell = (x) => Math.exp(-x * x);

// The section is measured in the undeformed skeleton, in millimetres.
// Every contour is part of the skinned mesh, so there is no rigid cuff
// to slip or intersect when the forearm twists.
function garmentField(bind) {
  const sleeves = [14, 42].map((id) => ({
    wrist: bind[id].clone().multiplyScalar(1000),
    axis: bind[id]
      .clone()
      .sub(bind[id - 1])
      .normalize(),
  }));
  return (X, y, z) => {
    const x = Math.abs(X);
    const { axis, wrist } = sleeves[X > 0 ? 0 : 1];
    const forearm =
      (X - wrist.x) * axis.x +
      (y - wrist.y) * axis.y +
      (z - wrist.z) * axis.z +
      15;
    const collar =
      y - 1483 + 26 * smooth(-98, 17, z) - 21 * Math.min(1.3, (x / 76) ** 2);
    // Project the forearm plane only on that limb, never across the legs.
    return Math.max(collar, Math.min(forearm, x - 340, y - 760));
  };
}

export function tailor(neutral, ids, weights, ao, faces, bind) {
  const field = garmentField(bind);
  const points = Array.from(neutral),
    seam = [];
  for (let k = 0; k < points.length; k += 3)
    seam.push(
      field(points[k] * 1000, points[k + 1] * 1000, points[k + 2] * 1000),
    );
  // Cut shared edges only once. Interpolate and normalize the four dominant
  // joint influences for each new vertex. Negative is inside the garment.
  for (const level of [-20, -17, -14, -4, -1.2, 0, 0.75, 3]) {
    const cache = new Map(),
      next = [];
    function cut(i, j) {
      const key = Math.min(i, j) * 1000000 + Math.max(i, j);
      if (cache.has(key)) return cache.get(key);
      const t = (level - seam[i]) / (seam[j] - seam[i]);
      const k = seam.length;
      cache.set(key, k);
      for (let c = 0; c < 3; c++)
        points.push(T.MathUtils.lerp(points[i * 3 + c], points[j * 3 + c], t));
      seam.push(level);
      ao.push(T.MathUtils.lerp(ao[i], ao[j], t));
      const influence = new Map();
      for (const v of [i, j])
        for (let h = v * 4; h < v * 4 + 4; h++) {
          const w = weights[h] * (v === i ? 1 - t : t);
          if (w > 0) influence.set(ids[h], (influence.get(ids[h]) || 0) + w);
        }
      const selected = [...influence].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = selected.reduce((s, [, w]) => s + w, 0);
      for (let h = 0; h < 4; h++) {
        ids.push(selected[h]?.[0] ?? 0);
        weights.push((selected[h]?.[1] ?? 0) / sum);
      }
      return k;
    }
    for (let f = 0; f < faces.length; f += 3) {
      const a = faces[f],
        b = faces[f + 1],
        c = faces[f + 2];
      const A = seam[a] < level,
        B = seam[b] < level,
        C = seam[c] < level;
      if (A === B && B === C) {
        next.push(a, b, c);
        continue;
      }
      const [i, j, k] = A === B ? [c, a, b] : B === C ? [a, b, c] : [b, c, a];
      const u = cut(i, j),
        v = cut(i, k);
      next.push(i, u, v, u, j, k, u, k, v);
    }
    faces = next;
  }
  return { points: new Float32Array(points), seam, indices: faces };
}

// Profile in bind-space millimetres (forward, height above 1.6 m). The
// near-vertical edges follow the temple and the back of the SOMA helix.
// Use shortest distance to the outline so the fade has the same width
// above the ear and behind it, even where the boundary is almost vertical.
const earLine = [
  [39, 96],
  [25, 76],
  [18, 53],
  [15, 33],
  [12, 25],
  [8, 24],
  [5, 25],
  [3, 30],
  [1, 41],
  [-1, 46],
  [-5, 51],
  [-11, 55],
  [-18, 56],
  [-24, 55],
  [-29, 52],
  [-33, 46],
  [-35, 38],
  [-35.5, 27],
  [-36, 20],
  [-38, 13],
  [-42, 7],
  [-50, 1],
  [-63, -5],
  [-86, -11],
];
function earDistance(z, h) {
  let d2 = Infinity;
  let height = z > earLine[0][0] ? earLine[0][1] : earLine.at(-1)[1];
  for (let i = 1; i < earLine.length; i++) {
    const [z0, h0] = earLine[i - 1],
      [z1, h1] = earLine[i];
    const dz = z1 - z0,
      dh = h1 - h0;
    const t = T.MathUtils.clamp(
      ((z - z0) * dz + (h - h0) * dh) / (dz * dz + dh * dh),
      0,
      1,
    );
    d2 = Math.min(d2, (z - z0 - t * dz) ** 2 + (h - h0 - t * dh) ** 2);
    if (z <= z0 && z >= z1) height = h0 + ((z - z0) * dh) / dz;
  }
  return (h >= height ? 1 : -1) * Math.sqrt(d2);
}

export function hairBoundary(x, y, z, female) {
  const h = y - 1600;
  const theta = (Math.atan2(Math.abs(x), z + 12) * 180) / Math.PI;
  const forehead =
    109 +
    3 * smooth(0, 18, theta) -
    7 * smooth(18, 39, theta) -
    12 * smooth(39, 53, theta) -
    18 * smooth(53, 63, theta);
  const nape = -9 - 5 * smooth(151, 180, theta);
  const contour = smooth(51, 68, theta) * (1 - smooth(131, 153, theta));
  const jitter = Math.sin(0.158 * x + 0.043 * z);
  const base =
    h - (theta < 90 ? forehead : nape) - (female ? 3 : 0) + 1.25 * jitter;
  if (!contour) return base;
  // Pull back the finer sideburn on the tied style.
  const sideburn = female
    ? 10 * bell((z - 9) / 10) * (1 - smooth(28, 55, h))
    : 0;
  const distance = T.MathUtils.lerp(
    base,
    earDistance(z, h - sideburn) + 0.38 * jitter,
    contour,
  );
  // The projecting ear folds back onto the scalp in profile. Keep its
  // outer rim bare even where its projection overlaps the hair.
  if (Math.abs(x) > 79 && h < 60) return Math.min(-5, distance);
  return distance;
}

// Shape each preset around the same skeleton. Keep canonical coordinates
// intact for the facial solver, texture masks and animated brow attachments.
export function fitBody(g, female) {
  const { neutral, normal, position, seam } = g.attributes;
  const hair = new Float32Array(neutral.count);
  for (let i = 0; i < neutral.count; i++) {
    const X = neutral.getX(i) * 1000,
      x = Math.abs(X),
      y = neutral.getY(i) * 1000,
      z = neutral.getZ(i) * 1000;
    const side = Math.sign(X);
    hair[i] = hairBoundary(X, y, z, female);
    const front = smooth(-36, 29, z);
    const neck =
      smooth(1415, 1500, y) *
      (1 - smooth(1545, 1598, y)) *
      (1 - smooth(50, 83, x));
    const throat =
      front * (1 - smooth(38, 56, z)) * (1 - smooth(1533, 1556, y));
    const nape =
      smooth(1470, 1570, y) *
      (1 - smooth(1588, 1650, y)) *
      (1 - smooth(-74, -35, z));
    let dx = side * neck * (female ? -5 : 1.3) * smooth(0, 44, x);
    let dz = -neck * throat * (female ? 17 : 14) - 5 * nape;
    dz += front * bell((y - 1442) / 24) * bell(x / 44) * 5;
    let dy = 0;
    const lowerFace =
      bell((y - 1568) / 39) * smooth(-35, 18, z) * smooth(5, 49, x);
    dx += side * (female ? -4.8 : 3.8) * lowerFace;
    dy += (female ? 2.4 : -2) * bell((y - 1541) / 17) * smooth(30, 71, z);
    dz += (female ? -2.8 : 2.5) * bell((y - 1549) / 23) * smooth(37, 70, z);
    dz +=
      (female ? -3 : 2.6) *
      bell((y - 1614) / 16) *
      bell(x / 15) *
      smooth(82, 101, z);
    dz +=
      (female ? 2.7 : -0.9) *
      bell((y - 1622) / 16) *
      bell((x - 40) / 21) *
      front;
    dz +=
      (female ? -1.8 : 2.1) *
      bell((y - 1669) / 12) *
      bell((x - 28) / 20) *
      front;
    if (female) {
      // Keep the narrower jaw from pinching the lip corners inward.
      dx +=
        side *
        1.65 *
        smooth(0, 22, x) *
        bell((x - 22) / 18) *
        bell((y - 1579) / 15) *
        smooth(58, 78, z);
      dx -= side * 4 * smooth(69, 93, x) * bell((y - 1629) / 28);
    }
    const body = 1 - smooth(1400, 1490, y);
    const torso = body * (1 - smooth(155, 217, x)) * smooth(780, 990, y);
    const shoulder = bell((y - 1400) / 68) * bell((x - 164) / 63);
    dx += side * shoulder * (female ? -9 : 14);
    dx +=
      side *
      torso *
      smooth(30, 124, x) *
      ((female ? -16 : 4) * bell((y - 1100) / 104) +
        (female ? 14 : -5) * bell((y - 948) / 108));
    const chest =
      bell((y - (female ? 1281 : 1315)) / (female ? 62 : 81)) *
      bell((x - 75) / 70);
    dz += torso * smooth(-45, 50, z) * chest * (female ? 36 : 12);
    dz -=
      torso *
      (1 - smooth(-108, -40, z)) *
      bell((y - 955) / 91) *
      (female ? 8 : 2);
    const s = seam.getX(i);
    const suit = 1 - smooth(-1.2, 0.75, s);
    const trim =
      suit * (1.3 + 1.7 * smooth(-20, -14, s) + 0.65 * bell((s + 3) / 2));
    const limb =
      smooth(174, 229, x) * (1 - smooth(401, 471, x)) * smooth(975, 1130, y);
    const offset = trim + limb * (female ? -3 : 5.5);
    position.setXYZ(
      i,
      (X + dx + offset * normal.getX(i)) * 0.001,
      (y + dy + offset * normal.getY(i)) * 0.001,
      (z + dz + offset * normal.getZ(i)) * 0.001,
    );
  }
  g.setAttribute("hairDistance", new T.BufferAttribute(hair, 1));
  g.computeVertexNormals();
}
