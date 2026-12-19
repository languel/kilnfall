// Public-domain signing excerpts. Times are offsets into the linked originals.
// Keep this set usable even when the external media catalog is unavailable.
const cdc = {
  agency: "CDC",
  page: "https://commons.wikimedia.org/wiki/File:ASL_Video_Series-_COVID-19_Do_Your_Part_to_Slow_the_Spread.webm",
  credit: "Amy E. Peterson · CDC, 2020",
};
const fema = {
  agency: "FEMA",
  page: "https://www.dvidshub.net/video/592079/fema",
  credit: "Eliezer Hernandez · FEMA, 2018",
};
const florence = {
  agency: "FEMA",
  page: "https://www.dvidshub.net/video/624790/fema-accessible-hurricane-florence-preparedness-psa",
  credit: "Raymond Piper · FEMA, 2018",
};

export const handStudies = [
  ["circle-and-spread", "Finger circle to open palm", cdc, 29, 7],
  ["two-hand-shapes", "Two-hand shapes and finger contact", cdc, 46, 8],
  ["thumb-and-index", "Thumb, index and curved hands", fema, 13, 7],
  ["palm-turn", "Palm rotation and crossing wrists", fema, 32, 8],
  ["flat-palm", "Flat palm and hands near the face", florence, 11, 7],
  ["cross-and-release", "Forearm crossing and release", florence, 34, 7],
].map(([slug, title, source, start, duration]) => ({
  ...source,
  id: "asl-" + slug,
  title,
  start,
  duration,
  fps: 30000 / 1001,
  media: new URL(`./asl/${slug}.mp4`, import.meta.url).href,
  thumb: new URL(`./asl/${slug}.jpg`, import.meta.url).href,
}));

export function renderStudies(grid, choose) {
  for (const clip of handStudies) {
    const card = document.createElement("div");
    const play = document.createElement("button");
    const image = new Image();
    image.alt = "";
    image.src = clip.thumb;
    const title = document.createElement("strong");
    title.textContent = clip.title;
    play.append(image, title);
    play.onclick = () => choose(clip);
    const link = document.createElement("a");
    link.href = clip.page;
    link.target = "_blank";
    link.rel = "noopener";
    link.title = clip.credit + " · Public domain";
    link.textContent =
      clip.agency +
      " original · 0:" +
      clip.start +
      "–0:" +
      (clip.start + clip.duration) +
      " ↗";
    card.append(play, link);
    grid.append(card);
  }
}
