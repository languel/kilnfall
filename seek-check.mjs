// Exercise cold seeks, rapid direction changes, resume, and revisiting
// a recently played frame. Run against Vite or set SITE_URL to Pages.
import { chromium, expect } from "@playwright/test";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const el = (id) => page.locator("#" + id);
  await page.goto(
    (process.env.SITE_URL || "http://127.0.0.1:5193/") +
      "?clip=betsy-ross-dance-1903",
  );
  await expect(el("record")).toBeEnabled({ timeout: 35000 });
  async function seek(t) {
    await el("clipTime").fill(String(t));
    await expect(el("play")).toHaveAttribute("title", "Resume simulation");
    await expect(el("signal")).toHaveText("Frame tracked", { timeout: 10000 });
    await expect(el("clipPosition")).toContainText(t.toFixed(3) + " /");
    await expect(el("stance")).toContainText(/legs? tracked/);
    console.log(t, await el("stance").innerText());
  }
  await seek(11.8);
  await el("recompute").click();
  await expect(el("signal")).toHaveText("Frame tracked", { timeout: 10000 });
  await expect(el("clipPosition")).toContainText("11.800 /");
  await expect(el("play")).toHaveAttribute("title", "Resume simulation");
  await el("referenceLayer").selectOption("over");
  await el("referenceMode").selectOption("follow");
  await el("autoMatch").click();
  await expect(el("planeSliders")).toBeVisible();
  await expect(el("referenceMode")).toHaveValue("fixed");
  const scale = await el("planeScale").inputValue();
  await el("planeX").fill("50");
  await el("autoMatch").click();
  await expect(el("planeScale")).toHaveValue(scale);
  await expect(el("planeX")).not.toHaveValue("50");
  await el("planeReset").click();
  await expect(el("planeScale")).toHaveValue("100");
  await el("referenceLayer").selectOption("off");
  await el("clipTime").focus();
  await expect(el("stepRate")).toHaveValue("24");
  await page.keyboard.press(".");
  await expect(el("signal")).toHaveText("Frame tracked", { timeout: 10000 });
  await expect(el("clipPosition")).toContainText("11.842 /");
  await el("previousFrame").click();
  await expect(el("signal")).toHaveText("Frame tracked", { timeout: 10000 });
  await expect(el("clipPosition")).toContainText("11.800 /");
  await seek(1.4);
  await seek(9);
  await seek(4.2);
  await el("clipTime").fill("7");
  await el("clipTime").fill("14");
  await seek(0);
  await el("play").click();
  await expect(el("signal")).toContainText("Tracking", { timeout: 10000 });
  await page.waitForFunction(
    () => document.querySelector("video").currentTime > 1.8,
  );
  await seek(1.4);
  await el("play").click();
  await expect(el("signal")).toContainText("Tracking", { timeout: 10000 });
  expect(errors).toEqual([]);
} finally {
  await browser.close();
}
