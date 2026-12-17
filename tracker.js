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
  if (
    !pose ||
    pose[23].visibility < 0.46 ||
    pose[24].visibility < 0.46 ||
    pose[23].y > 1 ||
    pose[24].y > 1
  )
    return "full";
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
// Moving crops have no continuous screen coordinates. Run an independent
// single-image detector so the full-frame tracker keeps its own history.
const tile = 256;
const crops = new OffscreenCanvas(tile, tile);
const ctx = crops.getContext("2d", { alpha: false });
let cropDetector;
async function cropHands(img, pose, existing) {
  const { width: w, height: h } = img;
  const distance = (a, b) => Math.hypot((a.x - b.x) * w, (a.y - b.y) * h);
  const span = distance(pose[11], pose[12]);
  const results = [...existing];
  for (const i of [0, 1]) {
    const wrist = pose[15 + i],
      index = pose[19 + i];
    if (
      wrist.visibility < 0.44 ||
      wrist.x < 0 ||
      wrist.x > 1 ||
      wrist.y < 0 ||
      wrist.y > 1
    )
      continue;
    if (
      results.some((r) => distance(wrist, r.wrist) < Math.max(10, span * 0.22))
    )
      continue;
    const finger = index.visibility > 0.46 ? distance(wrist, index) : 0;
    const size = Math.min(
      Math.max(w, h),
      Math.max(
        56,
        span * 0.73,
        Math.min(finger * 3.2, span * 1.25),
        distance(wrist, pose[13 + i]) * 1.2,
      ),
    );
    const k = finger > 0 ? 0.54 : 0;
    const x = (wrist.x + k * (index.x - wrist.x)) * w - size / 2;
    const y = (wrist.y + k * (index.y - wrist.y)) * h - size / 2;
    if (cropDetector === undefined) {
      const api = self.exports;
      try {
        cropDetector = await api.HandLandmarker.createFromOptions(
          await api.FilesetResolver.forVisionTasks(
            new URL("./wasm", self.location.href).href,
          ),
          {
            baseOptions: {
              modelAssetPath: new URL("./hand.task", self.location.href).href,
            },
            runningMode: "IMAGE",
            numHands: 1,
            minHandDetectionConfidence: 0.4,
            minHandPresenceConfidence: 0.48,
          },
        );
      } catch (err) {
        cropDetector = null;
        console.warn("Wrist crops unavailable", err);
      }
    }
    if (!cropDetector) break;
    ctx.fillStyle = "black";
    ctx.fillRect(0, 0, tile, tile);
    ctx.drawImage(img, x, y, size, size, 0, 0, tile, tile);
    const result = cropDetector.detect(crops);
    const points = result.landmarks[0]?.map((p) => ({
      x: (x + size * p.x) / w,
      y: (y + size * p.y) / h,
    }));
    if (!points || distance(points[0], wrist) > size * 0.4) continue;
    const hand = describe(result, 0, points, img);
    if (
      results.some(
        (r) => distance(r.wrist, hand.wrist) < Math.max(8, r.size * 0.55),
      )
    )
      continue;
    results.push({ ...hand, slot: i });
  }
  return results;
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
    const r = data.faceOnly
      ? { landmarks: [], worldLandmarks: [] }
      : detector.detectForVideo(data.image, data.time);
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
          const landmarks = result.faceLandmarks[0];
          const mesh = new Float32Array(landmarks.length * 3);
          landmarks.forEach(({ x, y, z }, i) => {
            mesh[i * 3] = x;
            mesh[i * 3 + 1] = y;
            mesh[i * 3 + 2] = z;
          });
          face = {
            mesh,
            matrix,
            chin: result.faceLandmarks[0][152],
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
    const source = data.faceOnly ? "off" : handMode(data.handsMode, pose, img);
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
            lastHands.length < 2 &&
            pose &&
            (!data.handsMode || data.handsMode === "auto") &&
            Math.max(pose[15].visibility, pose[16].visibility) > 0.44
          ) {
            const extra = await cropHands(img, pose, lastHands);
            fallback = extra.length > lastHands.length;
            lastHands = extra;
          }
        } else lastHands = pose ? await cropHands(img, pose, []) : [];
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
      handTime: handsAt,
      aspect: data.image.width / data.image.height,
      pose: r.worldLandmarks[0],
      image: r.landmarks[0],
      time: data.time,
      mediaTime: data.mediaTime,
      preview: data.preview,
      epoch: data.epoch,
    });
  } catch (e) {
    postMessage({ error: e.message });
  } finally {
    data.image?.close();
  }
};
