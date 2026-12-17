import { Euler, Matrix4 } from "three";
import { channels } from "./channels.js";

// Column order of the legacy Live Link Face CSV recording format.
const pairs = (keys) => keys.flatMap((k) => [k + "Left", k + "Right"]);
export const fields = [
  ...["Left", "Right"].flatMap((side) =>
    ["Blink", "LookDown", "LookIn", "LookOut", "LookUp", "Squint", "Wide"].map(
      (k) => "Eye" + k + side,
    ),
  ),
  "JawForward",
  "JawRight",
  "JawLeft",
  "JawOpen",
  "MouthClose",
  "MouthFunnel",
  "MouthPucker",
  "MouthRight",
  "MouthLeft",
  ...pairs(["MouthSmile", "MouthFrown", "MouthDimple", "MouthStretch"]),
  "MouthRollLower",
  "MouthRollUpper",
  "MouthShrugLower",
  "MouthShrugUpper",
  ...pairs(["MouthPress", "MouthLowerDown", "MouthUpperUp", "BrowDown"]),
  "BrowInnerUp",
  ...pairs(["BrowOuterUp"]),
  "CheekPuff",
  ...pairs(["CheekSquint", "NoseSneer"]),
  "TongueOut",
  ...["Head", "LeftEye", "RightEye"].flatMap((part) =>
    ["Yaw", "Pitch", "Roll"].map((k) => part + k),
  ),
];
export function headAngles(matrix, mirror) {
  if (!matrix) return [0, 0, 0];
  const e = new Euler().setFromRotationMatrix(
    new Matrix4().extractRotation(new Matrix4().fromArray(matrix)),
    "YXZ",
  );
  const sign = mirror ? -1 : 1;
  return [e.y * sign, e.x, e.z * sign];
}
function row(frame) {
  const dict = {};
  for (const key of channels)
    dict[key[0].toUpperCase() + key.slice(1)] = frame.scores[key] ?? 0;
  [dict.HeadYaw, dict.HeadPitch, dict.HeadRoll] = frame.head;
  // Gaze is already present in the look curves. Never invent eye rotations
  // or a tongue measurement. Those fields are required by the CSV schema.
  return fields.map((k) => dict[k] ?? 0);
}
const pad = (n) => String(n).padStart(2, "0");
export function liveLinkCSV(frames) {
  if (!frames.length) throw Error("Capture a face before exporting.");
  const fps = 60;
  const lines = [["Timecode", "BlendShapeCount", ...fields].join(",")];
  const values = frames.map(row);
  let i = 0;
  for (let n = 0; n <= Math.round(frames.at(-1).at * fps); n++) {
    const t = n / fps;
    while (i + 1 < frames.length && frames[i + 1].at <= t) i++;
    const j = Math.min(i + 1, frames.length - 1);
    const mix =
      i === j
        ? 0
        : Math.max(
            0,
            Math.min(1, (t - frames[i].at) / (frames[j].at - frames[i].at)),
          );
    const v = values[i].map((a, k) =>
      (a + mix * (values[j][k] - a)).toFixed(7),
    );
    const second = Math.floor(n / fps);
    lines.push(
      [
        "00:" +
          pad(Math.floor(second / 60)) +
          ":" +
          pad(second % 60) +
          ":" +
          pad(n % fps) +
          ".000",
        fields.length,
        ...v,
      ].join(","),
    );
  }
  return lines.join("\r\n") + "\r\n";
}
