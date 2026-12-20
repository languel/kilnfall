import { connectSources } from "./sources.js";
import { editorReference } from "./reference.js";
import { actors } from "./actor.js";
import { addTake } from "./motion.js";

const base = () => new URL("/kilnfall/", location.href).href;
const isActor = (o) => o?.userData?.kilnfall?.version === 1;

function install(ctx) {
  const { editor, commands, THREE } = ctx;
  const reference = editorReference(THREE);
  const world = actors(
    editor.scene,
    base(),
    () => editor.signals.selectionAppearanceChanged.dispatch(),
    console.error,
  );
  let actor,
    frame,
    mode,
    record,
    stamp,
    status,
    take,
    raf,
    timer,
    disconnectSources;
  const api = () => frame?.contentWindow?.kilnfall;
  function sync() {
    world.sync();
    if (!actor || !editor.scene.getObjectById(actor.id)) {
      actor = null;
      editor.scene.traverse((o) => {
        if (!actor && isActor(o)) actor = o;
      });
      take = null;
    }
    if (record) {
      record.disabled = !actor;
      stamp.disabled = !actor || !!take;
      record.textContent = take ? "Finish take" : "Record take";
      status.textContent = actor
        ? actor.name +
          " · " +
          actor.userData.kilnfall.takes.length +
          (actor.userData.kilnfall.takes.length === 1 ? " take" : " takes")
        : "Add an actor to capture";
    }
  }
  sync();
  ctx.on("sceneGraphChanged", sync);
  ctx.on("objectChanged", (o) => {
    if (o === actor || o === editor.scene) sync();
  });
  ctx.on("objectSelected", (o) => {
    if (isActor(o) && !take) {
      actor = o;
      sync();
    } else if (o?.userData.runtimeOnly) {
      while (o && !isActor(o)) o = o.parent;
      if (o) editor.select(o);
    }
  });
  function select() {
    if (!actor) {
      const o = new THREE.Group();
      o.name = "Kilnfall";
      o.userData.kilnfall = {
        version: 1,
        color: "#eb492c",
        character: "soma",
        clocks: {},
        takes: [],
      };
      ctx.execute(
        new commands.AddObjectCommand(editor, o),
        "Add Kilnfall actor",
      );
      actor = o;
      sync();
    }
    editor.select(actor);
  }
  function setPose() {
    const current = api()?.current;
    if (!current || !actor || take) return;
    const { character, color, sample } = current;
    editor.animationCommands.animationPause();
    api().pause();
    const command = editor.timeline.withBase(
      () =>
        new commands.SetValueCommand(editor, actor, "userData", {
          ...actor.userData,
          kilnfall: {
            ...actor.userData.kilnfall,
            character,
            color,
            rest: sample.slice(),
          },
        }),
    );
    ctx.execute(command, "Set Kilnfall rest pose");
    mode.value = "timeline";
    sync();
  }
  function finish() {
    const { frames, start, look } = take;
    take = null;
    sync();
    if (frames.length < 2) return;
    const command = editor.timeline.withBase(() => {
      const scene = editor.scene;
      const { data, doc } = addTake(
        THREE,
        actor,
        scene.userData.timeline,
        frames,
        start,
        look,
      );
      return new commands.MultiCmdsCommand(editor, [
        new commands.SetValueCommand(editor, actor, "userData", {
          ...actor.userData,
          kilnfall: data,
        }),
        new commands.SetValueCommand(editor, scene, "userData", {
          ...scene.userData,
          timeline: doc,
        }),
      ]);
    });
    ctx.execute(command, "Record Kilnfall take");
    mode.value = "timeline";
    api()?.pause();
    editor.timeline.seek(start);
    editor.timeline.commands.timelineFrameAll();
    sync();
  }
  function tick(now) {
    raf = requestAnimationFrame(tick);
    const current = api()?.current;
    if (take && now - take.zero >= 12000) finish();
    if (take && current) {
      const at = (now - take.zero) / 1000;
      if (take.look.character !== current.character) finish();
      else if (
        !take.frames.length ||
        at - take.frames.at(-1).at >= 1 / 30 - 0.001
      ) {
        take.frames.push({
          at,
          sample: current.sample.map((v) => +v.toFixed(5)),
        });
        status.textContent = "Recording · " + at.toFixed(1) + " / 12 s";
      }
    }
    reference.update(
      actor,
      mode?.value === "timeline" ? null : current?.reference,
    );
    world.draw(mode?.value === "timeline" ? null : actor, current);
  }
  raf = requestAnimationFrame(tick);
  ctx.on("timelinePlaybackStarted", () => {
    if (!mode || take) return;
    if (mode.value === "live" && actor?.userData.kilnfall.rest) {
      mode.value = "timeline";
      api()?.pause();
    }
  });
  function seek() {
    clearTimeout(timer);
    if (mode?.value === "source" && !editor.timeline.playing)
      timer = setTimeout(() => api()?.seek(editor.timeline.time), 60);
    if (mode?.value === "timeline") world.draw();
  }
  ctx.on("timelineFrameChanged", seek);
  const panel = ctx.addPanel({
    id: "capture",
    title: "Performance capture",
    tab: "Kilnfall",
    width: 316,
    render(el) {
      el.innerHTML = `<dialog open style="display:block;position:static;margin:0;padding:0;border:0;width:100%;max-width:none;max-height:none;color:inherit;background:inherit">
      <div style="display:flex;gap:4px;padding:6px 0">
        <select aria-label="Actor driver" style="flex:1;min-width:0"><option value="live">Live</option><option value="timeline">Timeline</option><option value="source">Scrub video</option></select>
        <button>Record take</button><button>Expand</button>
      </div>
      <div style="display:flex;gap:4px;margin-bottom:6px">
        <button style="flex:1" title="Select or create the scene actor"></button>
        <button title="Save the current studio pose on the actor. Timeline clips take precedence.">Set rest pose</button>
      </div>
      <button style="width:100%;margin-bottom:6px" title="Choose from Project, My assets or Médiathèque, or drop a video asset here">Browse assets · Médiathèque</button>
      <iframe title="Kilnfall studio" allow="camera; fullscreen" style="display:block;border:0;width:100%;height:clamp(300px,55vh,640px)"></iframe>
    </dialog>`;
      const dialog = el.firstElementChild;
      frame = dialog.querySelector("iframe");
      frame.src = base() + "?embedded=1";
      mode = dialog.querySelector("select");
      if (actor?.userData.kilnfall.rest) mode.value = "timeline";
      let expand, browse;
      [record, expand, status, stamp, browse] =
        dialog.querySelectorAll("button");
      status.onclick = select;
      stamp.onclick = setPose;
      record.title = "Start a take at the editor playhead, up to 12 seconds.";
      mode.title =
        "Drive the actor from the studio, recorded clips, or paused source video at the playhead.";
      mode.onchange = () => {
        if (take) mode.value = "live";
        if (mode.value === "timeline") api()?.pause();
        else {
          editor.animationCommands.animationPause();
          if (mode.value === "live") api()?.resume();
        }
        seek();
      };
      record.onclick = () => {
        if (take) return finish();
        const look = api()?.current;
        if (!look) {
          status.textContent = "Waiting for the first pose";
          return;
        }
        editor.animationCommands.animationPause();
        mode.value = "live";
        api()?.resume();
        take = {
          frames: [{ at: 0, sample: look.sample.slice() }],
          start: editor.timeline.time,
          zero: performance.now(),
          look: { character: look.character, color: look.color },
        };
        sync();
      };
      function resize(big) {
        dialog.close();
        Object.assign(dialog.style, {
          position: big ? "fixed" : "static",
          margin: big ? "auto" : "0",
          width: big ? "96vw" : "100%",
          background: big ? "#25282c" : "inherit",
        });
        frame.style.height = big
          ? "calc(96vh - 110px)"
          : "clamp(300px,55vh,640px)";
        expand.textContent = big ? "Dock" : "Expand";
        if (big) dialog.showModal();
        else dialog.open = true;
      }
      disconnectSources = connectSources(editor, frame, browse, () => {
        if (take) finish();
        clearTimeout(timer);
        mode.value = "live";
        editor.animationCommands.animationPause();
      });
      frame.addEventListener("kilnfall-assets", () => {
        if (dialog.matches(":modal")) resize(false);
      });
      expand.onclick = () => resize(!dialog.matches(":modal"));
      dialog.oncancel = (e) => {
        e.preventDefault();
        resize(false);
      };
      sync();
    },
  });
  ctx.addBadge({
    id: "actor",
    title: "Kilnfall actor",
    glyph: "K",
    match: isActor,
  });
  ctx.addToolbarButton({
    id: "studio",
    title: "Kilnfall",
    glyph: "K",
    run: () => panel.open(),
  });
  ctx.addCommand({
    id: "capture",
    label: "Kilnfall performance capture",
    run: () => panel.open(),
  });
  const opening = setTimeout(() => {
    if (
      actor &&
      editor.viewportShading === "solid" &&
      location.hash.includes("/project/app.json")
    )
      editor.setViewportShading("preview");
    panel.open();
  }, 0);
  return () => {
    clearTimeout(opening);
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    disconnectSources?.();
    api()?.stop();
    frame?.remove();
    reference.dispose();
    world.dispose();
  };
}
export default {
  id: "languel.kilnfall",
  name: "Kilnfall",
  description: "Capture and replay SOMA performances",
  version: "0.1.0",
  editor: install,
  runtime({ scene }) {
    const world = actors(scene, base(), () => {}, console.error);
    const update = () => world.draw();
    update();
    return { update, seek: update, dispose: world.dispose };
  },
};
