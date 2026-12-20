import {
  copyFileSync,
  cpSync,
  existsSync,
  writeFileSync,
  mkdirSync,
  readFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
mkdirSync("public", { recursive: true });
const base = "https://languel.github.io/improteca/";
const google = "https://storage.googleapis.com/mediapipe-models/";
const manifest = {
  "soma_body.bin": [
    base + "models/body/soma_body.bin",
    "901fed38ff10f1e90801f57503cb7b33f9bf5de14c5c513d9530c20c91c0a606",
  ],
  "soma_body.json": [
    base + "models/body/soma_body.json",
    "ce7d612244973b0049d5b2f3e753432bb222447bce119b34f4128b5ff6e1acc1",
  ],
  "skeleton.json": [
    base + "assets/soma/skeleton.json",
    "883aad1552194cdbcd134c003c01db898d6bf0c9850c1d4b71513e742589b3fc",
  ],
  "pose.task": [
    google +
      "pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
    "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a",
  ],
  "face.task": [
    google + "face_landmarker/face_landmarker/float16/1/face_landmarker.task",
    "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff",
  ],
  "hand.task": [
    google + "hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
    "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1",
  ],
};
await Promise.all(
  Object.entries(manifest).map(async ([file, [url, hash]]) => {
    const path = "public/" + file;
    const check = (data) =>
      createHash("sha256").update(data).digest("hex") === hash;
    if (existsSync(path) && check(readFileSync(path))) return;
    const response = await fetch(url);
    if (!response.ok) throw new Error(file + " HTTP " + response.status);
    const data = Buffer.from(await response.arrayBuffer());
    if (!check(data)) throw new Error("Checksum mismatch for " + url);
    writeFileSync(path, data);
  }),
);
cpSync("node_modules/@mediapipe/tasks-vision/wasm", "public/wasm", {
  recursive: true,
});
copyFileSync(
  "node_modules/@mediapipe/tasks-vision/vision_bundle.cjs",
  "public/vision.js",
);
for (const f of ["tracker.js", "NOTICE.txt", "SOMA-LICENSE.txt"])
  copyFileSync(f, "public/" + f);
await import("./portrait-bake.mjs");
