import { studioBridge } from "./editor/bridge.js";
import { handStudies } from "./asl.js";
import { base, loadCatalog, videoPicker } from "./library.js";
import { labSession } from "./face-lab.js";
import { faceContinuity } from "./face-solve.js";
import { calibratedFace } from "./channels.js";
import { Take, limit, framing } from "./take.js";
import { idleMotion } from "./idle.js";
import { response } from "./fusion.js";
import { travelTracker, trailColors } from "./travel.js";
import { solveInput, portraitAnchor, reflectPose } from "./input.js";
import { initControls, settings } from "./controls.js";
import load from "@mujoco/mujoco";
import wasm from "@mujoco/mujoco/mujoco.wasm?url";
import {
  createIcons,
  Activity,
  CirclePlay,
  StepBack,
  StepForward,
  Video,
  FileVideo,
  Pause,
  Play,
  RotateCcw,
  Bone,
  Grid3x3,
  Scan,
  Moon,
  Sun,
  PanelRightClose,
} from "lucide";
import { puppet, rest, dt, wrapDegrees } from "./rig.js";
import { stage } from "./view.js";
import { study } from "./motion.js";
const $ = (id) => document.getElementById(id);
const localOrigin = "http://127.0.0.1:5193";
const localStudio =
  location.origin === localOrigin ||
  location.origin === "http://127.0.0.1:5194";
const initial = new URLSearchParams(location.search);
const faceSelect = $("faceMode");
if (!localStudio)
  faceSelect.querySelector('[value="gnm"]').textContent = "GNM Edge · local";
if (initial.get("gnm") === "1") {
  if (localStudio) faceSelect.value = "gnm";
  else $("gnmHint").hidden = false;
}
$("gnmControls").hidden = faceSelect.value !== "gnm";
let lastFaceMode = faceSelect.value;
function localLink() {
  const url = new URL(localOrigin);
  const clip = new URL(location.href).searchParams.get("clip");
  url.searchParams.set("gnm", "1");
  if (clip) {
    url.searchParams.set("clip", clip);
    if (paused && mode === "file")
      url.searchParams.set("at", video.currentTime.toFixed(3));
  }
  url.searchParams.set("character", $("character").value);
  url.searchParams.set("focus", $("focus").value);
  $("localGNM").href = url.href;
}
$("localGNM").onclick = localLink;
faceSelect.onchange = () => {
  const gnm = faceSelect.value === "gnm";
  $("gnmHint").hidden = !gnm || localStudio;
  if (gnm && !localStudio) {
    faceSelect.value = lastFaceMode;
    localLink();
    return;
  }
  $("gnmControls").hidden = !gnm;
  lastFaceMode = faceSelect.value;
  const url = new URL(location.href);
  if (gnm) url.searchParams.set("gnm", "1");
  else url.searchParams.delete("gnm");
  window.history.replaceState(null, "", url);
  if (paused && !sample) $("clipTime").oninput();
};
const icons = () =>
  createIcons({
    icons: {
      Activity,
      CirclePlay,
      StepBack,
      StepForward,
      Video,
      FileVideo,
      Pause,
      Play,
      RotateCcw,
      Bone,
      Grid3x3,
      Scan,
      Moon,
      Sun,
      PanelRightClose,
    },
  });
icons();
function theme(dark) {
  document.documentElement.classList.toggle("dark", dark);
  $("theme").setAttribute("aria-pressed", dark);
}
let preferred;
try {
  preferred = localStorage.getItem("kilnfall.theme");
} catch {}
theme(
  preferred
    ? preferred === "dark"
    : initial.has("embedded") ||
        matchMedia("(prefers-color-scheme: dark)").matches,
);
$("theme").onclick = () => {
  const dark = !document.documentElement.classList.contains("dark");
  theme(dark);
  try {
    localStorage.setItem("kilnfall.theme", dark ? "dark" : "light");
  } catch {}
};

function present(on) {
  document.body.classList.toggle("presenting", on);
  $("panel").hidden = on;
  (on ? $("scene") : $("present")).focus({ preventScroll: on });
}
$("present").onclick = () => present(true);
let tap;
$("scene").addEventListener("pointerdown", (e) => {
  tap = $("panel").hidden && e.isPrimary && e.button === 0 ? e : null;
});
$("scene").addEventListener("pointerup", (e) => {
  if (
    tap &&
    e.pointerId === tap.pointerId &&
    Math.hypot(e.clientX - tap.clientX, e.clientY - tap.clientY) < 6 &&
    e.timeStamp - tap.timeStamp < 450
  )
    present(false);
  tap = null;
});
window.addEventListener("keydown", (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || $("videoPicker").open)
    return;
  if (e.key === "Escape" && $("panel").hidden) present(false);
  if (
    e.key.toLowerCase() === "p" &&
    !e.target.closest("input,select,textarea,[contenteditable]")
  )
    present(!$("panel").hidden);
});
const shapes = {
  Reach:
    "M18 14L23 28M18 14L9 17 3 27M18 14L27 11 33 2M23 28L17 44M23 28L34 43",
  Guard:
    "M20 14L21 27M20 14L12 23 9 11M20 14L29 19 38 15M21 27L12 33 9 44M21 27L30 32 35 44",
  Squat: "M24 19L14 31M24 19L40 20M14 31L28 32 24 44H31M14 31L19 34 13 44H19",
  Rest: "M21 14V28M21 14L14 16 11 29M21 14L28 16 31 29M21 28L16 44M21 28L26 44",
};
for (const [name, path] of Object.entries(shapes)) {
  const b = document.createElement("button");
  const [x, y] =
    name === "Squat" ? [28, 12] : name === "Reach" ? [16, 7] : [21, 7];
  b.innerHTML = `<svg viewBox="0 0 42 48"><circle cx="${x}" cy="${y}" r="4" stroke="none" fill="currentColor"/><path d="${path}"/></svg>${name}`;
  b.onclick = () => choose(name);
  $("presets").append(b);
}
let preset = "Reach",
  mode = "demo",
  t = 0,
  held = false,
  paused = false,
  pose = { ...rest },
  tracked = { ...rest },
  manual = null;
function hold(on) {
  held = on;
  $("hold").textContent = on ? "Release" : "Hold pose";
  $("hold").setAttribute("aria-pressed", on);
  if (on) video.pause();
  else if (!take.playing && mode === "camera" && video.srcObject)
    video.play().catch(() => {});
  pause(false);
}
$("hold").onclick = () => hold(!held);
let reference,
  requestNumber = 0;
$("reference").onchange = async () => {
  const key = $("reference").value;
  if (!key) return choose("Rest");
  const id = ++requestNumber;
  notice("Loading motion from Médiathèque…");
  try {
    const { loadReference } = await import("./archive.js");
    const result = await loadReference(key);
    if (id !== requestNumber) return;
    reference = result;
    choose("Archive");
    $("focus").value = "upper";
    $("focus").onchange?.();
    $("referenceLink").textContent =
      "CMU Graphics Lab · " + result.code + " · Source ↗";
    $("referenceLink").href = result.url;
    $("referenceLink").hidden = false;
  } catch {
    if (id !== requestNumber) return;
    choose("Rest");
    notice("Motion unavailable. Choose another study.");
  }
};
function choose(name) {
  requestNumber++;
  if ($("notice").textContent.startsWith("Loading motion")) notice();
  if (mode === "demo")
    $("stance").textContent =
      name === "Archive"
        ? "Upper body · CMU " + reference.code
        : "Planted stance";
  if (name !== "Archive") {
    if (preset === "Archive" && $("focus").value === "upper") {
      $("focus").value = "full";
      $("focus").onchange?.();
    }
    $("reference").value = "";
    $("referenceLink").hidden = true;
    reference = null;
  }

  $("expressions").setAttribute("aria-pressed", name === "Expressions");
  if (
    mode === "demo" &&
    preset === "Expressions" &&
    name !== "Expressions" &&
    $("focus").value === "face"
  ) {
    $("focus").value = "full";
    $("focus").onchange?.();
  }
  preset = name;
  t = 0;
  manual = null;
  hold(false);
  for (const el of $("presets").children)
    el.classList.toggle("on", el.textContent === name);
}
initControls();
function notice(msg = "") {
  $("notice").hidden = !msg;
  $("notice").textContent = msg;
}
const video = document.querySelector("video"),
  canvas = document.querySelector("#monitor canvas");
