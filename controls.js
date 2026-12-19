// Controls use display units. Keep these defaults in sync with the reset button.
const groups = {
  Motion: [
    [
      "hipTilt",
      "Pelvic tilt",
      0,
      100,
      100,
      "%",
      "Share side bends with the pelvis when both hips are visible. Zero keeps the hip line level.",
    ],
    [
      "adapt",
      "Confidence response",
      0,
      100,
      85,
      "%",
      "Weak joints get extra smoothing, more damping and softer drive. Set to zero for fixed response. Hand and wrist fusion stays active.",
    ],
    [
      "expression",
      "Facial expression",
      0,
      170,
      105,
      "%",
      "Scales jaw opening, smile, lip rounding, eyelids and brows. Head rotation stays independent.",
    ],
    [
      "strength",
      "Drive strength",
      35,
      160,
      100,
      "%",
      "How strongly each joint pulls toward its target, up to its torque limit.",
    ],
    [
      "damping",
      "Damping",
      50,
      180,
      100,
      "%",
      "Resists joint speed. Increase to reduce bounce. This does not change joint limits.",
    ],
    [
      "filter",
      "Input smoothing",
      0,
      320,
      70,
      " ms",
      "Smooths landmark jitter before physics. Longer times add delay.",
    ],
  ],
  Feet: [
    [
      "jump",
      "Jump height",
      0,
      140,
      100,
      "%",
      "Scale lift when the torso and both feet rise together. Zero keeps the lowest foot grounded.",
    ],
    [
      "pushOff",
      "Early release",
      0,
      100,
      100,
      "%",
      "Release a planted foot when the ankle, heel and toes rise together. Lower if noisy landmarks cause sliding.",
    ],
    [
      "plant",
      "Foot lock",
      0,
      100,
      82,
      "%",
      "Holds a slow foot near its landing point. Reduce for shuffles. Applies to video and camera.",
    ],
    [
      "ground",
      "Contact height",
      1,
      10,
      4,
      " cm",
      "How close to the floor the heel or forefoot must be to plant. Raise for noisy tracking.",
    ],
    [
      "release",
      "Step release",
      3,
      24,
      12,
      " cm",
      "How far a planted foot can drift before the lock lets go. Lower for fast steps.",
    ],
    [
      "footTurn",
      "Foot rotation",
      0,
      100,
      65,
      "%",
      "Follows the heel-to-toe direction during turns. Reduce if the feet swivel.",
    ],
    [
      "heelLift",
      "Heel lift",
      0,
      120,
      100,
      "%",
      "Roll onto the ball of the foot as the heel rises. Lower for flat steps or noisy toes. Zero keeps the sole level.",
    ],
  ],
  Hands: [
    [
      "detail",
      "Joint detail",
      0,
      100,
      100,
      "%",
      "Follow each MediaPipe knuckle, fingertip and thumb angle independently. Lower to blend toward a single curl per finger. Weak detections fall back automatically.",
    ],
    [
      "gesture",
      "Gesture influence",
      0,
      100,
      100,
      "%",
      "Blends the captured hand into its resting pose. Missing detections keep the last reliable gesture.",
    ],
    [
      "relax",
      "Resting curl",
      0,
      100,
      28,
      "%",
      "Base finger bend when the hand is hidden. Raise for a looser fist, lower for open fingers.",
    ],
    [
      "fan",
      "Finger spread",
      0,
      100,
      40,
      "%",
      "Separates open fingers. Spread decreases automatically as fingers close.",
    ],
    [
      "faceReach",
      "Face contact",
      0,
      100,
      100,
      "%",
      "Let reliable fingertips guide the shoulder and elbow toward the matching facial feature. Lower if hands pass in front of the face without touching.",
    ],
    [
      "pairing",
      "Fingertip contact",
      0,
      100,
      100,
      "%",
      "Guide both arms when tracked fingertips meet in the image. Lower if separate hands overlap from the camera’s viewpoint.",
    ],
    [
      "separation",
      "Finger separation",
      0,
      100,
      100,
      "%",
      "Separate fingers and steer wrists away from body contact. Lower for tighter pinches. Joint limits stay active.",
    ],
    [
      "wrist",
      "Wrist follow",
      0,
      100,
      60,
      "%",
      "How closely palm direction follows the source relative to the forearm. Limited to avoid wrist flips.",
    ],
  ],
  Face: [
    [
      "eyes",
      "Eyes and brows",
      0,
      180,
      110,
      "%",
      "SOMA Human and Iris. Adjust eyelid closure, squints, eye widening and independent brow movement.",
    ],
    [
      "gaze",
      "Gaze",
      0,
      170,
      85,
      "%",
      "SOMA Human and Iris. Scales eye direction estimated from the face model. Lower to steady the gaze.",
    ],
    [
      "mouth",
      "Mouth and cheeks",
      0,
      180,
      105,
      "%",
      "SOMA Human and Iris. Adjust the jaw, lips, cheeks and nose. The overall Facial expression control applies first.",
    ],
  ],
  Shoulders: [
    [
      "deltoid",
      "Shoulder contour",
      0,
      125,
      100,
      "%",
      "Restores volume over the shoulder as the arm lifts on SOMA and SOMA Human. Set to zero to see the original surface. Joint motion stays the same.",
    ],
    [
      "reach",
      "Arm elevation",
      95,
      178,
      160,
      "°",
      "Upper target for the arm measured from hanging down. Lower it if the hand reaches too far overhead.",
    ],
    [
      "shrug",
      "Collarbone lift",
      0,
      25,
      17,
      "°",
      "Maximum collarbone tilt during a high reach. Increase to share more of the lift with the shoulder girdle.",
    ],
    [
      "guard",
      "Twist protection",
      0,
      100,
      85,
      "%",
      "Narrows upper arm twist and steers the elbow forward near overhead poses, where tracking is ambiguous.",
    ],
  ],
};
export const settings = Object.fromEntries(
  Object.values(groups)
    .flat()
    .map(([key, , , , value]) => [key, value]),
);
export function initControls() {
  const $ = (id) => document.getElementById(id);
  const tabs = $("controlTabs"),
    controls = $("sliders");
  const tip = $("tip");
  function help(el, text) {
    const show = () => {
      tip.textContent = text;
      tip.hidden = false;
      const r = el.getBoundingClientRect();
      tip.style.left =
        Math.max(8, Math.min(innerWidth - tip.offsetWidth - 10, r.left)) + "px";
      tip.style.top =
        (r.top > tip.offsetHeight + 12
          ? r.top - tip.offsetHeight - 7
          : r.bottom + 7) + "px";
    };
    const hide = () => (tip.hidden = true);
    el.addEventListener("mouseenter", show);
    el.addEventListener("mouseleave", hide);
    el.addEventListener("focus", show);
    el.addEventListener("blur", hide);
    el.tabIndex = 0;
  }
  document.addEventListener("scroll", () => (tip.hidden = true), true);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") tip.hidden = true;
  });
  for (const [name, items] of Object.entries(groups)) {
    const b = document.createElement("button"),
      panel = document.createElement("div");
    b.textContent = name;
    tabs.append(b);
    controls.append(panel);
    panel.hidden = true;
    b.onclick = () => {
      tip.hidden = true;
      for (const el of tabs.children) {
        el.classList.toggle("on", el === b);
        el.setAttribute("aria-pressed", el === b);
      }
      for (const el of controls.children) el.hidden = el !== panel;
      $("feedback").dataset.group = name;
    };
    for (const [key, title, min, max, value, unit, desc] of items) {
      const label = document.createElement("label"),
        input = document.createElement("input");
      label.htmlFor = key;
      label.innerHTML = "<span>" + title + "</span><output></output>";
      help(label, desc);
      input.type = "range";
      input.min = min;
      input.max = max;
      input.defaultValue = value;
      input.id = key;
      input.setAttribute("aria-label", title);
      input.setAttribute("aria-description", desc);
      input.oninput = () => {
        settings[key] = +input.value;
        label.lastChild.textContent = input.value + unit;
        input.style.setProperty(
          "--at",
          ((input.value - min) / (max - min)) * 100 + "%",
        );
      };
      panel.append(label, input);
      input.oninput();
    }
  }
  tabs.firstChild.click();
  help(
    $("handsMode").parentElement,
    "Auto searches the whole frame for weak or crossed wrists and crops around small, visible hands. Body only uses rough pose cues instead of detailed fingers.",
  );
  help(
    $("faceMode").parentElement,
    "Auto skips tiny faces. Always tries every frame. GNM Edge refines face landmarks with the local Python service. Off keeps basic head movement from the body model.",
  );
  $("defaults").onclick = () =>
    controls.querySelectorAll("input").forEach((el) => {
      el.value = el.defaultValue;
      el.oninput();
    });
  for (const el of [$("elbows").parentElement, $("weights")]) {
    help(el, el.title);
    el.removeAttribute("title");
  }
  help(
    $("travel").parentElement,
    "Move across the floor from the first reliable pose. Turn off to stay in place. Camera motion can look like travel.",
  );
  help(
    $("depth").previousElementSibling,
    "Scales forward and backward travel inferred from body size. Set to zero for lateral travel only.",
  );
  help(
    $("trails").parentElement,
    "Compare recent ankle paths in the video and on the floor. Teal is the puppet’s left, purple its right.",
  );
  help(
    $("mirror").parentElement,
    "Flips the preview and swaps left and right tracking.",
  );
  for (const [id, desc] of Object.entries({
    drive: "Largest commanded joint torque as a fraction of its limit.",
    contacts:
      "Contact points between collision shapes on the body. Floor locks are separate.",
    rate: "Fixed simulation steps per second of simulated time.",
    fps: "Frames rendered per second, independent of tracking speed.",
  }))
    help($(id).parentElement, desc);
}
