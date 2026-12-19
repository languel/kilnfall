import { rest, clamp } from "./rig.js";

const smooth = (x) => {
  const u = clamp(x, 0, 1);
  return u * u * (3 - 2 * u);
};
const head = ["look", "nod", "tilt"];
const joints = Object.keys(rest).filter((k) =>
  /^[LR]|^(lean|bend|turn|pelvisRoll|squat|look|nod|tilt)$/.test(k),
);
const facial = Object.keys(rest).filter((k) =>
  /^(face_|jaw|blink|smile|pucker|brow)/.test(k),
);
const armKeys = new Set(
  joints.filter((k) =>
    /^[LR](lift|sweep|roll|curl|finger|swing|across|confidence)/.test(k),
  ),
);
const blinkKey = /^(face_eyeBlink(Left|Right)|blink[LR])$/;

// Keep observed targets separate from display motion. Never feed an idle
// offset back into the solver, heading estimator, or recorded landmarks.
export function idleMotion() {
  let clock, last, seen, returns, faceAt, faceMix, blink, nextBlink, output;
  let headSource, eyeSpan;
  function reset(seed = rest) {
    headSource = null;
    eyeSpan = 0;
    clock = faceMix = blink = 0;
    nextBlink = 3.7;
    faceAt = 0;
    returns = {};
    last = { ...seed };
    output = { ...seed };
    seen = Object.fromEntries(joints.map((k) => [k, 0]));
  }
  reset();
  function observe(p, q, hasFace, frame) {
    if (!p) return;
    if (hasFace) {
      eyeSpan = frame?.measurement?.pixels || 0;
      faceAt = clock;
      for (const k of facial) last[k] = p[k];
    }
    // A cut from a close-up to a distant figure should not transfer
    // the previous actor's smile. Compare two in-frame scales in pixels.
    if (!hasFace && eyeSpan && frame?.image && q.look > 0.6 && q.turn > 0.6) {
      const a = frame.image[7],
        b = frame.image[8];
      const ears =
        Math.hypot((a.x - b.x) * frame.aspect, a.y - b.y) * frame.height;
      if (ears < 0.58 * eyeSpan) {
        faceAt = Math.min(faceAt, clock - 0.44);
        eyeSpan = 0;
      }
    }
    const source = hasFace ? "face" : q.look > 0.46 ? "body" : null;
    const switching = source && headSource && headSource !== source;
    if (source) headSource = source;
    for (const k of joints) {
      const quality = k === "squat" ? q.pelvisYaw : q[k];
      const reliable =
        (head.includes(k) && hasFace) ||
        quality >= (/finger|confidence|swing|across/.test(k) ? 0.18 : 0.46);
      if (reliable) {
        if (clock - seen[k] > 0.4 || (switching && head.includes(k)))
          returns[k] = { start: clock, value: output[k] };
        seen[k] = clock;
        last[k] = p[k];
      }
    }
  }
  function step(p, dt, anchored = false) {
    clock += dt;
    const breath = Math.sin(1.55 * clock + 0.25 * Math.sin(0.69 * clock));
    const sway = Math.sin(0.93 * clock) * 0.65 + Math.sin(1.87 * clock) * 0.35;
    const missing = clock - faceAt;
    faceMix =
      missing > 0.1
        ? Math.max(faceMix, smooth((missing - 0.1) / 0.4))
        : Math.max(0, faceMix - dt / 0.14);
    if (missing < 0.5) nextBlink = clock + 2.8;
    const phase = clock - nextBlink;
    blink = smooth(phase / 0.075) * (1 - smooth((phase - 0.085) / 0.14));
    if (phase > 0.24) nextBlink = clock + 3.9 + 1.1 * Math.sin(clock * 1.3);
    Object.assign(output, p);
    const offsets = {
      nod: 0.8 * breath,
      look: 1.7 * sway,
      tilt: 0.55 * Math.sin(clock * 1.16),
      lean: 0.32 * sway,
      bend: -0.45 * breath,
      turn: 0.5 * sway,
      Llift: 0.55 * breath,
      Rlift: 0.48 * breath,
      Lcurl: 0.8 * sway,
      Rcurl: -0.7 * sway,
    };
    for (const k of joints) {
      const age = clock - seen[k];
      if (
        anchored &&
        (k === "pelvisRoll" || k === "turn" || k === "lean" || k === "bend")
      )
        continue;
      const arm = armKeys.has(k);
      const fade = arm
        ? smooth((age - 0.42) / 1.45)
        : smooth((age - 0.18) / 0.88);
      output[k] = last[k] + fade * (rest[k] + (offsets[k] ?? 0) - last[k]);
      const recovery = returns[k];
      if (recovery) {
        const amount = smooth((clock - recovery.start) / 0.16);
        output[k] = recovery.value + amount * (output[k] - recovery.value);
        if (amount === 1) delete returns[k];
      }
    }
    // Leave the measured scene heading untouched.
    for (const k of facial)
      output[k] =
        last[k] + faceMix * ((blinkKey.test(k) ? blink : 0) - last[k]);
    return output;
  }
  function applyFace(lab) {
    if (!lab || !faceMix) return;
    for (const k in lab.solved)
      lab.solved[k] +=
        faceMix * ((blinkKey.test(k) ? blink : 0) - lab.solved[k]);
  }
  return { reset, observe, step, applyFace };
}
