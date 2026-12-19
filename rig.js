import { Euler, Quaternion, Vector3 } from "three";
import { faceKeys } from "./channels.js";
import { fingerKeys } from "./digits.js";
// Metres, radians, Y up. All hinge angles are relative to the standing pose.
export const dt = 1 / 240,
  rad = Math.PI / 180;
export const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
// Signed shortest angular displacement, in degrees. Only world heading
// can accumulate complete revolutions. Anatomical joints stay bounded.
export const wrapDegrees = (x) => x - 360 * Math.floor((x + 180) / 360);
export const sides = ["L", "R"];
export const rest = {
  ...Object.fromEntries(faceKeys.map((k) => [k, 0])),
  lean: 0,
  bend: 0,
  turn: 0,
  nod: 0,
  tilt: 0,
  jaw: 0,
  blinkL: 0,
  blinkR: 0,
  smileL: 0,
  smileR: 0,
  browL: 0,
  browR: 0,
  pucker: 0,
  look: 0,
  squat: 0,
  pelvisYaw: 0,
  pelvisRoll: 0,
};
for (const s of sides)
  Object.assign(rest, {
    [s + "confidence"]: 0,
    ...Object.fromEntries(
      [
        ...fingerKeys,
        "finger0",
        "finger1",
        "finger2",
        "finger3",
        "finger4",
        "swingx",
        "swingy",
        "swingz",
        "acrossx",
        "acrossy",
        "acrossz",
      ].map((key) => [s + key, 0]),
    ),
    [s + "hip"]: 0,
    [s + "spread"]: 0,
    [s + "twist"]: 0,
    [s + "knee"]: 0,
    [s + "footYaw"]: 0,
    [s + "toe"]: 0,
    [s + "lift"]: 14,
    [s + "sweep"]: 8,
    [s + "roll"]: -20,
    [s + "curl"]: 18,
  });
