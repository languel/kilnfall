import { chromium, expect } from "@playwright/test";
const b = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await b.newPage({ viewport: { width: 1450, height: 900 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 200));
  });
  const origin = "http://127.0.0.1:5194";
  // Inspect the real editor API only in this isolated test browser.
  await p.route(origin + "/", async (r) => {
    const response = await r.fetch();
    await r.fulfill({
      response,
      body: (await response.text()).replace(
        "const editor = await",
        "const editor = window.te = await",
      ),
    });
  });
  // Exercise the native catalog mirror and asset cache without a network dependency.
  await p.addInitScript(() =>
    localStorage.setItem(
      "threeditor_mediatheque_base",
      location.origin + "/fixture/",
    ),
  );
  await p.route(origin + "/fixture/catalog.json", (r) =>
    r.fulfill({
      json: [
        {
          id: "signing",
          title: "Signing fixture",
          kind: "animation",
          media: "sign.gif",
          video_media: "sign.mp4",
          fps: 29.97,
        },
      ],
    }),
  );
  let downloads = 0;
  await p.route(origin + "/fixture/sign.mp4", (r) => {
    downloads++;
    return r.fulfill({ path: "asl/flat-palm.mp4", contentType: "video/mp4" });
  });
  await p.goto(origin + "/#edit=" + origin + "/project/app.json", {
    waitUntil: "domcontentloaded",
  });
  const studio = p.frameLocator('iframe[title="Kilnfall studio"]');
  const ready = () =>
    p.waitForFunction(
      () =>
        window.te?.scene.children[0]?.children.length &&
        document.querySelector('iframe[title="Kilnfall studio"]')?.contentWindow
          ?.kilnfall?.current,
    );
  await ready();
  await expect(studio.locator(".transport")).toBeHidden();
  await p.locator(".theme-switch").click();
  await expect(p.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(studio.locator("html")).not.toHaveClass(/dark/);
  await p.locator(".theme-switch").click();
  await expect(studio.locator("html")).toHaveClass(/dark/);
  await p.getByRole("button", { name: "Record take", exact: true }).click();
  await p.waitForTimeout(1150);
  await p.getByText("Finish take", { exact: true }).click();
  const result = await p.evaluate(() => {
    const e = window.te,
      o = e.scene.children[0],
      k = () => o.userData.kilnfall,
      track = k().takes[0],
      t = e.timeline;
    const check = (x) => {
      t.seek(x);
      return o.children[0].children[0].children[10].quaternion.toArray();
    };
    const end = track.frames.at(-1).at;
    const first = check(0),
      middle = check(end / 2),
      last = check(end),
      again = check(0);
    const saved = JSON.parse(JSON.stringify(e.toJSON()));
    e.undo();
    const undone = k().takes.length;
    e.redo();
    return {
      first,
      middle,
      last,
      again,
      saved,
      undone,
      redo: check(end / 2),
      end,
    };
  });
  expect(result.first).toEqual(result.again);
  expect(result.first).not.toEqual(result.last);
  expect(result.undone).toBe(0);
  expect(result.redo).toEqual(result.middle);
  const actor = result.saved.scene.object.children[0];
  expect(actor.children).toBeUndefined();
  expect(
    actor.userData.kilnfall.takes[0].frames.every((f) =>
      f.sample.every(Number.isFinite),
    ),
  ).toBe(true);
  expect(Object.values(actor.userData.kilnfall.clocks)).toEqual([-1]);
  await p.route("**/project/app.json*", (route) =>
    route.fulfill({ json: result.saved }),
  );
  await p.reload({ waitUntil: "domcontentloaded" });
  await p.getByText("Turn On", { exact: true }).click();
  await ready();
  expect(
    await p.evaluate((end) => {
      const e = window.te;
      e.timeline.seek(end / 2);
      return e.scene.children[0].children[0].children[0].children[10].quaternion.toArray();
    }, result.end),
  ).toEqual(result.middle);
  console.log("Record, seek, undo, redo and reopen passed");
  await p.getByText("Expand", { exact: true }).first().click();
  await expect(studio.locator("#scene")).toBeVisible();
  await p.getByText("Dock", { exact: true }).first().click();
  const driver = p.locator('select[aria-label="Actor driver"]');
  await driver.selectOption("live");
  await p.getByRole("button", { name: "Character properties" }).click();
  for (const name of ["portrait", "female", "iris", "soma"]) {
    await p.getByLabel("Character model").selectOption(name);
    await p.waitForFunction((name) => {
      const api = document.querySelector('iframe[title="Kilnfall studio"]')
        .contentWindow.kilnfall;
      const group = window.te.scene.children[0].children[0];
      return (
        api.current.character === name &&
        group &&
        (name === "soma"
          ? group.children[0].visible
          : group.children[1]?.type ===
            (name === "iris" ? "Group" : "SkinnedMesh"))
      );
    }, name);
  }
  console.log("Docking and character changes passed");
  await p.getByRole("button", { name: "Browse assets · Médiathèque" }).click();
  await p
    .getByRole("searchbox", { name: "Search assets" })
    .fill("Signing fixture");
  await p.locator('[data-asset-id="mediatheque:signing"]').click();
  await expect(studio.locator("#filmLink")).toContainText("Signing fixture");
  await expect(studio.locator("#stepRate")).toHaveValue("29.97");
  await driver.selectOption("live");
  await p.evaluate(() => window.te.timeline.seek(1.4));
  await p.waitForFunction(() => {
    const video = document
      .querySelector('iframe[title="Kilnfall studio"]')
      .contentDocument.querySelector("#monitor video");
    return video.paused && Math.abs(video.currentTime - 1.4) < 0.025;
  });
  await p.getByRole("button", { name: "Play timeline", exact: true }).click();
  await p.waitForFunction(() => window.te.timeline.time > 1.95);
  await p.getByRole("button", { name: "Pause timeline", exact: true }).click();
  const stopped = await p.evaluate(() => window.te.timeline.time);
  await p.waitForFunction((time) => {
    const v = document
      .querySelector('iframe[title="Kilnfall studio"]')
      .contentDocument.querySelector("#monitor video");
    return v.paused && Math.abs(time - v.currentTime) < 0.04;
  }, stopped);
  console.log("Editor theme and native timeline playback passed");
  await p.getByLabel("Motion source", { exact: true }).selectOption("study");
  const browse = p.getByRole("button", { name: "Browse assets · Médiathèque" });
  await browse.click();
  await p.locator('[data-asset-id="project:sign.mp4"]').dragTo(browse);
  await expect(studio.locator("#filmLink")).toBeVisible();
  expect(downloads).toBe(1);
  console.log(
    "Native catalog picker, early seek and project asset reuse passed",
  );
  await expect(studio.locator("#monitor video")).toHaveJSProperty(
    "readyState",
    4,
    { timeout: 20000 },
  );
  await studio.getByText("Reference alignment", { exact: true }).click();
  await studio.locator("#referenceLayer").selectOption("over");
  await studio.locator("#referenceDots").check({ force: true });
  await studio.locator("#referenceBones").check({ force: true });
  await driver.selectOption("live");
  await p.evaluate(() => window.te.timeline.seek(2.2));
  await p.waitForFunction(() =>
    window.te.scene.children[0].children.some(
      (o) =>
        o.material?.map?.isVideoTexture &&
        Math.abs(o.material.map.image.currentTime - 2.2) < 0.05,
    ),
  );
  await studio.locator("#referenceLayer").selectOption("under");
  await p.waitForFunction(() =>
    window.te.scene.children[0].children.some(
      (o) => o.material?.map?.isVideoTexture && o.material.depthTest,
    ),
  );
  await p.waitForTimeout(500);
  await p.getByText("Set rest pose", { exact: true }).click();
  expect(
    await p.evaluate(() => window.te.scene.children[0].userData.kilnfall.rest),
  ).toEqual(
    await p.evaluate(
      () =>
        document.querySelector('iframe[title="Kilnfall studio"]').contentWindow
          .kilnfall.current.sample,
    ),
  );
  await driver.selectOption("pose");
  const handle = p.getByRole("button", {
    name: "Pose Right wrist",
    exact: true,
  });
  await expect(handle).toBeVisible();
  await p.getByText("Key pose", { exact: true }).click();
  await p.evaluate(() => window.te.timeline.seek(3.2));
  await p.waitForFunction(() =>
    window.te.scene.children[0].children.some(
      (o) =>
        o.material?.map?.isVideoTexture &&
        Math.abs(o.material.map.image.currentTime - 3.2) < 0.04,
    ),
  );
  const box = await handle.boundingBox();
  await p.mouse.move(box.x + 7, box.y + 7);
  await p.mouse.down();
  await p.mouse.move(box.x - 25, box.y - 55, { steps: 6 });
  await p.mouse.up();
  const counts = await p.evaluate(() => {
    const e = window.te,
      o = e.scene.children[0];
    const count = () => o.userData.kilnfall.takes.at(-1).frames.length;
    const frames = o.userData.kilnfall.takes.at(-1).frames;
    const before = count();
    e.undo();
    const undone = count();
    e.redo();
    return [
      before,
      undone,
      count(),
      frames[0].sample[295] !== frames.at(-1).sample[295],
    ];
  });
  expect(counts).toEqual([2, 1, 2, true]);
  console.log("Manual wrist posing, keying and undo passed");
  await p.evaluate(() => {
    te.select(te.camera);
    te.revealProperties("objectTab");
  });
  const target = p.getByLabel("Frame target", { exact: true });
  await target.selectOption({ label: "Kilnfall" });
  await p.getByLabel("Frame point", { exact: true }).selectOption("face");
  await p.getByLabel("Tracking", { exact: true }).selectOption("follow");
  await p.waitForTimeout(200);

  expect(await p.evaluate(() => te.camera.position.y)).toBeGreaterThan(1.35);
  await target.selectOption("");
  await p.evaluate(async () => {
    const file = new File(
      [await (await fetch("/kilnfall/iris.glb")).blob()],
      "iris.glb",
      { type: "model/gltf-binary" },
    );
    te.assetBrowser.records.set("testRig", {
      id: "testRig",
      title: "Iris from asset",
      file,
      kind: "model",
    });
  });
  const drop = async (label, type, id) => {
    const transfer = await p.evaluateHandle(
      ([t, i]) => {
        const d = new DataTransfer();
        d.setData("application/x-threeditor-" + t, i);
        return d;
      },
      [type, id],
    );
    await p
      .getByLabel(label, { exact: true })
      .dispatchEvent("drop", { dataTransfer: transfer });
  };
  await drop("Character target", "asset", "testRig");

  await p.waitForFunction(() => window.te.selected?.name === "Iris from asset");
  const imported = await p.evaluate(() => window.te.selected.uuid);
  expect(
    await p.evaluate(
      () => Object.keys(window.te.selected.userData.kilnfall.bindings).length,
    ),
  ).toBeGreaterThan(20);
  await p.getByLabel("Motion source", { exact: true }).selectOption("study");
  await p.evaluate(() => window.te.timeline.seek(0.5));
  const arm = () =>
    p.evaluate(() =>
      window.te.selected.getObjectByName("LeftArm").quaternion.toArray(),
    );
  await p.waitForTimeout(200);
  const firstArm = await arm();
  await p.evaluate(() => window.te.timeline.seek(2.4));
  await expect.poll(arm).not.toEqual(firstArm);
  await drop(
    "Character target",
    "object",
    await p.evaluate(() => window.te.scene.children[0].uuid),
  );
  await expect(p.getByLabel("Character target")).not.toHaveValue(imported);
  await p.evaluate(async () => {
    const path = "sign.mp4";
    const entry = window.te.sourceFiles.get(path);
    await window.te.assignMediaAsset({
      record: { id: "test-stream", title: "Signing stream", kind: "video" },
      file: entry.file,
    });
  });
  await p
    .getByLabel("Motion source", { exact: true })
    .selectOption("stream:test-stream");
  await expect(studio.locator("#localName")).toHaveText("Signing stream");
  console.log(
    "Camera framing, rigged asset retargeting, scene drop and assigned stream passed",
  );

  expect(errors.slice(0, 3)).toEqual([]);
  console.log("ASL video, timeline scrub and reference layers passed");
} finally {
  await b.close();
}
