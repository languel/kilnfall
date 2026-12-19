import { Vector3 as V } from "three";
import { channels, calibratedFace } from "./channels.js";

const unit = (x) => Math.max(0, Math.min(1, x));
const mix = (a, b, t) => a + (b - a) * t;
const sides = ["Left", "Right"];

// Google GLR Edge XXS v4 output slots, not GNM vertex IDs. Work in
// pixels so the crop aspect, head roll and the two model scales cancel.
function blendGNM(metrics, face, width, height, pixels, strength) {
  const g = face.gnm;
  if (g?.length !== 729 * 3) return;
  const x = (i) => g[i * 3] * width,
    y = (i) => g[i * 3 + 1] * height;
  const dx = x(175) - x(546),
    dy = y(175) - y(546);
  const span = Math.hypot(dx, dy);
  // Reject a different subject or a crop that drifted off the face.
  if (
    !(span > 32) ||
    [
      [546, 33],
      [175, 263],
    ].some(
      ([a, b]) =>
        Math.hypot(
          x(a) - face.mesh[3 * b] * width,
          y(a) - face.mesh[3 * b + 1] * height,
        ) >
        pixels * 0.16,
    )
  )
    return;
  const vertical = (i, j) =>
    ((y(j) - y(i)) * dx - (x(j) - x(i)) * dy) / (span * span);
  function add(key, value, ...ids) {
    const sigma = Math.max(...ids.map((i) => g[i * 3 + 2])) / span;
    if (!Number.isFinite(value + sigma) || sigma < 0) return;
    metrics[key] = mix(
      metrics[key],
      value,
      strength * unit((0.045 - sigma) / 0.03),
    );
  }
  for (const [side, a, b, u, l] of [
    ["Left", 186, 175, 170, 179],
    ["Right", 546, 557, 541, 550],
  ]) {
    const eye = Math.hypot(x(b) - x(a), y(b) - y(a)) / span;
    if (eye > 0.16 && eye < 0.46)
      add("lid" + side, Math.max(0, vertical(u, l) / eye), a, b, u, l);
  }
  const gap = vertical(226, 233);
  if (gap >= -0.03 && gap < 0.65) {
    add("gap", Math.max(0, gap), 226, 233);
    for (const [side, i] of [
      ["Left", 135],
      ["Right", 510],
    ])
      add(
        "corner" + side,
        (vertical(i, 226) + vertical(i, 233)) / 2,
        i,
        226,
        233,
      );
    add("width", Math.hypot(x(135) - x(510), y(135) - y(510)) / span, 135, 510);
  }
}

