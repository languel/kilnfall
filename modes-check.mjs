import { chromium, expect } from "@playwright/test";
const b = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await b.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e));
  await page.goto(process.env.SITE_URL || "http://127.0.0.1:5193/");
  await page.click("#sample");
  await expect(page.locator("#signal")).toContainText("Tracking", {
    timeout: 35000,
  });
  for (const mode of ["full", "crop", "off", "auto"]) {
    await page.selectOption("#handsMode", mode);
    await page.selectOption("#faceMode", mode === "crop" ? "auto" : mode);
    const status = page.locator("#featuresStatus");
    if (mode !== "auto") await expect(status).toContainText("Hands · " + mode);
    else await expect(status).not.toContainText("Hands · off");
    console.log(
      await status.innerText(),
      await page.locator("#weights").innerText(),
    );
  }
  await page.waitForTimeout(1000);
  await page.screenshot({ path: "modes.png" });
  expect(errors).toEqual([]);
} finally {
  await b.close();
}
