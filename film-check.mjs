import { chromium, expect } from "@playwright/test";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1240, height: 940 },
  });
  const el = (id) => page.locator("#" + id);
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 300));
  });
  await page.goto(
    (process.env.SITE_URL || "http://127.0.0.1:5193/") +
      "?lab=face&clip=speech",
  );
  await expect(el("panes")).toBeVisible({ timeout: 35000 });
  for (const [clip, duration] of Object.entries({
    speech: 2.2,
    wink: 8,
    eyes: 11.7,
    sneeze: 4.5,
  })) {
    if (clip !== "speech") await el("film").selectOption(clip);
    await expect(el("record")).toBeEnabled({ timeout: 30000 });
    if (clip === "eyes") {
      await expect(el("clipTime")).toBeVisible();
      await el("clipTime").fill("12");
      await expect(el("play")).toHaveAttribute("title", "Resume simulation");
      await expect(el("faceQuality")).toContainText("478 points", {
        timeout: 10000,
      });
      await expect(el("clipPosition")).toContainText("12.000 /");
      await page.screenshot({ path: "human-seek.png" });
      await el("play").click();
    }
    await el("record").click();
    await page.waitForTimeout(1250);
    await page.screenshot({ path: clip + ".png" });
    await page.waitForTimeout(duration * 1000 - 1250);
    if (await el("record").isVisible()) await el("record").click();
    if (await el("jsonTake").isDisabled()) {
      console.log(clip, "NO FACE");
      errors.push(clip);
      continue;
    }
    const event = page.waitForEvent("download");
    await el("jsonTake").click();
    const take = JSON.parse(
      await (await event).createReadStream().then(async (r) => {
        let s = "";
        for await (const buf of r) s += buf;
        return s;
      }),
    );
    const valid = take.frames.filter((f) => f.visible);
    if (clip === "wink") {
      const strength = (f) =>
        Math.abs(f.scores.eyeBlinkLeft - f.scores.eyeBlinkRight);
      const best = valid.reduce((a, b) => (strength(a) > strength(b) ? a : b));
      // Default mirror puts both the wink and leading smile on avatar right.
      const peak = valid.filter((f) => f.mediaTime >= 6 && f.mediaTime < 7.1);
      expect(
        peak.some(
          ({ scores: s }) =>
            s.eyeBlinkRight > 0.65 &&
            s.eyeBlinkLeft < 0.2 &&
            s.mouthSmileRight > s.mouthSmileLeft + 0.12,
        ),
      ).toBe(true);
      await el("scrub").fill(best.at.toFixed(3));
      await page.waitForTimeout(320);
      await page.screenshot({ path: "human-wink.png" });
    }
    const range = (fn) =>
      [Math.min(...valid.map(fn)), Math.max(...valid.map(fn))]
        .map((x) => x.toFixed(2))
        .join("–");
    console.log(
      clip,
      valid.length,
      "/",
      take.frames.length,
      "blink L/R",
      range((f) => f.scores.eyeBlinkLeft),
      range((f) => f.scores.eyeBlinkRight),
      "jaw",
      range((f) => f.scores.jawOpen),
      "wink",
      range((f) => Math.abs(f.scores.eyeBlinkLeft - f.scores.eyeBlinkRight)),
    );
  }
  expect(errors).toEqual([]);
} finally {
  await browser.close();
}
