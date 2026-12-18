import { chromium, expect } from "@playwright/test";
// Run with Vite or SITE_URL pointing to Pages. Sample the visible status,
// since which exact frames reach the tracker depends on hardware.
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1120, height: 800 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  for (const clip of ["betsy-ross-dance-1903", "ella-lola-1898"]) {
    const url = new URL(process.env.SITE_URL || "http://127.0.0.1:5193/");
    url.searchParams.set("clip", clip);
    await page.goto(url.href);
    await expect(page.locator("#record")).toBeEnabled({ timeout: 35000 });
    await page.click('#controlTabs button:text-is("Feet")');
    await expect(page.locator("#jump")).toHaveValue("100");
    const samples = await page.evaluate(async () => {
      const video = document.querySelector("video"),
        status = document.querySelector("#feedback");
      const samples = [],
        start = performance.now();
      while (performance.now() - start < 35000) {
        const time = video.currentTime;
        samples.push({ time, text: status.textContent });
        if (time >= 19.3) break;
        await new Promise((r) => setTimeout(r, 40));
      }
      return samples;
    });
    expect(samples.at(-1).time).toBeGreaterThanOrEqual(19.3);
    const airborne = samples.filter((s) => /Takeoff|Airborne/.test(s.text));
    console.log(clip, airborne.length, "airborne samples of", samples.length);
    expect(airborne.filter((s) => s.text.includes("locked"))).toEqual([]);
    if (clip.startsWith("betsy")) {
      expect(airborne.some((s) => s.time >= 14)).toBe(true);
      expect(
        samples.some((s) => s.time >= 14 && s.text.includes("Landing")),
      ).toBe(true);
    }
    await page.locator("#jump").fill("0");
    await page.locator("#pushOff").fill("0");
    await page.click("#defaults");
    await expect(page.locator("#jump")).toHaveValue("100");
    await expect(page.locator("#pushOff")).toHaveValue("100");
  }
  expect(errors).toEqual([]);
} finally {
  await browser.close();
}
