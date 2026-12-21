// Create a private, flat catalog for the optional loopback asset route.
import { execFileSync } from "node:child_process";
import { readdirSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
const [, , output, figures] = process.argv;
if (!output || !figures)
  throw Error("Expected output folder and Unstill figures directory");
const dir = resolve(output);
execFileSync(process.execPath, ["editor/export-soma.mjs", dir, figures], {
  stdio: "inherit",
});
const files = readdirSync(dir).filter((x) => /^unstill-[a-z]+\.glb$/.test(x));
execFileSync(
  process.execPath,
  ["editor/catalog-check.mjs", ...files.map((f) => resolve(dir, f))],
  { stdio: "inherit", env: { ...process.env, POSTERS: dir } },
);
const base = "https://languel.github.io/mediatheque/";
const response = await fetch(base + "catalog.json");
if (!response.ok) throw Error("Médiathèque unavailable");
const catalog = await response.json();
for (const item of catalog) {
  for (const field of [
    "media",
    "video_media",
    "thumb",
    "poster",
    "proxy",
    "original",
    "bvh",
  ]) {
    if (item[field]) item[field] = new URL(item[field], base).href;
  }
}
for (const file of files) {
  const id = file.slice(0, -4);
  const index = catalog.findIndex((r) => r.id === id);
  if (index !== -1) catalog.splice(index, 1);
  const name = id.slice(8);
  catalog.push({
    id,
    type: "item",
    title: "Unstill · " + name[0].toUpperCase() + name.slice(1) + " (SOMA77)",
    kind: "model",
    status: "local",
    summary: "Local sculpture for the SOMA77 rig",
    creators: ["Unstill"],
    collections: ["3d"],
    keywords: ["SOMA", "SOMA77", "Kilnfall", "Unstill"],
    tags: ["character", "rigged", "person"],
    rights: { status: "licensed", license: "CC0-1.0 AND Apache-2.0" },
    thumb: id + ".webp",
    poster: id + ".webp",
    media: file,
    original: file,
    bytes: statSync(resolve(dir, file)).size,
  });
}
writeFileSync(resolve(dir, "catalog.json"), JSON.stringify(catalog));
