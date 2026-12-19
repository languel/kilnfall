import * as T from "three";

const body = [
  [15, 13, 11, 12, 14, 16],
  [11, 23, 24, 12],
  [23, 25, 27, 29, 31, 27],
  [24, 26, 28, 30, 32, 28],
];
const fingers = [
  [0, 1, 2, 3, 4],
  [0, 5, 6, 7, 8],
  [5, 9, 10, 11, 12],
  [9, 13, 14, 15, 16],
  [13, 17, 18, 19, 20],
  [17, 0],
];

// Use plane-local coordinates so guides follow the exact video transform,
// including during locked scrubs. Sizes stay in screen pixels when zooming.
export function referenceGuides(plane) {
  function batch(color, size, capacity) {
    const geometry = new T.BufferGeometry();
    const pos = new T.BufferAttribute(new Float32Array(capacity * 3), 3);
    geometry.setAttribute("position", pos);
    const opts = {
      color,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    };
    const mesh = size
      ? new T.Points(
          geometry,
          new T.PointsMaterial({ ...opts, size, sizeAttenuation: false }),
        )
      : new T.LineSegments(geometry, new T.LineBasicMaterial(opts));
    mesh.frustumCulled = false;
    plane.add(mesh);
    let n = 0;
    return {
      add(x, y, mirror) {
        if (n < capacity)
          pos.setXYZ(n++, mirror ? 0.5 - x : x - 0.5, 0.5 - y, 0);
      },
      flush() {
        mesh.visible = n > 0;
        if (n) {
          geometry.setDrawRange(0, n);
          pos.needsUpdate = true;
        }
        n = 0;
      },
    };
  }
  const joints = batch(0x73ffbc, 5, 33),
    bones = batch(0x73ffbc, 0, 64);
  const tips = batch(0x53caff, 4, 42),
    hands = batch(0x53caff, 0, 96);
  const face = batch(0xffdc65, 2, 800);
  let prev, flags;
  return ({ data, mirror, landmarks, skeleton }) => {
    const state = +mirror + 2 * landmarks + 4 * skeleton;
    if (prev === data && state === flags) return;
    prev = data;
    flags = state;
    function draw(points, chains, dots, lines) {
      const ok = (p) =>
        p &&
        // Hand landmarks have no per-point visibility score.
        (chains === fingers || p.visibility >= 0.46) &&
        p.x >= 0 &&
        p.x <= 1 &&
        p.y >= 0 &&
        p.y <= 1;
      if (landmarks)
        for (const p of points) if (ok(p)) dots.add(p.x, p.y, mirror);
      if (skeleton)
        for (const chain of chains)
          for (let i = 1; i < chain.length; i++) {
            const a = points[chain[i - 1]],
              b = points[chain[i]];
            if (ok(a) && ok(b)) {
              lines.add(a.x, a.y, mirror);
              lines.add(b.x, b.y, mirror);
            }
          }
    }
    if (data?.image) draw(data.image, body, joints, bones);
    for (const hand of data?.hands ?? [])
      draw(hand.points, fingers, tips, hands);
    const m = data?.face?.gnm ?? data?.face?.mesh;
    if (landmarks && m)
      for (let i = 0; i < m.length; i += 3)
        if (m[i] >= 0 && m[i] <= 1 && m[i + 1] >= 0 && m[i + 1] <= 1)
          face.add(m[i], m[i + 1], mirror);
    for (const b of [joints, bones, tips, hands, face]) b.flush();
  };
}
