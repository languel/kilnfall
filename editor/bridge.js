import { faceKeys } from "../channels.js";
import { samplePose } from "./motion.js";

// Only a same-origin editor embedding this studio can read its solved pose.
export function studioBridge(params, settings, controls) {
  if (!params.has("embedded") || window.parent === window) return;
  document.documentElement.classList.add("embedded");
  const character = document.getElementById("character");
  const color = document.getElementById("characterColor");
  const api = { ...controls, current: null };
  window.kilnfall = api;
  return (bones, points, morphs, face, coupling, reference) => {
    if (character.disabled) return;
    api.current = {
      character: character.value,
      reference,
      color: color.value,
      sample: samplePose(
        bones,
        points,
        morphs,
        faceKeys.map((k) => face[k] ?? 0),
        settings,
        coupling,
      ),
    };
  };
}
