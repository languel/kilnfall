import { chromium, expect } from "@playwright/test";
const b = await chromium.launch({
  channel: "chrome",
  args: [
    "--enable-unsafe-swiftshader",
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
try {
  const page = await b.newPage({ viewport: { width: 1220, height: 790 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e));
  page.on("console", (m) => {
    if (["error", "warning"].includes(m.type()))
      console.log(m.text().slice(0, 200));
  });
  await page.goto("http://127.0.0.1:5193");
  const shot = (name) => page.screenshot({ path: name + ".png" });
  await expect(page.locator("#canvas canvas")).toBeVisible({
    timeout: 15000,
  });
  await page.waitForTimeout(1100);
  await shot("main");
  console.log(await page.locator("body").innerText());
  await page.click("#bones");
  await page.getByText("Squat", { exact: true }).click();
  await page.waitForTimeout(1200);
  await shot("squat");
  await page.click("#bones");
  await page.click("#sample");
  await expect(page.locator("#signal")).toContainText("Tracking", {
    timeout: 8000,
  });
  await expect(page.locator("#stance")).toHaveText("Both legs tracked");
  await page.click("#stop");
  await expect(page.locator("#stance")).toHaveText("Planted stance");
  if (process.env.TEST_VIDEO) {
    await page.setInputFiles("#pick", process.env.TEST_VIDEO);
    await page.waitForTimeout(3200);
    await shot("live");
    console.log(await page.locator("#signal").innerText());
    await expect(page.locator("#signal")).toContainText("Tracking", {
      timeout: 8000,
    });
    await page.click("#stop");
  }
  await page.click("#camera");
  await expect(page.locator("#signal")).toContainText("Show face", {
    timeout: 8000,
  });
  await page.click("#stop");
  await page.click("#play");
  await expect(page.locator("#play")).toHaveAttribute(
    "title",
    "Resume simulation",
  );
  await page.click("#reset");
  await expect(page.locator("#play")).toHaveAttribute(
    "title",
    "Pause simulation",
  );
  await expect(
    page.locator("#monitor video").evaluate((v) => v.srcObject === null),
  ).resolves.toBe(true);
  expect(errors).toEqual([]);
} finally {
  await b.close();
}
