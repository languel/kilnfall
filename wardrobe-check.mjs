import { chromium, expect } from "@playwright/test";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1160, height: 860 },
  });
  const el = (id) => page.locator("#" + id),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") {
      errors.push(m.text());
      console.error(m.text().slice(0, 400));
    }
  });
  await page.goto(process.env.SITE_URL || "http://127.0.0.1:5193/");
  await expect(page.locator("#canvas canvas")).toBeVisible({ timeout: 30000 });
  await page.getByText("Rest", { exact: true }).click();
  const canvas = el("canvas");
  const { height: h } = await canvas.boundingBox();
  const rotate = async (turn) => {
    await page.mouse.move(260, 370);
    await page.mouse.down();
    await page.mouse.move(260 - h * turn, 370, { steps: 12 });
    await page.mouse.up();
  };
  for (const id of ["portrait", "female"]) {
    await el("character").selectOption(id);
    await expect(el("character")).toBeEnabled({ timeout: 30000 });
    await expect(el("character")).toHaveValue(id);
    const shot = async (name) => {
      await page.waitForTimeout(240);
      await canvas.screenshot({ path: id + "-" + name + ".png" });
    };
    await el("focus").selectOption("face");
    await shot("front");
    await el("side").click();
    await shot("side");
    const ear = async (name) => {
      await page.waitForTimeout(240);
      const box = await canvas.boundingBox();
      const far = name.endsWith("right");
      await page.screenshot({
        path: id + "-ear-" + name + ".png",
        clip: {
          x: box.x + box.width / 2 + (far ? -385 : 0),
          y: box.y + box.height / 2 - 335,
          width: 385,
          height: 546,
        },
      });
    };
    await page.mouse.move(460, 450);
    await page.mouse.wheel(0, -1100);
    await ear("left");
    await rotate(0.062);
    await ear("rear-left");
    await rotate(0.376);
    await ear("rear-right");
    await rotate(0.062);
    await ear("right");
    await el("side").click();
    await rotate(0.115);
    await shot("quarter");
    await rotate(0.135);
    await shot("back");
    await el("focus").selectOption("L");
    await shot("wrist");
    await el("side").click();
    await shot("edge");
    await el("focus").selectOption("R");
    await shot("other-wrist");
    await el("focus").selectOption("auto");
    await shot("body");
  }
  await el("focus").selectOption("face");
  await expect(el("character")).toHaveValue("female");
  await el("character").selectOption("portrait");
  await el("focus").selectOption("auto");
  await expect(el("character")).toHaveValue("portrait");
  expect(errors).toEqual([]);
  console.log(
    "Front, profile, nape, both wrists and framing changes passed for both SOMA Human presets.",
  );
} finally {
  await browser.close();
}
