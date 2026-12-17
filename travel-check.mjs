import { chromium, expect } from "@playwright/test";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1270, height: 890 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e));
  await page.goto("http://127.0.0.1:5193");
  await page.click("#sample");
  await page.check("#trails");
  await expect(page.locator("#distance")).toHaveText(/Z 1\./, {
    timeout: 12000,
  });
  await page.waitForTimeout(520);
  await page.click("#hold");
  await page.waitForTimeout(320);
  const position = await page.innerText("#distance");
  console.log(position);
  await page.screenshot({ path: "travel.png" });
  await page.uncheck("#travel");
  await expect(page.locator("#travelInfo")).toBeHidden();
  await page.screenshot({ path: "inplace.png" });
  await page.check("#travel");
  await expect(page.locator("#distance")).toHaveText(position);
  await page.focus("#depth");
  await page.keyboard.press("Home");
  await expect(page.locator("#distance")).toContainText("Z 0.00");
  await page.click("#zero");
  await expect(page.locator("#distance")).toHaveText("X 0.00 · Z 0.00 m");
  await page.click("#stop");
  await expect(page.locator("#input")).toBeHidden();
  expect(errors).toEqual([]);
} finally {
  await browser.close();
}
