import { referencePlane } from "./reference.js";
import { shoulderShapes, shoulderDrive } from "./shoulder-shapes.js";
import { cameraFraming } from "./camera-framing.js";
import { pairSolver } from "./hand-pair.js";
import { handClearance } from "./hand-constraints.js";
import { faceShapes, jawBone } from "./face.js";
import { trailColors } from "./travel.js";
import { handRig } from "./hands.js";
import { footSolver } from "./feet.js";
import { settings } from "./controls.js";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { sides, clamp } from "./rig.js";
const V = T.Vector3,
  Q = T.Quaternion;
const down = new V(0, -1, 0);
export async function stage(host, rig) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  const reference = referencePlane(renderer);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  host.append(renderer.domElement);
  const scene = new T.Scene(),
    cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 50);
  const orbit = new OrbitControls(cam, renderer.domElement);
  orbit.enablePan = true;
  orbit.minZoom = 0.64;
  orbit.maxZoom = 16;
  orbit.maxPolarAngle = Math.PI / 2;
  orbit.minPolarAngle = 0; // Allow the overhead view. OrbitControls guards the pole.
  let portrait = false,
    upperBody = false,
    focus = "full";
  const followsTarget = () => focus !== "auto" && focus !== "full";
  const shot = cameraFraming();
  let cameraMode = "free",
    frameOnce = false,
    customAngle = false;
  orbit.addEventListener("start", () => {
    customAngle = true;
  });
  function home() {
    shot.reset();
    frameOnce = cameraMode === "free" && followsTarget();
    customAngle = false;
    if (followsTarget()) {
      const x = focus === "L" ? 1 : focus === "R" ? -1 : 0;
      orbit.target.set(0, 1, 0);
      cam.position.set(x * 3, 1, 5);
      const zoom =
        cameraMode !== "original"
          ? { L: 6.5, R: 6.5, upper: 2.1, face: 5 }
          : { L: 8, R: 8, upper: 2.35, face: 6 };
      cam.zoom = zoom[focus];
      cam.updateProjectionMatrix();
      orbit.update();
      return;
    }
    if (portrait && focus === "auto") {
      orbit.target.set(0, upperBody ? 1.29 : 1.53, -0.03);
      cam.position.set(0, 1.58, 5);
      cam.zoom = upperBody ? 1.8 : 3.85;
      cam.updateProjectionMatrix();
      orbit.update();
      return;
    }
    const center = rig.tracking ? 0.68 : 0;
    orbit.target.set(0, 1, center);
    cam.position.set(
      rig.tracking ? 2.65 : 1.72,
      rig.tracking ? 2.45 : 1.82,
      center + 6,
    );
    cam.zoom = rig.tracking ? 0.76 : 1;
    cam.updateProjectionMatrix();
    orbit.update();
  }
  function reframe() {
    const direction = customAngle && cam.position.clone().sub(orbit.target);
    home();
    if (direction) {
      cam.position.copy(orbit.target).add(direction);
      orbit.update();
      customAngle = true;
    }
  }
  home();
  new ResizeObserver(() => {
    const w = host.clientWidth,
      h = host.clientHeight,
      half = Math.max(1.215, (1.07 * h) / w);
    renderer.setSize(w, h);
    cam.top = half;
    cam.bottom = -half;
    cam.right = (half * w) / h;
    cam.left = -cam.right;
    cam.updateProjectionMatrix();
  }).observe(host);
  const key = new T.DirectionalLight(0xfff5ea, 2.55);
  key.position.set(-3, 5, 3);
  const rim = new T.DirectionalLight(0xfff8df, 2.2);
  rim.position.set(2, 3, -4);
  scene.add(key, rim, new T.HemisphereLight(0xffffff, 0xc5a79a, 1.62));
  const grid = new T.GridHelper(12, 48, 0x9a958b, 0xb4b2ad);
  grid.material.transparent = true;
  grid.material.opacity = 0.37;
  scene.add(grid);
  scene.fog = new T.FogExp2(0xf3f3ee, 0.089);
  const ring = new T.Mesh(
    new T.RingGeometry(0.749, 0.753, 144),
    new T.MeshBasicMaterial({
      color: 0xadaba4,
      transparent: true,
      opacity: 0.84,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.001;
  scene.add(ring);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d"),
    g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "#281508");
  g.addColorStop(1, "#28150800");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const map = new T.CanvasTexture(canvas);
  let bodyShadow;
  const shadows = [];
  for (const [x, z, w, h, o] of [
    [0, 0, 1.42, 0.87, 0.21],
    [0.167, 0, 0.205, 0.47, 0.58],
    [-0.167, 0, 0.205, 0.47, 0.58],
  ]) {
    const sh = new T.Mesh(
      new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({
        map,
        transparent: true,
        depthWrite: false,
        opacity: o,
      }),
    );
    sh.rotation.x = -Math.PI / 2;
    sh.position.set(x, 0.003, z);
    if (x) shadows.push(sh);
    else bodyShadow = sh;
    scene.add(sh);
  }
  const [m, sk, buf] = await Promise.all(
    ["soma_body.json", "skeleton.json", "soma_body.bin"].map(async (f) => {
      const r = await fetch("./" + f);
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
  const bind = bones.map((b, i) => new V().fromArray(m.bind[i], 12));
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
  scene.add(mesh);
  const defaults = new Map([["soma", mesh.material.color.clone()]]);
  let iris, human;
  const humans = new Map();
  async function prepareIris() {
    if (!iris) {
      const { loadIris } = await import("./avatar.js");
      iris = await loadIris(bind);
      scene.add(iris.scene);
      iris.scene.visible = false;
    }
  }
  async function character(name) {
    if (name === "iris") await prepareIris();
    const detailed = name === "portrait" || name === "female";
    if (detailed && !humans.has(name)) {
      const { createPortrait } = await import("./portrait.js");
      const model = await createPortrait(mesh, bind, name === "female");
      defaults.set(name, model.mesh.material.uniforms.suitColor.value.clone());
      humans.set(name, model);
      scene.add(model.mesh);
    }
    if (human) human.mesh.visible = false;
    human = humans.get(name);
    if (human) human.mesh.visible = true;
    host.parentElement.classList.toggle("portrait", detailed);
    if (iris) iris.scene.visible = name === "iris";
    mesh.visible = name === "soma";
  }
  const frame = {},
    points = bind.map(() => new V()),
    sources = new Map();
  for (const [name, id] of Object.entries(rig.bodies))
    frame[name] = { id, p: new V(), q: new Q() };
  function drive(idx, name, aim) {
    const fix = aim
      ? new Q().setFromUnitVectors(
          bind[aim].clone().sub(bind[idx]).normalize(),
          down,
        )
      : new Q();
    sources.set(idx, { f: frame[name], fix, anchor: idx });
  }
  drive(0, "pelvis");
  drive(1, "torso");
  drive(4, "head");
  for (const [j, s] of sides.entries()) {
    const a = j ? 40 : 12,
      l = j ? 72 : 67;
    drive(a - 1, s + "clav");
    drive(a, s + "arm", a + 1);
    drive(a + 1, s + "fore", a + 2);
    drive(l, s + "hip");
    drive(l + 1, s + "knee");
    drive(l + 2, s + "ankle");
  }
  const links = [
    1, 2, 3, 4, 5, 6, 11, 12, 13, 14, 39, 40, 41, 42, 67, 68, 69, 70, 72, 73,
    74, 75,
  ];
  const overlay = new T.Group();
  scene.add(overlay);
  overlay.visible = false;
  const line = new T.LineSegments(
    new T.BufferGeometry(),
    new T.LineBasicMaterial({
      color: 0x282321,
      depthTest: false,
      transparent: true,
    }),
  );
  line.renderOrder = 3;
  line.frustumCulled = false;
  const lines = new T.BufferAttribute(new Float32Array(links.length * 6), 3);
  line.geometry.setAttribute("position", lines);
  overlay.add(line);
  const nodes = links.map(() => {
    const node = new T.Mesh(
      new T.SphereGeometry(0.018, 12, 8),
      new T.MeshBasicMaterial({
        color: 0xfff7cf,
        transparent: true,
        depthTest: false,
      }),
    );
    node.renderOrder = 4;
    overlay.add(node);
    return node;
  });
  const clearHands = handClearance(bind);
  const heading = new Q(),
    forward = new V(),
    vertical = new V(0, 1, 0);
  const hands = handRig(bind, heading),
    feet = footSolver();
  const tracks = trailColors.map((color) => {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute(
      "position",
      new T.BufferAttribute(new Float32Array(3 * 144), 3),
    );
    const trail = new T.Line(
      geometry,
      new T.LineBasicMaterial({ color, depthTest: false, transparent: true }),
    );
    trail.frustumCulled = false;
    trail.renderOrder = 5;
    const dot = new T.Mesh(
      new T.SphereGeometry(0.018, 10, 8),
      new T.MeshBasicMaterial({ color, depthTest: false, transparent: true }),
    );
    dot.renderOrder = 6;
    scene.add(trail, dot);
    return { trail, dot, path: [] };
  });
  const root = new V();
  // Keep one orbit controller. Match the visible height at its target plane
  // for either projection, including after a resize or a change in zoom.
  const lens = new T.PerspectiveCamera(40, 1, cam.near, cam.far);
  const orthoPane = cam.clone(),
    perspectivePane = lens.clone();
  let perspective = false;
  function camera() {
    if (!perspective) return cam;
    const distance = 3.6;
    lens.position
      .subVectors(cam.position, orbit.target)
      .setLength(distance)
      .add(orbit.target);
    lens.quaternion.copy(cam.quaternion);
    lens.aspect = cam.right / cam.top;
    lens.fov = T.MathUtils.radToDeg(2 * Math.atan(cam.top / distance));
    lens.zoom = cam.zoom;
    lens.updateProjectionMatrix();
    lens.updateMatrixWorld();
    return lens;
  }
  let revision = -1,
    clock = 0;
  function draw(pose, elapsed, motion) {
    if (portrait !== motion.portrait) {
      portrait = motion.portrait;
      upperBody = motion.upperBody;
      if (focus === "auto" && cameraMode !== "free") reframe();
    }
    const lab = motion.lab;
    const split = lab && lab.mode !== "single" && lab.mode !== "studio";
    const compareSoma = lab?.mode === "soma";
    const somaPose = compareSoma
      ? { ...pose, jaw: lab.raw.face_jawOpen, pucker: lab.raw.face_mouthPucker }
      : pose;
    if (compareSoma)
      for (const s of sides) {
        const name = s === "L" ? "Left" : "Right";
        somaPose["blink" + s] = lab.raw["face_eyeBlink" + name];
        somaPose["smile" + s] = lab.raw["face_mouthSmile" + name];
        somaPose["brow" + s] =
          lab.raw["face_browOuterUp" + name] +
          lab.raw.face_browInnerUp -
          lab.raw["face_browDown" + name];
      }
    expressions(mesh, somaPose, settings.expression / 100);
    const target = new V(motion.x, 0, motion.z);
    if (revision !== motion.revision) {
      feet.reset();
      root.copy(target);
      revision = motion.revision;
      tracks.forEach((track) => (track.path.length = 0));
    }
    root.lerp(target, 1 - Math.exp(-elapsed / 0.05));
    if (!motion.held) clock += elapsed;
    const pos = rig.data.xpos,
      q = rig.data.xquat;
    for (const f of Object.values(frame)) {
      const i = f.id * 4;
      f.p.fromArray(pos, f.id * 3).add(root);
      f.q.set(q[i + 1], q[i + 2], q[i + 3], q[i]);
    }
    // Foot and wrist targets are measured in yaw space, without hip tilt.
    forward.set(0, 0, 1).applyQuaternion(frame.pelvis.q);
    heading.setFromAxisAngle(vertical, Math.atan2(forward.x, forward.z));
    frame.pelvis.heading = heading;
    feet.apply(
      frame,
      rig.tracking,
      pose,
      settings,
      elapsed,
      motion.support,
      motion.depth,
      motion.contact,
    );
    bodyShadow.position.x = frame.pelvis.p.x;
    bodyShadow.position.z = frame.pelvis.p.z + 0.049;
    sides.forEach((s, i) => {
      const ankle = frame[s + "ankle"],
        shadow = shadows[i];
      const { trail, dot, path } = tracks[i];
      trail.visible = dot.visible = motion.trails;
      if (motion.trails) {
        dot.position.set(ankle.p.x, 0.012, ankle.p.z);
        if (!path.length || (!motion.held && elapsed > 0))
          path.push({ time: clock, p: dot.position.clone() });
        while (path.length > 144 || clock - path[0].time > 0.85) path.shift();
        const attr = trail.geometry.attributes.position;
        path.forEach(({ p }, j) => attr.setXYZ(j, p.x, p.y, p.z));
        attr.needsUpdate = true;
        trail.geometry.setDrawRange(0, path.length);
      } else path.length = 0;
      const forward = new V(0, 0, 1).applyQuaternion(ankle.q);
      shadow.position
        .set(0.01 * (i ? -1 : 1), 0, 0.1)
        .applyQuaternion(ankle.q)
        .add(ankle.p);
      shadow.position.y = 0.003;
      shadow.rotation.z = Math.atan2(forward.x, forward.z);
      shadow.material.opacity = 0.58 * Math.exp(-ankle.clearance * 13);
    });
    bones.forEach((b, i) => {
      const src = sources.get(i);
      if (motion.steady && i >= 4 && i <= 6) {
        // Rotate across the two cervical joints and skull base. Preserve
        // each joint position in its parent's space.
        const parent = bones[sk.parents[i]];
        b.quaternion
          .copy(frame.torso.q)
          .slerp(frame.head.q, [0.09, 0.32, 1][i - 4]);
        b.position
          .copy(bind[i])
          .applyQuaternion(parent.quaternion)
          .add(parent.position)
          .sub(bind[i].clone().applyQuaternion(b.quaternion));
      } else if (i === 70 || i === 75) {
        // Keep the toe pads level as the heel rotates around the ball.
        const ankle = frame[i === 70 ? "Lankle" : "Rankle"];
        const parent = bones[i - 1];
        b.quaternion
          .copy(parent.quaternion)
          .multiply(new Q().setFromAxisAngle(new V(1, 0, 0), -ankle.toeFlex));
        b.position
          .copy(bind[i])
          .applyQuaternion(parent.quaternion)
          .add(parent.position)
          .sub(bind[i].clone().applyQuaternion(b.quaternion));
      } else if (src) {
        b.quaternion.copy(src.f.q).multiply(src.fix);
        b.position
          .copy(bind[src.anchor])
          .applyQuaternion(b.quaternion)
          .negate()
          .add(src.f.p);
      } else {
        const parent = bones[sk.parents[i]];
        b.position.copy(parent.position);
        b.quaternion.copy(parent.quaternion);
        if (i === 8)
          jawBone(
            b,
            parent,
            bind[i],
            Math.min(0.43, (somaPose.jaw * 0.52 * settings.expression) / 100),
          );
        hands(i, b, parent, pose, settings);
      }
      points[i].copy(bind[i]).applyQuaternion(b.quaternion).add(b.position);
    });
    clearHands(bones, points, frame, settings.separation / 100);
    const portraitOn = human?.mesh.visible;
    for (const side of sides) {
      const weight = shoulderDrive(frame, side, settings.deltoid / 100);
      const key = "deltoid" + side;
      mesh.morphTargetInfluences[mesh.morphTargetDictionary[key]] = weight;
      if (portraitOn)
        human.mesh.morphTargetInfluences[
          human.mesh.morphTargetDictionary[key]
        ] = weight;
    }
    const compareIris = portraitOn && lab?.mode === "iris" && iris;
    if (iris?.scene.visible || compareIris)
      iris.draw(bones, points, pose, settings);
    if (portraitOn && !split)
      human.update(bones[6], lab?.solved ?? pose, settings, lab?.coupling ?? 0);
    if (overlay.visible) {
      links.forEach((idx, i) => {
        nodes[i].position.copy(points[idx]);
        points[idx].toArray(lines.array, 6 * i);
        points[sk.parents[idx]].toArray(lines.array, 6 * i + 3);
      });
      lines.needsUpdate = true;
    }
    const w = host.clientWidth,
      h = host.clientHeight,
      half = Math.floor(w / 2);
    const paneScale = Math.min(1, (half / h) * 1.55);
    const steady = cameraMode !== "original";
    if (frameOnce || (cameraMode !== "free" && (steady || followsTarget()))) {
      frameOnce = false;
      const framing =
        focus === "auto"
          ? !portrait
            ? "full"
            : upperBody
              ? "upper"
              : "face"
          : focus;
      let target;
      if (framing === "full") {
        // Anchor the shot to the floor under the pelvis. A squat or arm
        // gesture alone shouldn't move the entire stage.
        target = points[0].clone();
        target.y = 1 + Math.max(0, Math.min(points[69].y, points[74].y) - 0.1);
      } else if (framing === "upper") {
        target = points[4].clone().add(new V(0, -0.112, 0));
      } else if (framing === "face") {
        if (iris?.scene.visible)
          target = iris.target("face").add(new V(0, steady ? -0.02 : 0, 0));
        else
          target = points[6].clone().add(new V(0, steady ? 0.012 : 0.034, 0));
        if (!steady && elapsed > 0 && !motion.held) {
          const lag = orbit.target
            .clone()
            .sub(target)
            .multiplyScalar(Math.exp(-elapsed / 0.065));
          target.add(lag.clampLength(0, 0.15 / cam.zoom));
        }
      } else {
        target = iris?.scene.visible
          ? iris.target(focus)
          : points[focus === "L" ? 25 : 53];
      }
      if (steady) {
        const height = cam.top / (cam.zoom * (split ? paneScale : 1));
        const width = (height * (split ? half : w)) / h;
        target = shot.compose(
          target,
          orbit.target,
          cam.quaternion,
          width,
          height,
          motion.held ? 0 : elapsed,
          framing === "L" || framing === "R" ? "hand" : framing,
        );
      }
      cam.position.add(target.clone().sub(orbit.target));
      orbit.target.copy(target);
    }
    orbit.update();
    const active = camera();
    reference.update(motion.reference, points, bones[6], elapsed, focus === "face");
    if (
      (!iris?.scene.visible && !portraitOn) ||
      !lab ||
      (portraitOn && !split)
    ) {
      reference.render(scene, active, motion.reference?.layer);
      return;
    }
    if (!split) {
      iris.applyFace(lab.solved, settings, lab.coupling);
      reference.render(scene, active, motion.reference?.layer);
      return;
    }
    const paneCamera = perspective ? perspectivePane : orthoPane;
    paneCamera.copy(active);
    if (perspective) paneCamera.aspect = half / h;
    else {
      paneCamera.left *= 0.5;
      paneCamera.right *= 0.5;
    }
    paneCamera.zoom *= paneScale;
    paneCamera.updateProjectionMatrix();
    renderer.setScissorTest(true);
    for (const right of [false, true]) {
      if (!right && lab.mode === "source") continue;
      mesh.visible = !right && compareSoma;
      if (iris) iris.scene.visible = !!compareIris && !right;
      human.mesh.visible = right || (!compareSoma && !compareIris);
      if (iris?.scene.visible)
        iris.applyFace(lab.solved, settings, lab.coupling);
      if (human.mesh.visible)
        human.update(
          bones[6],
          right ? lab.solved : lab.raw,
          settings,
          right ? lab.coupling : 0,
        );
      const x = right ? half : 0,
        width = right ? w - half : half;
      renderer.setViewport(x, 0, width, h);
      renderer.setScissor(x, 0, width, h);
      if (right) reference.render(scene, paneCamera, motion.reference?.layer);
      else renderer.render(scene, paneCamera);
    }
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, w, h);
  }
  function drag(onMove, onEnd) {
    let hit = null;
    const surface = renderer.domElement,
      plane = new T.Plane(),
      ray = new T.Raycaster(),
      cursor = new V();
    function pointer(e) {
      const r = surface.getBoundingClientRect();
      cursor.set(
        ((e.clientX - r.left) * 2) / r.width - 1,
        1 - ((e.clientY - r.top) * 2) / r.height,
        0,
      );
      ray.setFromCamera(cursor, camera());
    }
    const nearest = () =>
      [14, 42].find((i) => ray.ray.distanceToPoint(points[i]) < 0.112);
    surface.addEventListener(
      "pointerdown",
      (e) => {
        if (e.button !== 0) return;
        pointer(e);
        hit = nearest();
        if (!hit) return;
        e.stopImmediatePropagation();
        surface.setPointerCapture(e.pointerId);
        plane.setFromNormalAndCoplanarPoint(
          cam.getWorldDirection(new V()),
          points[hit],
        );
      },
      true,
    );
    surface.addEventListener(
      "pointermove",
      (e) => {
        pointer(e);
        surface.style.cursor = hit
          ? "grabbing"
          : nearest()
            ? "grab"
            : "default";
        if (!hit) return;
        const p = ray.ray.intersectPlane(plane, new V());
        if (!p) return;
        const d = p.sub(points[hit - 2]),
          a = hit === 14 ? 1 : -1;
        const curl = 2 * Math.acos(clamp(d.length() / 0.559, 0.12, 1));
        onMove(
          hit === 14 ? "L" : "R",
          clamp(
            (Math.atan2(a * d.x, -d.y) * 180) / Math.PI - curl * 28,
            4,
            170,
          ),
          (curl * 180) / Math.PI,
        );
      },
      true,
    );
    surface.addEventListener("lostpointercapture", () => {
      if (hit) onEnd();
      hit = null;
    });
  }
  return {
    handContact: pairSolver(bind),
    home,
    sourceChanged() {
      if (cameraMode !== "free") reframe();
    },
    align(axis) {
      customAngle = true;
      const distance = cam.position.distanceTo(orbit.target);
      cam.position.copy(orbit.target);
      cam.position[axis] += distance;
      orbit.update();
    },
    cameraMotion(mode) {
      cameraMode = mode;
      if (mode !== "free") reframe();
    },
    showGrid(visible) {
      grid.visible = ring.visible = visible;
    },
    perspective(enabled) {
      perspective = enabled;
    },
    draw,
    overlay,
    drag,
    feet,
    character,
    color(name, hex) {
      const original = defaults.get(name);
      const color =
        name === "soma"
          ? mesh.material.color
          : humans.get(name).mesh.material.uniforms.suitColor.value;
      if (hex) color.set(hex);
      else color.copy(original);
      return "#" + color.getHexString();
    },
    prepareIris,
    focus(value) {
      focus = value;
      reframe();
    },
  };
}
