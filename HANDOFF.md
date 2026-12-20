# Puppet Studio handoff

[Live studio](https://languel.github.io/kilnfall/) · [User guide](README.md) · [Builds and deployments](https://github.com/languel/kilnfall/actions)

The current application is the browser puppet in this repository. On the original development machine the checkout is at `~/dev/kilnfall/capture/puppet`. A fresh clone of `languel/kilnfall` is self-contained. Run the commands below from the directory containing `package.json`.

## Resume development

Use Node 24 and Chrome. Run `npm ci` on a fresh checkout. The prepare script downloads and verifies the assets. Run `npm run dev` and open [the local studio](http://127.0.0.1:5193/). Keep this server running for the optional browser checks below.

MediaPipe is the browser default. For GNM Edge, follow the [Python setup](README.md#local-gnm-edge-experiment) and run the local service on port 5195. The public site links to the local studio for GNM. Check the tracker status when comparing engines because an unavailable service or small crop can fall back to MediaPipe.

## Current behavior

- One studio handles body, hands and face. Stage contains character, color, framing, projection, orientation, grid, skeleton and camera motion. Full body and Orthographic are the defaults. Face framing exposes Face response and export. Select a SOMA Human for the comparison panes. Old `?lab=face` bookmarks still open.
- `reference.js` fits the front video plane in world space. Check Overlay and Underlay on a paused frame, then scrub in Fixed mode. Try Recompute pose and confirm the time and plane stay fixed. Only Recalibrate should fit the paused frame again in Fixed mode. The separate render pass is on the solved side in split views. Check independent layer opacity and the source guides in `reference-guides.js`. Run `node seek-check.mjs` for source stepping and scrubbing.
- Press **P** to hide the panel. Press **Esc** or tap to restore it. Playback continues during presentation. The browser stores the theme and each SOMA character's color separately.
- **Free** starts in Full body and holds the current camera. Explicitly choosing a close-up or resetting the view composes it once. Automatic source and crop changes leave the camera alone. **Steady** is optional across all six framings. It leaves room for gestures, then eases toward the performer. **Original** restores the earlier zoom levels, continuous tracking in close-ups and fixed wide camera. Auto view can change framing with the crop in either mode.
- Keep camera composition separate from performance solving. [view.js](view.js) selects a subject and calculates each pane's visible dimensions. [camera-framing.js](camera-framing.js) measures displacement along the camera axes. The inner and outer thresholds prevent repeated starts and stops. The outer limit can move the camera immediately on a cut. The margins approximate the subject's size, so extreme manual zoom can still crop it.

## Regression checks

| Case | What to check |
| --- | --- |
| [Reach in Face view](https://languel.github.io/kilnfall/?character=portrait&focus=face) | Let one cycle play and switch Camera motion between Free, Steady and Original. The lean should remain visible in Steady. Check Side, Perspective and the two-pane comparison too. |
| [McCracken at 15.1 s](https://languel.github.io/kilnfall/?clip=lancement-du-poids-par-l-athlete-americain-mccraken-1900&character=portrait&focus=full&at=15.1) | In Front view, compare Motion → Pelvic tilt at 0% and 100%. Check the hip line, torso lean and both ankles, then mirror. |
| [Betsy Ross](https://languel.github.io/kilnfall/?clip=betsy-ross-dance-1903&character=portrait&focus=full) | Watch jumps, landing, travel and framing, then try Face with Steady. Compare with [Ella Lola](https://languel.github.io/kilnfall/?clip=ella-lola-1898) for turns. |
| [ASL near the face](https://languel.github.io/kilnfall/?clip=asl-flat-palm&character=portrait&focus=upper&at=1.7) | Check chin contact, then scrub to 5.2 s for the high reach. Check both hand views at quarter speed. The ASL studies are bundled separately from Médiathèque. |
| [Maria’s wink](https://languel.github.io/kilnfall/?clip=wink&character=portrait&focus=face) | Compare the source and solved face through the wink and title cut. Distinguish idle motion on lost tracking from camera movement. |

## Where to work

- [main.js](main.js) coordinates sources, transport and rendering. [tracker.js](tracker.js) runs detection. [input.js](input.js) and [fusion.js](fusion.js) combine observations. [take.js](take.js) handles recorded motion.
- [rig.js](rig.js) drives MuJoCo. [travel.js](travel.js), [support.js](support.js) and [feet.js](feet.js) handle travel, support and visual foot placement. Monocular depth and foot contacts remain estimates.
- [hand-constraints.js](hand-constraints.js), [hand-pair.js](hand-pair.js) and [face-contact.js](face-contact.js) handle anatomy and contact. Check close reaches and crossing wrists after changing priorities.
- [face-lab.js](face-lab.js) still owns face session and comparison logic. [face-solve.js](face-solve.js) handles expression solving. [portrait-material.js](portrait-material.js) shades the human suit through a separate color uniform.
- [shoulder-shapes.js](shoulder-shapes.js) builds two relative deltoid targets and normal offsets for SOMA and both human presets. Arm elevation and lateral direction in torso space drive them after physics. Compare 0% and 100% under Controller → Shoulders on a paused Reach with a light suit. The shoulder can still crease near overhead. Recheck both sides if the topology, bind pose or proportions change.

## Verify and publish

Run these commands from the repository root. The final command starts its own preview server under the Pages subpath.

```sh
npm test
npm run build
node pages-test.mjs
```

With the development server running, use `node jump-check.mjs` for dance, `node seek-check.mjs` for scrubbing and `node wardrobe-check.mjs` for character inspection. Remote clips depend on network access. The [verification guide](README.md#verification) lists additional checks.

[GitHub Actions](.github/workflows) runs the tests and build on pull requests and pushes to `main`. A successful main build publishes `dist` to Pages. Check the run for the pushed commit and verify the live site. Keep generated assets, local clips and test screenshots out of commits.
