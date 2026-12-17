import { tailor, fitBody } from "./human-shape.js";
import { groom } from "./groom.js";
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { portraitMaterial } from "./portrait-material.js";
import { morphWeight } from "./channels.js";

const unit = (x) => Math.max(0, Math.min(1, x));
const gaussian = (x, y) => Math.exp(-x * x - y * y);

// Subdivide only the head. Split shared edges once, including transition
// triangles at the neck. Keep neutral coordinates for skin shading.
function surface(source, ao, bind, female) {
  const { position, skinIndex, skinWeight } = source.attributes;
  const xyz = Array.from(position.array),
    ids = Array.from(skinIndex.array),
    weights = Array.from(skinWeight.array),
    faces = [],
    edges = new Map(),
    adjacent = [];
  function edge(i, j) {
    if (position.getY(i) < 1.413 || position.getY(j) < 1.413) return -1;
    const key = Math.min(i, j) * position.count + Math.max(i, j);
    if (edges.has(key)) return edges.get(key);
    const k = xyz.length / 3;
    edges.set(key, k);
    for (let c = 0; c < 3; c++) xyz.push((xyz[3 * i + c] + xyz[3 * j + c]) / 2);
    ao.push((ao[i] + ao[j]) / 2);
    const combined = new Map();
    for (const index of [i, j])
      for (let c = 4 * index; c < 4 * index + 4; c++)
        if (weights[c])
          combined.set(ids[c], (combined.get(ids[c]) || 0) + weights[c] / 2);
    const sorted = [...combined].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = sorted.reduce((s, [, w]) => s + w, 0);
    for (let c = 0; c < 4; c++) {
      ids.push(sorted[c]?.[0] ?? 0);
      weights.push((sorted[c]?.[1] ?? 0) / sum);
    }
    return k;
  }
  const index = source.index.array;
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i],
      b = index[i + 1],
      c = index[i + 2],
      u = edge(a, b),
      v = edge(b, c),
      w = edge(c, a);
    if (u >= 0 && v >= 0 && w >= 0)
      faces.push(a, u, w, u, b, v, w, v, c, u, v, w);
    else if (u >= 0) faces.push(a, u, c, u, b, c);
    else if (v >= 0) faces.push(b, v, a, v, c, a);
    else if (w >= 0) faces.push(c, w, b, w, a, b);
    else faces.push(a, b, c);
  }
  for (let i = 0; i < faces.length; i += 3)
    for (let j = 0; j < 3; j++) {
      const a = faces[i + j],
        b = faces[i + ((j + 1) % 3)];
      if (xyz[a * 3 + 1] > 1.421) (adjacent[a] ??= []).push(b);
    }
  const neutral = new Float32Array(xyz);
  for (let pass = 0; pass < 3; pass++) {
    const prior = neutral.slice();
    adjacent.forEach((list, i) => {
      for (let j = 0; j < 3; j++) {
        const avg =
          list.reduce((sum, k) => sum + prior[3 * k + j], 0) / list.length;
        neutral[3 * i + j] += 0.39 * (avg - prior[3 * i + j]);
      }
    });
  }
  const { points, seam, indices } = tailor(
    neutral,
    ids,
    weights,
    ao,
    faces,
    bind,
  );
  const g = new T.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute("seam", new T.Float32BufferAttribute(seam, 1));
  g.setAttribute(
    "position",
    new T.BufferAttribute(points.slice(), 3).setUsage(T.DynamicDrawUsage),
  );
  g.setAttribute("neutral", new T.BufferAttribute(points, 3));
  g.setAttribute("ao", new T.Float32BufferAttribute(ao, 1));
  g.setAttribute("skinIndex", new T.Uint16BufferAttribute(ids, 4));
  g.setAttribute("skinWeight", new T.Float32BufferAttribute(weights, 4));
  g.computeVertexNormals();
  fitBody(g, female);
  return g;
}

