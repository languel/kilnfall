// ThreeEditor's input picker resolves project files, My assets and the
// configured Médiathèque mirror through one AssetController.
const mime = "application/x-threeditor-asset";
export function connectSources(editor, frame, button, activate) {
  const assets = editor.assetBrowser;
  const api = () => frame.contentWindow?.kilnfall;
  let picker,
    generation = 0;
  function check(record) {
    if (
      record.kind === "webcam" ||
      record.kind === "video" ||
      (record.kind === "animation" &&
        (record.abs?.video ||
          /\.(mp4|m4v|mov|webm|ogv)(?:$|[?#])/i.test(
            record.url || record.file?.name,
          )))
    )
      return;
    throw new Error(
      "Choose a video, a video-backed animation or a webcam for Kilnfall.",
    );
  }
  function use({ record, file, path, value }) {
    check(record);
    const studio = api();
    if (!studio)
      throw new Error(
        "Kilnfall is still loading. Choose the source again in a moment.",
      );
    if (record.kind !== "webcam" && !file)
      throw new Error("Video file unavailable.");
    activate({
      id: record.kind === "webcam" ? undefined : record.id,
      title: record.title,
      kind: record.kind,
      page: record.page,
      fps: record.fps,
      path,
      value: record.kind === "webcam" ? "camera" : value,
    });
    const input = editor.getMediaInput?.(record.id);
    const camera = input?.srcObject
      ?.getVideoTracks()
      .find((t) => t.readyState === "live");
    // Kilnfall owns only its clone. Stopping capture leaves Streams running.
    return studio.useAsset(record, file, camera);
  }
  function open() {
    generation++;
    picker = {
      kind: "input",
      label: "Kilnfall · Choose a video or webcam",
      onPick: use,
    };
    assets.open(picker);
  }
  button.onclick = open;
  frame.addEventListener("kilnfall-assets", open);
  button.ondragover = (e) => {
    if (!e.dataTransfer.types.includes(mime)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
  };
  button.ondrop = (e) => {
    const id = e.dataTransfer.getData(mime);
    if (!id) return;
    e.preventDefault();
    e.stopPropagation();
    const token = ++generation;
    assets.run(async () => {
      check(await assets.record(id));
      const entry = await assets.materialize(id);
      if (token !== generation) return;
      if (assets.picker === picker && picker) assets.cancelPicker();
      await use(entry);
    });
  };
  return {
    use,
    dispose() {
      generation++;
      if (picker && assets.picker === picker) assets.cancelPicker();
      frame.removeEventListener("kilnfall-assets", open);
    },
  };
}
