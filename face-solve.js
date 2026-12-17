import { Vector3 as V } from "three";
import { channels, calibratedFace } from "./channels.js";

const unit = (x) => Math.max(0, Math.min(1, x));
const mix = (a, b, t) => a + (b - a) * t;
const sides = ["Left", "Right"];

// Use the outer eye corners as a local ruler. Project features into a head
// frame so a roll, a zoom or a slight nod doesn't read as a new expression.
export function measureFace({ face, aspect, height }) {
  const mesh = face?.mesh;
  if (!mesh || mesh.length < 478 * 3) return null;
  const v = (i) =>
    new V(mesh[3 * i] * aspect, mesh[3 * i + 1], mesh[3 * i + 2] * aspect);
  const x = v(263).sub(v(33)),
    width = x.length();
  if (width < 0.01) return null;
  const pixels = Math.hypot(x.x, x.y) * height;
  x.normalize();
  const y = v(152).sub(v(10)).projectOnPlane(x).normalize();
  const origin = v(33).lerp(v(263), 0.5);
  const X = (i) => v(i).sub(origin).dot(x) / width;
  const Y = (i) => v(i).sub(origin).dot(y) / width;
  const mouth = (Y(13) + Y(14)) / 2;
  const metrics = {
    gap: Math.max(0, Y(14) - Y(13)),
    width: X(291) - X(61),
    chin: Y(152),
    jawX: X(152) - X(1),
  };
  for (const [side, a, b, upper, lower, brow, iris, corner] of [
    ["Left", 362, 263, 386, 374, 334, 473, 291],
    ["Right", 33, 133, 159, 145, 105, 468, 61],
  ]) {
    const eye = Math.max(0.08, X(b) - X(a));
    metrics["lid" + side] = (Y(lower) - Y(upper)) / eye;
    metrics["brow" + side] = (Y(a) + Y(b)) / 2 - Y(brow);
    metrics["corner" + side] = mouth - Y(corner);
    metrics["irisX" + side] = (X(iris) - (X(a) + X(b)) / 2) / eye;
    metrics["irisY" + side] = (Y(iris) - (Y(upper) + Y(lower)) / 2) / eye;
  }
  let visible = 0;
  for (let i = 0; i < mesh.length; i += 3)
    if (mesh[i] >= 0 && mesh[i] <= 1 && mesh[i + 1] >= 0 && mesh[i + 1] <= 1)
      visible++;
  const quality =
    unit((pixels - 12) / 65) *
    unit((visible / 478 - 0.6) / 0.4) *
    unit((pixels / (height * width) - 0.32) / 0.5);
  if (!Object.values(metrics).every(Number.isFinite)) return null;
  return { metrics, pixels, quality };
}

function medianObject(items) {
  const out = {};
  for (const k of Object.keys(items[0])) {
    const v = items.map((f) => f[k]).sort((a, b) => a - b);
    out[k] = v[Math.floor(v.length / 2)];
  }
  return out;
}
export function neutralReference(frames) {
  const valid = frames.filter((f) => f.face && f.measurement?.quality > 0.36);
  if (!valid.length) return null;
  return {
    scores: medianObject(valid.map((f) => f.face.scores)),
    metrics: medianObject(valid.map((f) => f.measurement.metrics)),
    count: valid.length,
  };
}

export function orientScores(scores, mirror) {
  const out = {};
  for (const key of channels) {
    const source = mirror
      ? key.replace(/Left$|Right$/, (s) => (s === "Left" ? "Right" : "Left"))
      : key;
    out[key] = unit(scores?.[source] || 0);
  }
  return out;
}