// Per-vertex action coefficients in millimetres. Combine before skinning so
// all facial landmarks follow the original SOMA head and neck transforms.
function buildFace(g) {
  const { neutral, position, skinIndex, skinWeight } = g.attributes;
  const groups = [[], []];
  const base = position.array.slice();
  for (let i = 0; i < neutral.count; i++) {
    const X = neutral.getX(i) * 1000,
      x = Math.abs(X),
      y = neutral.getY(i) * 1000 - 1600,
      z = neutral.getZ(i) * 1000;
    let jaw = 0;
    for (let k = 4 * i; k < 4 * i + 4; k++)
      if (skinIndex.array[k] === 8) {
        jaw += skinWeight.array[k];
        skinIndex.array[k] = 6;
      }
    if (!jaw && (y < -72 || y > 104 || z < 22 || x > 76)) continue;
    const side = X > 0 ? 1 : -1;
    const fall = unit((z - 43) / 24);
    const mask = (a, b, w, h) => gaussian((x - a) / w, (y - b) / h) * fall;
    const lid = mask(32, 46, 16, 11);
    // Taper lid travel to zero at both canthi. The upper and lower
    // margins meet just below the eye centre on the same shallow arc.
    const u = (x - 32.5) / 13.5;
    const upper = y > 46 + u;
    const blink =
      unit(1 - u * u) *
      unit((z - 61) / 8) *
      unit(1 - (Math.abs(y - 46.3) - 5.8) / 10);
    const brow = mask(30, 70, 25, 12),
      inner = mask(12, 69, 13, 12);
    const mouth = mask(0, -21, 29, 14),
      corner = mask(23, -21, 13, 12),
      cheek = mask(43, 20, 23, 21);
    const lip =
      unit((z - 70) / 12) *
      unit((31 - x) / 14) *
      unit((18 - Math.abs(y + 21)) / 11);
    const crease = mask(20 - (y + 4) * 0.41, -5, 4, 13);
    groups[X > 0 ? 0 : 1].push({
      i: i * 3,
      X,
      x,
      y,
      z,
      side,
      jaw,
      upper,
      lid,
      blink,
      brow,
      inner,
      mouth,
      corner,
      cheek,
      lip,
      crease,
      outer: mask(45, 70, 17, 10),
      nose: mask(13, 7, 12, 10),
      chin: mask(0, -46, 23, 14),
      low: mask(32, 39, 17, 6),
    });
  }
  return (val, amount) => {
    const open = val("jawOpen"),
      seal = Math.min(open, val("mouthClose")),
      angle = open * 0.365,
      cos = Math.cos(angle),
      sin = Math.sin(angle);
    const shift = val("jawLeft") - val("jawRight"),
      slide = val("mouthLeft") - val("mouthRight");
    const purse = val("mouthPucker"),
      round = val("mouthFunnel"),
      forward = val("jawForward");
    const browUp = val("browInnerUp"),
      puff = val("cheekPuff");
    const rollLower = val("mouthRollLower"),
      rollUpper = val("mouthRollUpper"),
      shrugLower = val("mouthShrugLower"),
      shrugUpper = val("mouthShrugUpper");
    const centerSmile = (val("mouthSmileLeft") + val("mouthSmileRight")) * 0.5;
    const parted = unit((open - seal) / 0.2);
    for (const [j, name] of ["Left", "Right"].entries()) {
      const s = (k) => val(k + name);
      const smile = s("mouthSmile"),
        frown = s("mouthFrown"),
        dimple = s("mouthDimple"),
        stretch = s("mouthStretch");
      const press = s("mouthPress"),
        lower = s("mouthLowerDown"),
        raise = s("mouthUpperUp");
      const lift = s("browOuterUp"),
        down = s("browDown"),
        sneer = s("noseSneer");
      const blink = unit(s("eyeBlink") * 1.09),
        wide = s("eyeWide"),
        squint = s("eyeSquint"),
        squeeze = s("cheekSquint");
      const glance = s("eyeLookUp") - s("eyeLookDown");
      const arr = position.array;
      for (const a of groups[j]) {
        const {
          i,
          X,
          x,
          y,
          z,
          side,
          jaw,
          upper,
          lid,
          blink: b,
          brow,
          inner,
          mouth,
          corner,
          cheek,
          lip,
          crease,
          outer,
          nose,
          chin,
          low,
        } = a;
        const cheekUp = squeeze + amount * 0.32 * smile;
        let dx =
          side *
          (corner * (6 * smile + 6 * stretch + 3 * dimple - 2 * frown) +
            cheek * (cheekUp + 3 * puff) -
            brow * down * 2);
        let dy =
          corner * ((10 - 2.6 * parted) * smile - 7 * frown + 2 * dimple) +
          cheek * 5 * cheekUp +
          low * (1.4 * cheekUp + 1.9 * squint);
        let dz =
          cheek * (4.8 * cheekUp + 9 * puff) -
          corner * (3.4 * smile + 3 * dimple) -
          crease * amount * 2.5 * smile;
        dx +=
          jaw * shift * 7 +
          mouth * (slide * 8 - X * (0.38 * purse + 0.28 * round));
        dy += jaw * ((cos - 1) * (y - 1.06) - sin * (z - 13.98));
        dz += jaw * ((cos - 1) * (z - 13.98) + sin * (y - 1.06) + forward * 6);
        dy +=
          mouth *
            (centerSmile + (smile - centerSmile) * unit(x / 14)) *
            (0.45 + (3.25 - jaw * 2.25) * parted) +
          lip *
            ((jaw - 0.5) * 1.43 +
              jaw * (seal * 27 - 6 * lower + 3 * shrugLower + 1.25 * press) +
              (1 - jaw) * (4.6 * raise - 2 * shrugUpper - press));
        dz +=
          mouth * (10 * purse + 6 * round) -
          lip * (jaw * 6 * rollLower + (1 - jaw) * 6 * rollUpper + 2 * press);
        dy += nose * 4 * sneer + chin * 2.5 * shrugLower;
        dz += nose * 2 * sneer + chin * shrugLower * 2;
        dy +=
          brow * (lift * 4 - 5 * down) + inner * 8 * browUp + outer * 5 * lift;
        dz += brow * down * 1.6;
        const close = blink * b;
        dy +=
          b * (upper ? 1.05 : -1.55) * (1 - blink) +
          close * (upper ? -7.45 : 1.95) +
          lid *
            (1 - blink) *
            ((upper ? 3 : -1.6) * wide +
              glance * 1.65 +
              (upper ? -2.1 : 1.6) * squint);
        dz += close * (upper ? 0.55 : 1.25);
        arr[i] = base[i] + dx * 0.001;
        arr[i + 1] = base[i + 1] + dy * 0.001;
        arr[i + 2] = base[i + 2] + dz * 0.001;
      }
    }
    position.needsUpdate = true;
    g.computeVertexNormals();
    return { angle, shift, forward };
  };
}

