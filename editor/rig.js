import { soma77 } from "./soma77.js";
import { Vector3, Quaternion } from "three";
import { poseAt } from "./pose.js";
const normal = (name) =>
  name
    .toLowerCase()
    .replace(/^mixamorig\d*[:_]?/, "")
    .replace(/[^a-z0-9]/g, "");
const body = [
  [0, "hips", "pelvis"],
  [1, "spine"],
  [2, "chest", "spine1"],
  [3, "upperChest", "spine2"],
  [4, "neck"],
  [6, "head"],
];
for (const [side, start, leg] of [
  ["left", 11, 67],
  ["right", 39, 72],
]) {
  for (const [i, name, alias] of [
    [start, "Shoulder"],
    [start + 1, "UpperArm", "Arm"],
    [start + 2, "LowerArm", "ForeArm"],
    [start + 3, "Hand"],
    [leg, "UpperLeg", "UpLeg"],
    [leg + 1, "LowerLeg", "Leg"],
    [leg + 2, "Foot"],
    [leg + 3, "Toes", "ToeBase"],
  ]) {
    body.push([i, side + name, side + alias]);
  }
  for (const [f, name] of [
    "Thumb",
    "Index",
    "Middle",
    "Ring",
    "Little",
  ].entries()) {
    for (let j = 0; j < 3; j++)
      body.push([
        start + 4 + 5 * f + j,
        side + name + ["Proximal", "Intermediate", "Distal"][j],
        side + "Hand" + (f === 4 ? "Pinky" : name) + (j + 1),
      ]);
  }
}
export function bindRig(root) {
  const byName = new Map(),
    byId = new Map();
  root.traverse((o) => {
    if (o.isBone) byName.set(normal(o.name), o);
    byId.set(o.uuid, o);
  });
  // The generic mapping skips neck, jaw, eye and finger joints. SOMA
  // captures use bind-relative world rotations in this exact joint order.
  const native = soma77.map((name) => byName.get(normal(name)));
  if (native.every((b) => b && b !== root) && new Set(native).size === 77)
    return Object.fromEntries(
      native.map((b, i) => [
        i,
        {
          id: b.uuid,
          rotation: b.quaternion.toArray(),
          position: b.position.toArray(),
        },
      ]),
    );
  // Khronos RiggedFigure and CesiumMan number the left arm differently.
  if (byName.has("torsojoint1") || byName.has("skeletontorsojoint1")) {
    const cesium = byName.has("skeletontorsojoint1");
    const aliases = {
      hips: "torsojoint1",
      spine: "torsojoint2",
      upperchest: "torsojoint3",
      neck: "neckjoint1",
      head: "neckjoint2",
    };
    for (const [side, letter] of [
      ["left", "l"],
      ["right", "r"],
    ]) {
      for (const [i, joint] of ["upperarm", "lowerarm", "hand"].entries()) {
        const suffix = cesium
          ? letter === "l"
            ? 4 - i
            : i === 0
              ? ""
              : i + 1
          : i + 1;
        aliases[side + joint] = "armjoint" + letter + suffix;
      }
      for (const [i, joint] of [
        "upperleg",
        "lowerleg",
        "foot",
        "toes",
      ].entries())
        aliases[side + joint] = "legjoint" + letter + [1, 2, 3, 5][i];
    }
    for (const [name, joint] of Object.entries(aliases))
      byName.set(name, byName.get(joint) ?? byName.get("skeleton" + joint));
  }
  const soma = byName.has("leftshin");
  const bindings = {};
  for (const [index, name, alias] of body) {
    let bone =
      byId.get(root.userData.vrmBones?.[name]) ??
      byName.get(normal(name)) ??
      byName.get(normal(alias || name));
    if (soma) {
      const mapped = {
        1: "spine1",
        2: "spine2",
        3: "chest",
        4: "neck1",
        67: "leftleg",
        68: "leftshin",
        72: "rightleg",
        73: "rightshin",
      }[index];
      if (mapped) bone = byName.get(mapped);
    }
    if (bone && bone !== root)
      bindings[index] = {
        id: bone.uuid,
        rotation: bone.quaternion.toArray(),
        position: bone.position.toArray(),
      };
  }
  if (
    ![0, 6, 12, 13, 14, 40, 41, 42, 67, 68, 69, 72, 73, 74].every(
      (i) => bindings[i],
    )
  )
    throw Error(
      "Choose a rigged humanoid with hips, head, arms, hands, legs and feet (VRM, Mixamo or SOMA).",
    );
  return bindings;
}
const pos = (sample, i) => new Vector3().fromArray(sample, i * 7);
const rot = (sample, i) => new Quaternion().fromArray(sample, i * 7 + 3);
export function sceneRig(root, bindings) {
  const nodes = new Map();
  root.traverse((o) => nodes.set(o.uuid, o));
  const joints = Object.entries(bindings)
    .map(([i, b]) => ({ ...b, i: +i, bone: nodes.get(b.id) }))
    .filter((j) => j.bone);
  const map = new Map(joints.map((j) => [j.i, j]));
  const native = map.size === soma77.length;
  const depth = (o) => (o.parent ? 1 + depth(o.parent) : 0);
  joints.sort((a, b) => depth(a.bone) - depth(b.bone));
  function restore() {
    for (const j of joints) {
      j.bone.position.fromArray(j.position);
      j.bone.quaternion.fromArray(j.rotation);
    }
    root.updateWorldMatrix(true, true);
  }
  restore();
  const local = (o) => root.worldToLocal(o.getWorldPosition(new Vector3()));
  const inverse = root.getWorldQuaternion(new Quaternion()).invert();
  for (const j of joints) {
    j.rest = inverse
      .clone()
      .multiply(j.bone.getWorldQuaternion(new Quaternion()));
    const next = map.get(j.i + 1);
    if (next && next.bone.parent === j.bone)
      j.direction = local(next.bone).sub(local(j.bone)).normalize();
  }
  const hip = map.get(0),
    head = map.get(6);
  if (!hip || !head)
    throw Error("The mapped skeleton is missing. Rebind the character.");
  const origin = local(hip.bone);
  const scale = native ? 1 : local(head.bone).distanceTo(origin) / 0.599;
  // Use rest lengths so bending a knee never changes camera zoom.
  const reach = Math.max(
    ...[67, 72].map((i) => {
      const [thigh, knee, ankle] = [i, i + 1, i + 2].map((index) =>
        local(map.get(index).bone),
      );
      return (
        Math.abs(origin.y - thigh.y) +
        thigh.distanceTo(knee) +
        knee.distanceTo(ankle)
      );
    }),
  );
  const height = Math.max(2.3 * scale, 2.5 * reach);
  function draw(look, take, time) {
    const sample =
      look.sample ?? (take ? poseAt(root.userData.kilnfall).sample : look.rest);
    if (!sample) return restore();
    const bodyRotation = root.getWorldQuaternion(new Quaternion());
    const delta = pos(sample, 0)
      .sub(new Vector3(0, 0.998041, -0.04945))
      .multiplyScalar(scale);
    hip.bone.position.copy(
      hip.bone.parent.worldToLocal(
        root.localToWorld(origin.clone().add(delta)),
      ),
    );
    for (const j of joints) {
      const parent = j.bone.parent
        .getWorldQuaternion(new Quaternion())
        .invert();
      let rotation = rot(sample, j.i);
      if (!native && j.direction && j.direction.lengthSq() > 0 && j.i !== 0) {
        const desired = pos(sample, j.i + 1)
          .sub(pos(sample, j.i))
          .normalize();
        const current = j.direction.clone().applyQuaternion(rotation);
        if (desired.lengthSq() > 0)
          rotation.premultiply(
            new Quaternion().setFromUnitVectors(current, desired),
          );
      }
      j.bone.quaternion
        .copy(parent)
        .multiply(bodyRotation)
        .multiply(rotation)
        .multiply(j.rest)
        .normalize();
    }
  }
  const targets = () =>
    frameTargets((i) => local(map.get(i).bone), scale, height);
  return { draw, targets, dispose: restore };
}
export function frameTargets(point, scale = 1, height = 2.2 * scale) {
  const head = point(6),
    hip = point(0);
  return {
    body: { label: "Full body", position: hip, height },
    upper: {
      label: "Upper body",
      position: hip.clone().lerp(head, 0.56),
      height: 1.18 * scale,
    },
    face: { label: "Face", position: head, height: 0.48 * scale },
    left: { label: "Left hand", position: point(14), height: 0.44 * scale },
    right: { label: "Right hand", position: point(42), height: 0.44 * scale },
  };
}
