// Pass one or more GLBs. Load through the browser decoder, exercise the
// imported rig in a transformed parent, then render a neutral preview.
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  let file;
  await page.route("http://localhost/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === "/")
      return r.fulfill({
        contentType: "text/html",
        body:
          '<script type="importmap">' +
          JSON.stringify({
            imports: {
              three: "/node_modules/three/build/three.module.js",
              "three/addons/": "/node_modules/three/examples/jsm/",
            },
          }) +
          "</script>",
      });
    if (path === "/model") return r.fulfill({ body: readFileSync(file) });
    return r.fulfill({
      contentType: "text/javascript",
      body: readFileSync("." + path),
    });
  });
  await page.goto("http://localhost/");
  for (file of process.argv.slice(2)) {
    const id = basename(file, ".glb");
    const { url, ...result } = await page.evaluate(async () => {
      const T = await import("three"),
        { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js"),
        { MeshoptDecoder } = await import(
          "three/addons/libs/meshopt_decoder.module.js"
        ),
        { bindRig, sceneRig } = await import("/editor/rig.js");
      const { scene: root, parser } = await new GLTFLoader()
        .setMeshoptDecoder(MeshoptDecoder)
        .loadAsync("/model");
      const doc = parser.json;
      if (
        doc.asset.extras?.meshLicense === "CC0-1.0" &&
        !doc.asset.extras.rigLicense
      ) {
        if (
          doc.skins ||
          doc.animations ||
          doc.nodes.length !== 1 ||
          !doc.meshes.length ||
          doc.meshes.some((mesh) =>
            mesh.primitives.some((p) =>
              Object.keys(p.attributes).some((a) =>
                /^(JOINTS|WEIGHTS)_/.test(a),
              ),
            ),
          )
        )
          throw Error("CC0 sculpture must contain only the unrigged artwork");
        return { count: 0, error: 0, meshOnly: true };
      }
      const mapping = bindRig(root),
        count = Object.keys(mapping).length;
      if (
        doc.asset.extras?.rigLicense === "Apache-2.0" &&
        (count !== 77 || !doc.asset.extras.license.includes("Apache License"))
      )
        throw Error("Incomplete SOMA77 binding or missing notice");
      root.rotation.y = 0.25;
      root.position.x = 1;
      const rig = sceneRig(root, mapping);
      let error = 0;
      if (count === 77) {
        const sample = [];
        for (let i = 0; i < 77; i++) {
          const b = root.getObjectByProperty("uuid", mapping[i].id);
          sample.push(
            ...root.worldToLocal(b.getWorldPosition(new T.Vector3())).toArray(),
            0,
            0,
            0,
            1,
          );
        }
        const before = rig.targets().left.position;
        rig.draw({ sample });
        error = before.distanceTo(rig.targets().left.position);
        const q = new T.Quaternion().setFromAxisAngle(
          new T.Vector3(0, 0, 1),
          0.7,
        );
        for (let i = 12; i <= 38; i++) q.toArray(sample, 7 * i + 3);
        rig.draw({ sample });
        if (before.distanceTo(rig.targets().left.position) < 0.15)
          throw Error("Arm did not move");
      }
      rig.dispose();
      root.position.x = 0;
      root.updateMatrixWorld(true);
      const scene = new T.Scene();
      scene.add(root);
      scene.background = new T.Color(0x88939d);
      const box = new T.Box3().setFromObject(root, true),
        c = box.getCenter(new T.Vector3()),
        size = box.getSize(new T.Vector3());
      const h = Math.max(size.x, size.y) * 0.55;
      const camera = new T.OrthographicCamera(-h, h, h, -h, 0.01, 100);
      camera.position.copy(c);
      camera.position.z += 5;
      camera.lookAt(c);
      scene.add(new T.HemisphereLight(0xfff6ed, 0x9faac5, 1.85));
      for (const [x, y, z, k] of [
        [3, 5, 4, 2.5],
        [-3, 3, -3, 3],
        [-2, 1, 3, 1],
      ]) {
        const light = new T.DirectionalLight(0xffffff, k);
        light.position.set(x, y, z);
        scene.add(light);
      }
      const renderer = new T.WebGLRenderer({ antialias: true });
      renderer.setSize(960, 960);
      renderer.render(scene, camera);
      const url = renderer.domElement.toDataURL("image/webp", 0.95);
      const triangles = renderer.info.render.triangles;
      renderer.dispose();
      renderer.forceContextLoss();
      return { count, error, triangles, url };
    });
    console.log(id, result);
    assert(result.error < 0.00001);
    if (process.env.POSTERS && url)
      writeFileSync(
        process.env.POSTERS + "/" + id + ".webp",
        Buffer.from(url.split(",")[1], "base64"),
      );
  }
} finally {
  await browser.close();
}
