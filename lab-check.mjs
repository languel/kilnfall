import { chromium, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1340, height: 880 },
  });
  const el = (id) => page.locator("#" + id);
  const errors = [];
  page.on("pageerror", (e) => {
    console.error(e);
    errors.push(e.message);
  });
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 250));
  });
  await page.goto(
    (process.env.SITE_URL || "http://127.0.0.1:5193/") + "?lab=face",
  );
  await expect(el("panes")).toBeVisible({ timeout: 35000 });
  await page.waitForTimeout(1550);
  const shot = (name) => page.screenshot({ path: name + ".png" });
  await shot("lab-demo");
  await el("compare").selectOption("soma");
  await page.waitForTimeout(400);
  await shot("lab-soma");
  await el("compare").selectOption("direct");
  if (process.env.TEST_VIDEO) {
    await page.setInputFiles("#pick", process.env.TEST_VIDEO);
    await expect(el("faceQuality")).toContainText("478 points", {
      timeout: 30000,
    });
    console.log(await el("faceQuality").innerText());
    await el("record").click();
    await page.waitForTimeout(2700);
    await el("record").click();
    await expect(el("csv")).toBeEnabled();
    await el("scrub").fill("0.5");
    console.log(await el("faceQuality").innerText());
    await shot("lab-take");
    const version = await el("scrub").inputValue();
    await el("character").selectOption("female");
    await expect(el("character")).toBeEnabled({ timeout: 30000 });
    await expect(el("character")).toHaveValue("female");
    await expect(el("scrub")).toHaveValue(version);
    await expect(el("play")).toHaveAttribute("title", "Resume simulation");
    await page.waitForTimeout(320);
    await shot("lab-female");
    await el("character").selectOption("portrait");
    await expect(el("character")).toHaveValue("portrait");
    await expect(el("scrub")).toHaveValue(version);
    console.log("Both SOMA Human presets kept the paused take at", version);
    for (const name of ["csv", "jsonTake"]) {
      const download = page.waitForEvent("download");
      await el(name).click();
      const d = await download;
      const file = await readFile(await d.path(), "utf8");
      if (name === "csv") {
        console.log(file.split("\n").length, "csv lines");
        if (process.env.CSV_FILE) await d.saveAs(process.env.CSV_FILE);
        expect(file.split("\n")[1].split(",")).toHaveLength(63);
      } else {
        const take = JSON.parse(file);
        const valid = take.frames.filter((f) => f.visible);
        console.log(
          valid.length,
          "valid /",
          take.frames.length,
          "peak quality",
          Math.max(...valid.map((f) => f.quality)),
        );
        expect(valid[0].landmarks.length).toBe(478 * 3);
        expect(Object.keys(valid[0].scores)).toHaveLength(51);
      }
    }
    await el("stop").click();
  }
  await el("focus").selectOption("auto");
  await expect(el("labPanel")).toBeHidden();
  expect(errors).toEqual([]);
} finally {
  await browser.close();
}
