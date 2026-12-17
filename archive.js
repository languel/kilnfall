import { guideChin } from "./chin.js";
import { AnimationMixer, Vector3 as V } from "three";
import { BVHLoader } from "three/addons/loaders/BVHLoader.js";
import { retarget } from "./motion.js";
import { rest, rad, clamp } from "./rig.js";

export const references = {
  chin: {
    id: "cmu-everyday-chin-rest-13-04",
    code: "13_04",
    start: 12.7,
    end: 17.7,
  },
  cup: { id: "cmu-everyday-coffee-mug-137-26", code: "137_26", start: 1.2 },
  signal: {
    id: "cmu-everyday-direct-traffic-13-26",
    code: "13_26",
    start: 1.2,
  },
};
const base = "https://languel.github.io/mediatheque/items/";
export async function loadReference(key) {
  const ref = references[key];
  const response = await fetch(base + ref.id + "/motion.bvh");
  if (!response.ok) throw Error("BVH unavailable");
  return archiveStudy(await response.text(), ref);
}

// Derive a front-facing upper-body study from CMU joint trajectories.
// BVH fingers are sparse, so these clips don't supply 21-point hand poses.
export function archiveStudy(text, ref) {
  const { clip, skeleton } = new BVHLoader().parse(text);
  const root = skeleton.bones[0],
    mixer = new AnimationMixer(root);
  mixer.clipAction(clip).play();
  const joint = (name) =>
    new V().setFromMatrixPosition(skeleton.getBoneByName(name).matrixWorld);
  const up = new V(0, 1, 0);
  const count = Math.floor(((ref.end ?? clip.duration) - ref.start) * 30);
  if (count <= 0) throw Error("Empty reference");
  const frames = [];
  // Sample once. The physics loop reuses targets without updating a second
  // animated skeleton or allocating position tracks at 240 Hz.
  for (let i = 0; i < count; i++) {
    mixer.setTime(ref.start + i / 30);
    root.updateMatrixWorld(true);
    const l = joint("LeftArm"),
      r = joint("RightArm");
    const mid = l.clone().lerp(r, 0.5),
      right = l.clone().sub(r);
    const yaw = Math.atan2(right.z, right.x);
    const local = (v) => v.sub(mid).applyAxisAngle(up, yaw);
    const w = Array.from({ length: 33 }, () => ({
      x: 0,
      y: 0,
      z: 0,
      visibility: 0,
    }));
    for (const [j, side] of ["Left", "Right"].entries()) {
      for (const [id, name] of [
        [11, "Arm"],
        [13, "ForeArm"],
        [15, "Hand"],
      ]) {
        const v = local(joint(side + name));
        w[id + j] = { x: v.x, y: -v.y, z: -v.z, visibility: 1 };
      }
    }
    const p = retarget(w, false, frames.at(-1) || rest);
    const head = local(joint("Head"));
    p.nod = clamp(Math.atan2(head.z, head.y) / rad - 5, -16, 26);
    p.tilt = clamp(-Math.atan2(head.x, head.y) / rad, -16, 16);
    if (ref === references.chin) {
      const distance = head.distanceTo(local(joint("LeftHand")));
      guideChin(p, "L", clamp((6.1 - distance) / 1.8, 0, 1) * 0.84);
    }
    frames.push(p);
  }
  return {
    code: ref.code,
    url: "https://languel.github.io/mediatheque/site/#/" + ref.id,
    frame: (t) => frames[Math.floor(t * 30) % frames.length],
  };
}
