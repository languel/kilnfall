const dist = (a, b, aspect) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);

// Use actual hand inference timestamps. Reusing one worker result in two
// pose frames doesn't count as evidence that an entering hand is stable.
export function confirmHand(h, memory, data, cropped) {
  const { handTime: time, aspect } = data;
  if (!Number.isFinite(time)) return h;
  if (!h || h.quality < 0.26) {
    memory.candidate = null;
    return null;
  }
  const prev = memory.candidate;
  const same =
    prev &&
    time >= prev.time &&
    time - prev.time < 280 &&
    dist(prev.wrist, h.wrist, aspect) <
      Math.max(0.14, (2 * h.size) / data.height);
  const hits = same ? prev.hits + Number(time > prev.time) : 1;
  const active =
    (same && prev.active) || hits >= (cropped || h.quality < 0.54 ? 2 : 1);
  memory.candidate = { time, hits, wrist: h.wrist, active };
  if (!active) return null;
  // Lower the response temporarily while a new or returning hand settles.
  const acquired = same && prev.active ? prev.acquired : time;
  memory.candidate.acquired = acquired;
  return {
    ...h,
    response: Math.min(h.quality, 0.32 + (time - acquired) / 180),
  };
}

// A short face-relative wrist reference bridges occlusion at the chin.
// A measured withdrawal or an expired contact releases the reference.
// This does not synthesize any finger landmarks.
export function chinSupport(memory, data, hand, wrist, visible) {
  const { face, aspect, time } = data;
  const chin = face?.chin;
  if (!chin) {
    if (hand) memory.support = null;
    return null;
  }
  const width = dist(face.points[1], face.points[2], aspect);
  if (width < 0.02) return null;
  const prev = memory.support;
  if (hand) {
    const close = [2, 3, 5, 6, 9, 10, 13, 14, 17, 18].some(
      (i) => dist(chin, hand.points[i], aspect) < width * 0.68,
    );
    if (!close || hand.wrist.y < chin.y - 0.24 * width || hand.quality < 0.54) {
      memory.support = null;
      return null;
    }
    const offset = {
      x: (hand.wrist.x - chin.x) / width,
      y: (hand.wrist.y - chin.y) / width,
    };
    const stable =
      prev && time - prev.time < 300 && dist(prev, offset, aspect) < 0.52;
    const active = !!stable && (prev.active || time - prev.start >= 85);
    memory.support = {
      ...offset,
      start: stable ? prev.start : time,
      time,
      active,
    };
    return active ? hand.wrist : null;
  }
  if (!prev?.active || time - prev.time > 450) return null;
  const target = { x: chin.x + width * prev.x, y: chin.y + width * prev.y };
  if (visible > 0.65 && dist(wrist, target, aspect) > width * 0.6) {
    memory.support = null;
    return null;
  }
  return target;
}
