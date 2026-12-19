import { chromium, expect } from "@playwright/test";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1240, height: 890 },
  });
  const el = (id) => page.locator("#" + id),
    errors = [];
  page.on("pageerror", (e) => {
    console.log(e);
    errors.push(e.message);
  });
  const root = process.env.SITE_URL || "http://127.0.0.1:5193/";
  await page.route("**/mediatheque/catalog.json", (route) => route.abort(), {
    times: 1,
  });
  await page.goto(root);
  await expect(page.locator("#canvas canvas")).toBeVisible({ timeout: 30000 });
  await el("file").click();
  await expect(el("retryCatalog")).toBeVisible();
  await el("retryCatalog").click();
  await expect(el("catalogStatus")).toContainText("playable", {
    timeout: 18000,
  });
  console.log(await el("catalogStatus").innerText());
  await el("videoPicker").screenshot({ path: "library.png" });
  const tag = (t) => page.locator('[data-tag="' + t + '"]');
  await tag("solo").click();
  await tag("hands").click();
  await el("catalogQuery").fill("razor");
  const cards = page.locator("#catalogGrid button");
  await expect(cards).toHaveCount(1);
  await cards.first().click();
  await expect(el("record")).toBeEnabled({ timeout: 40000 });
  await expect(page).toHaveURL(/clip=dull-razor-1900/);
  await el("file").click();
  await el("clearCatalog").click();
  await el("catalogScope").selectOption("all");
  await expect(page.locator("#catalogGrid a").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(el("record")).toBeEnabled();
  await page.goto(root + "?lab=face&clip=dull-razor-1900");
  await expect(el("faceQuality")).toContainText("478 points", {
    timeout: 45000,
  });
  await el("file").click();
  await page.setViewportSize({ width: 390, height: 804 });
  await el("catalogQuery").fill("#solo #body");
  await expect(cards.first()).toBeVisible();
  await el("videoPicker").screenshot({ path: "library-mobile.png" });
  const chooser = page.waitForEvent("filechooser");
  await el("openLocal").click();
  await (
    await chooser
  ).setFiles({
    name: "local.webm",
    mimeType: "video/webm",
    buffer: await (
      await page.request.get(
        "https://languel.github.io/mediatheque/items/dull-razor-1900/proxy.webm",
      )
    ).body(),
  });
  await expect(el("localName")).toHaveText("local.webm");
  await expect(el("record")).toBeEnabled({ timeout: 35000 });
  expect(new URL(page.url()).searchParams.has("clip")).toBe(false);
  expect(errors).toEqual([]);
  console.log("Studio, face link, catalog filters and local file passed");
} finally {
  await browser.close();
}
