// Each sample stores final joint positions and rotations, then facial channels.
// No image pixels, raw landmarks, or input device identifiers enter a scene.
export function samplePose(bones, points, morphs, face, settings, coupling) {
  const data = [];
  for (let i = 0; i < bones.length; i++) {
    points[i].toArray(data, data.length);
    bones[i].quaternion.toArray(data, data.length);
  }
  data.push(
    ...morphs,
    ...face,
    settings.expression,
    settings.gaze,
    settings.eyes,
    settings.mouth,
    coupling,
  );
  return data;
}

export function interval(frames, seconds) {
  let lo = 0,
    hi = frames.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].at <= seconds) lo = mid;
    else hi = mid;
  }
  const a = frames[lo],
    b = frames[hi];
  const t =
    hi === lo ? 0 : Math.min(1, Math.max(0, (seconds - a.at) / (b.at - a.at)));
  return [a.sample, b.sample, t];
}

export function addTake(THREE, actor, timeline, frames, start, look) {
  const previous = actor.userData.kilnfall;
  const id = "take_" + THREE.MathUtils.generateUUID().replaceAll("-", "");
  const duration = frames.at(-1).at;
  const name = "Kilnfall " + (previous.takes.length + 1);
  const take = { id, frames, ...look };
  const data = {
    ...previous,
    ...(previous.rest ? {} : { ...look, rest: frames[0].sample }),
    takes: [...previous.takes, take],
    clocks: { ...previous.clocks, [id]: -1 },
  };
  const target = {
    kind: "userData",
    object: actor.uuid,
    property: "kilnfall.clocks." + id,
  };
  const keys = [0, duration].map((time) => ({
    time,
    value: time,
    interpolation: "linear",
  }));
  const clip = {
    id: THREE.MathUtils.generateUUID(),
    name,
    start,
    duration,
    tracks: [{ target, keys }],
  };
  const doc = {
    fps: 30,
    ...timeline,
    clips: [...(timeline?.clips ?? []), clip],
  };
  if (Number.isFinite(doc.frameEnd))
    doc.frameEnd = Math.max(
      doc.frameEnd,
      Math.ceil((start + duration) * doc.fps),
    );
  return { data, doc, clip };
}
