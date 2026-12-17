import { chromium } from "@playwright/test";
import { writeFileSync } from "node:fs";
const b = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await b.newPage();
  await page.goto("http://127.0.0.1:5193");
  const frames = await page.evaluate(async () => {
    const v = document.createElement("video");
    const response = await fetch(
      "https://raw.githubusercontent.com/toyxyz/toyxyz_RGBMocap/5aae274434c49b8d85554a9645a1adf967abcef1/docs/samples/motion-capture.mp4",
    );
    if (!response.ok) throw new Error("Sample HTTP " + response.status);
    v.src = URL.createObjectURL(await response.blob());
    v.muted = true;
    await new Promise((r) => (v.onloadeddata = r));
    const w = new Worker("/tracker.js");
    function send(m) {
      return new Promise((res) => {
        w.onmessage = (e) => res(e.data);
        w.postMessage(m);
      });
    }
    await send("init");
    let result = [];
    for (let i = 0; i < 96; i++) {
      v.currentTime = 2 + (i + 0.2) / 24;
      await new Promise((r) => (v.onseeked = r));
      const image = await createImageBitmap(
        v,
        v.videoWidth * 0.114,
        v.videoHeight * 0.056,
        v.videoWidth * 0.218,
        v.videoHeight * 0.68,
      );
      const {
        pose,
        image: points,
        aspect,
      } = await send({ image, time: 1000 + (i * 1000) / 24 });
      image.close();
      result.push({ pose, image: points, aspect });
    }
    w.terminate();
    return result;
  });
  writeFileSync("sample-track.log", JSON.stringify(frames));
} finally {
  await b.close();
}
