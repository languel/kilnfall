import { Vector3 as V, Quaternion as Q } from "three";
import { sides, rad, clamp } from "./rig.js";
const up = new V(0, 1, 0),
  pitch = new V(1, 0, 0);
const ankleHeight = 0.072;
function rotateSegment(body, from, to) {
  body.q.premultiply(
    new Q().setFromUnitVectors(from.normalize(), to.normalize()),
  );
}
// Two-link correction on the visible skeleton. Keep the pole in the original
// knee plane and bound extension so a planted foot cannot stretch the leg.
export function solveLeg(hip, knee, ankle, target) {
  const thigh = knee.p.clone().sub(hip.p),
    shin = ankle.p.clone().sub(knee.p);
  const a = thigh.length(),
    b = shin.length();
  const line = target.clone().sub(hip.p);
  const d = clamp(line.length(), Math.abs(a - b) + 0.005, a + b - 0.0008);
  line.normalize();
  // Carry the previous knee bend direction into the target plane.
  const previous = thigh.clone().add(shin).normalize();
  const pole = thigh
    .clone()
    .projectOnPlane(previous)
    .applyQuaternion(new Q().setFromUnitVectors(previous, line));
  if (pole.length() < 0.004)
    pole.set(0, 0, 1).applyQuaternion(hip.q).projectOnPlane(line);
  const along = (a * a - b * b + d * d) / (2 * d);
  const upper = line
    .clone()
    .multiplyScalar(along)
    .addScaledVector(
      pole.normalize(),
      Math.sqrt(Math.max(0, a * a - along * along)),
    );
  const lower = line.multiplyScalar(d).sub(upper);
  knee.p.copy(hip.p).add(upper);
  ankle.p.copy(knee.p).add(lower);
  rotateSegment(hip, thigh, upper);
  rotateSegment(knee, shin, lower);
}
export function footSolver() {
  const states = sides.map(() => ({}));
  const correction = new V();
  function reset() {
    correction.set(0, 0, 0);
    states.forEach((_, i) => (states[i] = {}));
  }
  function apply(frame, tracking, pose, c, dt, support = null, depth = 1) {
    const floor = tracking
      ? Math.min(frame.Lankle.p.y, frame.Rankle.p.y) - ankleHeight
      : 0;
    for (const f of Object.values(frame)) f.p.y -= floor;
    // Translate the entire pose before solving either knee. A stationary
    // source ankle helps distinguish a support foot from a passing foot.
    if (support && c.plant) {
      const shift = new V();
      let weight = 0;
      sides.forEach((s, i) => {
        const state = states[i],
          ankle = frame[s + "ankle"].p;
        const previous = state.raw;
        state.raw = ankle.clone();
        if (
          !previous ||
          !support[i] ||
          ankle.y - ankleHeight > c.ground * 0.014
        )
          return;
        const delta = previous.clone().sub(ankle);
        delta.y = 0;
        if (delta.length() > 3.5 * dt) return;
        shift.addScaledVector(delta, support[i]);
        weight += support[i];
      });
      // Integrate short-term foot odometry. Decay back to the camera
      // measurement to prevent accumulated drift over long sequences.
      const confidence = Math.min(1, weight);
      correction.multiplyScalar(Math.exp(-dt / (0.18 + confidence * 1.6)));
      correction
        .addScaledVector(shift, c.plant / 100 / Math.max(1, weight))
        .clampLength(0, c.release * 0.018);
      for (const f of Object.values(frame)) {
        f.p.x += correction.x;
        f.p.z += correction.z * Math.min(depth, 1);
      }
    } else correction.set(0, 0, 0);
    sides.forEach((s, i) => {
      const foot = frame[s + "ankle"],
        state = states[i],
        pos = foot.p;
      const h = Math.max(0, pos.y - ankleHeight),
        raw = pos.clone();
      const yaw = tracking ? (pose[s + "footYaw"] * rad * c.footTurn) / 100 : 0;
      foot.q.copy(frame.pelvis.q).multiply(new Q().setFromAxisAngle(up, yaw));
      if (!tracking || !c.plant) {
        states[i] = {};
      } else {
        const speed =
          state.previous && dt > 0 ? raw.distanceTo(state.previous) / dt : 0;
        const stillness = support?.[i];
        const slow = speed < 0.48 || (stillness > 0.5 && speed < 1.5);
        const near = h <= c.ground * 0.01;
        if (dt > 0) {
          state.previous = raw;
          state.still = near && slow ? (state.still || 0) + dt : 0;
          if (
            state.locked &&
            (h > c.ground * 0.014 ||
              raw.distanceTo(state.anchor) >
                c.release * 0.01 * (1 + 0.4 * (stillness || 0)) ||
              speed > (stillness > 0.6 ? 2.8 : 1.45))
          ) {
            state.locked = false;
            state.still = 0;
          }
          if (
            !state.locked &&
            state.still > (stillness > 0.6 ? 0.022 : 0.055)
          ) {
            state.anchor = raw.clone();
            state.anchor.y = ankleHeight;
            state.orientation = foot.q.clone();
            state.locked = true;
          }
          state.mix = clamp(
            (state.mix || 0) +
              (state.locked
                ? stillness > 0.6
                  ? 22
                  : 12
                : support
                  ? -10
                  : -19) *
                dt,
            0,
            1,
          );
        }
        if (state.mix > 0) {
          const weight = (state.mix * c.plant) / 100;
          solveLeg(
            frame[s + "hip"],
            frame[s + "knee"],
            foot,
            raw.clone().lerp(state.anchor, weight),
          );
          foot.q.slerp(state.orientation, weight);
        }
      }
      if (tracking) {
        const lift = clamp((pos.y - ankleHeight) / 0.18, 0, 1);
        foot.q.multiply(
          new Q().setFromAxisAngle(
            pitch,
            (pose[s + "toe"] * rad * lift * c.footTurn) / 100,
          ),
        );
      }
    });
  }
  return { apply, reset, states };
}
