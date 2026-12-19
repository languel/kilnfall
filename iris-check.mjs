import { chromium, expect } from "@playwright/test";
const b = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await b.newPage({ viewport: { width: 1240, height: 860 } });
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning")
      console.log(m.text().slice(0, 400));
  });
  const el = (id) => page.locator("#" + id);
  await page.goto(process.env.SITE_URL || "http://127.0.0.1:5193/");
  await expect(page.locator("#canvas canvas")).toBeVisible({ timeout: 30000 });
  await page.getByText("Rest", { exact: true }).click();
  await el("character").selectOption("iris");
  await expect(el("character")).toBeEnabled({ timeout: 45000 });
  await expect(el("character")).toHaveValue("iris");
  const shot = async (name) => {
    await page.waitForTimeout(800);
    await page.screenshot({ path: name + ".png" });
  };
  await shot("iris");
  await el("focus").selectOption("face");
  await shot("iris-face");
  await el("expressions").click();
  await page.waitForTimeout(730);
  await shot("iris-smile");
  await page.getByText("Rest", { exact: true }).click();
  await el("focus").selectOption("face");
  if (process.env.TEST_VIDEO) {
    await page.setInputFiles("#pick", process.env.TEST_VIDEO);
    await expect(el("signal")).toContainText("Face", { timeout: 30000 });
    await page.click("#controlTabs button:text-is('Face')");
    await expect(el("feedback")).toContainText("51");
    await el("neutral").click();
    await expect(el("neutral")).toHaveText("Reset neutral face");
    await shot("iris-live");
    await el("neutral").click();
    await el("stop").click();
  }
  await el("focus").selectOption("L");
  await shot("iris-hand");
  await el("focus").selectOption("auto");
  await page.getByText("Reach", { exact: true }).click();
  await shot("iris-reach");
  await el("character").selectOption("soma");
  await expect(el("character")).toHaveValue("soma");
  expect(errors).toEqual([]);
} finally {
  await b.close();
}
