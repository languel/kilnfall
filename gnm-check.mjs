// Run with both the local studio and GNM service running.
import { chromium, expect } from "@playwright/test";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1260, height: 760 },
  });
  await page.addInitScript(() => {
    window.samples = [];
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        this.addEventListener("message", ({ data: d }) => {
          if (!d.face) return;
          const latency = performance.now() - d.time;
          setTimeout(() => {
            if (d.measurement)
              samples.push({
                latency,
                gnm: !!d.face.gnm,
                at: d.mediaTime,
                ...d.measurement.metrics,
              });
          });
        });
      }
    };
  });
  await page.goto(
    "http://127.0.0.1:5193/?character=portrait&focus=face&gnm=1&clip=asl-flat-palm&at=2.2",
  );
  await expect(page.locator("#signal")).toHaveText("Frame tracked", {
    timeout: 25000,
  });
  await expect(page.locator("#faceQuality")).toContainText("729 points");
  await page.locator("#corrections").fill("0");
  await expect
    .poll(() =>
      page
        .locator('[data-key="mouthSmileLeft"]')
        .evaluate(
          (el) =>
            el.querySelector("i").style.width ===
            el.querySelector("b").style.width,
        ),
    )
    .toBe(true);
  await page.click("#neutral");
  await page.locator("#gnmWeight").fill("0");
  await expect(page.locator("#calibration")).toContainText("Calibrated");
  await page.locator("#gnmWeight").fill("100");
  await expect(page.locator("#neutral")).toHaveText("Reset neutral face");
  await expect(page.locator("#clipPosition")).toContainText("2.200 /");
  console.log("Paused corrections, GNM influence and calibration passed");
  for (const clip of ["speech", "wink"]) {
    await page.goto("http://127.0.0.1:5193/?lab=face&gnm=1&clip=" + clip);
    for (const mode of ["gnm", "auto"]) {
      await page.selectOption("#faceMode", mode);
      await expect(page.locator("#faceQuality")).toContainText(
        mode === "gnm" ? "729 points" : "478 points",
        { timeout: 25000 },
      );
      await page.evaluate(() => {
        samples.length = 0;
      });
      await page.waitForTimeout(clip === "wink" ? 8250 : 4200);
      const frames = await page.evaluate(() => samples);
      const valid = frames.filter((f) => f.gnm === (mode === "gnm"));
      expect(valid.length).toBeGreaterThan(10);
      const ms = valid.map((f) => f.latency).sort((a, b) => a - b);
      console.log(
        clip,
        mode,
        valid.length,
        "face samples, median / p95 ms",
        ...[0.5, 0.95].map((q) => Math.round(ms[Math.floor(ms.length * q)])),
        "peak lip gap",
        Math.max(...valid.map((f) => f.gap)).toFixed(3),
        "peak lid difference",
        Math.max(...valid.map((f) => Math.abs(f.lidLeft - f.lidRight))).toFixed(
          3,
        ),
      );
    }
  }
  await page
    .context()
    .route("http://127.0.0.1:5195/**", (route) => route.abort());
  await page.selectOption("#faceMode", "gnm");
  await expect(page.locator("#featuresStatus")).toContainText("GNM offline");
  await expect(page.locator("#faceQuality")).toContainText("478 points");
  console.log("Offline fallback passed");
} finally {
  await browser.close();
}
