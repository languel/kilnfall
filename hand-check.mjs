import { chromium, expect } from "@playwright/test";
const b = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await b.newPage({ viewport: { width: 1140, height: 820 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e));
  await page.goto(process.env.SITE_URL || "http://127.0.0.1:5193/");
  await expect(page.locator("#state")).toHaveText("Running", {
    timeout: 30000,
  });
  await page.click("#sample");
  await page.click("#controlTabs button:text-is('Hands')");
  await page.selectOption("#focus", "L");
  await expect(page.locator("#feedback")).toContainText("21 points", {
    timeout: 40000,
  });
  await page.click("#hold");
  console.log(await page.innerText("#feedback"));
  await page.waitForTimeout(350);
  await page.screenshot({ path: "precise.png" });
  const before = (await page.innerText("#fingerStatus"))
    .split("/")
    .map((v) => v.trim().slice(1).trim());
  await page.click("#mirror");
  await expect(page.locator("#focus")).toHaveValue("R");
  const after = (await page.innerText("#fingerStatus"))
    .split("/")
    .map((v) => v.trim().slice(1).trim());
  expect(after).toEqual(before.reverse());
  await page.waitForTimeout(150);
  await page.screenshot({ path: "preciseR.png" });
  expect(errors).toEqual([]);
} finally {
  await b.close();
}
