// The 51 expressive categories shared by MediaPipe and the Iris rig.
// The neutral class has no corresponding mesh deformation.
const paired = [
  "browDown",
  "browOuterUp",
  "cheekSquint",
  "eyeBlink",
  "eyeLookDown",
  "eyeLookIn",
  "eyeLookOut",
  "eyeLookUp",
  "eyeSquint",
  "eyeWide",
  "jaw",
  "mouthDimple",
  "mouthFrown",
  "mouth",
  "mouthLowerDown",
  "mouthPress",
  "mouthSmile",
  "mouthStretch",
  "mouthUpperUp",
  "noseSneer",
];
export const channels = [
  "browInnerUp",
  "cheekPuff",
  "jawForward",
  "jawOpen",
  "mouthClose",
  "mouthFunnel",
  "mouthPucker",
  "mouthRollLower",
  "mouthRollUpper",
  "mouthShrugLower",
  "mouthShrugUpper",
  ...paired.flatMap((k) => [k + "Left", k + "Right"]),
];
export const faceKeys = channels.map((k) => "face_" + k);
export function faceChannels(p, scores, mirror) {
  for (const key of channels) {
    const source = mirror
      ? key.replace(/(Left|Right)$/, (s) => (s === "Left" ? "Right" : "Left"))
      : key;
    p["face_" + key] = Math.max(0, Math.min(1, scores?.[source] || 0));
  }
}
export function morphWeight(p, name, settings) {
  const gain = name.startsWith("eyeLook")
    ? settings.gaze
    : /^(eye|brow)/.test(name)
      ? settings.eyes
      : settings.mouth;
  const value = p["face_" + name] || 0;
  return Math.max(0, Math.min(1, (value * gain * settings.expression) / 10000));
}

// Subtract a user-selected resting expression before mirroring. Preserve the
// upper end of each channel and limit the gain from a non-neutral reference.
export function calibratedFace(face, neutral) {
  if (!face || !neutral) return face;
  const scores = {};
  for (const k of channels) {
    const baseline = Math.min(0.5, neutral[k] || 0);
    scores[k] = Math.max(
      0,
      ((face.scores[k] || 0) - baseline) / (1 - baseline),
    );
  }
  return { ...face, scores };
}
