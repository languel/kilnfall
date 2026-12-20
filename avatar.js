import { addCorrectives } from "./iris-correctives.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { Matrix4, Quaternion as Q, Vector3 as V } from "three";
import { palmFrame } from "./digits.js";
import { channels, morphWeight } from "./channels.js";

const direction = (a, b) => new V().subVectors(b, a).normalize();
const palmRotation = (w, i, m, p) => {
  const { along, side, inside } = palmFrame(w, i, m, p, 1);
  return new Q().setFromRotationMatrix(
    new Matrix4().makeBasis(along, side, inside),
  );
};

export async function loadIris(bind, url) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.loadAsync(
    url ?? new URL("./models/iris.glb", import.meta.url).href,
  );
  scene.updateMatrixWorld(true);
  const nodes = {},
    positions = {},
    expressions = [],
    supported = new Set();
  let corrections;
  scene.traverse((obj) => {
    if (obj.isBone) {
      nodes[obj.name] = obj;
      positions[obj.name] = obj.getWorldPosition(new V());
    }
    if (!obj.isMesh) return;
    obj.frustumCulled = false;
    obj.material.fog = false;
    if (obj.material.name === "Human.body") {
      obj.material.roughness = 0.68;
      corrections = addCorrectives(obj);
    }
    for (const [name, index] of Object.entries(
      obj.morphTargetDictionary || {},
    )) {
      if (channels.includes(name)) {
        expressions.push({ obj, index, name });
        supported.add(name);
      }
    }
  });
  if (!corrections || supported.size !== channels.length)
    throw Error("Iris facial channels mismatch");
  // Map rest-space directions once. Each frame the SOMA world displacement
  // is applied before converting back to the avatar's local joint rotation.
  const drivers = [];
  function drive(name, source, correction = new Q()) {
    const node = nodes[name];
    const rest = correction.clone().multiply(node.getWorldQuaternion(new Q()));
    drivers.push({ node, source, rest });
  }
  function aim(prefix, from, to, i) {
    drive(
      prefix + from,
      i,
      new Q().setFromUnitVectors(
        direction(positions[prefix + from], positions[prefix + to]),
        direction(bind[i], bind[i + 1]),
      ),
    );
  }
  drive("Hips", 0);
  drive("Spine", 1);
  drive("Neck", 4);
  drive("Head", 6);
  for (const [j, prefix] of ["Left", "Right"].entries()) {
    const arm = j ? 40 : 12,
      wrist = arm + 2,
      hip = j ? 72 : 67;
    drive(prefix + "Shoulder", arm - 1);
    aim(prefix, "Arm", "ForeArm", arm);
    aim(prefix, "ForeArm", "Hand", arm + 1);
    aim(prefix, "UpLeg", "Leg", hip);
    aim(prefix, "Leg", "Foot", hip + 1);
    drive(prefix + "Foot", hip + 2);
    const hand = prefix + "Hand";
    const target = palmRotation(...[0, 6, 11, 21].map((i) => bind[wrist + i]));
    const original = palmRotation(
      ...["", "Index1", "Middle1", "Pinky1"].map((n) => positions[hand + n]),
    );
    const palm = target.multiply(original.invert());
    drive(hand, wrist, palm);
    for (const [k, digit] of [
      "Thumb",
      "Index",
      "Middle",
      "Ring",
      "Pinky",
    ].entries()) {
      const first = wrist + 1 + 5 * k;
      for (let m = 0; m < 3; m++) {
        const name = hand + digit;
        // The MPFB skeleton ends at the distal joint. Its last shaft has
        // the same rest orientation as the preceding shaft.
        const n = Math.min(m + 1, 2);
        const v = direction(
          positions[name + n],
          positions[name + (n + 1)],
        ).applyQuaternion(palm);
        const adjust = new Q().setFromUnitVectors(
          v,
          direction(bind[first + m], bind[first + m + 1]),
        );
        drive(name + (m + 1), first + m, adjust.multiply(palm));
      }
    }
  }
  const inverse = new Q(),
    ankle = new V();
  function draw(bones, points, pose, settings) {
    scene.position.subVectors(points[0], bind[0]);
    for (const { node, source, rest } of drivers) {
      node.parent.getWorldQuaternion(inverse).invert();
      node.quaternion
        .copy(inverse)
        .multiply(bones[source].quaternion)
        .multiply(rest);
    }
    // Match the lower ankle while retaining Iris's own segment lengths.
    const low = Math.min(
      nodes.LeftFoot.getWorldPosition(ankle).y,
      nodes.RightFoot.getWorldPosition(ankle).y,
    );
    scene.position.y += Math.min(points[69].y, points[74].y) - low;
    applyFace(pose, settings);
  }
  function applyFace(pose, settings, coupling = 0) {
    corrections?.((name) => morphWeight(pose, name, settings), coupling);
    for (const { obj, index, name } of expressions) {
      obj.morphTargetInfluences[index] = morphWeight(pose, name, settings);
    }
  }
  function target(focus) {
    if (focus === "face")
      return nodes.Head.getWorldPosition(new V()).add(new V(0, 0.058, 0));
    return nodes[
      (focus === "L" ? "Left" : "Right") + "HandMiddle1"
    ].getWorldPosition(new V());
  }
  return { scene, draw, target, applyFace };
}