const sign = (s) => (s === "L" ? 1 : -1);
function build() {
  const joints = [],
    bodies = {};
  let count = 0;
  const body = (name, pos) => {
    bodies[name] = ++count;
    return '<body name="' + name + '" pos="' + pos + '">';
  };
  const joint = (name, axis, min, max, k, b, cap, type = "hinge") => {
    const r = type === "slide" ? 1 : rad;
    joints.push({ name, min: min * r, max: max * r, k, b, cap });
    if (!Number.isFinite(max))
      return `<joint name="${name}" type="${type}" axis="${axis}" limited="false"/>`;
    return `<joint name="${name}" type="${type}" axis="${axis}" range="${min * r} ${max * r}"/>`;
  };
  const link = (p, r, m, group = 1, mask = 2) =>
    `<geom type="capsule" size="${r}" fromto="0 0 0 ${p}" mass="${m}" contype="${group}" conaffinity="${mask}"/>`;
  const arm = (s) => {
    const a = sign(s);
    return (
      body(s + "clav", a * 0.016 + " .379 .042") +
      joint(s + "raise", "0 0 " + a, -5, 26, 240, 12, 55) +
      link(a * 0.145 + " -.027 -.055", 0.025, 0.6, 0, 0) +
      body(s + "arm", a * 0.145 + " -.027 -.055") +
      joint(s + "sweep", "0 " + -a + " 0", -48, 112, 68, 5, 46) +
      joint(s + "lift", "0 0 " + a, 2, 158, 120, 9, 72) +
      joint(s + "roll", "0 " + a + " 0", -92, 86, 48, 3, 32) +
      link("0 -.289 0", 0.043, 1.85, 4, 6) +
      body(s + "fore", "0 -.289 0") +
      joint(s + "curl", "-1 0 0", 1, 145, 70, 4.2, 42) +
      link("0 -.27 0", 0.037, 1.15, 2, 7) +
      body(s + "hand", "0 -.27 0") +
      link("0 -.132 0", 0.04, 0.45, 2, 7) +
      "</body></body></body></body>"
    );
  };
  // Separate leg bit (8) permits opposite thigh/shin contacts as well
  // as contacts with the trunk (1), forearms (2) and upper arms (4).
  // MuJoCo excludes directly connected parent/child bodies.
  const leg = (s) => {
    const a = sign(s);
    return (
      body(s + "hip", a * 0.1 + " -.083 .022") +
      joint(s + "hip", "-1 0 0", -28, 115, 610, 62, 190) +
      joint(s + "spread", "0 0 " + a, -24, 59, 550, 53, 150) +
      joint(s + "twist", "0 " + a + " 0", -32, 48, 100, 7, 68) +
      link(a * 0.03 + " -.431 .024", 0.069, 7.6, 8, 15) +
      body(s + "knee", a * 0.03 + " -.431 .024") +
      joint(s + "knee", "1 0 0", -11, 124, 390, 26, 160) +
      link(a * 0.027 + " -.412 -.098", 0.049, 3.5, 8, 15) +
      body(s + "ankle", a * 0.027 + " -.412 -.098") +
      "</body></body></body>"
    );
  };
  const xml = `<mujoco><compiler angle="radian"/><option gravity="0 -9.81 0" timestep="${dt}" integrator="implicitfast"/>
 <default><joint armature=".038" damping=".65" solreflimit=".009 1"/></default><worldbody>
 ${body("pelvis", "0 .998 -.049")}${joint("drop", "0 -1 0", -0.014, 0.38, 0, 4, 0, "slide")}${joint("back", "0 0 -1", -0.1, 0.26, 0, 4, 0, "slide")}
 ${joint("pelvisYaw", "0 1 0", -Infinity, Infinity, 740, 56, 185)}
 ${joint("pelvisRoll", "0 0 1", -20, 20, 1100, 96, 210)}
 ${link("0 .05 0", 0.117, 11)}
 ${body("torso", "0 .051 -.001")}${joint("turn", "0 1 0", -52, 52, 430, 35, 125)}${joint("lean", "0 0 1", -29, 29, 530, 42, 145)}${joint("bend", "1 0 0", -19, 48, 580, 48, 165)}
 <geom type="capsule" fromto="0 .06 0 0 .275 0" size=".122" mass="22" contype="1" conaffinity="6"/>
 ${body("head", "0 .408 -.009")}${joint("look", "0 1 0", -64, 64, 39, 3.1, 18)}${joint("tilt", "0 0 1", -29, 29, 38, 3.8, 18)}${joint("nod", "1 0 0", -31, 38, 48, 4.3, 22)}
 <geom type="sphere" size=".104" pos="0 .17 .04" mass="5" contype="1" conaffinity="6"/></body>
 ${sides.map(arm).join("")}</body>${sides.map(leg).join("")}</body></worldbody>
 <equality>${sides.map((s) => `<connect body1="${s}ankle" anchor="0 0 0" solref=".009 1" solimp=".99 .999 .001"/>`).join("")}</equality></mujoco>`;
  return { xml, joints, bodies };
}
export function armTarget(
  cmd,
  p,
  s,
  { reach = 160, shrug = 17, guard = 85 } = {},
) {
  const elevation = clamp(p[s + "lift"], 2, reach);
  const up = clamp((elevation - 42) / 115, 0, 1);
  const assist = (guard / 100) * clamp((elevation - 72) / 80, 0, 1);
  const sweep = p[s + "sweep"];
  // Collarbone lift is about the chest Z axis. It contributes less to
  // total elevation when the upper arm is pointed forward.
  const raise = shrug * up * up * (3 - 2 * up);
  cmd[s + "raise"] = raise;
  cmd[s + "sweep"] = sweep + (clamp(sweep, 8, 64) - sweep) * assist;
  cmd[s + "lift"] = Math.min(
    158 - 25 * assist,
    elevation - raise * Math.max(0, Math.cos(cmd[s + "sweep"] * rad)),
  );
  cmd[s + "roll"] = clamp(p[s + "roll"], -92 + 69 * assist, 86 - 28 * assist);
}
export function puppet(mj) {
  const { xml, joints, bodies } = build();
  const model = mj.MjModel.from_xml_string(xml),
    data = new mj.MjData(model);
  const goal = new Float64Array(joints.length);
  const index = Object.fromEntries(joints.map((j, i) => [j.name, i]));
  let tracking = false;
  function setTracking(active) {
    if (active === tracking) return;
    tracking = active;
    reset();
  }
  // Inputs describe the torso and thighs relative to heading only. Remove
  // the new parent rotation in each joint's actual MuJoCo axis order.
  const zAxis = new Vector3(0, 0, 1),
    undo = new Quaternion(),
    rotation = new Quaternion(),
    angles = new Euler();
  function localAngles(x, y, z, order) {
    rotation
      .setFromEuler(angles.set(x * rad, y * rad, z * rad, order))
      .premultiply(undo);
    return angles.setFromQuaternion(rotation, order);
  }
  function target(p, settings) {
    const cmd = { ...p };
    cmd.pelvisRoll = tracking
      ? ((p.pelvisRoll || 0) * (settings?.hipTilt ?? 100)) / 100
      : 0;
    if (cmd.pelvisRoll) {
      undo.setFromAxisAngle(zAxis, -cmd.pelvisRoll * rad);
      const trunk = localAngles(p.bend, p.turn, p.lean, "YZX");
      cmd.turn = trunk.y / rad;
      cmd.lean = trunk.z / rad;
      cmd.bend = trunk.x / rad;
      for (const s of sides) {
        const a = sign(s);
        const thigh = localAngles(
          -p[s + "hip"],
          a * p[s + "twist"],
          a * p[s + "spread"],
          "XZY",
        );
        cmd[s + "hip"] = -thigh.x / rad;
        cmd[s + "spread"] = (a * thigh.z) / rad;
        cmd[s + "twist"] = (a * thigh.y) / rad;
      }
    }
    for (const s of sides) {
      armTarget(cmd, p, s, settings);
      if (!tracking) {
        cmd[s + "hip"] = p.squat * 0.67;
        cmd[s + "knee"] = p.squat;
      }
    }
    joints.forEach(
      ({ name, min, max }, i) =>
        (goal[i] = clamp((cmd[name] || 0) * rad, min, max)),
    );
  }
  let lastYaw, yawRate;
  function reset(initial = rest, settings) {
    mj.mj_resetData(model, data);
    data.eq_active.fill(tracking ? 0 : 1);
    target(initial, settings);
    lastYaw = goal[index.pelvisYaw];
    yawRate = 0;
    data.qpos.set(goal);
    mj.mj_forward(model, data);
  }
  reset();
  let effort = 0;
  const supports = [
    "drop",
    "back",
    "pelvisYaw",
    "pelvisRoll",
    "turn",
    "lean",
    "bend",
  ].map((name) => index[name]);
  function step(
    strength = 1,
    damping = 1,
    uncertainty = {},
    seated = false,
    reachDrive = {},
  ) {
    const q = data.qpos,
      v = data.qvel,
      bias = data.qfrc_bias,
      f = data.qfrc_applied;
    // A seated portrait has kinematic torso support. Keep the head and
    // limbs dynamic without letting their reaction torques sway the trunk.
    if (seated)
      for (const i of supports) {
        q[i] = goal[i];
        v[i] = 0;
      }
    // Dampen relative to the moving heading during a spin. Bound the
    // feed-forward rate and leave the anatomical joints and torque caps alone.
    const yaw = goal[index.pelvisYaw];
    const speed = clamp((yaw - lastYaw) / dt, -8, 8);
    lastYaw = yaw;
    yawRate =
      tracking && !seated
        ? yawRate + (speed - yawRate) * (1 - Math.exp(-dt / 0.042))
        : 0;
    effort = 0;
    for (let i = 0; i < joints.length; i++) {
      const j = joints[i];
      // Assisted stance carries gravity on the two passive pelvis slides.
      if (!j.cap) {
        f[i] = tracking
          ? bias[i] - 4600 * q[i] - 920 * v[i]
          : bias[i] - j.b * v[i];
        continue;
      }
      // Follow confirmed facial contact more promptly. Scale damping
      // with stiffness and retain the same torque and joint limits.
      const drive = strength * (1 + 1.25 * (reachDrive[j.name] || 0));
      const torque =
        bias[i] +
        j.k *
          drive *
          (1 - 0.34 * (uncertainty[j.name] || 0)) *
          (goal[i] - q[i]) -
        j.b *
          Math.sqrt(drive) *
          damping *
          (1 + 0.42 * (uncertainty[j.name] || 0)) *
          (v[i] - (i === index.pelvisYaw ? 0.72 * yawRate : 0));
      f[i] = clamp(torque, -j.cap, j.cap);
      effort = Math.max(effort, Math.abs(f[i]) / j.cap);
    }
    mj.mj_step(model, data);
  }
  return {
    data,
    bodies,
    joints,
    index,
    setTracking,
    get tracking() {
      return tracking;
    },
    goal,
    step,
    target,
    reset,
    get effort() {
      return effort;
    },
    dispose() {
      data.delete();
      model.delete();
    },
  };
}
