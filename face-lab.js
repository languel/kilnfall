import { channels, morphWeight } from "./channels.js";
import {
  measureFace,
  neutralReference,
  faceFilter,
  orientScores,
  refine,
} from "./face-solve.js";
import { headAngles, liveLinkCSV } from "./live-link.js";
import { settings } from "./controls.js";

const $ = (id) => document.getElementById(id);
const controls = () => ({
  gnm: +$("gnmWeight").value / 100,
  corrections: +$("corrections").value / 100,
  geometry: +$("landmarkMix").value / 100,
  coupling: +$("coupling").value / 100,
});
const poseScores = (scores) =>
  Object.fromEntries(channels.map((k) => ["face_" + k, scores[k]]));
const scaled = (scores) => {
  const p = poseScores(scores);
  return Object.fromEntries(
    channels.map((k) => [k, morphWeight(p, k, settings)]),
  );
};

// Recompute from stored samples, including paused frames and take exports.
// Never blend a new weight into an already blended measurement.
function remeasure(data, gnm = 0.85) {
  if (!data.face) return;
  if (data.measurement && (!data.face.gnm || data.gnmWeight === gnm)) return;
  data.measurement = measureFace(data, gnm);
  data.gnmWeight = gnm;
}
export function renderCurves(frames, neutral, options, mirror) {
  const step = faceFilter();
  let head = [0, 0, 0];
  return frames.map(({ data, at }) => {
    const frame = { ...data, time: at * 1000 };
    remeasure(frame, options.gnm);
    const pair = step(frame, neutral, options);
    if (data.face) head = headAngles(data.face.matrix, mirror);
    return {
      at,
      head,
      visible: !!data.face,
      quality: data.measurement?.quality ?? 0,
      raw: orientScores(pair.raw, mirror),
      scores: scaled(orientScores(pair.solved, mirror)),
    };
  });
}

