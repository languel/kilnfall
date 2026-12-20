import { referenceGuides } from "./reference-guides.js";
import * as T from "three";

// Fit a front-facing plane with a single scale and translation. Leave rotation
// and limb differences visible. Source coordinates are normalized before mirroring.
export function fitReference(data, points, eyes, aspect, mirror, faceView) {
  const pairs = [];
  function add(x, y, target) {
    pairs.push({
      u: (mirror ? 0.5 - x : x - 0.5) * aspect,
      v: 0.5 - y,
      target,
    });
  }
  const mesh = data?.face?.mesh;
  const image = data?.image;
  const visible = (p) =>
    p && p.visibility > 0.55 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
  const shoulders = visible(image?.[11]) && visible(image?.[12]);
  if (mesh && (faceView || !shoulders)) {
    for (const [i, j] of [
      [33, 0],
      [263, 1],
    ])
      add(mesh[i * 3], mesh[i * 3 + 1], eyes[mirror ? 1 - j : j]);
  } else if (shoulders) {
    for (const [id, a, b] of [
      [11, 12, 40],
      [23, 67, 72],
      [25, 68, 73],
      [27, 69, 74],
    ]) {
      if (!visible(image[id]) || !visible(image[id + 1])) continue;
      for (const j of [0, 1]) {
        const p = image[id + j];
        add(p.x, p.y, points[(j === 0) !== mirror ? a : b]);
      }
    }
    if (pairs.length === 2 && mesh)
      add(
        (mesh[33 * 3] + mesh[263 * 3]) / 2,
        (mesh[33 * 3 + 1] + mesh[263 * 3 + 1]) / 2,
        eyes[0].clone().lerp(eyes[1], 0.5),
      );
  }
  if (pairs.length < 2) return null;
  const center = new T.Vector3();
  let u = 0,
    v = 0;
  for (const p of pairs) {
    center.add(p.target);
    u += p.u;
    v += p.v;
  }
  center.divideScalar(pairs.length);
  u /= pairs.length;
  v /= pairs.length;
  let source = 0,
    stage = 0;
  for (const p of pairs) {
    source += (p.u - u) ** 2 + (p.v - v) ** 2;
    stage += (p.target.x - center.x) ** 2 + (p.target.y - center.y) ** 2;
  }
  const height = Math.sqrt(stage / source);
  if (!(source > 0.0006 && height > 0.09 && height < 18)) return null;
  const anchor = center.clone();
  center.x -= u * height;
  center.y -= v * height;
  return { center, height, anchor };
}

// Fit only on distinct tracker observations. A paused frame is a deliberate
// single-frame calibration. Repeated renders and seeks must not drift it.
export function alignmentFilter() {
  let fit,
    previous,
    samples = [],
    fixed = false,
    mode,
    sustained = 0;
  function median() {
    const mid = (f) =>
      samples.map(f).sort((a, b) => a - b)[Math.floor(samples.length / 2)];
    return {
      height: mid((s) => s.height),
      center: new T.Vector3(
        ...["x", "y", "z"].map((k) => mid((s) => s.center[k])),
      ),
      anchor: new T.Vector3(
        ...["x", "y", "z"].map((k) => mid((s) => s.anchor[k])),
      ),
    };
  }
  return (next, observation, goal, dt, paused) => {
    if (mode !== next) {
      mode = next;
      samples = [];
      sustained = 0;
      fixed = next === "fixed" && !!fit;
      previous = null;
    }
    if (fixed || !goal) return fit;
    if (mode === "follow") {
      if (!fit || paused) return (fit = goal);
      const t = 1 - Math.exp(-dt / 0.085);
      fit.center.lerp(goal.center, t);
      fit.anchor.lerp(goal.anchor, t);
      fit.height += (goal.height - fit.height) * t;
      return fit;
    }
    if (paused && mode === "fixed") {
      fixed = true;
      return (fit ??= goal);
    }
    if (observation !== previous) {
      previous = observation;
      samples.push(goal);
      if (samples.length > 7) samples.shift();
    }
    if (!fit) fit = goal;
    if (mode === "fixed") {
      if (samples.length === 7) {
        fit = median();
        fixed = true;
      }
      return fit;
    }
    if (paused || samples.length < 5) return fit;
    const target = median();
    const delta = target.center.distanceTo(fit.center) / fit.height;
    const ratio = target.height / fit.height;
    if (Math.abs(ratio - 1) < 0.035 && delta < 0.02) sustained = 0;
    else sustained += dt;
    if (sustained > 0.35) {
      const t = 1 - Math.exp(-dt / 0.9);
      fit.center.lerp(target.center, t);
      fit.anchor.lerp(target.anchor, t);
      fit.height += (target.height - fit.height) * t;
    }
    return fit;
  };
}

