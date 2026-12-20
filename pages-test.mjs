import { chromium, expect } from "@playwright/test";
import { preview } from "vite";
const remote = process.env.SITE_URL;
const server = remote
  ? null
  : await preview({ base: "/kilnfall/", preview: { host: "127.0.0.1" } });
const url = remote || server.resolvedUrls.local[0];
console.log("Checking", url);
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 220));
  });
  await page.goto(url);
  await expect(page.locator("#canvas canvas")).toBeVisible({
    timeout: 30000,
  });
  await expect(page.locator("header, #workspace, #state")).toHaveCount(0);
  await page.click("#play");
  await expect(page.locator("#play")).toHaveAttribute(
    "title",
    "Resume simulation",
  );
  await page.click("#play");
  await expect(page.locator("#play")).toHaveAttribute(
    "title",
    "Pause simulation",
  );
  const dark = await page.locator("#theme").getAttribute("aria-pressed");
  await page.click("#theme");
  await expect(page.locator("#theme")).toHaveAttribute(
    "aria-pressed",
    String(dark !== "true"),
  );
  await page.click("#theme");
  for (const section of ["stageTools", "controllerTools", "physicsTools"]) {
    await page.click("#" + section + " > summary");
    await expect(page.locator("#" + section)).toHaveJSProperty("open", false);
    await page.click("#" + section + " > summary");
  }
  await expect(page.locator("#focus")).toHaveValue("full");
  await expect(page.locator("#projection")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#cameraMotion")).toHaveValue("free");
  for (const framing of ["upper", "face", "L", "R", "auto", "full"]) {
    await page.selectOption("#focus", framing);
    await page.selectOption("#cameraMotion", "original");
    await page.selectOption("#cameraMotion", "steady");
    await page.selectOption("#cameraMotion", "free");
    await expect(page.locator("#focus")).toHaveValue(framing);
  }
  await page.click("#grid");
  await expect(page.locator("#grid")).toHaveAttribute("aria-pressed", "false");
  await page.click("#front");
  await page.click("#top");
  await page.click("#projection");
  await expect(page.locator("#projection")).toHaveAttribute("aria-pressed", "false");
  await page.click("#top");
  await page.click("#projection");
  await expect(page.locator("#projection")).toHaveAttribute("aria-pressed", "true");
  await page.click("#side");
  await page.click("#home");
  await page.click("#grid");
  await page.click("#file");
  await page.click("#aslTab");
  await expect(page.locator("#aslGrid button")).toHaveCount(6);
  await expect(page.locator("#aslGrid a")).toHaveCount(6);
  await page.locator("#aslGrid button").first().click();
  await expect(page).toHaveURL(/clip=asl-circle-and-spread/);
  await expect(page.locator("#monitor video")).toHaveJSProperty(
    "videoHeight",
    1080,
    { timeout: 15000 },
  );
  await page.selectOption("#referenceLayer", "over");
  await page.fill("#referenceOpacity", "65");
  await expect(page.locator("#referenceValue")).toHaveText("65%");
  await page.check("#referenceDots");
  await page.check("#referenceBones");
  await page.fill("#worldOpacity", "35");
  await expect(page.locator("#worldValue")).toHaveText("35%");
  await expect(page.locator("#referenceValue")).toHaveText("65%");
  await expect(page.locator("#referenceMode")).toHaveValue("fixed");
  await page.selectOption("#referenceMode", "follow");
  await page.selectOption("#referenceMode", "adaptive");
  await page.click("#planeAdjust");
  await page.fill("#planeX", "10");
  await page.fill("#planeY", "-5");
  await page.fill("#planeScale", "120");
  await page.selectOption("#referenceLayer", "under");
  await expect(page.locator("#referenceMode")).toHaveValue("adaptive");
  await expect(page.locator("#planeScale")).toHaveValue("120");
  await page.click("#recalibrate");
  await expect(page.locator("#planeScale")).toHaveValue("100");
  await expect(page.locator("#planeX")).toHaveValue("0");
  await expect(page.locator("#planeY")).toHaveValue("0");
  await page.selectOption("#referenceLayer", "off");
  await expect(page.locator("#referenceOptions")).toBeHidden();
  await page.click("#motionTools > summary");
  await page.click("#present");
  await expect(page.locator("#panel")).toBeHidden();
  await expect(page.locator("#canvas canvas")).toHaveCSS(
    "width",
    page.viewportSize().width + "px",
  );
  const time = () =>
    page.locator("#monitor video").evaluate((video) => video.currentTime);
  const before = await time();
  await expect.poll(time, { timeout: 15000 }).not.toBe(before);
  await page.keyboard.press("Escape");
  await expect(page.locator("#motionTools")).toHaveJSProperty("open", false);
  await page.keyboard.press("p");
  await expect(page.locator("#panel")).toBeHidden();
  await page.mouse.click(30, 30);
  await expect(page.locator("#panel")).toBeVisible();
  await page.click("#motionTools > summary");
  console.log("Presentation, theme and section controls passed");
  await expect(page.locator("#filmLink")).toHaveAttribute(
    "href",
    /commons.wikimedia.org/,
  );
  await expect(page.locator("#handsMode")).toHaveValue("auto");
  await expect(page.locator("#faceMode")).toHaveValue("auto");
  await page.selectOption("#faceMode", "gnm");
  await expect(page.locator("#gnmHint")).toBeVisible();
  await expect(page.locator("#faceMode")).toHaveValue("auto");
  await expect(page.locator("#localGNM")).toHaveAttribute(
    "href",
    /127\.0\.0\.1:5193.*gnm=1.*clip=asl-circle-and-spread/,
  );
  await page.selectOption("#focus", "face");
  await expect(page.locator("#labPanel")).toBeVisible();
  await expect(page.locator("#handsMode")).toBeVisible();
  await page.selectOption("#focus", "L");
  await expect(page.locator("#labPanel")).toBeHidden();
  await expect(page.locator("#feedback")).toHaveAttribute(
    "data-group",
    "Hands",
  );
  await page.selectOption("#focus", "auto");
  await page.click("#stop");
  await page.click("#sample");
  await expect(page.locator("#signal")).toContainText("Tracking", {
    timeout: 45000,
  });
  await expect(page.locator("#stance")).toHaveText("Both legs tracked", {
    timeout: 15000,
  });
  const speed = page.getByLabel("Source playback speed");
  await speed.selectOption("0.5");
  await expect(page.locator("#monitor video")).toHaveJSProperty(
    "playbackRate",
    0.5,
  );
  await page.click("#record");
  await expect(speed).toBeHidden();
  await expect(page.locator("#record")).toHaveText("Loop take");
  await expect(page.locator("#record")).toBeEnabled({ timeout: 15000 });
  await page.click("#record");
  await expect(page.locator("#signal")).toContainText("Loop");
  await page.click("#clearTake");
  await expect(speed).toHaveValue("0.5");
  await speed.selectOption("1");
  await expect(page.locator("#signal")).toContainText("Tracking", {
    timeout: 15000,
  });
  await page.click("#stop");
  await expect(page.locator("#stance")).toHaveText("Planted stance");
  console.log("Tracking passed");
  const color = page.locator("#characterColor");
  await expect(color).toHaveValue("#eb492c");
  await color.fill("#27aba1");
  await page.selectOption("#character", "iris");
  await expect(color).toBeHidden();
  await expect(page.locator("#expressions")).toBeVisible({ timeout: 30000 });
  await page.click("#expressions");
  await expect(page.locator("#focus")).toHaveValue("face");
  await page.selectOption("#character", "soma");
  await expect(page.locator("#focus")).toHaveValue("full");
  await expect(color).toHaveValue("#27aba1");
  await page.click("#resetColor");
  await expect(color).toHaveValue("#eb492c");
  console.log("Iris loading, expression preview and return to SOMA passed");
  await page.selectOption("#character", "portrait");
  await page.selectOption("#focus", "face");
  await expect(page.locator("#colorLabel")).toHaveText("Suit color");
  await color.fill("#ca6231");
  await page.selectOption("#compare", "direct");
  await expect(page.locator("#panes")).toBeVisible({ timeout: 30000 });
  for (const preset of ["female", "portrait"]) {
    await page.selectOption("#character", preset);
    await expect(page.locator("#character")).toBeEnabled({ timeout: 30000 });
    await expect(page.locator("#character")).toHaveValue(preset);
    if (preset === "female") await color.fill("#616bee");
    else await expect(color).toHaveValue("#ca6231");
  }
  await page.selectOption("#compare", "soma");
  await expect(page.locator("#paneLeft")).toContainText("SOMA");
  await page.selectOption("#focus", "auto");
  await expect(page.locator("#character")).toHaveValue("portrait");
  await expect(page.locator("#labPanel")).toBeHidden();
  console.log("Face comparison and return to auto framing passed");
  expect(errors).toEqual([]);
} finally {
  await browser.close();
  await server?.close();
}
