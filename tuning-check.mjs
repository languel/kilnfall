import { chromium, expect } from "@playwright/test";
const b = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on("console", (m) => {
    if (m.text().includes("unavailable")) console.log(m.text());
  });
  page.on("pageerror", (e) => errors.push(e));
  await page.goto("http://127.0.0.1:5193");
  await page.waitForSelector('#state:text("Running")');
  const select = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const shot = (name) => page.screenshot({ path: name + ".png" });
  await select("Shoulders");
  await page.locator('label[for="shrug"]').hover();
  await expect(page.locator("#tip")).toContainText("collarbone");
  await page.waitForTimeout(880);
  await shot("shoulder");
  await page.click("#hold");
  const timestamp = await page.locator("#clock").innerText();
  await page.locator("#reach").focus();
  await page.keyboard.press("Home");
  await page.waitForTimeout(500);
  expect(await page.locator("#clock").innerText()).toBe(timestamp);
  await page.click("#hold");
  await page.click("#defaults");
  await select("Guard");
  await select("Hands");
  await page.waitForTimeout(810);
  await shot("guard");
  await select("Track sample footage");
  await page.waitForSelector('#signal:text("Tracking")');
  const modes = await page.evaluate(async () => {
    const result = new Set();
    for (let i = 0; i < 70; i++) {
      result.add(document.getElementById("feedback").textContent);
      await new Promise((r) => setTimeout(r, 60));
    }
    return [...result];
  });
  console.log(modes);
  await shot("hands");
  await select("Feet");
  await page.evaluate(() => {
    let v = document.querySelector("video");
    v.pause();
    v.currentTime = 3.42;
  });
  await page.waitForTimeout(850);
  await shot("feet");
  await expect(page.locator("#feedback")).toContainText("locked");
  await page.locator("#plant").focus();
  await page.keyboard.press("Home");
  await expect(page.locator("#feedback")).toContainText("off");
  await page.click("#defaults");
  await expect(page.locator("#plant")).toHaveValue("82");
  expect(errors).toEqual([]);
} finally {
  await b.close();
}
