import { Vector3 as V, Quaternion as Q } from "three";
import { addTake, interval } from "./motion.js";

// The solver emits world rotations and joint centres in actor-local space.
const p = (a, i) => new V().fromArray(a, i * 7);
const q = (a, i) => new Q().fromArray(a, i * 7 + 3);
export const joints = {
  0: "Hips",
  3: "Chest",
  6: "Head",
  12: "Left shoulder",
  13: "Left elbow",
  14: "Left wrist",
  40: "Right shoulder",
  41: "Right elbow",
  42: "Right wrist",
  67: "Left hip",
  68: "Left knee",
  69: "Left ankle",
  72: "Right hip",
  73: "Right knee",
  74: "Right ankle",
};
const ends = {
  0: 76,
  1: 66,
  2: 66,
  3: 66,
  4: 10,
  5: 10,
  6: 10,
  12: 38,
  13: 38,
  14: 38,
  40: 66,
  41: 66,
  42: 66,
  67: 71,
  68: 71,
  69: 71,
  72: 76,
  73: 76,
  74: 76,
};
export function rotate(a, j, rotation) {
  const pivot = p(a, j);
  for (let i = j; i <= ends[j]; i++) {
    p(a, i)
      .sub(pivot)
      .applyQuaternion(rotation)
      .add(pivot)
      .toArray(a, i * 7);
    q(a, i)
      .premultiply(rotation)
      .normalize()
      .toArray(a, i * 7 + 3);
  }
}
function aim(a, j, child, target) {
  const pivot = p(a, j);
  const direction = target.clone().sub(pivot);
  if (direction.lengthSq() < 1e-9) return;
  rotate(
    a,
    j,
    new Q().setFromUnitVectors(
      p(a, child).sub(pivot).normalize(),
      direction.normalize(),
    ),
  );
}
// Two-link solve with the current elbow/knee as pole. Clamp targets at reach
// limits, preserving segment lengths and wrist/foot orientation.
function reach(a, end, target) {
  const root = p(a, end - 2),
    mid = p(a, end - 1),
    tip = p(a, end);
  const orientation = q(a, end);
  const u = root.distanceTo(mid),
    v = mid.distanceTo(tip);
  const axis = target.clone().sub(root);
  const length = Math.min(
    u + v - 0.001,
    Math.max(Math.abs(u - v) + 0.015, axis.length()),
  );
  if (axis.lengthSq() < 1e-9) return;
  axis.normalize();
  const pole = mid.clone().sub(root).projectOnPlane(axis);
  if (pole.lengthSq() < 1e-7)
    pole.set(0, 0, end > 60 ? 1 : -1).projectOnPlane(axis);
  if (pole.lengthSq() < 1e-7) pole.set(0, -1, 0).projectOnPlane(axis);
  const along = (u * u - v * v + length * length) / (2 * length);
  const elbow = root
    .clone()
    .addScaledVector(axis, along)
    .addScaledVector(
      pole.normalize(),
      Math.sqrt(Math.max(0, u * u - along * along)),
    );
  aim(a, end - 2, end - 1, elbow);
  aim(a, end - 1, end, root.addScaledVector(axis, length));
  rotate(a, end, orientation.multiply(q(a, end).invert()));
}
export function move(sample, j, target) {
  const a = sample.slice();
  if ([14, 42, 69, 74].includes(j)) reach(a, j, target);
  else if (j === 0) {
    const delta = target.clone().sub(p(a, 0));
    for (let i = 0; i < 77; i++)
      p(a, i)
        .add(delta)
        .toArray(a, i * 7);
    for (const end of [69, 74])
      if (p(sample, end).y < 0.16) reach(a, end, p(sample, end));
  } else
    aim(a, { 3: 1, 6: 4, 12: 3, 40: 3, 67: 0, 72: 0 }[j] ?? j - 1, j, target);
  return a;
}
// Rotate each segment with its parent for in-betweens. Linear interpolation
// of world positions alone shortens limbs on large swings.
function parent(i) {
  if (i === 11 || i === 39) return 3;
  if (i === 67 || i === 72) return 0;
  if (i >= 7 && i <= 10) return 6;
  if ([15, 19, 24, 29, 34].includes(i)) return 14;
  if ([43, 47, 52, 57, 62].includes(i)) return 42;
  return i - 1;
}
export function poseAt(k) {
  const take = k.takes.findLast((t) => k.clocks[t.id] >= 0);
  if (!take)
    return k.rest && { character: k.character, color: k.color, sample: k.rest };
  const [a, b, t] = interval(take.frames, k.clocks[take.id]);
  if (t === 0 || t === 1)
    return {
      character: take.character,
      color: take.color,
      sample: t === 0 ? a : b,
    };
  const sample = a.map((v, i) => v + (b[i] - v) * t);
  for (let i = 0; i < 77; i++)
    q(a, i)
      .slerp(q(b, i), t)
      .toArray(sample, i * 7 + 3);
  if (take.manual) {
    for (let i = 1; i < 77; i++) {
      const j = parent(i);
      const offset = (frame) =>
        p(frame, i).sub(p(frame, j)).applyQuaternion(q(frame, j).invert());
      const left = offset(a),
        right = offset(b);
      const length = left.length() * (1 - t) + right.length() * t;
      left
        .lerp(right, t)
        .setLength(length)
        .applyQuaternion(q(sample, j))
        .add(p(sample, j))
        .toArray(sample, i * 7);
    }
  }
  return { character: take.character, color: take.color, sample };
}

