import { chromium } from "@playwright/test";
const b = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await b.newPage({ viewport: { width: 1040, height: 765 } });
  page.on("pageerror", console.error);
  await page.goto("http://127.0.0.1:5193");
  await page.waitForSelector('#state:text("Running")');
  await page.click("#sample");
  await page.waitForSelector('#signal:text("Tracking")');
  await page.evaluate(() => {
    for (const [k, v] of Object.entries({
      strength: 160,
      damping: 52,
      filter: 0,
    })) {
      document.getElementById(k).value = v;
      document.getElementById(k).oninput();
    }
  });
  for (let idx = 0; idx < 6; idx++) {
    await page.evaluate((i) => {
      const v = document.querySelector("video");
      v.pause();
      v.currentTime = 2 + i;
    }, [0.32, 0.74, 1.18, 1.42, 2.72, 3.44][idx]);
    await page.waitForTimeout(620);
    await page.screenshot({ path: "legs" + idx + ".png" });
  }
} finally {
  await b.close();
}
