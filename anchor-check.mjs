import { chromium, expect } from "@playwright/test";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1160, height: 840 },
  });
  page.on("pageerror", (e) => console.log(e.message));
  await page.goto(
    (process.env.SITE_URL || "http://127.0.0.1:5193/") +
      "?lab=face&clip=speech",
  );
  await expect(page.locator("#faceQuality")).toContainText("478 points", {
    timeout: 45000,
  });
  await page.selectOption("#compare", "single");
  await page.waitForTimeout(1500);
  const region = await page.locator("#canvas").boundingBox();
  const positions = [];
  const statuses = new Set();
  for (let i = 0; i < 22; i++) {
    const shot = await page.screenshot({ clip: region });
    const result = await page.evaluate(async (encoded) => {
      const canvas = document.createElement("canvas");
      const img = await createImageBitmap(
        await (await fetch("data:image/png;base64," + encoded)).blob(),
      );
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const readings = [0.705, 0.728, 0.745].map((y) => {
        const pixels = ctx.getImageData(0, img.height * y, img.width, 1).data;
        let lo = img.width,
          hi = 0;
        for (let x = 0; x < img.width; x++) {
          const [r, g, b] = pixels.subarray(x * 4, x * 4 + 3);
          if (r > 80 && r > g * 1.21 && r > b * 1.23) {
            lo = Math.min(x, lo);
            hi = Math.max(x, hi);
          }
        }
        return [lo, hi];
      });
      return {
        readings,
        status: document.querySelector("#portraitSignal")?.textContent,
      };
    }, shot.toString("base64"));
    statuses.add(result.status);
    positions.push(result.readings);
  }
  const ranges = [];
  for (let row = 0; row < 3; row++) {
    const pts = positions.map((p) => p[row]);
    const centers = pts.map(([a, b]) => (a + b) * 0.5);
    expect(pts.every(([a, b]) => b - a > 70)).toBe(true);
    ranges.push(Math.max(...centers) - Math.min(...centers));
  }
  console.log("Neck center travel, pixels at 3 heights", ranges, [...statuses]);
  if (process.env.CHECK_STILL) expect(Math.max(...ranges)).toBeLessThan(5);
} finally {
  await browser.close();
}
