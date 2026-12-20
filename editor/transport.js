// The editor owns time. Forward playback uses the browser decoder, while
// discontinuities and paused frames use the studio's frame solver.
export function transport(editor, ctx, getStudio, getDriver, toggle) {
  const root = document.documentElement;
  let studio, previous, input, lastRange, lastTheme, lastDriver;
  function theme() {
    const dark = root.dataset.theme === "dark";
    if (dark !== lastTheme || studio !== getStudio()) {
      lastTheme = dark;
      getStudio()?.theme(dark);
    }
    toggle.title = dark
      ? "Switch editor to light theme"
      : "Switch editor to dark theme";
    toggle.setAttribute("aria-label", toggle.title);
    toggle.textContent = dark ? "☀" : "☾";
  }
  toggle.onclick = () => {
    editor.config.setKey(
      "settings/theme",
      root.dataset.theme === "dark" ? "light" : "studio",
    );
    editor.signals.themeChanged.dispatch();
  };
  ctx.on("themeChanged", theme);
  theme();

  function fitRange(seconds) {
    const scene = editor.scene;
    const doc = scene.userData.timeline ?? { fps: 30, clips: [] };
    const end = Math.ceil(seconds * doc.fps);
    // Respect authored ranges, and never shorten a scene with clips.
    if (
      !end ||
      doc.frameEnd === end ||
      doc.usePreview ||
      (doc.frameEnd != null &&
        doc.frameEnd !== (lastRange ?? doc.kilnfallEnd)) ||
      doc.clips.length ||
      doc.drivers?.length ||
      doc.frameStart
    )
      return;
    lastRange = end;
    const command = editor.timeline.withBase(
      () =>
        new ctx.commands.SetValueCommand(editor, scene, "userData", {
          ...scene.userData,
          timeline: { ...doc, frameEnd: end, kilnfallEnd: end },
        }),
    );
    ctx.execute(command, "Fit timeline to Kilnfall source");
    editor.timeline.commands.timelineFrameAll();
  }
  function update() {
    const api = getStudio();
    if (!api) return;
    if (studio !== api) {
      theme();
      studio = api;
      previous = input = undefined;
    }
    const { time, playing } = editor.timeline;
    const driver = getDriver();
    const source = api.input();
    const changed = source.id !== input || driver !== lastDriver;
    if (!changed && previous?.time === time && previous.playing === playing)
      return;
    const reverse =
      playing &&
      previous?.playing &&
      time < previous.time &&
      previous.time - time < 0.5;
    input = source.id;
    lastDriver = driver;
    previous = { time, playing };
    if (driver !== "live" && !source.video) {
      if (changed) api.pause();
      return;
    }
    if (changed && driver === "live" && source.duration)
      fitRange(source.duration);
    api.follow(time, playing, reverse, changed);
  }
  return update;
}