const travel = travelTracker();
let revision = 0,
  epoch = 0,
  startFile = false,
  lastOverlay = null;
const anchor = portraitAnchor();
let handContact;
const idle = idleMotion();
const supportedPortrait = () =>
  mode !== "demo" && portrait && $("portraitMode").value !== "follow";
$("portraitMode").onchange = () => {
  anchor.reset();
  if (lastOverlay) drawOverlay(lastOverlay);
};
let portrait = null,
  switchCount = 0;
const wristHistory = [];
let handStates = ["waiting", "waiting"];
function handReadout(states, wrists) {
  handStates = states;
  const mirror = $("mirror").checked;
  $("fingerStatus").textContent = states
    .map((state, i) => {
      const chin = wrists[mirror ? 1 - i : i]?.chin;
      return (i ? "R" : "L") + " · " + state + (chin ? " · chin" : "");
    })
    .join("   /   ");
  $("weights").textContent = wrists.length
    ? "Wrist correction · " +
      ["L", "R"]
        .map((s, j) => {
          const { weight, estimate } = wrists[mirror ? 1 - j : j];
          return (
            s + " " + Math.round(100 * weight) + "%" + (estimate ? "*" : "")
          );
        })
        .join(" / ")
    : "";
}
let confidence = {};
let waiting = false,
  acceptFace = faceContinuity();
function resetTravel(preserve = false) {
  idle.reset(preserve ? pose : rest);
  confidence = {};
  wristHistory.length = 0;
  handContact?.reset();
  anchor.reset();
  travel.reset(preserve && mode === "file" && !take.playing);
  revision++;
  epoch++;
  lastFrame = -1;
  lastOverlay = null;
  if (!preserve) {
    lab.reset();
    waiting = false;
  }
}
$("travel").onchange = () => {
  $("travelInfo").hidden = !$("travel").checked;
  revision++;
};
$("zero").onclick = () => {
  travel.zero();
  revision++;
};
$("depth").oninput = () => {
  const el = $("depth");
  $("depthValue").textContent = el.value + "%";
  el.style.setProperty("--at", (el.value / el.max) * 100 + "%");
};
$("depth").oninput();
$("trails").onchange = () => {
  if (lastOverlay) drawOverlay(lastOverlay);
};
let worker,
  stream,
  url,
  ready = false,
  busy = false,
  lastFrame = -1,
  lastGood = 0,
  session = 0;
const take = new Take();
const lab = labSession(take);
let slow = false,
  loopTake;
function updateTake() {
  const active = take.recording || take.playing;
  $("take").classList.toggle("active", take.recording);
  $("recompute").hidden = !paused || sample;
  $("clipSeek").hidden = active || !ready || mode !== "file";
  $("clipStep").hidden =
    $("clipTime").hidden =
    $("clipPosition").hidden =
      sample;
  $("input").classList.toggle("film", !!$("film").value);
  $("record").hidden = take.playing;
  $("record").textContent = take.recording ? "Loop take" : "Record motion";
  $("record").disabled =
    !ready || (take.recording ? !take.ready : held || paused);
  $("speed").hidden = !take.playing;
  $("clearTake").hidden = !active;
  $("timeline").hidden = !take.recording;
  $("scrub").hidden = !take.playing;
  lab.refresh();
  $("monitor").classList.toggle("replay", take.playing);
  $("referenceTools").hidden =
    mode === "demo" || (take.playing && mode === "camera");
  $("handsMode").disabled = $("faceMode").disabled = active;
  updateTime();
}
// The live preview uses the input itself. A separate decoder seeks to the
// recorded media timestamps during file replay, leaving the input paused.
// Camera takes have no image data, so show their landmark canvas instead.
const reviewVideo = document.createElement("video");
reviewVideo.muted = true;
reviewVideo.playsInline = true;
const sourceView = $("sourceView");
let drawnTime = -1,
  drawnImage;
function showSource(usePlane) {
  const active =
    lab.comparing && $("compare").value === "source" && mode !== "demo";
  sourceView.hidden = !active;
  if (!active && !(usePlane && take.playing)) return;
  const replay = take.playing && mode === "file";
  const image = replay ? reviewVideo : take.playing ? canvas : video;
  let seekTo = null;
  if (replay && url) {
    if (reviewVideo.src !== url) reviewVideo.src = url;
    const target = lastOverlay?.mediaTime ?? 0;
    if (
      reviewVideo.readyState >= 1 &&
      !reviewVideo.seeking &&
      Math.abs(reviewVideo.currentTime - target) > 0.012
    )
      seekTo = target;
  }
  if (!active) {
    if (seekTo !== null) reviewVideo.currentTime = seekTo;
    return;
  }
  const label = take.playing && !replay ? "Landmarks" : "Source";
  const badge = $("paneLeft").querySelector("span");
  if (badge.textContent !== label) badge.textContent = label;
  sourceView.classList.toggle("flip", $("mirror").checked);
  const at = image === canvas ? lastOverlay?.time : image.currentTime;
  if (image === drawnImage && drawnTime === at) {
    if (seekTo !== null) reviewVideo.currentTime = seekTo;
    return;
  }
  if (image !== canvas && (image.readyState < 2 || image.seeking)) return;
  if (image === canvas && !image.width) return;
  const cropBox =
    sample && image !== canvas
      ? crop()
      : [
          0,
          0,
          image.videoWidth || image.width,
          image.videoHeight || image.height,
        ];
  if (!cropBox[2] || !cropBox[3]) return;
  if (sourceView.width !== cropBox[2]) sourceView.width = cropBox[2];
  if (sourceView.height !== cropBox[3]) sourceView.height = cropBox[3];
  const ctx = sourceView.getContext("2d");
  ctx.clearRect(0, 0, sourceView.width, sourceView.height);
  ctx.drawImage(image, ...cropBox, 0, 0, sourceView.width, sourceView.height);
  drawnTime = at;
  drawnImage = image;
  if (seekTo !== null) reviewVideo.currentTime = seekTo;
}
// Keep a bounded window of landmark observations, never source pixels.
// Scrubbing back through a take should reuse what playback actually saw.
const sourceFrames = [];
function trackingMode() {
  return [$("handsMode").value, faceSelect.value, $("focus").value].join("/");
}
function previewSamples(target, direction) {
  return [0.48, 0.4, 0.32, 0.24, 0.16, 0.08]
    .map((d) => target + direction * d)
    .filter((t) => t >= 0 && t < video.duration);
}
function finishSeek(frames) {
  seekPending = false;
  const now = performance.now(),
    end = frames.at(-1);
  if (!end.pose && !end.face && !end.hands.length) {
    // A neighboring frame is context only. Never show its pose over a cut.
    processFrame(end);
    return;
  }
  lab.reset();
  acceptFace = faceContinuity();
  tracked = { ...rest };
  portrait = null;
  switchCount = 0;
  for (const sample of frames) {
    // Apply observations on the source clock independently of decoder speed.
    const time = now - Math.abs(end.mediaTime - sample.mediaTime) * 1000;
    const f = {
      ...sample,
      preview: true,
      finalPreview: sample === end,
      epoch,
      time,
      handTime: time - (sample.time - sample.handTime),
    };
    if (!acceptFace(f) && f.face) {
      f.face = null;
      f.measurement = null;
      f.outline = null;
    }
    processFrame(f, sample === end);
  }
  if (!waiting) {
    revision++; // Commit the solved root even while the simulation clock is stopped.
    previewFrame();
  }
}
let seekPending = false,
  previewFrame;
