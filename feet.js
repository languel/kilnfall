import { Ray, Line3, Vector3 as V, Quaternion as Q } from "three";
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
// A visual lock runs after MuJoCo. Check the same leg capsules before
// accepting its correction so an old anchor cannot push through a shin.
const ray = new Ray(),
  segment = new Line3(),
  closest = new V();
function segmentDistance(a, b, c, d) {
  ray.origin.copy(a);
  ray.direction.subVectors(b, a).normalize();
  const d2 = ray.distanceSqToSegment(c, d, closest);
  if (a.distanceToSquared(closest) <= a.distanceToSquared(b))
    return Math.sqrt(Math.max(0, d2));
  segment.set(c, d);
  return b.distanceTo(segment.closestPointToPoint(b, true, closest));
}
function legGap(f) {
  const a = f.Lhip.p,
    b = f.Lknee.p,
    c = f.Lankle.p,
    d = f.Rhip.p,
    e = f.Rknee.p,
    g = f.Rankle.p;
  return Math.min(
    segmentDistance(a, b, d, e) - 0.138,
    segmentDistance(b, c, e, g) - 0.098,
    segmentDistance(a, b, e, g) - 0.118,
    segmentDistance(b, c, d, e) - 0.118,
  );
}
function plantLeg(frame, s, foot, target, state) {
  const hip = frame[s + "hip"],
    knee = frame[s + "knee"];
  const before = legGap(frame);
  const ankle = foot.p.clone(),
    joint = knee.p.clone(),
    upper = hip.q.clone(),
    lower = knee.q.clone();
  solveLeg(hip, knee, foot, target);
  if (legGap(frame) < Math.min(-0.003, before - 0.001)) {
    foot.p.copy(ankle);
    knee.p.copy(joint);
    hip.q.copy(upper);
    knee.q.copy(lower);
    state.locked = false;
    state.still = state.mix = 0;
  }
}
// Tilt moves the hip sockets even after the leg rotations have been
// compensated. Restore the inferred ankle targets before testing contact.
// If the high leg cannot extend that far, bend the other knee instead.
function shareTilt(frame, states) {
  const { p, q, heading } = frame.pelvis;
  if (!heading || Math.abs(heading.dot(q)) > 1 - 1e-8) return;
  const level = heading.clone().multiply(q.clone().invert());
  let lower = 0;
  const targets = sides.map((s) => {
    const hip = frame[s + "hip"].p,
      knee = frame[s + "knee"].p,
      ankle = frame[s + "ankle"].p;
    const offset = hip.clone().sub(p);
    const target = ankle.clone().sub(offset).add(offset.applyQuaternion(level));
    const reach = hip.distanceTo(knee) + knee.distanceTo(ankle) - 0.001;
    const dy = Math.sqrt(
      Math.max(
        0,
        reach * reach - (target.x - hip.x) ** 2 - (target.z - hip.z) ** 2,
      ),
    );
    lower = Math.max(lower, hip.y - target.y - dy);
    return target;
  });
  // The floor pass below removes the common vertical offset.
  sides.forEach((s, i) => {
    targets[i].y += Math.min(lower, 0.06);
    plantLeg(frame, s, frame[s + "ankle"], targets[i], states[i]);
  });
}
export function footSolver() {
  const states = sides.map(() => ({}));
  const correction = new V();
  let elevation = 0;
  function reset() {
    elevation = 0;
    correction.set(0, 0, 0);
    states.forEach((_, i) => (states[i] = {}));
  }
  function apply(
    frame,
    tracking,
    pose,
    c,
    dt,
    support = null,
    depth = 1,
    contact = null,
  ) {
    if (tracking) shareTilt(frame, states);
    // The heel and foot-index landmarks sit at different heights even
    // during quiet standing. Keep a dead zone before declaring a toe rise.
    // SOMA's ball joint is 13 cm forward and 5 cm below the ankle.
    const soles = sides.map((s, i) => {
      const foot = frame[s + "ankle"];
      const yaw = tracking ? (pose[s + "footYaw"] * rad * c.footTurn) / 100 : 0;
      const angle = tracking ? pose[s + "toe"] : 0;
      const roll =
        ((Math.max(0, angle - 27) * 1.65 + Math.min(0, angle)) *
          rad *
          (c.heelLift ?? 100)) /
        100;
      const flat = (frame.pelvis.heading ?? frame.pelvis.q)
        .clone()
        .multiply(new Q().setFromAxisAngle(up, yaw));
      foot.q.copy(flat).multiply(new Q().setFromAxisAngle(pitch, roll));
      const offset =
        roll < 0
          ? new V(0, -ankleHeight, -0.045)
          : new V(i ? -0.026 : 0.026, -0.05, 0.13);
      offset.applyQuaternion(foot.q);
      if (roll >= 0) offset.y -= ankleHeight - 0.05;
      return {
        roll,
        heel: roll < 0,
        flat,
        offset,
        point: foot.p.clone().add(offset),
      };
    });
    const targetLift =
      tracking && contact ? (contact.height * (c.jump ?? 100)) / 100 : 0;
    if (!tracking || !contact || c.jump === 0) elevation = 0;
    else if (dt > 0)
      elevation += (targetLift - elevation) * (1 - Math.exp(-dt / 0.043));
    else if (!states[0].previous) elevation = targetLift;
    if (elevation < 0.001) elevation = 0;
    const flying = targetLift > 0 || elevation > 0.012;
    const departing = (i) =>
      flying ||
      (contact?.release[i] ?? 0) > 1 - (0.55 * (c.pushOff ?? 100)) / 100;
    const floor = tracking
      ? Math.min(...soles.map((s) => s.point.y)) - elevation
      : 0;
    for (const sole of soles) sole.point.y -= floor;
    for (const f of Object.values(frame)) f.p.y -= floor;
    // Translate the entire pose before solving either knee. A stationary
    // source ankle helps distinguish a support foot from a passing foot.
    if (support && c.plant) {
      const shift = new V();
      let weight = 0;
      sides.forEach((s, i) => {
        const state = states[i],
          ankle = soles[i].point;
        const previous = state.raw;
        state.raw = ankle.clone();
        if (
          departing(i) ||
          !previous ||
          !support[i] ||
          ankle.y > c.ground * 0.014 ||
          state.heel !== soles[i].heel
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
      for (const { point } of soles) {
        point.x += correction.x;
        point.z += correction.z * Math.min(depth, 1);
      }
    } else correction.set(0, 0, 0);
    sides.forEach((s, i) => {
      const foot = frame[s + "ankle"],
        state = states[i];
      const { point: raw, flat, roll, offset } = soles[i];
      const h = Math.max(0, raw.y);
      foot.clearance = h;
      foot.toeFlex = Math.max(0, roll);
      const type = roll > 4 * rad ? "toe" : roll < -4 * rad ? "heel" : "sole";
      if (!tracking || !c.plant) {
        states[i] = {};
      } else {
        const speed =
          state.previous && dt > 0 ? raw.distanceTo(state.previous) / dt : 0;
        const stillness = support?.[i];
        const slow = speed < 0.48 || (stillness > 0.5 && speed < 1.5);
        const near = h <= c.ground * 0.01;
        if (dt > 0) {
          // Heel and forefoot use different pivots. A change of pivot
          // must not pull the ankle back to the old contact point.
          if (departing(i) || state.heel !== soles[i].heel) {
            state.locked = false;
            state.mix = state.still = 0;
          }
          state.heel = soles[i].heel;
          state.type = type;
          state.previous = raw;
          state.still =
            !departing(i) && near && slow ? (state.still || 0) + dt : 0;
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
            state.anchor.y = 0;
            state.orientation = flat.clone();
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
          // Release orientation on a pivot while keeping the contact in
          // place. A locked sole must never wind up against a spinning hip.
          const hold =
            clamp(1 - flat.angleTo(state.orientation) / (24 * rad), 0, 1) *
            clamp(1 - Math.abs(roll) / (12 * rad), 0, 1);
          const rotated = offset.clone().applyQuaternion(flat.clone().invert());
          flat.slerp(state.orientation, weight * hold);
          foot.q.copy(flat).multiply(new Q().setFromAxisAngle(pitch, roll));
          const target = raw
            .clone()
            .lerp(state.anchor, weight)
            .sub(rotated.applyQuaternion(flat));
          plantLeg(frame, s, foot, target, state);
        }
      }
    });
  }
  return { apply, reset, states };
}