function download(name, mime, content) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  link.download = name;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function labSession(take) {
  let calibration = [],
    neutral = null,
    step = faceFilter(),
    recent = [],
    pair,
    latest,
    updated = -Infinity;
  const state = {
    active: false,
    inspect: false,
    comparing: false,
    measure(data) {
      remeasure(data, controls().gnm);
    },
    get blinks() {
      if (!pair) return {};
      const { eyeBlinkLeft, eyeBlinkRight } = pair.solved;
      return { eyeBlinkLeft, eyeBlinkRight };
    },
    get neutral() {
      return neutral?.scores;
    },
    reset(clear = false) {
      step = faceFilter();
      pair = latest = null;
      recent = [];
      if (clear) {
        neutral = null;
        calibration = [];
      }
      refresh();
    },
    frame(data) {
      state.measure(data);
      if (take.playing)
        data = { ...data, time: take.frames[take.cursor - 1].at * 1000 };
      latest = data;
      recent.push(data);
      recent = recent.filter((f) => data.time - f.time <= 340).slice(-12);
      pair = step(data, neutral, controls());
      $("neutral").disabled = !neutral && !(data.measurement?.quality > 0.36);
      $("faceQuality").textContent = data.measurement
        ? (data.face.gnm ?? data.face.mesh).length / 3 +
          " points · " +
          Math.round(data.measurement.pixels) +
          " px eye span"
        : "Waiting for face";
    },
    draw(pose, demo, mirror, now) {
      if (
        !state.active &&
        !$("studioSolve").checked &&
        (!state.comparing || $("compare").value === "single")
      )
        return null;
      let raw, solved;
      if (demo) {
        raw = Object.fromEntries(channels.map((k) => [k, pose["face_" + k]]));
        solved = refine(
          raw,
          null,
          null,
          0,
          controls().coupling * controls().corrections,
        );
      } else if (pair) {
        raw = orientScores(pair.raw, mirror);
        solved = orientScores(pair.solved, mirror);
      } else {
        raw = solved = orientScores({}, false);
      }
      if (state.inspect && now - updated > 55) {
        updated = now;
        for (const bar of document.querySelectorAll("#meterList [data-key]")) {
          const key = bar.dataset.key;
          bar.querySelector("i").style.width = 100 * raw[key] + "%";
          bar.querySelector("b").style.width = 100 * solved[key] + "%";
          bar.querySelector("output").textContent =
            Math.round(100 * solved[key]) + "%";
        }
      }
      return {
        coupling: controls().coupling * controls().corrections,
        mode: state.comparing ? $("compare").value : "studio",
        raw: poseScores(raw),
        solved: poseScores(solved),
      };
    },
    refresh,
  };
  function rebuild() {
    step = faceFilter();
    const options = controls();
    if (take.playing) {
      for (let i = 0; i < take.cursor; i++) {
        const { data, at } = take.frames[i];
        remeasure(data, options.gnm);

        pair = step({ ...data, time: at * 1000 }, neutral, options);
      }
    } else {
      for (const data of recent) pair = step(data, neutral, options);
    }
  }
  function refresh() {
    $("neutral").textContent = neutral
      ? "Reset neutral face"
      : "Set neutral face";
    $("calibration").textContent = neutral
      ? "Calibrated · " +
        neutral.count +
        (neutral.count === 1 ? " frame" : " frames")
      : "Default proportions";
    const hasTake = take.playing && take.frames.some((f) => f.data.face);
    $("csv").disabled = $("jsonTake").disabled = !hasTake;
    $("exportNote").textContent = hasTake
      ? "60 fps CSV · original timestamps in JSON"
      : "Record and loop a face to export.";
  }
  $("neutral").onclick = () => {
    calibration = neutral ? [] : recent.slice();
    neutral = neutralReference(calibration);
    rebuild();
    refresh();
  };
  for (const id of ["gnmWeight", "corrections", "landmarkMix", "coupling"]) {
    const input = $(id);
    input.oninput = () => {
      $(id + "Value").textContent = input.value + "%";
      input.style.setProperty("--at", input.value + "%");
      if (id === "gnmWeight" && latest) {
        const gnm = controls().gnm;
        for (const frame of [...calibration, ...recent]) remeasure(frame, gnm);
        if (neutral) neutral = neutralReference(calibration);
      }
      if (latest) rebuild();
    };
    input.oninput();
  }
  function exportTake(json) {
    const mirror = $("mirror").checked;
    const frames = renderCurves(take.frames, neutral, controls(), mirror);
    if (json) {
      const recording = {
        version: 1,
        mirror,
        sourceSpace:
          "Raw unmirrored MediaPipe xyz, normalized by image width, height, width",
        headSpace: "yaw, pitch, roll in radians",
        neutral,
        options: controls(),
        gains: Object.fromEntries(
          ["eyes", "gaze", "mouth", "expression"].map((k) => [k, settings[k]]),
        ),
        frames: frames.map((f, i) => {
          const { face, height, aspect } = take.frames[i].data;
          return {
            ...f,
            mediaTime: take.frames[i].data.mediaTime,
            height,
            aspect,
            landmarks: face ? Array.from(face.mesh) : null,
            sourceScores: face?.scores ?? null,
            matrix: face ? Array.from(face.matrix) : null,
          };
        }),
      };
      download(
        "Kilnfall-face.json",
        "application/json",
        JSON.stringify(recording),
      );
    } else download("Kilnfall.csv", "text/csv", liveLinkCSV(frames));
  }
  $("csv").onclick = () => exportTake(false);
  $("jsonTake").onclick = () => exportTake(true);
  for (const [key, label] of Object.entries({
    browInnerUp: "Brow lift",
    eyeBlinkLeft: "Blink L",
    eyeBlinkRight: "Blink R",
    cheekSquintLeft: "Cheek L",
    mouthSmileLeft: "Smile L",
    mouthSmileRight: "Smile R",
    mouthPucker: "Pucker",
    jawOpen: "Jaw",
  })) {
    const row = document.createElement("div");
    row.dataset.key = key;
    row.innerHTML =
      "<span>" + label + "</span><div><i></i><b></b></div><output>0%</output>";
    $("meterList").append(row);
  }
  refresh();
  return state;
}
