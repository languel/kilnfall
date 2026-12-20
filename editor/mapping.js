import { bindRig } from "./rig.js";
const objectType = "application/x-threeditor-object",
  assetType = "application/x-threeditor-asset";
const characters = {
  soma: "SOMA",
  portrait: "SOMA Human · Male",
  female: "SOMA Human · Female",
  iris: "Iris",
};
const defaults = {
  soma: "#eb492c",
  portrait: "#262d34",
  female: "#2a3a45",
  iris: "#ffffff",
};
export function setActor(ctx, actor, patch, label) {
  const { editor, commands } = ctx;
  const cmd = editor.timeline.withBase(
    () =>
      new commands.SetValueCommand(editor, actor, "userData", {
        ...actor.userData,
        kilnfall: { ...actor.userData.kilnfall, ...patch },
      }),
  );
  ctx.execute(cmd, label);
}
export function properties(ctx, isActor) {
  ctx.addObjectSection({
    id: "character",
    title: "Character",
    match: isActor,
    render(el, object) {
      const k = object.userData.kilnfall;
      if (k.bindings) {
        el.textContent =
          "Scene rig · " + Object.keys(k.bindings).length + " mapped joints";
        return;
      }
      el.innerHTML = `<label style="display:flex;justify-content:space-between">Model <select aria-label="Character model"></select></label>
    <label style="display:flex;justify-content:space-between;align-items:center;margin-top:6px"><span></span><input type="color" aria-label="Character color"></label>`;
      const select = el.querySelector("select"),
        color = el.querySelector("input");
      for (const [id, name] of Object.entries(characters))
        select.add(new Option(name, id));
      function update() {
        const data = object.userData.kilnfall;
        const look = data.appearance ?? data;
        select.value = look.character;
        color.value = look.color;
        color.parentElement.style.display =
          look.character === "iris" ? "none" : "flex";
        el.querySelector("span").textContent =
          look.character === "soma" ? "Base color" : "Suit color";
      }
      function apply(hex) {
        const character = select.value;
        setActor(
          ctx,
          object,
          { appearance: { character, color: hex } },
          "Change character",
        );
        update();
      }
      select.onchange = () => apply(defaults[select.value]);
      color.onchange = () => apply(color.value);
      update();
      return { update };
    },
  });
}