// Estimate action intensities from measured displacements. The geometry
// terms are bounded, so a poor view cannot override the score channels.
export function refine(
  scores,
  measurement,
  neutral,
  geometry = 1,
  coupling = 1,
) {
  const s = orientScores(scores, false);
  const m = measurement?.metrics,
    n = neutral?.metrics;
  const evidence = m ? measurement.quality * geometry : 0;
  if (m) {
    const gap = unit((m.gap - (n?.gap ?? 0.005)) / 0.31);
    const drop = n ? unit((m.chin - n.chin) / 0.21) : gap;
    s.jawOpen = mix(s.jawOpen, 0.68 * gap + 0.32 * drop, 0.56 * evidence);
    if (n) {
      const shift = (m.jawX - n.jawX) / 0.071;
      s.jawLeft = mix(s.jawLeft, unit(shift), 0.34 * evidence);
      s.jawRight = mix(s.jawRight, unit(-shift), 0.34 * evidence);
      const narrow = unit((n.width - m.width) / 0.18);
      s.mouthPucker = mix(s.mouthPucker, narrow * (1 - gap), 0.4 * evidence);
    }
    for (const side of sides) {
      const lid = m["lid" + side],
        rest = Math.max(0.16, n?.["lid" + side] ?? 0.31);
      const blink = unit((rest - lid) / (rest * 0.84));
      const key = "eyeBlink" + side;
      s[key] = mix(s[key], blink, (n ? 0.66 : 0.28) * evidence);
      if (!n) continue;
      const brow = (m["brow" + side] - n["brow" + side]) / 0.09;
      const smile = (m["corner" + side] - n["corner" + side]) / 0.11;
      for (const [name, value] of [
        ["browOuterUp", brow],
        ["browDown", -brow],
        ["mouthSmile", smile],
        ["mouthFrown", -smile],
      ]) {
        s[name + side] = mix(s[name + side], unit(value), 0.32 * evidence);
      }
      const dx =
        ((m["irisX" + side] - n["irisX" + side]) * (side === "Left" ? 1 : -1)) /
        0.19;
      const dy = (m["irisY" + side] - n["irisY" + side]) / 0.15;
      for (const [name, value] of [
        ["In", -dx],
        ["Out", dx],
        ["Down", dy],
        ["Up", -dy],
      ]) {
        const k = "eyeLook" + name + side;
        s[k] = mix(s[k], unit(value), 0.42 * evidence * (1 - blink));
      }
    }
    // Sealed lips with a lowered jaw use a matching close corrective.
    const seal = 1 - unit((m.gap - (n?.gap ?? 0.005)) / 0.055);
    s.mouthClose = mix(s.mouthClose, s.jawOpen * seal, 0.8 * evidence);
  }
  const correct = (k, target) => (s[k] = mix(s[k], unit(target), coupling));
  const initialBlink = { Left: s.eyeBlinkLeft, Right: s.eyeBlinkRight };
  correct("mouthClose", Math.min(s.mouthClose, s.jawOpen));
  for (const side of sides) {
    const smile = s["mouthSmile" + side],
      blink = s["eyeBlink" + side];
    const cheek = "cheekSquint" + side;
    correct(cheek, s[cheek] + 0.42 * smile * (1 - s[cheek]));
    correct(
      "eyeSquint" + side,
      (s["eyeSquint" + side] + 0.16 * s[cheek]) * (1 - blink),
    );
    correct(
      "eyeWide" + side,
      (s["eyeWide" + side] + 0.09 * s["browOuterUp" + side]) * (1 - blink),
    );
    // A unilateral wink often gets much lower scores than a bilateral blink.
    const other = initialBlink[side === "Left" ? "Right" : "Left"];
    correct(
      "eyeBlink" + side,
      blink * 1.16 +
        0.46 * unit((blink - other - 0.16) / 0.32) * unit(blink / 0.47),
    );
    correct("mouthFrown" + side, s["mouthFrown" + side] * (1 - smile));
    correct("mouthSmile" + side, smile * (1 - 0.65 * s.mouthPucker));
    correct(
      "mouthLowerDown" + side,
      s["mouthLowerDown" + side] * (1 - 0.6 * s.mouthClose),
    );
  }
  return s;
}

// Same filter in live mode and when replaying or exporting a take. Retain
// the last expression until another observation arrives.
export function faceFilter() {
  let previous, lastTime;
  return (data, neutral, options) => {
    const { face, time, measurement } = data;
    if (!face && previous) {
      lastTime = time;
      return previous;
    }
    const base = calibratedFace(face, neutral?.scores)?.scores;
    const raw = orientScores(base, false);
    const solved = refine(
      raw,
      measurement,
      neutral,
      options.geometry,
      options.coupling,
    );
    const quality = measurement?.quality ?? 0;

    const dt =
      lastTime === undefined ? 0 : Math.max(0, Math.min(150, time - lastTime));
    lastTime = time;
    const current = { raw, solved };
    if (previous) {
      for (const k of channels) {
        const delay = /^eyeBlink/.test(k) ? 14 : /^eyeLook/.test(k) ? 48 : 28;
        const rate = delay + 95 * (1 - quality) ** 2;
        const alpha = 1 - Math.exp(-dt / rate);
        for (const key of ["raw", "solved"])
          current[key][k] = mix(previous[key][k], current[key][k], alpha);
      }
    }
    previous = current;
    return current;
  };
}

// An edit can move detection to another person for a few frames. Compare
// scale, position and orientation with the last accepted observation. Give a
// genuinely new shot time to establish itself before switching performers.
export function faceContinuity() {
  let accepted, pending;
  function consistent(a, b) {
    const ratio = a.size / b.size;
    const distance =
      Math.hypot(a.x - b.x, a.y - b.y) / Math.max(a.size, b.size);
    const turn = a.forward.dot(b.forward);
    return ratio > 0.56 && ratio < 1.8 && distance < 1.15 && turn > 0.62;
  }
  return function accept({ face, time, aspect }) {
    if (!face) {
      pending = null;
      return false;
    }
    const { mesh, matrix } = face;
    const point = (i) =>
      new V(mesh[3 * i] * aspect, mesh[3 * i + 1], mesh[3 * i + 2] * aspect);
    const left = point(263),
      right = point(33);
    const size = left.distanceTo(right);
    const forward = new V().fromArray(matrix, 8).normalize();
    const mid = left.lerp(right, 0.5);
    if (
      !Number.isFinite(mid.length() + size + forward.length()) ||
      size < 0.01 ||
      forward.lengthSq() < 0.9
    ) {
      pending = null;
      return false;
    }
    const current = { x: mid.x, y: mid.y, size, forward };
    if (accepted && !consistent(accepted, current)) {
      if (
        !pending ||
        !consistent(pending, current) ||
        time - pending.last > 190
      ) {
        pending = { ...current, start: time, last: time };
        return false;
      }
      pending.last = time;
      if (time - pending.start < 350) return false;
    }
    accepted = current;
    pending = null;
    return true;
  };
}
