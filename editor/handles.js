import { Vector3, Quaternion, Plane, Raycaster } from "three";
import { move, rotate, joints } from "./pose.js";

export function handles(editor, ui, save) {
  const layer = document.createElement("div");
  layer.style.cssText =
    "position:fixed;pointer-events:none;z-index:4;overflow:hidden";
  document.body.append(layer);
  ui.innerHTML = `<div style="display:flex;gap:4px"><select aria-label="Pose joint" style="flex:1"></select><button>Key pose</button></div>
    <div style="display:flex;gap:3px;margin:5px 0"></div>
    <div style="line-height:1.35;margin-bottom:7px">Drag a joint to key a pose. Alt drags in depth. Esc cancels.</div>`;
  const select = ui.querySelector("select");
  const dots = new Map();
  let actor, look, draft, drag;
  const point = (i) => new Vector3().fromArray(look.sample, i * 7);
  function end(commit) {
    const next = draft;
    draft = drag = null;
    if (commit && next) save(next);
  }
  function down(e, i) {
    e.preventDefault();
    e.stopPropagation();
    select.value = String(i);
    const camera = editor.viewportCamera;
    const origin = actor.localToWorld(point(i));
    const normal = camera.getWorldDirection(new Vector3());
    const plane = new Plane().setFromNormalAndCoplanarPoint(normal, origin);
    const rect = layer.getBoundingClientRect();
    const project = (x, y) => {
      const ray = new Raycaster();
      ray.setFromCamera(
        {
          x: (2 * (x - rect.left)) / rect.width - 1,
          y: 1 - (2 * (y - rect.top)) / rect.height,
        },
        camera,
      );
      return ray.ray.intersectPlane(plane, new Vector3());
    };
    const start = project(e.clientX, e.clientY);
    const base = look;
    drag = (ev) => {
      const delta = ev.altKey
        ? normal.clone().multiplyScalar((ev.clientY - e.clientY) * 0.003)
        : project(ev.clientX, ev.clientY).sub(start);
      draft = {
        ...base,
        sample: move(
          base.sample,
          i,
          actor.worldToLocal(origin.clone().add(delta)),
        ),
      };
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  for (const [id, name] of Object.entries(joints)) {
    const i = Number(id);
    select.add(new Option(name, id));
    const dot = document.createElement("button");
    dot.title = name;
    dot.setAttribute("aria-label", "Pose " + name);
    dot.style.cssText =
      "position:absolute;transform:translate(-50%,-50%);width:14px;height:14px;min-width:0;padding:0;border-radius:50%;border:2px solid white;box-shadow:0 1px 5px #0009;pointer-events:auto;cursor:grab;touch-action:none";
    dot.onpointerdown = (e) => down(e, i);
    dot.onpointermove = (e) => {
      if (dot.hasPointerCapture(e.pointerId)) drag?.(e);
    };
    dot.onpointerup = () => end(true);
    dot.onpointercancel = () => end(false);
    layer.append(dot);
    dots.set(i, dot);
  }
  select.value = "14";
  ui.querySelector("button").onclick = () => {
    if (look) save(look);
  };
  for (const axis of ["x", "y", "z"])
    for (const sign of [-1, 1]) {
      const btn = document.createElement("button");
      btn.textContent = axis.toUpperCase() + (sign === 1 ? "+" : "−");
      btn.title = "Rotate 5° locally, Shift for 1°";
      btn.style.flex = "1";
      btn.onclick = (e) => {
        if (!look) return;
        const i = Number(select.value),
          sample = look.sample.slice();
        const direction = new Vector3();
        direction[axis] = 1;
        direction.applyQuaternion(
          new Quaternion().fromArray(sample, i * 7 + 3),
        );
        rotate(
          sample,
          i,
          new Quaternion().setFromAxisAngle(
            direction,
            (sign * (e.shiftKey ? 1 : 5) * Math.PI) / 180,
          ),
        );
        save({ ...look, sample });
      };
      ui.children[1].append(btn);
    }
  function escape(e) {
    if (e.key === "Escape" && drag) {
      e.stopImmediatePropagation();
      end(false);
    }
  }
  window.addEventListener("keydown", escape, true);
  function update(o, current) {
    const canvas = document.querySelector("#viewport > canvas[data-engine]");
    const active = o && current && canvas && !editor.timeline.playing;
    ui.hidden = layer.hidden = !active;
    if (actor !== o || !active) end(false);
    actor = o;
    if (!active) return;
    look = draft ?? current;
    const r = canvas.getBoundingClientRect();
    Object.assign(layer.style, {
      left: r.left + "px",
      top: r.top + "px",
      width: r.width + "px",
      height: r.height + "px",
    });
    for (const [i, dot] of dots) {
      const v = actor.localToWorld(point(i)).project(editor.viewportCamera);
      dot.hidden = Math.abs(v.z) > 1;
      dot.style.left = (v.x + 1) * 50 + "%";
      dot.style.top = (1 - v.y) * 50 + "%";
      dot.style.background = i === Number(select.value) ? "#f15430" : "#187883";
    }
    return look;
  }
  return {
    update,
    dispose() {
      layer.remove();
      window.removeEventListener("keydown", escape, true);
    },
  };
}
