// Classic worker keeps synchronous inference away from the simulation and UI.
self.exports = {};
importScripts(new URL("./vision.js", self.location.href).href);
let previewEpoch = -1;
let detector,
  faceDetector,
  handDetector,
  lastHands = [],
  handsAt = -Infinity,
  fallback = false,
  lastSource = "",
  lastEpoch = -1;
// Sample paired outside edges below the jaw. Search from the background
// inward to avoid mistaking a moving mouth or collar opening for the outline.
let edgeContext;
function neckOutline(image, face) {
  if (!face || typeof OffscreenCanvas === "undefined") return null;
  const mesh = face.mesh,
    width = 224,
    height = Math.round((image.height * width) / image.width);
  const eye = (mesh[99] + mesh[789]) * 0.5 * width;
  const span = Math.hypot(
    (mesh[99] - mesh[789]) * width,
    (mesh[100] - mesh[790]) * height,
  );
  const chin = mesh[457] * height;
  if (span < 14 || chin + span * 0.32 >= height || height > 700) return null;
  if (!edgeContext || edgeContext.canvas.height !== height) {
    edgeContext = new OffscreenCanvas(width, height).getContext("2d", {
      willReadFrequently: true,
    });
  }
  const ctx = edgeContext;
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0, width, height);
  const px = ctx.getImageData(0, 0, width, height).data;
  const luminance = (x, y) => {
    const i = (y * width + x) * 4;
    return (px[i] + 2 * px[i + 1] + px[i + 2]) / 4;
  };
  const rows = [];
  const step = Math.max(1, Math.round(span * 0.04));
  for (
    let y = Math.round(chin + 0.06 * span);
    y < Math.min(height - 1, chin + span * 0.91);
    y += step
  ) {
    const pair = [];
    for (const sign of [-1, 1]) {
      let best = 0,
        edge;
      for (let i = Math.round(span * 0.43); i < span * 1.75; i++) {
        const x = Math.round(eye) + sign * i;
        if (x < 4 || x > width - 5) break;
        let contrast = 0;
        for (let j = -1; j <= 1; j++)
          contrast +=
            luminance(x - 2 * sign, y + j) - luminance(x + 2 * sign, y + j);
        contrast /= 3;
        if (Math.abs(contrast) > Math.abs(best)) {
          best = contrast;
          edge = x;
        }
      }
      if (Math.abs(best) > 26) pair.push({ x: edge, c: best });
    }
    if (pair.length !== 2 || pair[0].c * pair[1].c < 0) continue;
    const [left, right] = pair.map((p) => p.x);
    const center = (left + right) * 0.5;
    if (Math.abs(center - eye) > 0.48 * span || right - left < span * 0.94)
      continue;
    rows.push({ center, left, right, y });
  }
  if (rows.length < 5) return null;
  const median = (values) =>
    values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const mid = median(rows.map((r) => r.center));
  const support = rows.filter(
    (r) => Math.abs(r.center - mid) < Math.max(2, span * 0.09),
  );
  if (support.length < 5 || support.length < 0.56 * rows.length) return null;
  const breadth = median(support.map((r) => r.right - r.left));
  return {
    center: mid / width,
    width: breadth / width,
    confidence:
      (Math.min(1, support.length / 10) * support.length) / rows.length,
    edges: support.map((r) => [r.left / width, r.right / width, r.y / height]),
  };
}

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
    // Lift shadow detail inside the wrist crop only. Do not alter the
    // source image, or the pixels used for body and face detection.
    ctx.filter = img.height <= 400 ? "brightness(1.35) contrast(1.15)" : "none";
    ctx.drawImage(img, x, y, size, size, 0, 0, tile, tile);
    ctx.filter = "none";
    const result = cropDetector.detect(crops);
    const points = result.landmarks[0]?.map((p) => ({
      x: (x + size * p.x) / w,
      y: (y + size * p.y) / h,
      z: (size * p.z) / w,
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
// When the performer grazes an edge, retry with room around the image.
// Keep the detector in the same coordinate space after acquisition.
const variants = [
  [1, "none"],
  [0.75, "brightness(1.5)"],
  [1, "brightness(1.5) contrast(1.45)"],
];
let variant = 0,
  expanded,
  poseTime = -Infinity,
  lastRetry = -Infinity;
function bodyPose(data) {
  const { image, time } = data,
    { width: w, height: h } = image;
  let result;
  for (let attempt = 0; attempt < variants.length; attempt++) {
    if (attempt === 1) {
      if (!data.recoverPose || (!data.preview && time - lastRetry < 180)) break;
      lastRetry = time;
    }
    const index = (variant + attempt) % variants.length;
    const [scale, filter] = variants[index];
    let input = image;
    if (index) {
      if (!expanded || expanded.width !== w || expanded.height !== h)
        expanded = new OffscreenCanvas(w, h);
      const context = expanded.getContext("2d");
      context.filter = "none";
      context.fillStyle = "#444";
      context.fillRect(0, 0, w, h);
      context.filter = filter;
      context.drawImage(
        image,
        ((1 - scale) * w) / 2,
        ((1 - scale) * h) / 2,
        w * scale,
        h * scale,
      );
      input = expanded;
    }
    poseTime = Math.max(poseTime + 1, time);
    result = detector.detectForVideo(input, poseTime);
    if (!result.landmarks.length) continue;
    variant = index;
    if (scale !== 1)
      for (const p of result.landmarks[0]) {
        p.x = (p.x - 0.5) / scale + 0.5;
        p.y = (p.y - 0.5) / scale + 0.5;
        p.z /= scale;
      }
    break;
  }
  return result;
}
// Use the current MediaPipe face for framing, never a previous video frame.
let gnmContext,
  retryAt = 0;
async function gnmLandmarks(image, face) {
  if (
    self.location.origin !== "http://127.0.0.1:5193" ||
    performance.now() < retryAt
  )
    return "MediaPipe · GNM offline";
  const xs = [],
    ys = [];
  for (let i = 0; i < 468; i++) {
    xs.push(face.mesh[i * 3] * image.width);
    ys.push(face.mesh[i * 3 + 1] * image.height);
  }
  const left = Math.min(...xs),
    top = Math.min(...ys);
  const w = Math.max(...xs) - left,
    h = Math.max(...ys) - top;
  if (Math.min(w, h) < 80) return "MediaPipe · small";
  const side = 1.35 * Math.max(w, h);
  const x = left + (w - side) / 2,
    y = top + (h - side) / 2;
  try {
    const start = performance.now();
    const c = (gnmContext ??= new OffscreenCanvas(448, 448).getContext("2d", {
      willReadFrequently: true,
    }));
    c.fillStyle = "black";
    c.fillRect(0, 0, 448, 448);
    c.drawImage(image, x, y, side, side, 0, 0, 448, 448);
    const response = await fetch("http://127.0.0.1:5195/landmarks", {
      method: "POST",
      body: c.getImageData(0, 0, 448, 448).data,
      redirect: "error",
      signal: AbortSignal.timeout(180),
    });
    if (!response.ok) throw Error("GNM unavailable");
    const points = new Float32Array(await response.arrayBuffer());
    if (points.length !== 729 * 3 || !points.every(Number.isFinite))
      return "MediaPipe · invalid GNM";
    for (let i = 0; i < points.length; i += 3) {
      points[i] = (x + (points[i] * side) / 448) / image.width;
      points[i + 1] = (y + (points[i + 1] * side) / 448) / image.height;
      points[i + 2] *= side / 448; // sigma in source pixels
    }
    face.gnm = points;
    return "GNM · " + Math.round(performance.now() - start) + " ms";
  } catch {
    retryAt = performance.now() + 3000;
    return "MediaPipe · GNM offline";
  }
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
    // Random access must not reuse a video ROI from another timestamp.
    if (data.preview && previewEpoch !== data.epoch) {
      previewEpoch = data.epoch;
      variant = 0;
      for (const model of [detector, handDetector, faceDetector])
        if (model) await model.setOptions({ runningMode: "VIDEO" });
    }

    let r = data.faceOnly
      ? { landmarks: [], worldLandmarks: [] }
      : bodyPose(data);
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
        data.faceMode === "gnm" ||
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
    if (data.faceOnly && !face) r = bodyPose(data);
    const gnmStatus =
      face && data.faceMode === "gnm" ? await gnmLandmarks(img, face) : null;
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
    let outline = null;
    if (
      face &&
      (data.faceOnly ||
        !pose ||
        pose[23].visibility < 0.55 ||
        pose[24].visibility < 0.55 ||
        pose[23].y > 1 ||
        pose[24].y > 1)
    ) {
      try {
        outline = neckOutline(img, face);
      } catch {
        edgeContext = null;
      }
    }
    postMessage({
      outline,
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
            ? gnmStatus || "detected"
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
      finalPreview: data.finalPreview,
      epoch: data.epoch,
    });
  } catch (e) {
    postMessage({ error: e.message });
  } finally {
    data.image?.close();
  }
};
