import { chromium, expect } from "@playwright/test";
const b = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 890 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const el = (id) => p.locator("#" + id);
  await p.goto(process.env.SITE_URL || "http://127.0.0.1:5193/");
  await expect(page.locator("#canvas canvas")).toBeVisible({ timeout: 30000 });
  if (process.env.IRIS) {
    await el("character").selectOption("iris");
    await expect(el("character")).toBeEnabled({ timeout: 30000 });
  }
  for (const [key, code] of [
    ["chin", "13_04"],
    ["cup", "137_26"],
    ["signal", "13_26"],
  ]) {
    await el("reference").selectOption(key);
    await expect(el("referenceLink")).toContainText(code, { timeout: 35000 });
    await expect(el("focus")).toHaveValue("upper");
    if (key === "chin") {
      await expect(el("clock")).toHaveText(/00:02/, { timeout: 15000 });
      await el("hold").click();
      await p.waitForTimeout(350);
      await p.screenshot({ path: "chin.png" });
      await el("side").click();
      await p.waitForTimeout(250);
      await p.screenshot({ path: "chin-side.png" });
      await el("hold").click();
    }
    console.log(code, "passed");
  }
  await p.getByText("Rest", { exact: true }).click();
  await expect(el("referenceLink")).toBeHidden();
  await expect(el("focus")).toHaveValue("full");
  expect(errors).toEqual([]);
} finally {
  await b.close();
}
