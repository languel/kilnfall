# Puppet Studio handoff

[Live studio](https://languel.github.io/kilnfall/) · [User guide](README.md) · [Builds and deployments](https://github.com/languel/kilnfall/actions)

## ThreeEditor integration

Work in `~/dev/kilnfall-editor` on `codex/threeditor`. The [launcher and workflow](README.md#threeeditor-worktree) use `~/dev/threeditor-framing` on `codex/camera-framing` at `6e17d78` for camera tracking, inspector navigation and Streams access. [editor/serve.mjs](editor/serve.mjs) serves the host, a starter project, a bundled ES module and the built studio on one loopback origin. Restart `npm run editor` after edits. Run `npm run test:editor` in another terminal with Chrome installed. Standalone checks remain `npm test`, `npm run build` and `node pages-test.mjs`.

- [editor/mapping.js](editor/mapping.js) binds scene objects, assets and stream inputs. Appearance and source references live on the actor. Only the selected mapping receives live samples. [editor/rig.js](editor/rig.js) maps recognized humanoid bones and exposes actor-local camera targets through getFramingTargets. Verify imported characters with Rigged Figure, Cesium Man and CMU 05_03 from Médiathèque. Custom facial morph mapping and rig-specific manual handles remain open.
- [editor/addon.js](editor/addon.js) registers the capture panel and runtime. A persistent same-origin studio frame owns the solver and devices. [editor/bridge.js](editor/bridge.js) samples after clearance and shoulder corrections. The docked frame skips the second stage render.
- [editor/sources.js](editor/sources.js) uses the host input picker and materializes asset drops through the same controller. Project media can be reused. The capture iframe consumes the resolved file directly and keeps an independent decoder for scrubbing. The last pending editor seek wins while the worker loads. The native picker includes unsupported input kinds, so validate before replacing the active capture. The ASL library remains separate.
- [editor/actor.js](editor/actor.js) rebuilds transient geometry under a transformable Group using [soma.js](soma.js). The editor and runtime both sample the same pose stream. [editor/reference.js](editor/reference.js) copies guide buffers into the editor window for WebGL compatibility.
- [editor/transport.js](editor/transport.js) reads the native playhead on ticks and seeks. The studio follows it through the bridge in [main.js](main.js). The starter uses a 12-second range and fits video duration only while the range is managed and the scene has no clips. Theme changes follow the host signal.
- [editor/handles.js](editor/handles.js) projects actor-local joints into the main editor camera and commits on release. [editor/pose.js](editor/pose.js) solves two-link reaches, applies subtree rotations, and maps native pose keys to sample indices. Interpolation rotates offsets in parent space to preserve limb lengths. The initial version targets the single director viewport. Split views, anatomical limits and collision solving for hand-authored poses remain open.
- [editor/motion.js](editor/motion.js) stores solved samples in version 1 of actor.userData.kilnfall. Each recorded capture clip animates a scalar time in seconds for its take. Manual clips use sample indices instead. The baseline clock is -1. Position and expression values interpolate linearly and rotations use slerp. Preserve channel and bone order when reading saved takes. Recording updates the actor and timeline in one undo command.
- Current limits include whole-take editing, synchronous asset hosting on the editor origin and session-only source media. Deleting a clip leaves its take data on the actor. Per-bone key editing, pruning unused takes and self-contained publishing are future work.

## Standalone studio

The original application is the browser puppet in this repository. On the original development machine the checkout is at `~/dev/kilnfall/capture/puppet`. A fresh clone of `languel/kilnfall` is self-contained. Run the commands below from the directory containing `package.json`.

## Resume development

Use Node 24 and Chrome. Run `npm ci` on a fresh checkout. The prepare script downloads and verifies the assets. Run `npm run dev` and open [the local studio](http://127.0.0.1:5193/). Keep this server running for the optional browser checks below.

MediaPipe is the browser default. For GNM Edge, follow the [Python setup](README.md#local-gnm-edge-experiment) and run the local service on port 5195. The public site links to the local studio for GNM. Check the tracker status when comparing engines because an unavailable service or small crop can fall back to MediaPipe.

## Current behavior

- One studio handles body, hands and face. Stage contains character, color, framing, projection, orientation, grid, skeleton and camera motion. Full body and Orthographic are the defaults. Face framing exposes Face response and export. Select a SOMA Human for the comparison panes. Old `?lab=face` bookmarks still open.
- The stage buttons are X (side), Y (top), Z (front), projection, grid, puppet skeleton and reset view. Use Z and orthographic projection for a direct comparison.
- Press **P** to hide the panel. Press **Esc** or tap to restore it. Playback continues during presentation. The browser stores the theme and each SOMA character's color separately.
- **Free** starts in Full body and holds the current camera. Explicitly choosing a close-up or resetting the view composes it once. Automatic source and crop changes leave the camera alone. **Steady** is optional across all six framings. It leaves room for gestures, then eases toward the performer. **Original** restores the earlier zoom levels, continuous tracking in close-ups and fixed wide camera. Auto view can change framing with the crop in either mode.
- Keep camera composition separate from performance solving. [view.js](view.js) selects a subject and calculates each pane's visible dimensions. [camera-framing.js](camera-framing.js) measures displacement along the camera axes. The inner and outer thresholds prevent repeated starts and stops. The outer limit can move the camera immediately on a cut. The margins approximate the subject's size, so extreme manual zoom can still crop it.

## Comparing capture with the source

Enable **Stage → Reference plane → Overlay** or **Underlay**. [reference.js](reference.js) draws the plane on the solved side in split views. Video and 3D opacity are independent. Set both to zero to isolate the source landmarks and skeleton from [reference-guides.js](reference-guides.js). The bone button controls the puppet skeleton separately.

- **Fixed** starts with seven observations during playback or one paused frame. Switching to Fixed holds the current fit across seeks and loops. **Adaptive** follows sustained changes slowly. **Follow** continuously fits the source to the puppet.
- **Auto match** uses a confidence-weighted fit of the current landmarks and joints, discounts large discrepancies, fills X, Y and Scale under **Adjust** and switches to Fixed. It preserves the calibration. **Reset adjustments** restores that baseline. **Recalibrate** clears adjustments and replaces the baseline. None of these changes the solved pose.
- **Recompute pose** on a paused file bypasses cached observations and rebuilds tracking context at the same timestamp. Preserve the travel origin on seeks and loops. After a cut, wait for the first measured root before fitting. Orthographic projection keeps the puppet at a constant scale even when the filmed performer moves toward the camera.
- Comma and period step backward and forward. **Step fps** controls the time interval independently of playback speed. Variable-rate footage can repeat or skip frames.

## Regression checks

| Case | What to check |
| --- | --- |
| [Reach in Face view](https://languel.github.io/kilnfall/?character=portrait&focus=face) | Let one cycle play and switch Camera motion between Free, Steady and Original. The lean should remain visible in Steady. Check Side, Perspective and the two-pane comparison too. |
| [McCracken at 14.537 s](https://languel.github.io/kilnfall/?character=portrait&focus=full&clip=lancement-du-poids-par-l-athlete-americain-mccraken-1900&at=14.537) | Offset and resize the reference, then run Auto match twice. The slider values should repeat. Scrub to 19 s and back, then recompute. The fixed plane should stay put. Some limb and scale differences are expected. |
| [McCracken at 15.1 s](https://languel.github.io/kilnfall/?clip=lancement-du-poids-par-l-athlete-americain-mccraken-1900&character=portrait&focus=full&at=15.1) | In Front view, compare Motion → Pelvic tilt at 0% and 100%. Check the hip line, torso lean and both ankles, then mirror. |
| [Betsy Ross](https://languel.github.io/kilnfall/?clip=betsy-ross-dance-1903&character=portrait&focus=full) | Watch jumps, landing, travel and framing, then try Face with Steady. Compare with [Ella Lola](https://languel.github.io/kilnfall/?clip=ella-lola-1898) for turns. |
| [ASL near the face](https://languel.github.io/kilnfall/?clip=asl-flat-palm&character=portrait&focus=upper&at=1.7) | Check chin contact, wrist and sleeve clearance at 3.776 s from the front and side, then the high reach at 5.2 s. Check both hand views at quarter speed. The ASL studies are bundled separately from Médiathèque. |
| [Maria’s wink](https://languel.github.io/kilnfall/?clip=wink&character=portrait&focus=face) | Compare the source and solved face through the wink and title cut. Distinguish idle motion on lost tracking from camera movement. |

## Where to work

- [main.js](main.js) coordinates sources, transport and rendering. [tracker.js](tracker.js) runs detection. [input.js](input.js) and [fusion.js](fusion.js) combine observations. [take.js](take.js) handles recorded motion.
- [rig.js](rig.js) drives MuJoCo. [travel.js](travel.js), [support.js](support.js) and [feet.js](feet.js) handle travel, support and visual foot placement. Monocular depth and foot contacts remain estimates.
- [hand-constraints.js](hand-constraints.js), [hand-pair.js](hand-pair.js) and [face-contact.js](face-contact.js) handle anatomy and contact. The chest correction uses [two-link.js](two-link.js), shared with the leg solver, to move the wrist and elbow while preserving limb lengths. Recheck close reaches, crossing wrists and foot placement after changes.
- [face-lab.js](face-lab.js) still owns face session and comparison logic. [face-solve.js](face-solve.js) handles expression solving. [portrait-material.js](portrait-material.js) shades the human suit through a separate color uniform.
- [shoulder-shapes.js](shoulder-shapes.js) builds two relative deltoid targets and normal offsets for SOMA and both human presets. Arm elevation and lateral direction in torso space drive them after physics. Compare 0% and 100% under Controller → Shoulders on a paused Reach with a light suit. The shoulder can still crease near overhead. Recheck both sides if the topology, bind pose or proportions change.

## Verify and publish

Run these commands from the repository root. The final command starts its own preview server under the Pages subpath.

```sh
npm test
npm run build
node pages-test.mjs
```

With the development server running, use `node jump-check.mjs` for dance, `node seek-check.mjs` for scrubbing, paused recomputation and repeatable Auto match, and `node wardrobe-check.mjs` for character inspection. Remote clips depend on network access. The [verification guide](README.md#verification) lists additional checks.

[GitHub Actions](.github/workflows) runs the tests and build on pull requests and pushes to `main`. A successful main build publishes `dist` to Pages. Check the run for the pushed commit and verify the live site. Keep generated assets, local clips and test screenshots out of commits.
