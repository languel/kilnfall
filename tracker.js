// Classic worker keeps synchronous inference away from the simulation and UI.
self.exports = {};
importScripts(new URL("./vision.js", self.location.href).href);
let detector,
  faceDetector,
  handDetector,
  lastHands = [],
  handsAt = -Infinity,
  fallback = false,
  lastSource = "",
  lastEpoch = -1;
function describe(hands, j, points, img) {
  const hand = hands.handedness[j][0];
  const size = Math.hypot(
    (points[9].x - points[0].x) * img.width,
    (points[9].y - points[0].y) * img.height,
  );
  return {
    world: hands.worldLandmarks[j],
    wrist: points[0],
    points,
    size,
    side: hand.categoryName,
    sideScore: hand.score,
  };
}
function handMode(mode, pose, img) {
  if (mode === "off" || mode === "full" || mode === "crop") return mode;
  if (!pose) return "full";
  const [a, b] = pose.slice(15, 17);
  const d = (p, q) =>
    Math.hypot((p.x - q.x) * img.width, (p.y - q.y) * img.height);
  if (
    [a, b].some(
      (v) => v.visibility < 0.7 || v.x < 0 || v.x > 1 || v.y < 0 || v.y > 1,
    ) ||
    d(a, b) < img.height * 0.18 ||
    (a.x - b.x) * (pose[11].x - pose[12].x) < 0
  )
    return "full";
  return Math.max(d(a, pose[19]), d(b, pose[20])) > img.height * 0.075
    ? "full"
    : "crop";
}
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
    const points = hands.landmarks[j].map((p) => ({
      x: (box.x + box.size * (p.x * 2 - side)) / w,
      y: (box.y + box.size * p.y) / h,
    }));
    return [describe(hands, j, points, img)];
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
    const pose = r.landmarks[0],
      img = data.image;
    const eyes =
      pose &&
      Math.hypot(
        (pose[2].x - pose[5].x) * img.width,
        (pose[2].y - pose[5].y) * img.height,
      );
    const tryFace =
      data.faceMode !== "off" &&
      (data.faceMode === "full" ||
        !pose ||
        pose[0].visibility < 0.5 ||
        eyes >= 12);
    if (faceDetector && tryFace) {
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
    const source = handMode(data.handsMode, pose, img);
    if (source !== lastSource || data.epoch !== lastEpoch) {
      fallback = false;
      lastHands = [];
      handsAt = -Infinity;
      lastSource = source;
      lastEpoch = data.epoch;
    }
    if (
      handDetector &&
      source !== "off" &&
      data.time - handsAt >= (source === "full" ? 30 : 48)
    ) {
      try {
        fallback = false;
        if (source === "full") {
          const result = handDetector.detectForVideo(img, data.time);
          lastHands = result.landmarks.map((points, j) =>
            describe(result, j, points, img),
          );
          if (
            !lastHands.length &&
            pose &&
            (!data.handsMode || data.handsMode === "auto") &&
            Math.max(pose[15].visibility, pose[16].visibility) > 0.44
          ) {
            lastHands = trackHands(img, pose, data.time + 1);
            fallback = true;
          }
        } else lastHands = pose ? trackHands(img, pose, data.time) : [];
        handsAt = data.time;
      } catch (err) {
        handDetector = null;
        lastHands = [];
        console.warn("Hand estimation unavailable", err);
      }
    }
    postMessage({
      face,
      handSource: !handDetector
        ? "unavailable"
        : fallback
          ? "crop retry"
          : source === "full"
            ? "full frame"
            : source,
      faceSource: !faceDetector
        ? "unavailable"
        : data.faceMode === "off"
          ? "off"
          : face
            ? "detected"
            : tryFace
              ? "searching"
              : "small",
      height: img.height,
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
