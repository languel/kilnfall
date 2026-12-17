import * as T from "three";

const unit = (x) => Math.max(0, Math.min(1, x));
const smooth = (lo, hi, x) => {
  const t = unit((x - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
};
const V = T.Vector3;
// Root each tapered ribbon in a triangle of the subdivided head. Static
// scalp fibres follow the skull. Brow and lash roots follow the moving skin.
export function groom(surface, head) {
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
        const x = Math.abs(p.x),
          y = p.y - 1600,
          z = p.z,
          sign = Math.sign(p.x);
        let lash = false;
        if (!facial) {
          const line =
            111 + 0.13 * x - 24 * smooth(36, 63, x) - 48 * smooth(59, 73, x);
          const edge = T.MathUtils.lerp(4 + 0.32 * x, line, smooth(-70, 44, z));
          if (y < edge - 1 + rand() * 6 || (x > 68 && y < 58) || y < 0)
            continue;
        } else {
          const arch =
            68 + 6 * Math.sin(unit((x - 15) / 43) * 3.45) - 0.13 * (x - 28);
          const brow =
            Math.abs(y - arch) <
              (4 - 2.3 * smooth(29, 53, x)) * (0.52 + rand() * 0.61) &&
            x > 12 + rand() * 3 &&
            x < 52 &&
            z > 62;
          const lashLine =
            46 +
            0.055 * (x - 31) +
            6 * Math.sqrt(unit(1 - ((x - 32) / 14) ** 2));
          lash =
            !brow &&
            Math.abs(y - lashLine) < 0.75 &&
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
        const lengthFactor = smooth(68, 136, y);
        const curl =
          Math.sin(p.x * 0.19 + p.z * 0.068) +
          0.55 * Math.cos(0.29 * y - 0.14 * z);
        const lift =
          (2.6 + lengthFactor * (10.5 + curl * 2.4)) * (0.62 + rand() * 0.53);
        const direction = new V(
          0.93 * lengthFactor + 0.21 * curl,
          0.25 + 0.42 * lengthFactor + 0.18 * curl,
          -0.69,
        );
        direction.projectOnPlane(n).normalize();
        const bend = new V().crossVectors(n, direction);
        const strandLength = (8 + 29 * lengthFactor) * (rand() * 0.43 + 0.72);
        const width = facial ? 0.048 + rand() * 0.055 : 0.17 + rand() * 0.24;
        const start = points.length / 3;
        const light = 0.52 + rand() * 0.6;
        const variation = rand() - 0.5;
        const offset = rand() * 2;
        let previous;
        for (let step = 0; step <= segments; step++) {
          const t = step / segments;
          const tip = p.clone();
          if (facial) {
            if (lash)
              tip.add(
                new V(
                  sign * (1 + variation) * t,
                  1.5 * t * t - 1.2 * t,
                  t * (3.5 + variation),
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
                lift * Math.sin(2.75 * t) - t * t * strandLength * 0.13 - 0.38,
              )
              .addScaledVector(direction, strandLength * t)
              .addScaledVector(
                bend,
                t * (curl * 3 + variation * 3) +
                  Math.sin(t * 6 + offset) * 0.57,
              );
          }
          const tangent = previous
            ? tip.clone().sub(previous).normalize()
            : facial
              ? new V(sign, 1, 0)
              : n;
          const cross = facial ? new V(0.44, -sign, 0.05) : bend;
          const intensity =
            light * (facial ? 0.62 : 0.36 + 0.64 * Math.sin(t * 2.7));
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
            p,
          });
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
  return () => {
    for (const { i, j, l, u, v, start, end, p } of roots) {
      for (let c = 0; c < 3; c++) {
        const shift =
          position.array[i * 3 + c] * (1 - u - v) +
          position.array[j * 3 + c] * u +
          position.array[l * 3 + c] * v -
          p.getComponent(c) * 0.001;
        for (let k = start + c; k < end; k += 3)
          strandsPosition.array[k] = rest[k] + shift;
      }
    }
    strandsPosition.needsUpdate = true;
  };
}