function teeth(lower) {
  const geometries = [];
  for (const side of [-1, 1]) {
    let angle = 0;
    for (const width of [8.4, 6.8, 7.5, 7, 7]) {
      const radius = lower ? 24 : 26;
      const phi = side * (angle + (width * 0.5) / radius);
      const tooth = new T.SphereGeometry(1, 18, 12);
      const pos = tooth.attributes.position;
      for (let i = 0; i < pos.array.length; i++)
        pos.array[i] =
          Math.sign(pos.array[i]) * Math.pow(Math.abs(pos.array[i]), 0.5);
      tooth.scale(width * 0.00051, 0.0053, 0.0031);
      tooth.rotateY(phi);
      tooth.translate(
        radius * 0.001 * Math.sin(phi),
        lower ? 1.572 : 1.5825,
        0.054 + radius * 0.001 * Math.cos(phi),
      );
      geometries.push(tooth);
      angle += width / radius;
    }
  }
  const g = mergeGeometries(geometries);
  g.computeVertexNormals();
  return new T.Mesh(g, portraitMaterial("dental", 0xeee2d3));
}
export async function createPortrait(source, bind, female) {
  const response = await fetch("./portrait.bin");
  if (!response.ok) throw new Error("SOMA lighting unavailable");
  const g = surface(
    source.geometry,
    Array.from(new Uint8Array(await response.arrayBuffer()), (v) => v / 255),
    bind,
    female,
  );
  const skin = portraitMaterial("skin", female ? 0xcc9179 : 0xc88c70);
  skin.uniforms.feminine.value = female ? 1 : 0;
  const mesh = new T.SkinnedMesh(g, skin);
  mesh.bind(source.skeleton, new T.Matrix4());
  mesh.frustumCulled = false;
  const head = new T.Group();
  mesh.add(head);
  const eyes = ["Left", "Right"].map((name, i) => {
    const eye = new T.Mesh(
      new T.SphereGeometry(1, 64, 40),
      portraitMaterial("eye", 0xffffff),
    );
    eye.scale.set(0.0149, 0.0138, 0.0143);
    eye.position.set(i ? -0.032 : 0.032, 1.6468, 0.0604);
    head.add(eye);
    return eye;
  });
  const lower = teeth(true);
  head.add(teeth(false), lower);
  const apply = buildFace(g);
  const groomUpdate = groom(g, head, female);
  function update(bone, pose, settings, amount) {
    const v = (key) => morphWeight(pose, key, settings);
    const { angle, shift, forward } = apply(v, amount);
    groomUpdate(v("eyeBlinkLeft"), v("eyeBlinkRight"));
    head.quaternion.copy(bone.quaternion);
    head.position.copy(bone.position);
    lower.rotation.x = angle;
    lower.position
      .set(shift * 0.007, 1.60106, 0.01398 + forward * 0.006)
      .sub(
        new T.Vector3(0, 1.60106, 0.01398).applyQuaternion(lower.quaternion),
      );
    eyes.forEach((eye, i) => {
      const side = i ? "Right" : "Left",
        direction = i ? -1 : 1;
      const u = eye.material.uniforms;
      u.gaze.value.set(
        direction *
          ((v("eyeLookOut" + side) - v("eyeLookIn" + side)) * 0.44 - 0.028),
        0.09 + (v("eyeLookUp" + side) - v("eyeLookDown" + side)) * 0.4,
      );
      u.blink.value = v("eyeBlink" + side);
      eye.scale.x = 0.0149 - 0.0016 * unit((u.blink.value - 0.6) * 3);
      eye.scale.z = 0.0143 - 0.0017 * unit((u.blink.value - 0.45) * 2);
    });
  }
  return { mesh, update };
}