// Use the outer eye corners as a local ruler. Project features into a head
// frame so a roll, a zoom or a slight nod doesn't read as a new expression.
export function measureFace({ face, aspect, height }, gnm = 0.85) {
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
  if (face.gnm && gnm > 0)
    blendGNM(metrics, face, aspect * height, height, pixels, unit(gnm));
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
    const missed = unit((gap - s.jawOpen - 0.1) / 0.25) * evidence;
    // A compressed lip line can score as a strong bilateral smile even
    // when the corners barely rise. Use the weaker side to retain winks
    // and asymmetric expressions. Open vowels use the gap correction.
    const closed = 1 - unit(gap / 0.22);
    const bilateral = Math.min(s.mouthSmileLeft, s.mouthSmileRight);
    const cornerRise = Math.max(
      m.cornerLeft - (n?.cornerLeft ?? 0),
      m.cornerRight - (n?.cornerRight ?? 0),
    );
    const flat =
      closed *
      unit((0.055 - cornerRise) / 0.038) *
      unit((bilateral - 0.18) / 0.28);
    s.jawOpen = mix(s.jawOpen, 0.68 * gap + 0.32 * drop, 0.56 * evidence);
    if (n) {
      const shift = (m.jawX - n.jawX) / 0.071;
      s.jawLeft = mix(s.jawLeft, unit(shift), 0.34 * evidence);
      s.jawRight = mix(s.jawRight, unit(-shift), 0.34 * evidence);
      const narrow = unit((n.width - m.width) / 0.18);
      s.mouthPucker = mix(s.mouthPucker, narrow * (1 - gap), 0.4 * evidence);
    }
    const delta = (d) => m["corner" + d] - (n?.["corner" + d] ?? -0.012);
    // Opening the jaw lowers the midpoint of the lips, even during speech.
    const dropAtLips = 0.35 * Math.max(0, m.gap - (n?.gap ?? 0.005));
    for (const side of sides) {
      const lid = m["lid" + side],
        rest = Math.max(0.16, n?.["lid" + side] ?? 0.31);
      const blink = unit((rest - lid) / (rest * 0.84));
      const key = "eyeBlink" + side;
      s[key] = mix(s[key], blink, (n ? 0.66 : 0.28) * evidence);
      // A smile can start in just one corner. Use lip-local height and
      // left/right contrast even before calibration. Require support from
      // the mouth channels so a tilted lip line alone cannot imply a smile.
      const other = side === "Left" ? "Right" : "Left";
      const rise = unit((delta(side) - dropAtLips) / 0.08);
      const bias = unit((delta(side) - delta(other) - 0.008) / 0.065);
      const k = "mouthSmile" + side;
      const support =
        unit(6 * s[k] + 4 * s["mouthDimple" + side]) *
        (1 - s["mouthFrown" + side]) *
        (1 - s.mouthPucker);
      const lift = (0.55 * rise + 0.22 * bias) * support;
      // A spread vowel can score as a smile when jaw opening is missed.
      // Keep lifted corners when the lip landmarks independently agree.
      s[k] *= 1 - 0.55 * missed * (1 - rise);
      s[k] += evidence * (1 - s[k]) * lift;
      s[k] *= 1 - 0.52 * flat * evidence;
      if (!n) continue;
      const brow = (m["brow" + side] - n["brow" + side]) / 0.09;
      const smile = (delta(side) - dropAtLips) / 0.11;
      for (const [name, value] of [
        ["browOuterUp", brow],
        ["browDown", -brow],
        ["mouthSmile", smile],
        ["mouthFrown", -delta(side) / 0.11],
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
    // Give low-amplitude signals more travel, retaining the two endpoints.
    const score = s["mouthSmile" + side];
    correct(
      "mouthSmile" + side,
      score * (1 + 0.88 * (1 - score) ** 2) * (1 - 0.65 * s.mouthPucker),
    );
    const smile = s["mouthSmile" + side],
      blink = s["eyeBlink" + side];
    // A unilateral wink often gets much lower scores than a bilateral blink.
    const other = initialBlink[side === "Left" ? "Right" : "Left"];
    const wink = unit((blink - other - 0.13) / 0.27) * unit(blink / 0.4);
    const cheek = "cheekSquint" + side;
    correct(cheek, s[cheek] + (0.42 * smile + 0.19 * wink) * (1 - s[cheek]));
    correct(
      "eyeSquint" + side,
      (s["eyeSquint" + side] + 0.16 * s[cheek]) * (1 - blink),
    );
    correct(
      "eyeWide" + side,
      (s["eyeWide" + side] + 0.09 * s["browOuterUp" + side]) * (1 - blink),
    );
    correct("eyeBlink" + side, blink * 1.16 + 0.58 * wink);
    correct("mouthFrown" + side, s["mouthFrown" + side] * (1 - smile));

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
  let previous, lastTime, candidate, lastFace;
  return (data, neutral, options) => {
    const { face, time, measurement } = data;
    if (!face && previous) {
      candidate = null;
      // Retain measured curves for the separate idle blend. If shoulders are
      // in view, release a stale blink when the face drops out.
      if (
        time - lastFace > 180 &&
        [11, 12].every((i) => data.image?.[i]?.visibility > 0.65)
      ) {
        const solved = { ...previous.solved };
        const decay = Math.exp(-Math.max(0, time - lastTime) / 95);
        for (const key of ["eyeBlink", "eyeSquint", "eyeWide"]) {
          const paired =
            (solved[key + "Left"] + solved[key + "Right"]) * 0.5 * decay;
          solved[key + "Left"] = solved[key + "Right"] = paired;
        }
        previous = { ...previous, solved };
      }
      lastTime = time;
      return previous;
    }
    if (face) lastFace = time;
    const base = calibratedFace(face, neutral?.scores)?.scores;
    const raw = orientScores(base, false);
    const solved = refine(
      raw,
      measurement,
      neutral,
      (options.geometry ?? 1) * (options.corrections ?? 1),
      (options.coupling ?? 1) * (options.corrections ?? 1),
    );
    const quality = measurement?.quality ?? 0;

    // Treat the eyes as a pair unless the score difference agrees with
    // measured aperture on consecutive clear views of the same eye.
    const m = measurement?.metrics;
    const delta = raw.eyeBlinkLeft - raw.eyeBlinkRight;
    const side = Math.sign(delta);
    const asymmetry = m ? (m.lidRight - m.lidLeft) * side : 0;
    const credible =
      quality >= 0.66 &&
      asymmetry > 0.09 &&
      Math.abs(delta) > 0.21 &&
      Math.min(raw.eyeBlinkLeft, raw.eyeBlinkRight) < 0.17;
    if (!credible) candidate = null;
    else if (
      candidate?.side !== side ||
      time - lastTime > 180 ||
      time < lastTime ||
      candidate.epoch !== data.epoch
    )
      candidate = { side, start: time, epoch: data.epoch };
    const independent = candidate
      ? unit((time - candidate.start - 55) / 65)
      : 0;
    const low = Math.min(solved.eyeBlinkLeft, solved.eyeBlinkRight);
    const shared =
      unit(low + 0.16 * Math.abs(solved.eyeBlinkLeft - solved.eyeBlinkRight)) *
      unit((quality + 0.12) / 0.6);
    for (const prefix of ["eyeBlink", "eyeSquint", "eyeWide"]) {
      const mean =
        prefix === "eyeBlink"
          ? shared
          : (solved[prefix + "Left"] + solved[prefix + "Right"]) / 2;
      for (const name of sides)
        solved[prefix + name] = mix(mean, solved[prefix + name], independent);
    }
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
    if (!independent) {
      // Smoothing must not leave a one-sided blink after confidence drops.
      solved.eyeBlinkLeft = solved.eyeBlinkRight =
        (solved.eyeBlinkLeft + solved.eyeBlinkRight) / 2;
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