function displaySourceTime() {
  if (!Number.isFinite(video.duration) || video.duration <= 0) return;
  const time = Math.min(video.currentTime, video.duration);
  const range = $("clipTime");
  range.max = video.duration;
  range.value = time;
  range.style.setProperty("--at", (100 * time) / video.duration + "%");
  $("clipPosition").textContent =
    time.toFixed(3) + " / " + video.duration.toFixed(3) + " s";
}
video.addEventListener("timeupdate", displaySourceTime);
$("clipSpeed").onchange = () => {
  video.playbackRate = Number($("clipSpeed").value);
};
// Frame stepping uses the media clock, independently of playback speed.
// Use catalog metadata when available. For unknown files estimate the
// cadence from consecutive presented frames, excluding seeks and loops.
const stepRate = $("stepRate");
let rateCallback, previousStamp;
function configureRate(fps) {
  const fallback = !(fps >= 1 && fps <= 240);
  stepRate.value = fallback ? 30 : +Number(fps).toFixed(3);
  stepRate.title = fallback
    ? "Assuming 30 fps until playback"
    : "Source frame rate";
  if (!fallback || !video.requestVideoFrameCallback) return;
  const intervals = [];
  previousStamp = null;
  function observe(_, stamp) {
    if (!video.paused && !video.seeking && previousStamp) {
      const delta = stamp.mediaTime - previousStamp.mediaTime;
      if (
        stamp.presentedFrames === previousStamp.presentedFrames + 1 &&
        delta >= 1 / 240 &&
        delta <= 1
      )
        intervals.push(delta);
    }
    previousStamp = video.paused || video.seeking ? null : stamp;
    if (intervals.length < 8) {
      rateCallback = video.requestVideoFrameCallback(observe);
    } else {
      intervals.sort((a, b) => a - b);
      const rate = 6 / intervals.slice(1, 7).reduce((a, b) => a + b);
      stepRate.value = +rate.toFixed(3);
      stepRate.title = "Estimated from playback";
      rateCallback = null;
    }
  }
  rateCallback = video.requestVideoFrameCallback(observe);
}
function stopRateProbe() {
  if (rateCallback != null) video.cancelVideoFrameCallback(rateCallback);
  rateCallback = null;
}
stepRate.oninput = () => {
  stopRateProbe();
  stepRate.title = "Manual frame rate";
};
video.addEventListener("seeking", () => {
  previousStamp = null;
});
function stepSource(direction) {
  if (!ready || mode !== "file" || sample || take.playing || take.recording)
    return;
  const rate = stepRate.valueAsNumber;
  if (!(rate >= 1 && rate <= 240)) return stepRate.focus();
  const target = (seekPending?.target ?? video.currentTime) + direction / rate;
  seekSource(Math.max(0, Math.min(target, video.duration - 0.001)));
}
$("previousFrame").onclick = () => stepSource(-1);
$("nextFrame").onclick = () => stepSource(1);
window.addEventListener("keydown", (e) => {
  if (
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    $("videoPicker").open ||
    e.target.closest(
      "input:not([type=range]):not([type=checkbox]),select,textarea,[contenteditable]",
    )
  )
    return;
  if (!window.kilnfall && (e.key === "," || e.key === "."))
    stepSource(e.key === "," ? -1 : 1);
});
$("clipTime").oninput = () =>
  seekSource(Math.min(+$("clipTime").value, video.duration - 0.001));
$("recompute").onclick = () => {
  if (paused && !seekPending) seekSource(video.currentTime, true);
};
function seekSource(target, force = false) {
  if (!ready || take.playing || take.recording || mode !== "file") return;
  if (held) hold(false);
  if (!paused) pause(true);
  resetTravel(true);
  startFile = false;
  // Seek a second decoder so the source stays on the requested frame.
  // At the start of the clip approach from the other direction.
  const direction = target >= 0.24 ? -1 : 1;
  const times = previewSamples(target, direction);
  seekPending = {
    checked: force,
    target,
    times,
    frames: [],
    direction,
    after: performance.now() + 60,
  };
  if (reviewVideo.src !== url) reviewVideo.src = url;
  $("signal").textContent = "Inspecting frame…";
  canvas.width = 1;
  if (!force) video.currentTime = target;
  displaySourceTime();
}
function updateTime() {
  const { duration, playing, recording } = take;
  const position = playing ? Math.min(duration, t) : duration;
  $("timeline").max = playing ? duration : limit;
  $("timeline").value = position;
  if (playing) {
    $("scrub").max = duration;
    $("scrub").value = position;
    $("scrub").style.setProperty("--at", (position / duration) * 100 + "%");
  }
  $("takeTime").textContent = playing
    ? position.toFixed(1) + " / " + duration.toFixed(1) + " s"
    : recording
      ? position.toFixed(1) + " / " + limit + " s"
      : limit + " s max";
}
function clearTake() {
  take.clear();
  slow = false;
  $("speed").setAttribute("aria-pressed", false);
  updateTake();
}
function pause(on) {
  if (!on && seekPending) {
    seekPending = false;
    resetTravel(true);
  }
  paused = on;
  if (take.recording && (paused || held)) take.lastTime = null;
  updateTake();
  $("clipPlay").title = on ? "Play video" : "Pause video";
  $("clipPlay").setAttribute("aria-label", $("clipPlay").title);
  $("clipPlay").innerHTML = $("play").innerHTML =
    '<i data-lucide="' + (on ? "play" : "pause") + '"></i>';
  icons();
  $("play").title = on ? "Resume simulation" : "Pause simulation";
  if (!take.playing && mode === "file" && video.src)
    on || held ? video.pause() : video.play().catch(() => {});
}
let download;
function stop() {
  stopRateProbe();
  sourceFrames.length = 0;
  download?.abort();
  seekPending = false;
  sourceView.width = 1;
  drawnTime = -1;
  drawnImage = null;
  reviewVideo.removeAttribute("src");
  reviewVideo.load();
  lab.reset(true);
  acceptFace = faceContinuity();
  $("neutral").hidden = true;
  $("neutral").textContent = "Set neutral face";
  session++;
  $("weights").textContent = "";
  $("fingerStatus").textContent = "";
  handStates = ["waiting", "waiting"];
  $("featuresStatus").textContent = "";
  portrait = null;
  switchCount = 0;
  resetTravel();
  startFile = false;
  worker?.terminate();
  worker = null;
  stream?.getTracks().forEach((tr) => tr.stop());
  stream = null;
  video.pause();
  video.srcObject = null;
  video.removeAttribute("src");
  video.load();
  if (url) URL.revokeObjectURL(url);
  url = null;
  ready = busy = false;
  clearTake();
  lastFrame = -1;
  lastGood = 0;
  tracked = { ...rest };
  canvas.width = 1;
}
const example =
  "https://raw.githubusercontent.com/toyxyz/toyxyz_RGBMocap/5aae274434c49b8d85554a9645a1adf967abcef1/docs/samples/motion-capture.mp4";
const films = {
  speech: [
    "animdemeny-je-vous-aime-planche",
    "mp4",
    "Demenÿ · Je vous aime, 1891",
  ],
  wink: ["metropolis-1927-maria-wink", "webm", "Metropolis, 1927"],
  eyes: [
    "caligari-1920-cesare-awakens",
    "webm",
    "The Cabinet of Dr. Caligari, 1920",
  ],
  sneeze: ["hapci-fr", "mp4", "Fred Ott’s Sneeze, 1894"],
};
$("film").onchange = () =>
  source($("film").value ? "file" : "demo", null, $("film").value);
