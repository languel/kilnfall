import { chromium, expect } from "@playwright/test";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1260, height: 896 },
  });
  const errors = [];
  page.on("pageerror", (e) => {
    console.log(e);
    errors.push(e.message);
  });
  page.on("console", (m) => {
    if (m.type() === "error") {
      errors.push(m.text());
      console.log(m.text().slice(0, 600));
    }
  });
  await page.goto(
    (process.env.SITE_URL || "http://127.0.0.1:5193/") + "?lab=face",
  );
  await expect(page.locator("#panes")).toBeVisible({ timeout: 30000 });
  const shot = (name) =>
    page.locator("#canvas").screenshot({ path: "human-" + name + ".png" });
  for (const [label, t] of [
    ["rest", 0.25],
    ["smile", 1.55],
    ["blink", 2.7],
    ["glance", 3.4],
    ["round", 4.9],
    ["calm", 6.5],
  ]) {
    await page.waitForFunction(
      (t) => +document.querySelector("#clock").textContent.slice(3) >= t - 0.04,
      t,
      { timeout: 20000 },
    );
    await shot(label);
  }
  await page.click("#play");
  await page.selectOption("#compare", "iris");
  await expect(page.locator("#paneLeft")).toHaveText("AIris", {
    timeout: 30000,
  });
  await page.waitForTimeout(500);
  await shot("iris");
  await page.selectOption("#compare", "direct");
  await page.waitForTimeout(400);
  await shot("direct");
  await page.selectOption("#focus", "auto");
  await page.selectOption("#character", "portrait");
  await expect(page.locator("#scene")).toHaveClass(/portrait/);
  await page.waitForTimeout(400);
  await shot("body");
  expect(errors).toEqual([]);
} finally {
  await browser.close();
}
