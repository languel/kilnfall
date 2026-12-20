import { createServer } from "node:http";
import {
  readFileSync,
  realpathSync,
  createReadStream,
  statSync,
} from "node:fs";
import { resolve, extname } from "node:path";
import { homedir } from "node:os";
import { rolldown } from "rolldown";
import * as T from "three";

const root = realpathSync(
  process.env.THREEDITOR_DIR || resolve(homedir(), "dev/threeditor-framing"),
);
// Optional flat local catalog. Only publish the manifest and model previews
// to this loopback origin. Never expose a project or its source directory.
const catalog =
  process.env.KILNFALL_CATALOG_DIR &&
  realpathSync(process.env.KILNFALL_CATALOG_DIR);
const dist = realpathSync("dist");
const bundle = await rolldown({
  input: "editor/addon.js",
  external: /^three($|\/)/,
});
const {
  output: [{ code }],
} = await bundle.generate({ format: "es" });
await bundle.close();
const scene = new T.Scene();
scene.userData.timeline = {
  fps: 30,
  clips: [],
  frameEnd: 360,
  kilnfallEnd: 360,
};
scene.background = new T.Color(0x353942);
const actor = new T.Group();
actor.name = "Kilnfall";
actor.userData.kilnfall = {
  version: 1,
  character: "soma",
  color: "#eb492c",
  takes: [],
  clocks: {},
};
const key = new T.DirectionalLight(0xfff4ee, 2.4);
key.position.set(3, 5, 4);
scene.add(actor, new T.HemisphereLight(0xffffff, 0x87899a, 1.6), key);
const camera = new T.PerspectiveCamera(40, 1, 0.01, 1000);
camera.position.set(0.35, 1, 3.5);
camera.updateMatrix();
scene.updateMatrixWorld();
const app = JSON.stringify({
  metadata: {},
  project: {
    title: "Kilnfall",
    renderer: "WebGLRenderer",
    toneMapping: 7,
    toneMappingExposure: 1,
    cameraController: "orbit",
    presentation: { mode: "app" },
  },
  addons: [
    {
      id: "languel.kilnfall",
      name: "Kilnfall",
      url: "addon.js",
      enabled: true,
      options: {},
    },
  ],
  camera: camera.toJSON(),
  controls: { center: [0.35, 1, 0] },
  viewportTarget: [0.35, 1, 0],
  scene: scene.toJSON(),
  scripts: {},
  environmentType: "Default",
});
const types = {
  js: "text/javascript",
  mjs: "text/javascript",
  html: "text/html",
  css: "text/css",
  json: "application/json",
  wasm: "application/wasm",
  svg: "image/svg+xml",
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  mp4: "video/mp4",
  webm: "video/webm",
  woff2: "font/woff2",
  glb: "model/gltf-binary",
};
const port = Number(process.env.PORT || 5194);
const origin = "http://127.0.0.1:" + port;
createServer((req, res) => {
  try {
    if (
      req.headers.host !== origin.slice(7) ||
      !["GET", "HEAD"].includes(req.method)
    )
      throw Error();
    const path = decodeURIComponent(new URL(req.url, origin).pathname);
    res.setHeader(
      "Content-Type",
      types[extname(path).slice(1)] ||
        (path.endsWith("/") ? "text/html" : "application/octet-stream"),
    );
    res.setHeader("Cache-Control", "no-cache");
    if (
      catalog &&
      /^\/figures\/(?:catalog\.json|[a-zA-Z0-9_-]+\.(?:glb|webp))$/.test(path)
    ) {
      const file = realpathSync(resolve(catalog, path.slice(9)));
      if (!file.startsWith(catalog + "/") || !statSync(file).isFile())
        throw Error();
      res.setHeader("Content-Length", statSync(file).size);
      return createReadStream(file)
        .on("error", () => res.destroy())
        .pipe(res);
    }
    if (path === "/project/app.json") return res.end(app);
    if (path === "/project/addon.js") return res.end(code);
    if (path === "/kilnfall/iris.glb")
      return res.end(readFileSync("models/iris.glb"));
    const studio = path.startsWith("/kilnfall/");
    if (
      !studio &&
      !/^\/(?:$|index\.html$|(?:build|editor|examples|engine|addons|demos)\/)/.test(
        path,
      )
    )
      throw Error();
    const dir = studio ? dist : root;
    const file = realpathSync(
      resolve(dir, path.slice(studio ? 10 : 1) || "index.html"),
    );
    if (
      !file.startsWith(dir + "/") ||
      file.includes("/.") ||
      !statSync(file).isFile()
    )
      throw Error();
    res.setHeader("Content-Length", statSync(file).size);
    createReadStream(file)
      .on("error", () => res.destroy())
      .pipe(res);
  } catch {
    res.writeHead(404).end();
  }
}).listen(port, "127.0.0.1", () =>
  console.log(origin + "/#edit=" + origin + "/project/app.json"),
);
