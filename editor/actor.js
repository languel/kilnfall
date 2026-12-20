import { poseAt } from "./pose.js";
import * as T from "three";
import { createSoma } from "../soma.js";
import { createPortrait } from "../portrait.js";
import { loadIris } from "../avatar.js";
import { faceKeys } from "../channels.js";
import { interval } from "./motion.js";

async function buildActor(base, character) {
  const { mesh, bones, bind } = await createSoma(base);
  const points = bind.map((p) => p.clone());
  const group = new T.Group();
  group.name = "Kilnfall skin";
  group.add(mesh);
  mesh.visible = character === "soma";
  let human, iris;
  if (character === "portrait" || character === "female") {
    human = await createPortrait(mesh, bind, character === "female", base);
    group.add(human.mesh);
  } else if (character === "iris") {
    iris = await loadIris(bind, base + "iris.glb");
    group.add(iris.scene);
  }
  group.traverse((o) => (o.userData.runtimeOnly = true));
  const other = new T.Vector3(),
    rot = new T.Quaternion();
  function draw(color, a, b = a, t = 0) {
    if (character === "soma") mesh.material.color.set(color);
    if (human) human.mesh.material.uniforms.suitColor.value.set(color);
    let i = 0;
    if (!a) {
      for (const bone of bones) {
        bone.position.set(0, 0, 0);
        bone.quaternion.identity();
      }
      mesh.morphTargetInfluences.fill(0);
      return;
    }
    for (const [j, bone] of bones.entries()) {
      const p = points[j].fromArray(a, i).lerp(other.fromArray(b, i), t);
      bone.quaternion.fromArray(a, i + 3).slerp(rot.fromArray(b, i + 3), t);
      bone.position
        .copy(bind[j])
        .applyQuaternion(bone.quaternion)
        .negate()
        .add(p);
      i += 7;
    }
    const read = () => {
      const x = a[i] + t * (b[i] - a[i]);
      i++;
      return x;
    };
    const weights = mesh.morphTargetInfluences;
    for (let j = 0; j < weights.length; j++) weights[j] = read();
    if (human)
      for (const key of ["deltoidL", "deltoidR"])
        human.mesh.morphTargetInfluences[
          human.mesh.morphTargetDictionary[key]
        ] = weights[mesh.morphTargetDictionary[key]];
    const face = Object.fromEntries(faceKeys.map((k) => [k, read()]));
    const settings = {
      expression: read(),
      gaze: read(),
      eyes: read(),
      mouth: read(),
    };
    human?.update(bones[6], face, settings, read());
    if (iris) {
      // Iris computes its retarget in local stage space.
      const parent = group.parent;
      group.parent = null;
      try {
        iris.draw(bones, points, face, settings);
      } finally {
        group.parent = parent;
        group.matrixWorldNeedsUpdate = true;
      }
    }
  }
  function dispose() {
    group.removeFromParent();
    const resources = new Set();
    group.traverse((o) => {
      resources.add(o.geometry);
      resources.add(o.skeleton);
      for (const m of [o.material].flat())
        if (m) {
          resources.add(m);
          for (const tex of Object.values(m))
            if (tex?.isTexture) resources.add(tex);
          for (const u of Object.values(m.uniforms ?? {}))
            if (u.value?.isTexture) resources.add(u.value);
        }
    });
    for (const r of resources) r?.dispose?.();
  }
  return { group, draw, dispose };
}

export function actors(scene, base, redraw, report) {
  const entries = new Map();
  let closed = false,
    latest;
  function sync() {
    const present = new Set();
    scene.traverse((o) => {
      if (o.userData.kilnfall?.version === 1) present.add(o);
    });
    for (const [o, entry] of entries)
      if (!present.has(o)) {
        entry.model?.dispose();
        entries.delete(o);
      }
    for (const o of present) if (!entries.has(o)) entries.set(o, {});
  }
  function draw(liveActor, live) {
    latest = [liveActor, live];
    for (const [o, e] of entries) {
      const k = o.userData.kilnfall;
      if (!k) continue;
      const active = o === liveActor && live;
      const take = k.takes.findLast((a) => k.clocks[a.id] >= 0);
      const look = active || take || k;
      const time = take ? k.clocks[take.id] : -1;
      if (e.character !== look.character) {
        e.model?.dispose();
        e.model = null;
        e.character = look.character;
        const task = (e.task = buildActor(base, look.character));
        task
          .then((model) => {
            if (closed || e.task !== task || entries.get(o) !== e)
              return model.dispose();
            e.model = model;
            o.add(model.group);
            e.last = null;
            draw(...latest);
            redraw();
          })
          .catch((error) => report(error.message));
      }
      if (!e.model || (e.last === look && e.time === time)) continue;
      e.last = look;
      e.time = time;
      if (active) e.model.draw(look.color, look.sample);
      else if (take?.manual) e.model.draw(look.color, poseAt(k).sample);
      else if (take)
        e.model.draw(look.color, ...interval(take.frames, Math.max(0, time)));
      else e.model.draw(k.color, k.rest);
      redraw();
    }
  }
  function dispose() {
    closed = true;
    for (const e of entries.values()) e.model?.dispose();
    entries.clear();
  }
  sync();
  return { sync, draw, dispose };
}