// Native time keys map to the original pose samples so keys can be retimed.
export function keyPose(T, actor, doc, time, look) {
  const { sample, character, color } = look;
  const k = actor.userData.kilnfall;
  const existing = k.takes.at(-1);
  const clip =
    existing?.manual &&
    existing.character === character &&
    doc?.clips.find(
      (c) =>
        c.tracks?.[0]?.target?.object === actor.uuid &&
        c.tracks[0].target.property === "kilnfall.clocks." + existing.id,
    );
  const span = Math.max(1 / doc.fps, (doc.frameEnd ?? 360) / doc.fps - time);
  if (!clip) {
    const result = addTake(T, actor, doc, [{ at: 0, sample }], time, {
      character,
      color,
      manual: true,
    });
    result.clip.name = "Pose keys";
    result.clip.duration = span;
    result.clip.tracks[0].keys.length = 1;
    result.doc.frameEnd = Math.max(
      doc.frameEnd ?? 0,
      Math.ceil((time + span) * doc.fps),
    );
    return result;
  }
  const track = clip.tracks[0];
  const start = Math.min(time, clip.start);
  const keys = track.keys.map((key) => ({
    ...key,
    time: key.time + clip.start - start,
  }));
  const match = keys.find(
    (key) => Math.abs(key.time + start - time) < 0.5 / doc.fps,
  );
  // Sample indices follow the edited key order, including keys moved in the editor.
  const entries = keys.map((key) => ({
    time: key.time,
    sample:
      key === match
        ? sample
        : (existing.frames.find((f) => f.at === key.value)?.sample ??
          existing.frames[0].sample),
  }));
  if (!match) entries.push({ time: time - start, sample });
  entries.sort((a, b) => a.time - b.time);
  const frames = entries.map(({ sample }, at) => ({ at, sample }));
  const next = {
    ...clip,
    start,
    duration: Math.max(clip.start + clip.duration, time + 1 / doc.fps) - start,
    tracks: [
      {
        ...track,
        keys: entries.map(({ time }, value) => ({
          time,
          value,
          interpolation: "linear",
        })),
      },
      ...clip.tracks.slice(1),
    ],
  };
  return {
    data: { ...k, takes: [...k.takes.slice(0, -1), { ...existing, frames }] },
    doc: { ...doc, clips: doc.clips.map((c) => (c === clip ? next : c)) },
  };
}
