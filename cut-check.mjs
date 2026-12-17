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
  await page.goto(
    (process.env.SITE_URL || "http://127.0.0.1:5193/") + "?lab=face&clip=wink",
  );
  const signal = page.locator("#signal");
  await expect(signal).toContainText("Tracking", { timeout: 30000 });
  await expect(page.locator("#sourceView")).toBeVisible();
  // The shot changes to a much smaller profile, then wraps to an intertitle.
  // Compare only the rendered head, excluding timecode and the source view.
  await page.waitForFunction(
    () => document.querySelector("video").currentTime > 7.54,
  );
  await expect(signal).toContainText("Pose held", { timeout: 4000 });
  const rect = await page.locator("#paneRight").boundingBox();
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
  await page.waitForFunction(
    () => document.querySelector("video").currentTime < 0.58,
  );
  await expect(signal).toContainText("Pose held");
  const held = await head();
  expect(pose.equals(held)).toBe(true);
  await expect(signal).toContainText("Tracking");
  expect(errors).toEqual([]);
  console.log(
    "Maria cut, title hold and reacquisition passed. Identical rendered pixels during loss.",
  );
} finally {
  await browser.close();
}