export function mapping(ctx, container, current, activate, studio, use) {
  const { editor, commands } = ctx,
    assets = editor.assetBrowser;
  container.innerHTML = `<style>
  .kf-map {display:grid;grid-template-columns:66px minmax(0,1fr) 28px 28px;gap:5px;align-items:center;margin:4px 0 7px}
  .kf-map select{min-width:0;width:100%;max-width:100%;justify-self:stretch;padding:4px;border:1px solid var(--theme-background);background:var(--theme-surface)}
  .kf-map button{padding:2px;min-width:0}
  .kf-map .drop{outline:2px solid var(--theme-accent)}
  .kf-map output{grid-column:1/-1;white-space:normal}
  </style><div class="kf-map">
  <label>Character</label><select aria-label="Character target" title="Drop a character from the Outliner or Assets"></select>
  <button title="Character properties" aria-label="Character properties">⚙</button><button title="Import rigged character from Assets" aria-label="Import character">＋</button>
  <label>Source</label><select aria-label="Motion source" title="Choose an editor source or drop a video"></select>
  <button aria-label="Browse assets · Médiathèque" title="Browse assets · Médiathèque">…</button><button title="Manage Streams" aria-label="Manage Streams">≋</button>
  <output hidden></output></div>`;
  const [target, source] = container.querySelectorAll("select");
  const [edit, add, browse, streams] = container.querySelectorAll("button");
  const output = container.querySelector("output");
  const lookup = (id) => editor.scene.getObjectByProperty("uuid", id);
  let disposed = false,
    picker;
  function message(text = "") {
    output.textContent = text;
    output.hidden = !text;
  }
  async function run(action) {
    message();
    try {
      await action();
    } catch (e) {
      message(e.message);
    }
  }
  function selectRig(o, insert = false) {
    if (!o || o === editor.scene || o.isCamera || o.userData.runtimeOnly)
      throw Error("Drop a character root.");
    if (!o.userData.kilnfall) {
      const bindings = bindRig(o);
      const data = {
        version: 1,
        character: "soma",
        color: defaults.soma,
        bindings,
        takes: [],
        clocks: {},
        source: current()?.userData.kilnfall?.source,
      };
      if (insert) {
        o.userData.kilnfall = data;
        ctx.execute(
          new commands.AddObjectCommand(editor, o),
          "Import character",
        );
      } else setActor(ctx, o, data, "Bind scene character");
    }
    activate(o);
    editor.select(o);
    refresh();
  }
  async function importRig({ path, file, record }) {
    if (!/\.(gltf|glb|vrm)$/i.test(file?.name))
      throw Error("Choose a rigged glTF, GLB or VRM model.");
    const epoch = assets.epoch;
    const o = await editor.loader.importGLTFAsset(path, {
      commit: false,
      stripPresentation: true,
      metadata: editor.sourceFiles.get(path)?.asset,
      canCommit: () => !disposed && assets.epoch === epoch,
    });
    if (disposed) return;
    o.name = record.title || o.name || file.name;
    // Leave existing actors in place and use a vacant slot for a new model.
    const occupied = [];
    editor.scene.traverse((node) => {
      if (node.userData.kilnfall)
        occupied.push(node.getWorldPosition(new ctx.THREE.Vector3()).x);
    });
    while (occupied.some((x) => Math.abs(o.position.x - x) < 0.7))
      o.position.x -= 1;
    selectRig(o, true);
  }
  edit.onclick = () => {
    if (current()) {
      editor.select(current());
      editor.revealProperties?.("addonsTab");
    }
  };
  add.onclick = () =>
    assets.open(
      (picker = {
        kind: "import",
        label: "Choose a rigged GLB, glTF or VRM",
        onPick: importRig,
      }),
    );
  streams.onclick = () => editor.revealProperties?.("streams");
  target.onchange = () => run(() => selectRig(lookup(target.value)));
  function drop(el, types, handle) {
    el.ondragover = (e) => {
      if (!types.some((type) => e.dataTransfer.types.includes(type))) return;
      e.preventDefault();
      e.stopPropagation();
      el.classList.add("drop");
      e.dataTransfer.dropEffect = "copy";
    };
    el.ondragleave = () => el.classList.remove("drop");
    el.ondrop = (e) => {
      el.classList.remove("drop");
      const type = types.find((t) => e.dataTransfer.getData(t));
      if (!type) return;
      e.preventDefault();
      e.stopPropagation();
      const id = e.dataTransfer.getData(type);
      run(() => handle(type, id));
    };
  }
  drop(target, [objectType, assetType], (type, id) =>
    type === objectType
      ? selectRig(lookup(id))
      : assets.materialize(id).then(importRig),
  );
  drop(source, [assetType, objectType], async (type, id) => {
    if (type === assetType) return use(await assets.materialize(id));
    const o = lookup(id);
    const path = o?.userData.sourceAssetPath ?? o?.userData.assetObject?.path;
    const entry = editor.sourceFiles.get(path);
    if (!entry?.file)
      throw Error("Drop a scene video with a project source file.");
    return use({
      path,
      file: entry.file,
      record: {
        id: "project:" + path,
        title: o.name,
        kind: entry.asset?.kind ?? "video",
      },
    });
  });
  function inputs() {
    return (editor.listMediaInputs?.() ?? []).filter((i) =>
      ["webcam", "video"].includes(i.kind),
    );
  }
  function refresh() {
    const choices = [];
    editor.scene.traverse((o) => {
      if (o.userData.kilnfall?.version === 1)
        choices.push(new Option(o.name || "Actor", o.uuid));
    });
    target.replaceChildren(...choices);
    target.value = current()?.uuid ?? "";
    const selected = current()?.userData.kilnfall?.source;
    source.replaceChildren(
      new Option("Study", "study"),
      new Option("Camera", "camera"),
      new Option("Browse assets…", "assets"),
      new Option("Local file / ASL", "local"),
    );
    for (const i of inputs())
      source.add(new Option("Stream · " + i.title, "stream:" + i.id));
    if (selected?.path) source.add(new Option(selected.title, "assigned"));
    source.value = selected?.path ? "assigned" : (selected?.value ?? "study");
  }
  if (editor.signals.mediaInputsChanged) ctx.on("mediaInputsChanged", refresh);
  source.onchange = () =>
    run(async () => {
      const value = source.value;
      if (value === "assets") {
        refresh();
        browse.click();
        return;
      }
      if (value === "local") {
        if (current()) activate(current());
        studio()?.local();
        return;
      }
      if (value === "assigned") {
        const s = current().userData.kilnfall.source;
        const file = editor.sourceFiles.get(s.path)?.file;
        if (!file) throw Error("Reopen the source in Assets.");
        return use({ file, path: s.path, record: s });
      }
      if (value.startsWith("stream:")) {
        const i = inputs().find((i) => i.id === value.slice(7));
        if (!i) throw Error("Choose an active input in Streams.");
        return use({
          record: { id: i.id, kind: i.kind, title: i.title },
          file: i.file,
          value,
        });
      }
      if (current()) activate(current());
      studio()?.choose(value);
      if (current()) {
        setActor(ctx, current(), { source: { value } }, "Map motion source");
        owner = current();
        assignment = owner.userData.kilnfall.source;
        message();
      }
    });
  let owner, assignment;
  function restore() {
    const actor = current(),
      api = studio();
    if (!actor || !api) return;
    const s = actor.userData.kilnfall?.source;
    if (owner === actor && assignment === s) return;
    const previous = assignment;
    owner = actor;
    assignment = s;
    if (previous === s) return;
    if (s?.path) {
      const file = editor.sourceFiles.get(s.path)?.file;
      if (file) {
        api.useAsset(s, file);
        message();
        return;
      }
      message("Source unavailable. Choose it again in Assets.");
    } else if (s?.value?.startsWith("stream:")) {
      const i = inputs().find((i) => i.id === s.value.slice(7));
      if (i) {
        api.useAsset(i, i.file, i.element?.srcObject?.getVideoTracks()[0]);
        return;
      }
      message("Reconnect this input in Streams.");
    } else if (s?.kind === "webcam" || s?.value === "camera") {
      message("Choose Camera to reconnect.");
      source.value = "";
    }
    api.choose("study");
  }
  refresh();
  return {
    browse,
    refresh,
    restore,
    assigned() {
      owner = current();
      assignment = owner?.userData.kilnfall?.source;
      message();
    },
    dispose() {
      disposed = true;
      if (assets.picker === picker && picker) assets.cancelPicker();
    },
  };
}
