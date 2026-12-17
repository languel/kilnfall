import { hairBoundary } from "./human-shape.js";
import * as T from "three";

const unit = (x) => Math.max(0, Math.min(1, x));
const smooth = (lo, hi, x) => {
  const t = unit((x - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
};
const V = T.Vector3;
// Root each tapered ribbon in a triangle of the subdivided head. Static
// scalp fibres follow the skull. Brow and lash roots follow the moving skin.
export function groom(surface, head, female) {
  let seed = 311;
  const rand = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296;
  const { neutral, position, normal } = surface.attributes;
  const idx = surface.index.array;
  const vertex = (i) =>
    new V().fromBufferAttribute(neutral, i).multiplyScalar(1000);
  const bary = (a, b, c, u, v) =>
    a
      .clone()
      .multiplyScalar(1 - u - v)
      .addScaledVector(b, u)
      .addScaledVector(c, v);
  const roots = [];
  function strands(facial) {
    const points = [],
      tangents = [],
      color = [],
      triangles = [];
    const segments = facial ? 3 : 6;
    for (let k = 0; k < idx.length; k += 3) {
      const i = idx[k],
        j = idx[k + 1],
        l = idx[k + 2];
      const Y = neutral.getY(i);
      if (Y < (facial ? 1.635 : 1.576) || (facial && Y > 1.69)) continue;
      const a = vertex(i),
        b = vertex(j),
        c = vertex(l);
      if (facial && (a.z < 55 || Math.abs(a.x) > 66)) continue;
      const shaped = [i, j, l].map((ix) =>
        new V().fromBufferAttribute(position, ix).multiplyScalar(1000),
      );
      const area = b.clone().sub(a).cross(c.clone().sub(a)).length() * 0.5;
      const count = Math.floor(area * (facial ? 1.95 : 0.3) + rand());
      for (let m = 0; m < count; m++) {
        let u = rand(),
          v = rand();
        if (u + v > 1) {
          u = 1 - u;
          v = 1 - v;
        }
        const p = bary(a, b, c, u, v);
        const root = bary(...shaped, u, v);
        const boundary = hairBoundary(p.x, p.y, p.z, female);
        const temple =
          smooth(48, 67, Math.abs(p.x)) *
          (1 - smooth(27, 45, p.z)) *
          smooth(-70, -41, p.z) *
          (1 - smooth(67, 96, p.y - 1600));
        const x = Math.abs(p.x),
          y = p.y - 1600,
          z = p.z,
          sign = Math.sign(p.x);
        let lash = false;
        if (!facial) {
          if (
            boundary <
              0.8 * temple + rand() * (6 - 3.4 * temple) - (1 - temple) ||
            (x > 79 && y < 59)
          )
            continue;
        } else {
          const arch =
            68 + 6 * Math.sin(unit((x - 15) / 43) * 3.45) - 0.13 * (x - 28);
          const brow =
            Math.abs(y - arch) <
              ((female ? 3.05 : 4) - 1.96 * smooth(29, 53, x)) *
                (0.52 + rand() * 0.61) &&
            x > 12 + rand() * 3 &&
            x < 52 &&
            z > 62;
          const span = (x - 32.5) / 13.5;
          const lashLine = 46.3 + span + 5.6 * (1 - span * span);
          lash =
            !brow &&
            Math.abs(y - lashLine) < 0.55 &&
            x > 20 &&
            x < 45 &&
            z > 68;
          if (!brow && !lash) continue;
        }
        const n = bary(
          ...[i, j, l].map((ix) => new V().fromBufferAttribute(normal, ix)),
          u,
          v,
        ).normalize();
        // Only grow lashes from the outer rim, never the inner fold.
        if (lash && n.z < 0.32) continue;
        const fade = smooth(-1, 26 - 16 * temple, boundary);
        const crown = smooth(65, 135, y);
        const wave =
          Math.sin(0.118 * p.x + 0.039 * z) +
          0.61 * Math.cos(y * 0.15 - 0.066 * z);
        const swept = smooth(25, 95, z) * smooth(66, 107, y);
        const lift =
          (female
            ? 4 + 5 * crown + 4 * swept
            : 1.4 + crown * (11 + wave * 3.2) + swept * 4) *
          (0.8 + rand() * 0.36) *
          (0.32 + 0.68 * fade);
        const direction = female
          ? new V(
              -0.012 * p.x + 0.62 * swept + 0.06 * wave,
              1.62 - y * 0.007,
              -0.98 - 0.006 * z,
            )
          : new V(
              1.21 * crown + 0.17 * wave,
              0.15 + 1.1 * swept + 0.1 * wave,
              -0.7,
            );
        if (temple > 0) {
          // Comb back across the arch, down behind it and away from the rim.
          const back = smooth(24, 44, -z);
          const along = 1 - smooth(37, 63, y);
          const fall =
            along * (z > 0 ? (female ? 1 : -0.86) : (female ? 0.8 : -1) * back);
          direction.lerp(
            new V(0, fall + 0.1 * wave, -1 + 0.82 * along + 0.18 * wave),
            temple,
          );
        }
        direction.projectOnPlane(n).normalize();
        const bend = new V().crossVectors(n, direction);
        const strandLength =
          (female ? 17 + crown * 23 : 4 + crown * 32 + swept * 8) *
          (0.33 + 0.67 * fade) *
          (1 + temple * (female ? -0.53 : 0.37)) *
          (0.77 + 0.43 * rand());
        const width = facial
          ? 0.045 + rand() * 0.049
          : (0.19 + rand() * 0.22) * (0.47 + 0.53 * fade);
        const start = points.length / 3;
        const light = 0.52 + rand() * 0.6;
        const variation = rand() - 0.5;
        const offset = rand() * 2;
        let previous;
        for (let step = 0; step <= segments; step++) {
          const t = step / segments;
          const tip = root.clone();
          if (facial) {
            if (lash)
              tip.add(
                new V(
                  sign * (1 + variation) * t,
                  1.5 * t * t - 1.2 * t,
                  t * ((female ? 5.1 : 3.5) + variation),
                ),
              );
            else
              tip
                .add(
                  new V(
                    sign * t * (4 + variation),
                    t * (4 - 5 * smooth(12, 37, x) + variation * 3) -
                      1.8 * t * t,
                    -t * 1.2 * smooth(26, 50, x),
                  ),
                )
                .addScaledVector(n, 1.05 * Math.sin(t * 2.7));
          } else {
            tip
              .addScaledVector(
                n,
                lift * Math.sin(2.75 * t) -
                  t * t * strandLength * 0.13 -
                  0.38 +
                  0.3 * temple,
              )
              .addScaledVector(direction, strandLength * t)
              .addScaledVector(
                bend,
                t * (wave * (female ? 1.7 : 2.7) + variation * 1.8) * crown +
                  Math.sin(t * 6 + offset) * 0.32 * fade,
              );
          }
          const tangent = previous
            ? tip.clone().sub(previous).normalize()
            : facial
              ? new V(sign, 1, 0)
              : n;
          const cross = facial ? new V(0.44, -sign, 0.05) : bend;
          const intensity =
            light *
            (facial
              ? 0.62
              : (1 - 0.22 * temple) * (0.36 + 0.64 * Math.sin(t * 2.7)));
          for (const d of [-1, 1]) {
            const pt = tip
              .clone()
              .addScaledVector(cross, d * width * (1 - 0.98 * t));
            points.push(pt.x * 0.001, pt.y * 0.001, pt.z * 0.001);
            tangents.push(...tangent.toArray());
            color.push(intensity);
          }
          if (step) {
            const q = start + step * 2;
            triangles.push(q - 2, q - 1, q, q, q - 1, q + 1);
          }
          previous = tip;
        }
        if (facial)
          roots.push({
            i,
            j,
            l,
            u,
            v,
            start: start * 3,
            end: points.length,
            p: root,
            lash,
          });
      }
    }
    if (female && !facial) {
      // Wind locks around a knot seated at the back of the crown.
      const pivot = new V(0, 1733, -72);
      for (let strand = 0; strand < 3600; strand++) {
        const a = rand() * Math.PI * 2,
          phase = rand() * 6.28;
        const start = points.length / 3;
        const radius = 22 + 6 * rand() + 2.4 * Math.sin(7 * a);
        const pigment = 0.5 + rand() * 0.5;
        let prev;
        for (let k = 0; k <= 12; k++) {
          const t = k / 12,
            phi = 2 * Math.PI * t + phase;
          const angle = a + 1.9 * t + 0.082 * Math.sin(phi * 2 + phase);
          const dist = 25 + radius * Math.cos(phi);
          const point = new V(
            dist * Math.sin(angle),
            dist * Math.cos(angle) * 0.91,
            radius * 1.47 * Math.sin(phi),
          );
          point.applyAxisAngle(new V(1, 0, 0), 0.55).add(pivot);
          const tangent = prev
            ? point.clone().sub(prev).normalize()
            : new V(0, 1, 0);
          for (const side of [-1, 1]) {
            points.push(
              (point.x + side * 0.31 * Math.cos(angle)) * 0.001,
              (point.y - side * 0.31 * Math.sin(angle)) * 0.001,
              point.z * 0.001,
            );
            tangents.push(...tangent.toArray());
            color.push(pigment * (0.69 + 0.16 * Math.cos(phi)));
          }
          if (k) {
            const q = start + 2 * k;
            triangles.push(q - 2, q - 1, q, q, q - 1, q + 1);
          }
          prev = point;
        }
      }
    }
    const geometry = new T.BufferGeometry();
    geometry.setIndex(triangles);
    geometry.setAttribute("position", new T.Float32BufferAttribute(points, 3));
    geometry.setAttribute(
      "tangentDir",
      new T.Float32BufferAttribute(tangents, 3),
    );
    geometry.setAttribute("shade", new T.Float32BufferAttribute(color, 1));
    const material = new T.ShaderMaterial({
      side: T.DoubleSide,
      vertexShader: `
    attribute vec3 tangentDir;
    attribute float shade;
    varying vec3 strand;
    varying float tint;
    void main(){
      strand=normalMatrix*tangentDir;
      tint=shade;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
      fragmentShader: `
    varying vec3 strand;
    varying float tint;
    void main(){
      vec3 t=normalize(strand);
      float h=dot(t,normalize(vec3(-.38,.42,1.)));
      float rim=dot(t,normalize(vec3(.88,.65,.33)));
      vec3 color=vec3(.046,.023,.015)*tint;
      color+=tint*tint*(vec3(.077,.060,.042)*exp(-19.*h*h)+vec3(.041,.044,.052)*exp(-28.*rim*rim));
      gl_FragColor=vec4(color,1.);
      #include <colorspace_fragment>
    }`,
    });
    head.add(new T.Mesh(geometry, material));
    return geometry.attributes.position;
  }
  strands(false);
  const strandsPosition = strands(true);
  const rest = strandsPosition.array.slice();
  return (leftBlink, rightBlink) => {
    for (const { i, j, l, u, v, start, end, p, lash } of roots) {
      for (let c = 0; c < 3; c++) {
        const shift =
          position.array[i * 3 + c] * (1 - u - v) +
          position.array[j * 3 + c] * u +
          position.array[l * 3 + c] * v -
          p.getComponent(c) * 0.001;
        for (let k = start + c; k < end; k += 3)
          strandsPosition.array[k] = rest[k] + shift;
      }
      if (lash) {
        // Tip the lashes down with the lid, pivoting at the moving root.
        const blink = p.x > 0 ? leftBlink : rightBlink;
        for (let k = start; k < end; k += 3) {
          const length = rest[k + 2] - p.z * 0.001;
          strandsPosition.array[k + 1] -= length * blink * 0.54;
          strandsPosition.array[k + 2] -= length * blink * 0.16;
        }
      }
    }
    strandsPosition.needsUpdate = true;
  };
}