let sample = false;
$("sample").hidden = false;
$("sample").onclick = () => source("file", example);
function crop() {
  const w = video.videoWidth,
    h = video.videoHeight;
  return [
    Math.floor(0.114 * w),
    Math.floor(0.056 * h),
    Math.floor(0.218 * w),
    Math.floor(0.68 * h),
  ];
}
function issue(msg) {
  source("demo");
  notice(msg);
}
let calibration = 0;
const adjustments = [...$("planeSliders").querySelectorAll("input")];
for (const el of adjustments) {
  el.oninput = () => {
    el.previousElementSibling.querySelector("output").value = el.value + "%";
    el.style.setProperty(
      "--at",
      (100 * (el.value - el.min)) / (el.max - el.min) + "%",
    );
  };
}
function resetPlane() {
  $("matchStatus").hidden = true;
  for (const el of adjustments) {
    el.value = el.defaultValue;
    el.oninput();
  }
}
$("planeReset").onclick = resetPlane;
$("recalibrate").onclick = () => {
  resetPlane();
  calibration++;
};
$("planeAdjust").onclick = () => {
  const panel = $("planeSliders");
  panel.hidden = !panel.hidden;
  $("planeAdjust").setAttribute("aria-expanded", !panel.hidden);
};
let sourceChange = 0;
async function source(type, file, film = "", entry = null, asset = null) {
  sourceChange++;
  // Preserve the quick-study selection when opening a catalog item.
  if (entry)
    film = Object.keys(films).find((k) => films[k][0] === entry.id) || "";
  $("film").value = film;
  $("filmLink").hidden = !film && !entry;
  $("localName").hidden = !file?.name;
  $("localName").textContent = file?.name || "";

  if (entry) {
    file = entry.media;
    $("filmLink").href = entry.page;
    $("filmLink").textContent = entry.title + " ↗";
  } else if (film) {
    const [id, ext, title] = films[film];
    file = base + "items/" + id + "/media." + ext;
    $("filmLink").href = base + "#/" + id;
    $("filmLink").textContent = title + " ↗";
  }
  if (asset) {
    const { title, page } = asset.record;
    const linked = page && /^https?:\/\//i.test(page);
    $("filmLink").hidden = !linked;
    $("localName").hidden = !!linked;
    if (linked) {
      $("filmLink").href = page;
      $("filmLink").textContent = title + " ↗";
    } else $("localName").textContent = title || file?.name || "Camera";
  }
  const locationUrl = new URL(location.href);
  if (film || entry) locationUrl.searchParams.set("clip", entry?.id || film);
  else locationUrl.searchParams.delete("clip");
  window.history.replaceState(null, "", locationUrl);
  if (!$("gnmHint").hidden) localLink();

  stop();
  mode = type;
  if (type === "file") configureRate(asset?.record.fps ?? entry?.fps);
  $("referenceTools").hidden = type === "demo";
  resetPlane();
  const compare = $("compare");
  compare.querySelector('[value="source"]').disabled = type === "demo";
  if (type === "demo" && compare.value === "source") compare.value = "single";
  if (lab.comparing) compare.onchange();
  sample = file === example;
  $("monitor").classList.toggle("sample", sample);
  $("stance").textContent =
    type === "demo" ? "Planted stance" : "Tracked stance";
  notice();
  manual = null;
  hold(false);
  for (const el of $("tabs").children)
    el.classList.toggle("on", el.id === type);
  $("archive").hidden = $("presets").hidden = type !== "demo";
  requestNumber++;
  $("input").hidden = type === "demo";
  $("expressions").hidden = type !== "demo" || $("character").value === "soma";
  if (type !== "demo" && (preset === "Expressions" || preset === "Archive"))
    choose("Rest");
  $("sample").hidden = type !== "demo" || !example;
  if (type === "demo") {
    choose(preset);
    $("faceQuality").textContent = "Expression study";
    return;
  }
  const id = session;
  $("signal").textContent = "Connecting…";
  try {
    if (type === "camera") {
      const s = asset?.camera
        ? new MediaStream([asset.camera.clone()])
        : await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
              width: { ideal: 1920 },
              height: { ideal: 1080 },
              frameRate: { ideal: 30 },
              ...(asset?.record.deviceId
                ? { deviceId: { exact: asset.record.deviceId } }
                : { facingMode: "user" }),
            },
          });
      if (id !== session) {
        s.getTracks().forEach((tr) => tr.stop());
        return;
      }
      stream = s;
      video.playbackRate = 1;
      video.srcObject = s;
      s.getVideoTracks()[0].onended = () => {
        if (id === session) issue("Camera disconnected");
      };
    } else {
      if (sample || film || entry) {
        download = new AbortController();
        $("signal").textContent = "Loading video…";
        const response = await fetch(file, { signal: download.signal });
        if (!response.ok)
          throw new Error("Video unavailable. Select a local video.");
        file = await response.blob();
        if (id !== session) return;
      }
      url = URL.createObjectURL(file);
      video.src = url;
      video.playbackRate = Number($("clipSpeed").value);
    }
    await video.play();
    if (id !== session) return;
    // Preserve frame zero while the local models load.
    if (type === "file") {
      video.pause();
      video.currentTime = sample ? 2 : 0;
      startFile = true;
    }
    $("signal").textContent = "Loading tracker…";
    worker = new Worker("./tracker.js");
    worker.onerror = () =>
      issue("Tracker unavailable. Check the local installation.");
    worker.onmessage = ({ data }) => {
      if (id !== session) return;
      if (data.error) {
        issue(data.error);
        return;
      }
      if (data.ready) {
        ready = true;
        updateTake();

        if (
          mode === "file" &&
          initial.has("at") &&
          initial.get("clip") ===
            new URL(location.href).searchParams.get("clip")
        ) {
          const at = Number(initial.get("at"));
          initial.delete("at");
          const url = new URL(location.href);
          url.searchParams.delete("at");
          window.history.replaceState(null, "", url);
          if (Number.isFinite(at) && at >= 0) {
            displaySourceTime();
            $("clipTime").value = String(at);
            $("clipTime").oninput();
          }
        }
        return;
      }
      busy = false;
      if (held || take.playing || data.epoch !== epoch) return;
      if (data.preview) {
        if (!paused || !seekPending) return;
        const job = seekPending;
        job.frames.push(data);
        if (!data.finalPreview) return;
        // A cut or occlusion may leave no track approaching from the left.
        // Try the opposite side once, always ending on the requested frame.
        if (
          job.direction < 0 &&
          !data.face &&
          !data.hands.length &&
          !data.pose &&
          video.duration - job.target > 0.24
        ) {
          job.direction = 1;
          job.times = previewSamples(job.target, 1);
          job.frames = [];
          epoch++;
          return;
        }
        finishSeek(job.frames);
        return;
      }
      if (!acceptFace(data) && data.face) {
        data.face = null;
        data.outline = null;
        data.faceSource = "checking new face";
      }
      if (paused) return;
      if (startFile && !paused) {
        startFile = false;
        video.play().catch(() => {});
      }

      lab.measure(data);
      if (mode === "file" && !sample) {
        sourceFrames.push({ ...data, modeKey: trackingMode() });
        if (sourceFrames.length > 480) sourceFrames.shift();
      }
      if (take.recording) {
        if (take.append(data)) return loopTake();
        $("record").disabled = !take.ready;
        updateTime();
      }
      processFrame(data);
    };
    worker.postMessage("init");
  } catch (e) {
    if (id === session) issue(e.message);
  }
}
function processFrame(data, display = true) {
  lab.frame(data);
  const neutralScores = lab.neutral;
  $("featuresStatus").textContent =
    (mode === "camera"
      ? Math.round(data.height * data.aspect) + "×" + data.height + " · "
      : "") +
    "Hands · " +
    data.handSource +
    " (" +
    data.hands.length +
    ")   /   Face · " +
    data.faceSource;
  $("neutral").hidden = !data.face && !neutralScores;
  const face = calibratedFace(data.face, neutralScores);
  const input = face
    ? { ...data, face: { ...face, scores: { ...face.scores, ...lab.blinks } } }
    : data;
  const result = solveInput(
    input,
    $("mirror").checked,
    tracked,
    wristHistory,
    $("elbows").checked,
  );
  const solved = result?.missing ? null : result;
  waiting = !solved;
  const wrists = solved?.stats || [];
  lastOverlay = { ...data, wrists, arms: wrists.map((v) => v.estimate) };
  handReadout(result?.states || ["waiting", "waiting"], wrists);
  confidence = solved?.confidence || {};
  if (!waiting) {
    // Keep the full view during initial bilateral verification and on loops.
    if (data.preview && display) {
      portrait = solved.portrait;
      switchCount = 0;
    } else if (solved.acquiringLegs || solved.portrait === portrait)
      switchCount = 0;
    else if (portrait === null || ++switchCount >= 6) {
      anchor.reset();
      portrait = solved.portrait;
      switchCount = 0;
      travel.reset(mode === "file" && !take.playing);
      revision++;
    }
    if (solved.travel && !portrait) {
      const fresh = !travel.positioned;
      travel.observe(data.image, data.pose, data.aspect, data.mediaTime);
      // Snap to the first measured root after a cut, before fitting the plane.
      if (fresh && travel.positioned) revision++;
    } else travel.resetContact();
    if (portrait && solved.portrait) {
      $("portraitSignal").textContent =
        anchor.apply(
          solved,
          input,
          $("mirror").checked,
          data.time,
          $("portraitMode").value,
        ) ?? "Following pose";
    }
    handContact.track(solved, settings, data, $("mirror").checked);
    tracked = solved.p;
    idle.observe(tracked, confidence, !!data.face, data);
    lastGood = data.time;
    $("stance").textContent = solved.label;
  } else {
    $("portraitSignal").textContent = "Holding torso";
    $("stance").textContent = "Tracking lost · idle";
  }
  $("signal").textContent = take.playing
    ? "Loop · landmarks"
    : data.preview && !waiting
      ? "Frame tracked"
      : !waiting
        ? "Tracking · " +
          (data.face
            ? "Face · "
            : confidence.look > 0.46
              ? "Head from body · "
              : "Body · ") +
          Math.round(performance.now() - data.time) +
          " ms"
        : lastGood > 0
          ? data.preview
            ? "No pose in frame"
            : "Idle · searching"
          : "Show face or body";
  if (display) drawOverlay(lastOverlay);
}
function drawOverlay(data) {
  const { height } = data,
    width = Math.round(height * data.aspect);
  canvas.width = take.playing ? 600 : width;
  canvas.height = take.playing ? 480 : height;
  const c = canvas.getContext("2d");
  let zoom = 1;
  if (take.playing) {
    const box = lab.inspect && take.faceBounds ? take.faceBounds : take.bounds;
    zoom =
      0.83 *
      Math.min(
        canvas.width / (box.width * width),
        canvas.height / (box.height * height),
      );
    c.translate(canvas.width / 2, canvas.height / 2);
    c.scale(zoom, zoom);
    c.translate(-box.x * width, -box.y * height);
  } else if (sample) c.drawImage(video, ...crop(), 0, 0, width, height);
  if (
    supportedPortrait() &&
    $("portraitMode").value === "outline" &&
    data.face &&
    data.outline
  ) {
    c.fillStyle = "#ffd382";
    const size = Math.max(1.7 / zoom, width * 0.003);
    for (const [left, right, y] of data.outline.edges)
      for (const x of [left, right])
        c.fillRect(x * width - size, y * height - size, 2 * size, 2 * size);
  }
  if (lab.inspect && data.face?.mesh) {
    const m = data.face.gnm ?? data.face.mesh;
    c.fillStyle = "#a9f7dfca";
    const r = Math.max(1.1 / zoom, height * 0.0013);
    for (let i = 0; i < m.length; i += 3)
      c.fillRect(m[i] * width - r, m[i + 1] * height - r, r * 2, r * 2);
    if (!data.face.gnm) {
      c.strokeStyle = "#ffe694";
      c.lineWidth = 1.5 / zoom;
      for (const path of [
        [33, 160, 159, 158, 133, 153, 145, 144, 33],
        [362, 385, 386, 387, 263, 373, 374, 380, 362],
        [61, 37, 0, 267, 291, 314, 17, 84, 61],
        [78, 13, 308, 14, 78],
        [70, 105, 107],
        [336, 334, 300],
      ]) {
        c.beginPath();
        for (const i of path) c.lineTo(m[3 * i] * width, m[3 * i + 1] * height);
        c.stroke();
      }
    }
  }
  for (const h of data.hands || []) {
    c.strokeStyle = "#53caff";
    c.lineWidth = take.playing ? 1.8 / zoom : height * 0.002;
    for (const chain of [
      [0, 1, 2, 3, 4],
      [0, 5, 6, 7, 8],
      [5, 9, 10, 11, 12],
      [9, 13, 14, 15, 16],
      [13, 17, 18, 19, 20],
      [17, 0],
    ]) {
      c.beginPath();
      for (const i of chain)
        c.lineTo(h.points[i].x * width, h.points[i].y * height);
      c.stroke();
    }
    c.fillStyle = "#53caff";
    for (const a of h.points) {
      c.beginPath();
      c.arc(
        a.x * width,
        a.y * height,
        take.playing ? 3 / zoom : height * 0.004,
        0,
        Math.PI * 2,
      );
      c.fill();
    }
  }
  if (data.face) {
    c.fillStyle = "#ffe48d";
    for (const a of data.face.points) {
      c.beginPath();
      c.arc(
        a.x * width,
        a.y * height,
        take.playing ? 4 / zoom : height * 0.006,
        0,
        Math.PI * 2,
      );
      c.fill();
    }
  }
  c.strokeStyle = "#abffdc";
  c.lineWidth = take.playing ? 3 / zoom : width / 240;
  c.lineCap = "round";
  const point = (i) => [data.image[i].x * width, data.image[i].y * height];
  if (take.playing && data.image) {
    c.fillStyle = "#abffdc";
    for (const i of [0, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
      if (
        data.image[i].visibility < 0.46 ||
        (i >= 13 && i <= 16 && data.arms?.[(i - 13) % 2])
      )
        continue;
      c.beginPath();
      c.arc(...point(i), i === 0 ? 7 / zoom : 4 / zoom, 0, Math.PI * 2);
      c.fill();
    }
  }
  if (data.image)
    for (const chain of [
      [15, 13, 11, 12, 14, 16],
      [11, 23, 24, 12],
      [23, 25, 27, 31],
      [24, 26, 28, 32],
    ]) {
      for (let j = 1; j < chain.length; j++) {
        const a = chain[j - 1],
          b = chain[j];
        if (data.arms?.[0] && (a === 13 || b === 13)) continue;
        if (data.arms?.[1] && (a === 14 || b === 14)) continue;
        if (Math.min(data.image[a].visibility, data.image[b].visibility) < 0.46)
          continue;
        c.beginPath();
        c.moveTo(...point(a));
        c.lineTo(...point(b));
        c.stroke();
      }
    }

  c.save();
  c.strokeStyle = "#ffb454";
  c.setLineDash([height * 0.018, height * 0.012]);
  for (const arm of data.arms || []) {
    if (!arm) continue;
    c.beginPath();
    for (const pt of arm) c.lineTo(pt.x * width, pt.y * height);
    c.stroke();
  }
  c.restore();
  if ($("trails").checked) {
    travel.ankles.forEach((path, i) => {
      if (!path.length) return;
      c.strokeStyle = trailColors[$("mirror").checked ? 1 - i : i];
      c.fillStyle = c.strokeStyle;
      c.lineWidth = Math.max(height / 140, 2);
      c.beginPath();
      for (const pt of path) c.lineTo(pt.x * width, pt.y * height);
      c.stroke();
      const pt = path.at(-1);
      c.beginPath();
      c.arc(pt.x * width, pt.y * height, height / 100, 0, Math.PI * 2);
      c.fill();
    });
  }
}
async function detect(now, preview = false) {
  if (
    !ready ||
    busy ||
    video.readyState < 2 ||
    video.seeking ||
    (!preview && lastFrame === video.currentTime)
  )
    return;
  let sourceImage = video,
    mediaTime = video.currentTime;
  if (preview) {
    if (!seekPending.frames.length && !seekPending.checked) {
      seekPending.checked = true;
      const key = trackingMode();
      const index = sourceFrames.findLastIndex(
        (f) =>
          f.modeKey === key &&
          Math.abs(f.mediaTime - seekPending.target) < 0.02 &&
          (f.pose || f.face),
      );
      if (index >= 0) {
        const end = sourceFrames[index];
        const frames = sourceFrames
          .slice(Math.max(0, index - 15), index + 1)
          .filter(
            (f) =>
              f.epoch === end.epoch &&
              f.modeKey === key &&
              end.mediaTime - f.mediaTime < 0.75,
          );
        if (frames.length >= 3 && end.mediaTime - frames[0].mediaTime > 0.2) {
          lastFrame = video.currentTime;
          finishSeek(frames);
          return;
        }
      }
    }
    if (now < seekPending.after) return;
    if (seekPending.times.length) {
      sourceImage = reviewVideo;
      mediaTime = seekPending.times[0];
      if (reviewVideo.readyState < 1 || reviewVideo.seeking) return;
      if (Math.abs(reviewVideo.currentTime - mediaTime) > 0.001) {
        reviewVideo.currentTime = mediaTime;
        return;
      }
      if (reviewVideo.readyState < 2) return;
      seekPending.times.shift();
    } else lastFrame = mediaTime;
  }
  if (sample && video.currentTime >= 6) {
    video.currentTime = 2;
    return;
  }
  if (mode === "file" && video.currentTime < lastFrame - 0.05)
    resetTravel(true);
  busy = true;
  if (!preview) lastFrame = mediaTime;
  const frameEpoch = epoch;
  const id = session;
  try {
    const image = sample
      ? await createImageBitmap(video, ...crop())
      : await createImageBitmap(sourceImage);
    if (id !== session || frameEpoch !== epoch) {
      if (id === session) busy = false;
      image.close();
      return;
    }
    worker.postMessage(
      {
        image,
        time: now,
        mediaTime,
        preview,
        finalPreview: preview && sourceImage === video,
        recoverPose: mode === "file" && (preview || travel.calibrated),
        epoch: frameEpoch,
        focus: $("focus").value,
        handsMode: $("handsMode").value,
        faceMode: $("faceMode").value,
      },
      [image],
    );
  } catch (e) {
    if (id === session) issue(e.message);
  }
}
$("mirror").onchange = () => {
  handContact?.reset();
  revision++;
  $("monitor").classList.toggle("flip", $("mirror").checked);
  if (lastOverlay) drawOverlay(lastOverlay);
};
$("mirror").onchange();
$("demo").onclick = $("stop").onclick = () => source("demo");
$("camera").onclick = () => source("camera");
videoPicker((entry) => source("file", null, "", entry));
$("pick").onchange = (e) => {
  const file = e.target.files[0];
  if (file) {
    $("videoPicker").close();
    source("file", file);
  }
  e.target.value = "";
};
window.addEventListener("pagehide", stop);
async function run() {
  const rig = puppet(await load({ locateFile: () => wasm }));
  const view = await stage($("canvas"), rig);
  const capture = studioBridge(initial, settings, {
    useAsset(record, file, camera) {
      return source(
        record.kind === "webcam" ? "camera" : "file",
        file,
        "",
        null,
        { record, camera },
      );
    },
    theme,
    input() {
      const rate = Number($("clipSpeed").value);
      const duration = take.playing
        ? take.duration
        : mode === "file"
          ? (sample ? 4 : video.duration) / rate
          : 12;
      return {
        video: mode === "file" && !take.playing,
        id: [session, mode, preset, ready, rate, duration, take.playing].join(
          "/",
        ),
        duration: Number.isFinite(duration) ? duration : 0,
      };
    },
    follow(time, playing, reverse, changed) {
      if (mode !== "demo" && !ready) return;
      const running = playing && !reverse;
      if (take.playing) {
        if (!running || changed || Math.abs(t - time) > 0.12) {
          $("scrub").value = String(Math.min(time, take.duration));
          $("scrub").oninput();
        }
        if (paused === running) pause(!running);
        return;
      }
      if (mode === "file") {
        const offset = sample ? 2 : 0;
        const end = (sample ? 6 : video.duration) - 0.001;
        const target = Math.min(
          end,
          offset + Math.max(0, time) * Number($("clipSpeed").value),
        );
        if (!Number.isFinite(target)) return;
        if (!running || target >= end) {
          if (!paused) pause(true);
          if (
            !held &&
            (changed ||
              Math.abs(video.currentTime - target) > 0.001 ||
              !lastOverlay)
          ) {
            if (sample || reverse) {
              video.currentTime = target;
              seekSource(target, true);
            } else seekSource(target);
          }
          return;
        }
        startFile = false;
        if (
          !held &&
          !video.seeking &&
          (changed || paused || Math.abs(video.currentTime - target) > 0.09)
        )
          video.currentTime = target;
      }
      if (mode === "demo" && !held) {
        if (!running || changed || Math.abs(time - t) > 0.1) {
          t = time;
          pose = { ...(reference?.frame(t) ?? study(preset, t)) };
          rig.setTracking(false);
          rig.reset(pose, settings);
          view.feet.reset();
        }
      }
      if (paused === running) pause(!running);
    },
    pause: () => {
      if (!paused) pause(true);
    },
    stop,
  });
  handContact = view.handContact;
  function refreshTilt() {
    if (paused && rig.tracking) {
      rig.reset(pose, settings);
      view.feet.reset();
    }
  }
  $("hipTilt").addEventListener("input", refreshTilt);
  $("defaults").addEventListener("click", refreshTilt);
  previewFrame = () => {
    pose = { ...tracked };
    rig.reset(pose, settings);
    view.feet.reset();
  };
  view.drag(
    (s, lift, curl) => {
      if (paused) return;
      manual = {
        ...pose,
        [s + "lift"]: lift,
        [s + "curl"]: curl,
        [s + "roll"]: -74,
        [s + "sweep"]: 6,
      };
    },
    () => (manual = null),
  );
  $("mirror").addEventListener("change", () => {
    tracked = reflectPose(tracked);
    pose = reflectPose(pose);
    idle.reset(pose);
    confidence = Object.fromEntries(
      Object.entries(reflectPose(confidence)).map(([k, v]) => [k, Math.abs(v)]),
    );
    manual = null;
    rig.reset(pose, settings);
    if (lastOverlay) handReadout([...handStates].reverse(), lastOverlay.wrists);
    const focus = $("focus");
    if (focus.value === "L" || focus.value === "R") {
      focus.value = focus.value === "L" ? "R" : "L";
      focus.onchange();
    }
  });
  const colors = new Map();
  function syncColor() {
    const name = $("character").value;
    $("colorRow").hidden = name === "iris";
    if (name === "iris") return;
    $("colorLabel").textContent = name === "soma" ? "Base color" : "Suit color";
    if (!colors.has(name)) {
      let saved;
      try {
        saved = localStorage.getItem("kilnfall.color." + name);
      } catch {}
      colors.set(name, /^#[0-9a-f]{6}$/i.test(saved) ? saved : null);
    }
    const hex = view.color(name, colors.get(name));
    $("characterColor").value = hex;
    $("colorHex").value = hex.toUpperCase();
    $("resetColor").disabled = !colors.get(name);
  }
  function changeColor(hex) {
    const name = $("character").value;
    colors.set(name, hex);
    syncColor();
    try {
      const key = "kilnfall.color." + name;
      if (hex) localStorage.setItem(key, hex);
      else localStorage.removeItem(key);
    } catch {}
  }
  $("characterColor").oninput = (e) => changeColor(e.target.value);
  $("resetColor").onclick = () => changeColor(null);
  syncColor();
  $("character").onchange = async () => {
    $("colorRow").hidden = true;
    const picker = $("character");
    picker.disabled = true;
    notice(picker.value === "iris" ? "Loading Iris…" : "");
    try {
      await view.character(picker.value);
      $("expressions").hidden = mode !== "demo" || picker.value === "soma";
      if (picker.value === "soma" && preset === "Expressions") choose("Rest");
      notice();
    } catch (err) {
      console.error(err);
      picker.value = "soma";
      await view.character("soma");
      notice("Could not load character. SOMA is still available.");
    } finally {
      picker.disabled = false;
      syncColor();
      syncTools();
    }
  };
  $("expressions").onclick = () => {
    choose("Expressions");
    $("focus").value = "face";
    $("focus").onchange();
    Array.from($("controlTabs").children)
      .find((el) => el.textContent === "Face")
      .click();
  };
  function syncTools() {
    const focus = $("focus").value;
    lab.inspect = focus === "face";
    lab.comparing =
      lab.inspect && ["portrait", "female"].includes($("character").value);
    $("labPanel").hidden = !lab.inspect;
    $("compare").parentElement.hidden = !lab.comparing;
    $("studioSolve").parentElement.hidden = $("character").value === "soma";
    $("panes").hidden = !lab.comparing || $("compare").value === "single";
    document.body.classList.toggle("face-focus", lab.inspect);
    if (lastOverlay) drawOverlay(lastOverlay);
  }
  $("focus").onchange = () => {
    const focus = $("focus").value;
    view.focus(focus);
    const group =
      focus === "face"
        ? "Face"
        : focus === "L" || focus === "R"
          ? "Hands"
          : "Motion";
    Array.from($("controlTabs").children)
      .find((b) => b.textContent === group)
      ?.click();
    syncTools();
  };
  $("home").onclick = () => view.home();
  const layer = $("referenceLayer");
  $("autoMatch").onclick = () => {
    const result = !seekPending && !waiting && view.matchReference();
    const status = $("matchStatus");
    status.hidden = !result;
    if (!result) {
      status.textContent =
        "No reliable fit. Try a frame with a clear face or body.";
      return;
    }
    $("referenceMode").value = "fixed";
    for (const el of adjustments) {
      el.value = String(result[el.id]);
      el.oninput();
    }
    if ($("planeSliders").hidden) $("planeAdjust").click();
  };
  let previousLayer = layer.value;
  layer.onchange = () => {
    $("referenceOptions").hidden = layer.value === "off";
    if (layer.value !== "off" && previousLayer === "off") view.align("z");
    previousLayer = layer.value;
  };
  for (const name of ["reference", "world"]) {
    $(name + "Opacity").oninput = (event) => {
      $(name + "Value").value = event.target.value + "%";
      event.target.style.setProperty("--at", event.target.value + "%");
    };
  }
  $("cameraMotion").onchange = () => view.cameraMotion($("cameraMotion").value);
  $("front").onclick = () => view.align("z");
  $("side").onclick = () => view.align("x");
  $("top").onclick = () => view.align("y");
  $("grid").onclick = () => {
    const visible = $("grid").getAttribute("aria-pressed") !== "true";
    $("grid").setAttribute("aria-pressed", visible);
    view.showGrid(visible);
  };
  const projection = $("projection");
  projection.onclick = () => {
    const perspective = projection.getAttribute("aria-pressed") === "true";
    view.perspective(perspective);
    projection.setAttribute("aria-pressed", !perspective);
    projection.title = perspective
      ? "Perspective · Switch to orthographic"
      : "Orthographic · Switch to perspective";
  };
  $("bones").onclick = () => {
    $("bones").setAttribute(
      "aria-pressed",
      (view.overlay.visible = !view.overlay.visible),
    );
  };
  $("compare").onchange = async () => {
    if ($("compare").value === "iris") {
      try {
        await view.prepareIris();
      } catch (err) {
        console.error(err);
        $("compare").value = "single";
        notice("Iris unavailable.");
      }
    }
    syncTools();
    $("panes").classList.toggle("single", $("compare").value === "single");
    $("paneLeft").querySelector("span").textContent =
      { soma: "SOMA", iris: "Iris", source: "Source" }[$("compare").value] ||
      "Human · Direct";
  };
  $("clipPlay").onclick = $("play").onclick = () => pause(!paused);
  function rewind() {
    const preserve = take.playing && !take.frames[0]?.data.face && lab.inspect;
    resetTravel(preserve);
    portrait = null;
    switchCount = 0;
    lastGood = -Infinity;
    tracked = { ...rest };
    take.cursor = 0;
    t = 0;
    manual = null;
    if (take.playing) processFrame(take.read(0));
    if (preserve && waiting) return;
    pose = take.playing ? { ...tracked } : { ...rest };
    rig.reset(pose, settings);
    view.feet.reset();
  }
  loopTake = () => {
    take.recording = false;
    take.playing = true;
    take.bounds = framing(take.frames);
    const faces = take.frames.filter((f) => f.data.face);
    take.faceBounds = faces.length
      ? framing(
          faces.map(({ data }) => {
            const mesh = data.face.mesh;
            const points = [10, 152, 234, 454, 33, 263].map((i) => ({
              x: mesh[i * 3],
              y: mesh[i * 3 + 1],
            }));
            return { data: { hands: [], face: { points } } };
          }),
        )
      : null;
    video.pause();
    if (stream)
      for (const track of stream.getVideoTracks()) track.enabled = false;
    hold(false);
    rewind();
    updateTake();
  };
  $("scrub").oninput = () => {
    if (!take.playing) return;
    const seconds = +$("scrub").value;
    pause(true);
    rewind();
    let frame;
    while ((frame = take.read(seconds))) {
      if (frame.epoch !== lastOverlay?.epoch) resetTravel(true);
      processFrame(frame, false);
    }
    t = seconds;
    pose = { ...tracked };
    rig.reset(pose, settings);
    drawOverlay(lastOverlay);
    updateTime();
    $("clock").textContent = "00:" + (t % 60).toFixed(1).padStart(4, "0");
  };
  $("record").onclick = () => {
    if (take.recording) return loopTake();
    take.recording = true;
    updateTake();
  };
  $("speed").onclick = () => {
    slow = !slow;
    $("speed").setAttribute("aria-pressed", slow);
  };
  $("clearTake").onclick = () => {
    const resume = take.playing;
    clearTake();
    if (resume) {
      resetTravel();
      portrait = null;
      switchCount = 0;
      tracked = { ...rest };
      lastGood = -Infinity;
      canvas.width = 1;
      $("signal").textContent = "Resuming…";
      if (stream)
        for (const track of stream.getVideoTracks()) track.enabled = true;
      hold(false);
    }
  };
  $("reset").onclick = () => {
    rewind();
    if (!take.playing && mode === "file") video.currentTime = sample ? 2 : 0;
    hold(false);
  };
  window.addEventListener("keydown", (e) => {
    if (e.code === "Space" && !["INPUT", "BUTTON"].includes(e.target.tagName)) {
      e.preventDefault();
      if (window.kilnfall)
        window.frameElement.dispatchEvent(new Event("kilnfall-play"));
      else pause(!paused);
    }
  });
  const graph = $("graph"),
    ctx = graph.getContext("2d"),
    history = new Array(120).fill(0);
  let prev = performance.now(),
    carry = 0,
    frames = 0,
    start = prev,
    next = 0,
    peak = 0;
  if (mode === "demo") choose(preset);
  function tick(now) {
    const elapsed = Math.min(0.08, (now - prev) / 1000) * (slow ? 0.5 : 1);
    prev = now;
    $("recompute").disabled = !!seekPending || video.seeking;
    if (paused && seekPending && !video.seeking) detect(now, true);
    if (!paused) {
      if (rig.tracking !== (mode !== "demo")) {
        rig.setTracking(mode !== "demo");
        view.sourceChanged();
        view.feet.reset();
        pose = { ...rest };
      }
      if (!held && !take.playing) detect(now);
      carry += elapsed;
      const reachDrive = {},
        uncertainty = {},
        gains = {};
      const adapt = manual || mode === "demo" ? 0 : settings.adapt / 100;
      let refresh = true;
      while (carry >= dt) {
        if (take.playing && !held) {
          if (t >= take.duration + 1 / 30) {
            rewind();
            refresh = true;
          }
          let frame;
          while ((frame = take.read(t))) {
            if (frame.epoch !== lastOverlay?.epoch) resetTravel(true);
            processFrame(frame);
            refresh = true;
          }
        }
        if (refresh) {
          for (const key in pose) {
            const reach =
              !manual &&
              mode !== "demo" &&
              /^[LR](lift|sweep|roll|curl)$/.test(key)
                ? (confidence[key[0] + "faceReach"] ?? 0)
                : 0;
            reachDrive[key] = reach;
            const r = response(
              key,
              settings.filter * (1 - 0.55 * reach),
              Math.max(confidence[key] ?? 0, reach),
              adapt,
            );
            uncertainty[key] = r.uncertainty;
            gains[key] = 1 - Math.exp((-dt * 1000) / Math.max(0.1, r.ms));
          }
          for (const side of ["L", "R"])
            uncertainty[side + "raise"] = uncertainty[side + "lift"];
          refresh = false;
        }
        const command =
          manual ||
          (mode === "demo"
            ? (reference?.frame(t) ?? study(preset, t))
            : idle.step(tracked, held ? 0 : dt, supportedPortrait()));
        for (const n in pose) {
          const maxStep =
            (["squat", "turn", "lean", "bend", "pelvisRoll"].includes(n)
              ? 230
              : 620) * dt;
          const delta = command[n] - pose[n];
          // Reacquisition, looping and portrait mode can change the revolution count.
          pose[n] += Math.max(
            -maxStep,
            Math.min(
              maxStep,
              (n === "pelvisYaw" ? wrapDegrees(delta) : delta) * gains[n],
            ),
          );
        }
        rig.target(pose, settings);
        rig.step(
          settings.strength / 100,
          settings.damping / 100,
          uncertainty,
          supportedPortrait(),
          reachDrive,
        );
        peak = Math.max(peak, rig.effort);
        if (!held) t += dt;
        carry -= dt;
      }
      if (now > next) {
        next = now + 60;
        if (take.playing) updateTime();
        $("clock").textContent =
          String(Math.floor(t / 60)).padStart(2, "0") +
          ":" +
          (t % 60).toFixed(1).padStart(4, "0");
        $("drive").textContent = Math.round(peak * 100) + "%";
        $("contacts").textContent = rig.data.ncon;
        history.shift();
        history.push(peak);
        peak = 0;
        ctx.clearRect(0, 0, graph.width, graph.height);
        ctx.beginPath();
        history.forEach((h, i) =>
          ctx.lineTo((i * graph.width) / 119, 90 - h * 86),
        );
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#df4326";
        ctx.stroke();
      }
    }
    const close = mode !== "demo" && !!portrait;
    const enabled = mode !== "demo" && !close && $("travel").checked;
    $("travelInfo").hidden = !enabled;
    $("travel").disabled = close;
    $("travel").parentElement.hidden = close;
    $("trails").parentElement.hidden = close;
    const mirror = $("mirror").checked;
    const motion = enabled
      ? travel.offset(mirror, +$("depth").value / 100)
      : { x: 0, z: 0 };
    motion.contact =
      mode !== "demo" &&
      !close &&
      lastOverlay &&
      (held ||
        paused ||
        (take.playing ? lastOverlay.time : now) - lastGood < 500)
        ? travel.contact(mirror)
        : null;
    motion.support =
      enabled &&
      lastOverlay &&
      (held ||
        paused ||
        (take.playing ? lastOverlay.time : now) - lastGood < 500)
        ? travel.support(mirror, lastOverlay.aspect, view.feet.states)
        : null;
    $("portraitControls").hidden = !close;
    motion.steady = supportedPortrait() || (mode === "demo" && lab.inspect);
    motion.portrait = close;
    motion.upperBody =
      close &&
      lastOverlay?.image
        ?.slice(23, 25)
        .every((v) => v.visibility > 0.6 && v.y < 1);

    motion.depth = +$("depth").value / 100;
    motion.revision = revision;
    motion.held = held || paused;
    motion.trails = !close && mode !== "demo" && $("trails").checked;
    if ($("character").value !== "soma" || lab.inspect)
      motion.lab = lab.draw(pose, mode === "demo", mirror, now);
    if (mode !== "demo" && !manual) idle.applyFace(motion.lab);
    const cameraReplay = take.playing && mode === "camera";
    const usePlane = mode !== "demo" && layer.value !== "off" && !cameraReplay;
    showSource(usePlane);
    const image = take.playing ? reviewVideo : video;
    if (usePlane && image.videoWidth) {
      motion.reference = {
        video: image,
        session,
        mirror,
        data: seekPending ? null : lastOverlay,
        awaitingRoot:
          !paused &&
          enabled &&
          !travel.positioned &&
          [23, 24].every(
            (i) =>
              lastOverlay?.image?.[i]?.visibility > 0.55 &&
              lastOverlay.image[i].y < 1,
          ),
        crop: sample ? crop() : [0, 0, image.videoWidth, image.videoHeight],
        layer: layer.value,
        opacity: +$("referenceOpacity").value / 100,
        worldOpacity: +$("worldOpacity").value / 100,
        landmarks: $("referenceDots").checked,
        skeleton: $("referenceBones").checked,
        mode: $("referenceMode").value,
        calibration,
        paused,
        scale: +$("planeScale").value / 100,
        x: +$("planeX").value / 100,
        y: +$("planeY").value / 100,
      };
    }
    motion.capture = capture;
    view.draw(pose, paused ? 0 : elapsed, motion);
    const readout = travel.calibrated
      ? "X " + motion.x.toFixed(2) + " · Z " + motion.z.toFixed(2) + " m"
      : "Finding origin…";
    if (enabled && $("distance").textContent !== readout)
      $("distance").textContent = readout;
    $("zero").disabled = !travel.calibrated;
    const feedback = $("feedback");
    const notes = {
      Feet: rig.tracking
        ? (motion.contact &&
          settings.jump &&
          motion.contact.phase !== "Grounded"
            ? motion.contact.phase +
              " · " +
              Math.round(motion.contact.height * settings.jump) +
              " cm · "
            : "") +
          (settings.plant
            ? ["Left", "Right"]
                .map(
                  (name, i) =>
                    name +
                    (view.feet.states[i].locked
                      ? " locked · " + view.feet.states[i].type
                      : " free"),
                )
                .join(" · ")
            : "Foot lock off")
        : "Studies use fixed feet. Try a video or camera to tune foot lock.",
      Face:
        $("character").value !== "soma"
          ? mode === "demo" && preset === "Expressions"
            ? "Preview · smile, blink, gaze and lips"
            : lastOverlay?.face
              ? "51 expression channels"
              : "Use Camera or Video with your face in view."
          : "Select SOMA Human or Iris above the stage for full facial expressions.",
      Shoulders: "Try Reach to check overhead motion.",
      Hands: rig.tracking
        ? handStates
            .map((v, i) => (i ? "Right" : "Left") + " · " + v)
            .join(" / ")
        : "Try Guard for closed hands or Rest for relaxed fingers.",
    };
    const note = notes[feedback.dataset.group] || "";
    if (note !== feedback.textContent) feedback.textContent = note;
    frames++;
    if (now - start > 800) {
      $("fps").textContent =
        Math.round((frames * 1000) / (now - start)) + " fps";
      frames = 0;
      start = now;
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  // Keep bookmarks from the retired Face Lab in the same framing.
  const legacyFace = initial.get("lab") === "face";
  if (legacyFace) {
    initial.set(
      "character",
      initial.get("human") === "female" ? "female" : "portrait",
    );
    initial.set("focus", "face");
  }
  if (["portrait", "female", "iris"].includes(initial.get("character"))) {
    $("character").value = initial.get("character");
    await $("character").onchange();
  }
  if ([...$("focus").options].some((o) => o.value === initial.get("focus"))) {
    $("focus").value = initial.get("focus");
    $("focus").onchange();
  }
  const clip = new URLSearchParams(location.search).get("clip");
  if (legacyFace) {
    $("compare").value = clip ? "source" : "direct";
    await $("compare").onchange();
    if (!clip) $("expressions").click();
  }
  if (!clip) return;
  if (Object.hasOwn(films, clip)) return source("file", null, clip);
  const studyClip = handStudies.find((r) => r.id === clip);
  if (studyClip) return source("file", null, "", studyClip);
  const change = sourceChange;
  try {
    const entry = (await loadCatalog()).find((r) => r.id === clip && r.media);
    if (change !== sourceChange) return;
    if (entry) await source("file", null, "", entry);
    else notice("Video not found. Choose another video.");
  } catch (e) {
    if (change === sourceChange) notice(e.message);
  }
}
run().catch((e) => {
  console.error(e);
  notice(e.message);
});
