import { chromium, expect } from "@playwright/test";

const browser = await chromium.launch({
  channel: "chrome",
  args: [
    "--enable-unsafe-swiftshader",
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e);
    console.error(e.message);
  });
  await page.goto(process.env.SITE_URL || "http://127.0.0.1:5193/");
  const loc = (id) => page.locator("#" + id);
  await expect(page.locator("#canvas canvas")).toBeVisible({ timeout: 30000 });
  const position = () => loc("timeline").evaluate((el) => el.value);
  for (const camera of [false, true]) {
    await loc(camera ? "camera" : "sample").click();
    const live = camera ? "Show face" : "Tracking";
    await expect(loc("signal")).toContainText(live, { timeout: 45000 });
    await loc("record").click();
    await expect(loc("record")).toHaveText("Loop take");
    await expect(loc("handsMode")).toBeDisabled();
    await expect.poll(position, { timeout: 10000 }).toBeGreaterThan(1);
    await loc("record").click();
    await expect(loc("signal")).toContainText("Loop");
    await expect(loc("speed")).toBeVisible();
    const video = page.locator("video");
    expect(await video.evaluate((v) => v.paused)).toBe(true);
    if (camera)
      expect(
        await video.evaluate((v) => v.srcObject.getVideoTracks()[0].enabled),
      ).toBe(false);
    const duration = await loc("timeline").evaluate((el) => el.max);
    await expect
      .poll(position, { intervals: [50] })
      .toBeGreaterThan(duration * 0.6);
    await expect
      .poll(position, { intervals: [50] })
      .toBeLessThan(duration * 0.4);
    await loc("speed").click();
    await expect(loc("speed")).toHaveAttribute("aria-pressed", "true");
    if (!camera) {
      await loc("elbows").uncheck();
      await loc("adapt").fill("20");
      await loc("record").evaluate((el) => (el.closest("aside").scrollTop = 0));
      await page.screenshot({ path: "replay.png" });
    }
    for (const name of ["hold", "play"]) {
      await loc(name).click();
      const at = await position();
      await page.waitForTimeout(320);
      expect(await position()).toBe(at);
      await loc(name).click();
      await expect.poll(position).not.toBe(at);
    }
    await loc("reset").click();
    await expect(loc("signal")).toContainText("Loop");
    await loc("clearTake").click();
    await expect(loc("handsMode")).toBeEnabled();
    await expect(loc("signal")).toContainText(live, { timeout: 10000 });
    expect(await video.evaluate((v) => v.paused)).toBe(false);
    if (camera)
      expect(
        await video.evaluate((v) => v.srcObject.getVideoTracks()[0].enabled),
      ).toBe(true);
    await loc("record").click();
    await loc("stop").click();
    await expect(loc("timeline")).toBeHidden();
    await expect(loc("record")).toHaveText("Record motion");
    console.log(
      camera ? "Simulated camera passed" : "Sample video passed",
      duration.toFixed(2),
      "s",
    );
  }
  expect(errors).toEqual([]);
} finally {
  await browser.close();
}
