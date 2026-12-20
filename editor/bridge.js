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
  const video = document.getElementById("file");
  video.title = "Choose a video from ThreeEditor assets";
  video.onclick = () =>
    window.frameElement.dispatchEvent(new Event("kilnfall-assets"));
  const local = document.createElement("button");
  local.className = "link";
  local.textContent = "Local file or ASL studies";
  local.onclick = () => {
    document.getElementById("videoPicker").showModal();
    document.getElementById("aslTab").click();
  };
  api.local = local.onclick;
  api.choose = (id) =>
    document.getElementById(id === "study" ? "demo" : id).click();
  api.setCharacter = async (name) => {
    if (character.disabled || character.value === name) return;
    character.value = name;
    await character.onchange();
  };
  const tools = document.getElementById("motionTools");
  tools.querySelector("summary").textContent = "Tracking";
  const referencePanel = document.createElement("details");
  referencePanel.innerHTML = "<summary>Reference alignment</summary>";
  referencePanel.append(document.getElementById("referenceTools"));
  tools.after(referencePanel);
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
