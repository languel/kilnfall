import { mapping, properties, setActor } from "./mapping.js";
import { handles } from "./handles.js";
import { keyPose, poseAt } from "./pose.js";
import { transport } from "./transport.js";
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
    follow,
    poseTools,
    poseSeed,
    lastDrawnSource,
    sources,
    mapper;
  properties(ctx, isActor);
  const api = () => frame?.contentWindow?.kilnfall;
  function sync() {
    world.sync();
    if (!isActor(actor) || !editor.scene.getObjectById(actor.id)) {
      actor = null;
      editor.scene.traverse((o) => {
        if (!actor && isActor(o)) actor = o;
      });
      take = null;
    }
    mapper?.refresh();
    if (record) {
      record.disabled = !actor;
      stamp.disabled = !actor || !!take;
      record.textContent = take ? "Finish take" : "Record take";
      status.textContent = actor
        ? "Select actor · " +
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
      poseSeed = null;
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
      poseSeed = null;
      sync();
    }
    editor.select(actor);
  }
  function saveKey(look) {
    const scene = editor.scene;
    const time = editor.timeline.time;
    const command = editor.timeline.withBase(() => {
      const { data, doc } = keyPose(
        THREE,
        actor,
        scene.userData.timeline ?? { fps: 30, clips: [] },
        time,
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
    poseSeed = null;
    ctx.execute(command, "Key Kilnfall pose");
    editor.timeline.seek(time);
  }
  function setPose() {
    const current =
      mode.value === "live"
        ? api()?.current
        : (poseSeed ?? poseAt(actor.userData.kilnfall) ?? api()?.current);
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
    editor.animationCommands.animationPause();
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
  function tick() {
    raf = requestAnimationFrame(tick);
    mapper?.restore();
    follow?.();
    const data = actor?.userData.kilnfall;
    if (data) api()?.setCharacter(data.appearance?.character ?? data.character);
    const current = api()?.current;
    if (take && current) {
      const at = editor.timeline.time - take.start;
      if (
        !editor.timeline.playing ||
        at >= 12 ||
        at < take.frames.at(-1).at ||
        take.look.character !== current.character
      )
        finish();
      else if (at - take.frames.at(-1).at >= 1 / 30 - 0.001) {
        take.frames.push({
          at,
          sample: current.sample.map((v) => +v.toFixed(5)),
        });
        status.textContent = "Recording · " + at.toFixed(1) + " / 12 s";
      }
    }
    reference.update(actor, current?.reference);
    lastDrawnSource = mode?.value === "live";
    const posing = mode?.value === "pose" && actor && !editor.timeline.playing;
    const manual = poseTools?.update(
      posing ? actor : null,
      posing ? (poseSeed ?? poseAt(actor.userData.kilnfall) ?? current) : null,
    );
    world.draw(
      manual || mode?.value === "live" ? actor : null,
      manual ?? current,
    );
  }
  raf = requestAnimationFrame(tick);
  ctx.on("timelineFrameChanged", () => {
    poseSeed = null;
    follow?.();
    if (mode?.value === "timeline" || mode?.value === "pose") world.draw();
  });
  const panel = ctx.addPanel({
    id: "capture",
    title: "Motion mapping",
    tab: "Kilnfall",
    width: 316,
    render(el) {
      el.innerHTML = `<dialog open style="display:block;position:static;margin:0;padding:0;border:0;width:100%;max-width:none;max-height:none;color:inherit;background:inherit">
      <div class="mapping"></div>
      <div style="display:flex;gap:4px;padding:6px 0">
        <select aria-label="Actor driver" style="flex:1;min-width:0"><option value="live">Capture</option><option value="timeline">Takes</option><option value="pose">Pose</option></select>
        <button>Record take</button><button>Expand</button><button class="theme-switch" style="font-size:16px;width:28px"></button>
      </div>
      <div style="display:flex;gap:4px;margin-bottom:6px">
        <button style="flex:1" title="Select or create the scene actor"></button>
        <button title="Save the current studio pose on the actor. Timeline clips take precedence.">Set rest pose</button>
      </div>

      <div class="pose-controls" hidden></div>
      <iframe title="Kilnfall studio" allow="camera; fullscreen" style="display:block;border:0;width:100%;height:clamp(300px,55vh,640px)"></iframe>
    </dialog>`;
      const dialog = el.firstElementChild;
      frame = dialog.querySelector("iframe");
      frame.src = base() + "?embedded=1";
      mode = dialog.querySelector("select");
      if (actor?.userData.kilnfall.rest) mode.value = "timeline";
      let expand, themeSwitch;
      [record, expand, themeSwitch, status, stamp] =
        dialog.querySelectorAll("button");
      status.onclick = select;
      stamp.onclick = setPose;
      record.title = "Start a take at the editor playhead, up to 12 seconds.";
      frame.addEventListener("kilnfall-play", () =>
        editor.timeline.playing
          ? editor.animationCommands.animationPause()
          : editor.animationCommands.animationPlay(),
      );
      follow = transport(editor, ctx, api, () => mode.value, themeSwitch);
      mode.title =
        "ThreeEditor controls both the capture source and recorded takes.";
      poseTools = handles(
        editor,
        dialog.querySelector(".pose-controls"),
        saveKey,
      );

      mode.onchange = () => {
        if (mode.value === "pose" && !take) {
          editor.animationCommands.animationPause();
          poseSeed = lastDrawnSource ? api()?.current : null;
        } else poseSeed = null;

        if (take) mode.value = "live";
        follow();
      };
      record.onclick = () => {
        if (take) return finish();
        const look = api()?.current;
        if (!look) {
          status.textContent = "Waiting for the first pose";
          return;
        }
        mode.value = "live";
        follow();
        if (!editor.timeline.playing) editor.animationCommands.animationPlay();
        if (!editor.timeline.playing) {
          status.textContent = "Set a timeline end frame to record";
          return;
        }
        take = {
          frames: [{ at: 0, sample: look.sample.slice() }],
          start: editor.timeline.time,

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
          background: big ? "var(--theme-surface)" : "inherit",
        });
        frame.style.height = big
          ? "calc(96vh - 158px)"
          : "clamp(300px,55vh,640px)";
        expand.textContent = big ? "Dock" : "Expand";
        if (big) dialog.showModal();
        else dialog.open = true;
      }
      const fields = dialog.querySelector(".mapping");
      fields.addEventListener(
        "click",
        (event) => {
          if (event.target.closest("button") && dialog.matches(":modal"))
            resize(false);
        },
        true,
      );
      fields.addEventListener(
        "change",
        (event) => {
          if (event.target.value === "assets" && dialog.matches(":modal"))
            resize(false);
        },
        true,
      );
      mapper = mapping(
        ctx,
        dialog.querySelector(".mapping"),
        () => actor,
        (o) => {
          if (take) finish();
          actor = o;
          mode.value = "live";
          sync();
        },
        api,
        (entry) => sources.use(entry),
      );
      sources = connectSources(editor, frame, mapper.browse, (source) => {
        if (take) finish();
        if (actor) setActor(ctx, actor, { source }, "Map motion source");
        mapper.assigned();
        mode.value = "live";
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

    cancelAnimationFrame(raf);
    poseTools?.dispose();
    sources?.dispose();
    mapper?.dispose();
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
