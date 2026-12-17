import { chromium, expect } from "@playwright/test";
const b = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await b.newPage({ viewport: { width: 1180, height: 810 } });
  page.on("pageerror", console.error);
  page.on("console", (m) => {
    if (m.text().includes("Face") || m.text().includes("Error"))
      console.log(m.text().slice(0, 250));
  });
  await page.goto(process.env.SITE_URL || "http://127.0.0.1:5193/");
  await page.waitForSelector('#state:text("Running")');
  await page.setInputFiles("#pick", process.env.TEST_VIDEO);
  await page.waitForTimeout(2300);
  await page.screenshot({ path: "portrait.png" });
  console.log(await page.innerText("#signal"), await page.innerText("#stance"));
  await expect(page.locator("#signal")).toContainText("Face");
  await expect(page.locator("#travel")).toBeHidden();
} finally {
  await b.close();
}
