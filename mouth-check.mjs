import { chromium, expect } from "@playwright/test";

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 860 },
  });
  const el = (id) => page.locator("#" + id);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().startsWith("INFO:"))
      errors.push(m.text().slice(0, 700));
  });
  await page.goto(
    (process.env.SITE_URL || "http://127.0.0.1:5193/") +
      "?lab=face&clip=speech",
  );
  await expect(el("record")).toBeEnabled({ timeout: 30000 });
  await el("record").click();
  await page.waitForTimeout(2500);
  await el("record").click();
  const dl = page.waitForEvent("download");
  await el("jsonTake").click();
  let s = "";
  for await (const chunk of await (await dl).createReadStream()) s += chunk;
  const frames = JSON.parse(s).frames.filter((f) => f.visible);
  const pick = (fn) =>
    frames.reduce((a, b) => (fn(a.scores) > fn(b.scores) ? a : b));
  const round = pick((a) => a.mouthPucker + a.mouthFunnel);
  const open = pick((a) => a.jawOpen);
  const bite = pick(
    (a) =>
      a.mouthSmileLeft + a.mouthSmileRight - 4 * Math.abs(a.jawOpen - 0.35),
  );
  const closed = pick((a) => -a.jawOpen);
  expect(round.scores.mouthPucker).toBeGreaterThan(0.6);
  expect(open.scores.jawOpen).toBeGreaterThan(0.4);
  expect(bite.scores.mouthSmileLeft).toBeGreaterThan(0.35);
  expect(closed.scores.jawOpen).toBeLessThan(0.1);
  if (process.env.CLOSE) {
    await el("compare").selectOption("single");
    await page.mouse.move(420, 410);
    await page.mouse.wheel(0, -1020);
    await page.waitForTimeout(450);
  }
  for (const preset of ["portrait", "female"]) {
    await el("humanPreset").selectOption(preset);
    await expect(el("humanPreset")).toBeEnabled();
    for (const [name, f] of Object.entries({ bite, round, open, closed })) {
      await el("scrub").fill(f.at.toFixed(3));
      await page.waitForTimeout(220);
      await page.screenshot({
        path: "speech-" + preset + "-" + name + ".png",
        clip: process.env.CLOSE
          ? { x: 185, y: 423, width: 485, height: 345 }
          : { x: 0, y: 250, width: 840, height: 380 },
      });
    }
  }
  expect(errors).toEqual([]);
  console.log(
    "Speech replay and mouth captures passed for both SOMA Human presets",
  );
} finally {
  await browser.close();
}
