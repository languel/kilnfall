import { chromium, expect } from "@playwright/test";

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1140, height: 820 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Simulate a cut long enough to test relaxation independently of the
  // detector version, source film and browser playback speed.
  await page.addInitScript(() => {
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        this.addEventListener("message", ({ data }) => {
          if (window.drop && data.hands) {
            data.face = data.pose = data.image = data.outline = null;
            data.hands = [];
          }
        });
      }
    };
  });
  await page.goto(
    (process.env.SITE_URL || "http://127.0.0.1:5193/") + "?lab=face&clip=wink",
  );
  const signal = page.locator("#signal");
  await expect(signal).toContainText("Tracking", { timeout: 30000 });
  await expect(page.locator("#sourceView")).toBeVisible();
  await page.evaluate(() => (window.drop = true));
  await expect(signal).toContainText("Idle");
  await page.waitForTimeout(1700);
  const rect = await page.locator("#scene").boundingBox();
  rect.width /= 2;
  rect.x += rect.width;
  const head = () =>
    page.screenshot({
      clip: {
        x: rect.x + 10,
        y: rect.y + 105,
        width: rect.width - 20,
        height: rect.height - 150,
      },
    });
  const pose = await head();
  await page.waitForTimeout(450);
  expect(pose.equals(await head())).toBe(false);
  await page.click("#play");
  await expect(page.locator("#play")).toHaveAttribute(
    "title",
    "Resume simulation",
  );
  const paused = await head();
  await page.waitForTimeout(350);
  expect(paused.equals(await head())).toBe(true);
  await page.evaluate(() => (window.drop = false));
  await page.click("#play");
  await expect(signal).toContainText("Tracking");
  await page.goto(
    (process.env.SITE_URL || "http://127.0.0.1:5193/") +
      "?lab=face&clip=big-swallow-1901",
  );
  await expect(signal).toContainText("Head from body", { timeout: 20000 });
  await expect(signal).toContainText("Tracking · Face", { timeout: 12000 });
  expect(errors).toEqual([]);
  console.log(
    "Idle during loss, paused pose, body fallback and face reacquisition passed",
  );
} finally {
  await browser.close();
}