export function referencePlane(renderer) {
  const scene = new T.Scene();
  const material = new T.MeshBasicMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    side: T.DoubleSide,
  });
  material.forceSinglePass = true;
  const plane = new T.Mesh(new T.PlaneGeometry(), material);
  scene.add(plane);
  const guides = referenceGuides(plane);
  // Fade the already depth-tested 3D image as one unit. Scaling both RGB
  // and alpha preserves the canvas's premultiplied edges and occlusion.
  const fade = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.MeshBasicMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: T.CustomBlending,
      blendSrc: T.ZeroFactor,
      blendDst: T.OneMinusSrcAlphaFactor,
    }),
  );
  const screen = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let fit,
    key,
    previous,
    layer,
    calibration,
    filter = alignmentFilter();
  function update(ref, points, head, elapsed, faceView) {
    if (!ref) {
      if (material.map) {
        material.map.dispose();
        material.map = null;
      }
      previous = null;
      return;
    }
    const { video, mirror, crop, data } = ref;
    const [x, y, w, h] = crop;
    const nextKey = [
      ref.session,
      video.videoWidth,
      video.videoHeight,
      mirror,
    ].join("/");
    if (!material.map || previous !== video || key !== nextKey) {
      material.map?.dispose();
      const texture = new T.VideoTexture(video);
      texture.needsUpdate = true; // A paused frame may never fire another video callback.
      texture.colorSpace = T.SRGBColorSpace;
      texture.repeat.set(
        (mirror ? -w : w) / video.videoWidth,
        h / video.videoHeight,
      );
      texture.offset.set(
        (mirror ? x + w : x) / video.videoWidth,
        1 - (y + h) / video.videoHeight,
      );
      material.map = texture;
      material.needsUpdate = true;
      previous = video;
    }
    if (key !== nextKey || calibration !== ref.calibration) {
      calibration = ref.calibration;
      key = nextKey;
      filter = alignmentFilter();
      fit = null;
    }
    if (data && !ref.awaitingRoot) {
      const eyes = [-0.046, 0.046].map((x) =>
        new T.Vector3(x, 1.647, 0.071)
          .applyQuaternion(head.quaternion)
          .add(head.position),
      );
      const goal = fitReference(data, points, eyes, w / h, mirror, faceView);
      fit = filter(ref.mode, data, goal, elapsed, ref.paused);
    }
    const height = fit?.height ?? 2;
    plane.scale.set((height * w * ref.scale) / h, height * ref.scale, 1);
    if (fit) {
      // Scale about the performer, including when they are far off-center.
      plane.position.copy(fit.anchor).lerp(fit.center, ref.scale);
    } else plane.position.set(0, 1, 0);
    plane.position.x += ref.x * height;
    plane.position.y += ref.y * height;
    material.opacity = ref.opacity;
    fade.material.opacity = 1 - ref.worldOpacity;
    guides(ref);
    if (layer !== ref.layer) {
      layer = ref.layer;
      // Composite behind the world using its remaining alpha. In this
      // order the guides go down first so the video never covers them.
      const under = layer === "under";
      plane.renderOrder = under ? 1 : -1;
      plane.traverse(({ material: m }) => {
        m.premultipliedAlpha = true;
        m.blending = T.CustomBlending;
        m.blendSrc = under ? T.OneMinusDstAlphaFactor : T.OneFactor;
        m.blendDst = under ? T.OneFactor : T.OneMinusSrcAlphaFactor;
        m.needsUpdate = true;
      });
    }
  }
  // Separate passes keep the entire plane above or below even when limbs
  // cross its depth. Both passes share the stage camera and viewport.
  function render(world, camera) {
    if (!material.map) return renderer.render(world, camera);
    if (fade.material.opacity === 1) renderer.clear();
    else renderer.render(world, camera);
    renderer.autoClear = false;
    try {
      if (fade.material.opacity > 0 && fade.material.opacity < 1)
        renderer.render(fade, screen);
      renderer.render(scene, camera);
    } finally {
      renderer.autoClear = true;
    }
  }
  return { update, render };
}
