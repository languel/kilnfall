// Keep only worker results in memory. Playback time is simulation time, so
// slow motion doesn't change the gains, damping or sampling of the input.
export const limit = 12;
export class Take {
  constructor() {
    this.clear();
  }
  clear() {
    this.frames = [];
    this.recording = this.playing = false;
    this.lastTime = null;
    this.cursor = 0;
  }
  get duration() {
    return this.frames.at(-1)?.at ?? 0;
  }
  get ready() {
    return this.frames.length >= 2 && this.duration >= 0.35;
  }
  append(data) {
    // A resumed capture starts a new interval without the time spent paused.
    const delta =
      this.lastTime === null
        ? this.frames.length
          ? 1 / 30
          : 0
        : Math.max(0, (data.time - this.lastTime) / 1000);
    this.lastTime = data.time;
    const at = Math.min(limit, this.duration + delta);
    this.frames.push({ at, data });
    return at >= limit || this.frames.length >= 720;
  }
  read(seconds) {
    const frame = this.frames[this.cursor];
    if (!frame || frame.at > seconds) return;
    this.cursor++;
    return frame.data;
  }
}

// Fit the whole take once. A moving crop would hide lateral motion and make
// landmark jitter look like camera motion.
export function framing(frames) {
  let x0 = 1,
    y0 = 1,
    x1 = 0,
    y1 = 0;
  function include({ x, y, visibility = 1 }) {
    if (visibility < 0.46 || x < 0 || x > 1 || y < 0 || y > 1) return;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  for (const { data } of frames) {
    data.image?.forEach(include);
    data.face?.points.forEach(include);
    data.hands.forEach((h) => h.points.forEach(include));
  }
  return {
    x: (x0 + x1) / 2,
    y: (y0 + y1) / 2,
    width: Math.max(0.12, x1 - x0),
    height: Math.max(0.12, y1 - y0),
  };
}
