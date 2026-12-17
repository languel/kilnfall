import { readFileSync } from "node:fs";
import load from "@mujoco/mujoco";
import { puppet, dt, rest } from "./rig.js";
import { retarget } from "./motion.js";
import { travelTracker } from "./travel.js";
import { Vector3 as V, Quaternion as Q } from "three";
import { settings } from "./controls.js";
import { footSolver } from "./feet.js";
const frames = JSON.parse(readFileSync("sample-track.log"));
const mj = await load();
function replay(scene, lock) {
  const rig = puppet(mj);
  rig.setTracking(true);
  const path = travelTracker(),
    root = new V(),
    feet = footSolver(),
    pose = { ...rest };
  let tracked = { ...rest },
    dist = 0,
    count = 0,
    locks = 0;
  const prev = {};
  frames.forEach(({ image, pose: w, aspect }, i) => {
    const p = w && retarget(w, true, tracked);
    if (!p) return;
    tracked = p;
    path.observe(image, w, aspect, i / 24);
    const { x, z } = path.offset(true);
    const support = path.support(true, aspect);
    for (let tick = 0; tick < 10; tick++) {
      for (const k in pose)
        pose[k] += Math.max(
          -620 * dt,
          Math.min(620 * dt, (p[k] - pose[k]) * (1 - Math.exp(-dt / 0.07))),
        );
      rig.target(pose, settings);
      rig.step();
      if (tick % 5 !== 4) continue;
      const frame = {};
      if (scene) root.lerp(new V(x, 0, z), 1 - Math.exp((-5 * dt) / 0.05));
      for (const [name, id] of Object.entries(rig.bodies)) {
        const q = rig.data.xquat,
          j = id * 4;
        frame[name] = {
          p: new V().fromArray(rig.data.xpos, id * 3).add(root),
          q: new Q(q[j + 1], q[j + 2], q[j + 3], q[j]),
        };
      }
      feet.apply(
        frame,
        true,
        pose,
        { ...settings, plant: lock },
        5 * dt,
        scene ? support : null,
      );
      ["L", "R"].forEach((s, j) => {
        const a = frame[s + "ankle"].p;
        if (i > 6 && prev[s] && support[j] > 0.6 && a.y < 0.118) {
          dist += Math.hypot(a.x - prev[s].x, a.z - prev[s].z);
          count++;
          if (feet.states[j].locked) locks++;
        }
        prev[s] = a;
      });
    }
  });
  rig.dispose();
  console.log({ scene, lock, count, locks, meanSpeed: (dist / count) * 48 });
}
replay(false, 82);
replay(true, 0);
replay(true, 82);
