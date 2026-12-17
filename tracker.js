// Classic worker keeps synchronous inference away from the simulation and UI.
self.exports = {};
importScripts(new URL("./vision.js", self.location.href).href);
let detector,
  faceDetector,
  handDetector,
  lastHands = [],
  handsAt = -Infinity;
// Compose two equal-size wrist crops so the hand detector sees more
// detail without running it twice. Convert wrist positions back to source UV.
const tile = 240;
const crops = new OffscreenCanvas(tile * 2, tile);
const ctx = crops.getContext("2d", { alpha: false });
function trackHands(img, pose, time) {
  const { width: w, height: h } = img;
  ctx.fillStyle = "black";
  ctx.fillRect(0, 0, crops.width, tile);
  const distance = (a, b) => Math.hypot((a.x - b.x) * w, (a.y - b.y) * h);
  const torso = distance(pose[11], pose[23]) + distance(pose[12], pose[24]);
  const regions = [0, 1].map((i) => {
    const wrist = pose[15 + i],
      index = pose[19 + i];
    if (wrist.visibility < 0.44) return;
    const size = Math.max(
      56,
      torso * 0.44,
      distance(wrist, pose[13 + i]) * 1.45,
    );
    const k = index.visibility > 0.45 ? 0.44 : 0;
    const x = (wrist.x + k * (index.x - wrist.x)) * w - size / 2;
    const y = (wrist.y + k * (index.y - wrist.y)) * h - size / 2;
    ctx.drawImage(img, x, y, size, size, tile * i, 0, tile, tile);
    return { x, y, size };
  });
  if (!regions.some(Boolean)) return [];
  const hands = handDetector.detectForVideo(crops, time);
  return hands.worldLandmarks.flatMap((world, j) => {
    const u = hands.landmarks[j][0],
      side = u.x < 0.5 ? 0 : 1;
    const box = regions[side];
    if (!box) return [];
    const wrist = {
      x: (box.x + box.size * (u.x * 2 - side)) / w,
      y: (box.y + box.size * u.y) / h,
    };
    return [{ world, wrist }];
  });
}
self.onmessage = async ({ data }) => {
  try {
    if (data === "init") {
      const api = self.exports;
      detector = await api.PoseLandmarker.createFromOptions(
        await api.FilesetResolver.forVisionTasks(
          new URL("./wasm", self.location.href).href,
        ),
        {
          baseOptions: {
            modelAssetPath: new URL("./pose.task", self.location.href).href,
          },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.46,
          minTrackingConfidence: 0.5,
        },
      );
      try {
        handDetector = await api.HandLandmarker.createFromOptions(
          await api.FilesetResolver.forVisionTasks(
            new URL("./wasm", self.location.href).href,
          ),
          {
            baseOptions: {
              modelAssetPath: new URL("./hand.task", self.location.href).href,
            },
            runningMode: "VIDEO",
            numHands: 2,
            minHandDetectionConfidence: 0.45,
            minHandPresenceConfidence: 0.45,
          },
        );
      } catch (err) {
        console.warn("Using pose-based hand estimates", err);
      }
      try {
        faceDetector = await api.FaceLandmarker.createFromOptions(
          await api.FilesetResolver.forVisionTasks(
            new URL("./wasm", self.location.href).href,
          ),
          {
            baseOptions: {
              modelAssetPath: new URL("./face.task", self.location.href).href,
            },
            runningMode: "VIDEO",
            numFaces: 1,
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: true,
            minFaceDetectionConfidence: 0.48,
            minFacePresenceConfidence: 0.5,
          },
        );
      } catch (err) {
        console.warn("Face unavailable", err);
      }
      postMessage({ ready: true });
      return;
    }
    const r = detector.detectForVideo(data.image, data.time);
    let face = null;
    if (faceDetector) {
      try {
        const result = faceDetector.detectForVideo(data.image, data.time);
        const matrix = result.facialTransformationMatrixes?.[0]?.data;
        if (matrix && result.faceBlendshapes?.length) {
          face = {
            matrix,
            scores: Object.fromEntries(
              result.faceBlendshapes[0].categories.map((v) => [
                v.categoryName,
                v.score,
              ]),
            ),
            points: [1, 33, 263, 61, 291, 13, 14].map(
              (i) => result.faceLandmarks[0][i],
            ),
          };
        }
      } catch (err) {
        faceDetector = null;
        console.warn("Face unavailable", err);
      }
    }
    if (handDetector && r.landmarks.length && data.time - handsAt >= 55) {
      try {
        lastHands = trackHands(data.image, r.landmarks[0], data.time);
        handsAt = data.time;
      } catch (err) {
        handDetector = null;
        lastHands = [];
        console.warn("Hand estimation unavailable", err);
      }
    }
    postMessage({
      face,
      hands: lastHands,
      aspect: data.image.width / data.image.height,
      pose: r.worldLandmarks[0],
      image: r.landmarks[0],
      time: data.time,
      mediaTime: data.mediaTime,
      epoch: data.epoch,
    });
  } catch (e) {
    postMessage({ error: e.message });
  } finally {
    data.image?.close();
  }
};
