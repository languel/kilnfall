// Replay the actual low-resolution Veditz clips against Vite or Pages.
// Run with npm run dev in a separate terminal, then node sign-check.mjs.
import { chromium, expect } from "@playwright/test";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1100, height: 810 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  for (const id of ["01", "02", "03"]) {
    const url = new URL(process.env.SITE_URL || "http://127.0.0.1:5193/");
    url.searchParams.set(
      "clip",
      "veditz-preservation-of-the-sign-language-1913/" + id,
    );
    await page.goto(url.href);
    await expect(page.locator("#record")).toBeEnabled({ timeout: 45000 });
    await page.selectOption("#character", "portrait");
    await page.selectOption("#focus", "upper");
    const samples = await page.evaluate(async () => {
      const video = document.querySelector("video"),
        samples = [];
      const start = performance.now();
      while (performance.now() - start < 22000) {
        const time = video.currentTime;
        samples.push({
          time,
          stance: document.querySelector("#stance").textContent,
          fingers: document.querySelector("#fingerStatus").textContent,
        });
        if (time >= 10) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      return samples;
    });
    await page.screenshot({ path: "sign-" + id + ".png" });
    console.log(
      id,
      samples.length,
      "samples,",
      samples.filter((s) => s.fingers.includes("21 points")).length,
      "with detailed hands",
    );
    expect(samples.filter((s) => /leg|hips/i.test(s.stance))).toEqual([]);
    expect(
      samples.filter((s) => s.stance === "Shoulders tracked").length,
    ).toBeGreaterThan(10);
    expect(samples.at(-1).time).toBeGreaterThanOrEqual(10);
  }
  expect(errors).toEqual([]);
} finally {
  await browser.close();
}
