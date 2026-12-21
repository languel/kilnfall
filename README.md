# Kilnfall Puppet Studio

[Launch Puppet Studio](https://languel.github.io/kilnfall/) · [Open Face view](https://languel.github.io/kilnfall/?character=portrait&focus=face) · [Developer handoff](HANDOFF.md) · [CI and deployments](https://github.com/languel/kilnfall/actions)

Drive SOMA, SOMA Human or Iris with a webcam, local video or scripted studies. Use a current browser with WebGL 2. Start with **Track sample footage**, then try **Camera** and allow video access.

## ThreeEditor worktree

The `codex/threeditor` branch adds Kilnfall to a local ThreeEditor scene. Use Node 24 or later. The host checkout stays separate. If it lives elsewhere, set `THREEDITOR_DIR` to its absolute path.

```sh
git clone -b codex/camera-framing https://github.com/languel/threeditor.git ~/dev/threeditor-framing
git clone -b codex/threeditor https://github.com/languel/kilnfall.git ~/dev/kilnfall-editor
cd ~/dev/kilnfall-editor
npm ci
npm run editor
```

Open the [local editor starter](http://127.0.0.1:5194/#edit=http://127.0.0.1:5194/project/app.json). This URL loads a fresh project. **Save a copy before reloading.** Reopen your copy in the same editor and choose **Turn On** for the trusted Kilnfall add-on if prompted. Keep the local server running for model assets.

1. Open **K → Motion mapping**. Drop a rigged character from Assets or its root from the Outliner onto **Character**. The plus button opens the asset picker. Try Rigged Figure or Cesium Man. Use the gear to open **Properties → Add-ons → Character** for built-in model and color settings.
2. Choose a **Source** and leave the driver on **Capture**. Use the **ThreeEditor timeline** to play, pause, step and scrub. Time zero maps to the start of the source. Playback speed scales source time. The empty starter range fits a loaded video. Once you author a range or add clips, adjust End in ThreeEditor as needed.
3. **Record take** starts the editor transport and captures up to 12 seconds. **Finish take** ends early. **Takes** plays the recorded motion. Move the clip or edit its two time keys to retime playback. The newest active take wins overlaps.
4. Select the Director or a scene camera. In Object properties, set **Frame target** to the actor and choose **Frame point** for full body, upper body, face or a hand. **Frame now** works in Free mode. **Keep in frame** allows small movements while **Follow** tracks continuously. For comparison, use a front orthographic camera and **Reference alignment** in the mapping panel.
5. Use the sun or moon button to change the editor and embedded studio together. The capture controls also follow ThreeEditor theme preferences.

One character receives live capture at a time. Other characters can play recorded takes. Imported humanoids use approximate skeleton retargeting for recognized body and finger joints. Facial expressions require a built-in face rig.

### SOMA77 and Unstill figures

In Assets → Mediatheque search for **SOMA77** or **Iris**. Drag a model onto Character. The [SOMA77 GLB](https://languel.github.io/mediatheque/items/soma77/media.glb) uses the [MotionBricks rig](https://github.com/NVlabs/motionbricks/blob/v0.2.0/LICENSE) in metres with Y up. It carries the Apache license in glTF asset extras. The native binding path uses the 77 joint names and Kilnfall bind-relative rotation convention. The [Iris GLB](https://languel.github.io/mediatheque/items/iris-mpfb/media.glb) is an alternative derived from TalkingHead’s CC0 MPFB example. Imported Iris uses generic retargeting. Choose the built-in Iris for facial animation.

Search **Unstill** for Aril, Axis, Brijn, Cinder, Lattice and Mannequin. Drag the character from the public catalog to use its SOMA77 rig. Each [Médiathèque item](https://languel.github.io/mediatheque/#/unstill-aril) also offers a separate **CC0 mesh** without bones, skin weights or animation. Only the original sculpture is CC0. Keep the Apache 2.0 notices when distributing the rigged GLB.

Rebuild the reference rig with `node editor/export-soma.mjs /tmp/soma-export`. To preview local exports from the Unstill checkout with Chrome installed, run these commands from the Kilnfall worktree.

```sh
node editor/local-catalog.mjs ~/dev/unstill-catalog ~/dev/unstill/public/figures
KILNFALL_CATALOG_DIR=~/dev/unstill-catalog npm run editor
```

Under Assets → Mediatheque → Catalog connection, enter `http://127.0.0.1:5194/figures/` and choose **Connect / refresh**. Search **Unstill**. The local catalog combines a snapshot of public records with local exports served over loopback. Restore `https://languel.github.io/mediatheque/` to use the live public catalog. The local export also writes the six unrigged GLBs to the output directory’s `cc0/` subfolder.

### Manual posing

Choose **Pose** from the driver menu to pause on the current frame. Use **Key pose** to save the starting pose. Move the editor playhead, then drag a joint. Hands and feet use two-link inverse kinematics. Drag the pelvis to translate the body while low feet try to stay planted. Alt-drag to move in depth. Escape cancels a drag.

Each completed drag writes a whole-body key on the **Pose keys** clip. To rotate a joint in local space, select it and use X, Y or Z in 5° steps. Hold Shift for 1° increments. Undo and redo work per edit. Use **Set rest pose** to change the pose outside clips. The first take supplies an initial rest pose.

The handles target the SOMA skeleton in the main viewport. Iris and imported characters retarget that skeleton, so their proportions can place the mesh slightly away from a handle. Manual edits preserve segment lengths but do not run the capture solver’s full collision or joint-limit checks.

### ThreeEditor sources

Drop a video asset or a scene video plane onto **Source**. Use **…** to search Project, My assets and Médiathèque. Choose video or animation with a video copy. Use **≋** to open **Streams → Audio and video**. Assigned videos and active webcams appear in the Source menu. **Local file / ASL** opens the separate file and signing library controls.

ThreeEditor manages imported media and can reuse a file already in Project. ThreeEditor drives Kilnfall’s video decoder from its timeline. Choosing a webcam already active in Streams clones its track so stopping Kilnfall leaves the other input running. The scene stores poses, take timing and project or stream references per actor. Reconnect unavailable inputs after reopening. Local files, reference layers, studio controls and camera permissions stay in the capture session. The editor needs the local asset server even for saved projects. The optional GNM helper must be started from this branch to accept the editor origin on port 5194. MediaPipe remains the default.

## Run locally

Install Node.js 24 and run

```sh
git clone -b codex/threeditor https://github.com/languel/kilnfall.git
cd kilnfall
npm ci
npm run dev
```

Open http://127.0.0.1:5193. The install downloads checksummed SOMA and MediaPipe assets. The sample button fetches the original RGB MoCap demo from GitHub and uses a four-second crop in the browser. Camera and local video processing stay on the device.

GitHub Actions tests pull requests and pushes to main, including a Chromium smoke test under /kilnfall/. A passing main build deploys dist to Pages.

## Presentation and controls

Press **P** or use the panel button beside the theme switch to fill the window with the stage. Tap the stage or press **Esc** to bring the controls back. Dragging still orbits the camera. **Space** pauses or resumes playback when the stage has focus.

Click a section heading to fold it independently. Playback and display controls stay at the top of the panel. The sun and moon switch changes the panel and stage together. Kilnfall starts with your system theme and remembers your choice in this browser.

Under **Stage**, click the color swatch to change SOMA’s base color or the suit on either SOMA Human. Each character keeps its own color in this browser. The reset arrow next to the hex value restores that character’s original color.

The Stage dropdowns control framing and camera motion. Below them, **X** looks from the side, **Y** from above and **Z** from the front. The next button toggles orthographic (highlighted) and perspective projection.

The studio opens in **Full body** with **Stage → Camera motion → Free**. Choose a framing to compose the shot once, then orbit, pan or zoom. Switching to Free from another mode keeps the current shot. The performer can leave the frame. Use **Reset view** to frame the current subject again.

| Camera motion | Behavior |
| --- | --- |
| **Free** (default) | Holds your camera through playback and source changes. |
| **Steady** | Gives gestures room and follows larger movements in all framings. |
| **Original** | Tracks close-ups continuously and keeps the wide camera fixed. |

Camera motion leaves recorded poses untouched.

### Reference plane

With a video or live camera, choose **Stage → Reference plane → Overlay** or **Underlay**. Enabling it aligns the camera to **Z** (front). Use orthographic projection for a direct comparison. Adjust **Video opacity** and **3D opacity** independently from 0–100%. The plane shares stage zoom and pan, respects Mirror input and stays in the front plane if you orbit.

Enable **Landmarks** for source body (green), hand (blue) and face (yellow) points. **Skeleton** connects detected body and hand joints. The bone icon above still controls the 3D skeleton. For a guides-only view set both opacities to zero.

Use **Previous frame** (comma) and **Next frame** (period) below the video to pause and inspect a frame. **Step fps** sets the interval for those buttons independently of playback speed. The studio uses catalog rates when available and otherwise starts at 30 fps and estimates the rate during playback. You can override the rate. Stepping is time-based and may skip or repeat frames in variable-rate video.

The fit uses visible body landmarks or the outer eye corners in Face view. It preserves the source aspect ratio, so differences in proportions and pose remain visible. **Fixed** (default) holds the median fit of seven observations during playback or the current fit when enabled while paused. **Adaptive** slowly adjusts after a sustained change. **Follow** fits continuously, including on a paused seek. Switching to Fixed freezes the current fit.

Use **Auto match** in front orthographic view to fit the reference to the current puppet. It fills the X, Y and Scale controls, switches to Fixed and keeps the underlying calibration. It weights visible joints by confidence, gives the arms less influence and discounts large discrepancies. Face view uses the outer eye corners. **Reset adjustments** restores the baseline.

Pause on a clear frame and use **Recalibrate** to refit the plane and clear manual offsets. **Adjust** moves X and Y in percent of fitted video height and scales around the performer. **Reset adjustments** keeps the calibration. Orthographic projection keeps the puppet at a constant scale even when the source performer changes apparent size.

Below the paused file transport, **Recompute pose** runs tracking again with fresh neighboring frames and bypasses saved observations. It keeps the playhead, the scene travel origin and any fixed plane calibration. File takes use the original clip. Camera takes store landmarks only.

## First session

1. Try **Reach**, **Guard**, **Squat** and **Rest**. Drag near either wrist for a temporary frontal arm override. Release to follow the source again. Drag empty space to orbit, right-drag to pan and scroll to zoom. Under **Stage**, switch between **Orthographic** and **Perspective**, align the camera with **Front** or **Side**, toggle the floor grid or skeleton, or reset the view. **Full body** is the default. For a moving close-up, choose **Face** and **Steady**.
2. Pick **Track sample footage** to drive the puppet with the four-second sample. **Video** accepts another local file. The moving line overlay in the small preview shows the detected pose.
3. Pick **Camera** to request video only. The browser requests 1080p at 30 fps and displays the actual resolution received. Stand facing the lens with both shoulders and hips visible. Keep both hips, knees and ankles visible for separate leg tracking. The stage label shows how many legs are visible. Mirror swaps anatomical sides and flips the preview. **Stop input** stops the camera and returns to the study. Pausing the simulation alone leaves the camera connected. Video frames stay in the browser.
4. Lower smoothing to reduce lag. Lower damping to see overshoot. Increase strength for tighter following. The graph shows the largest absolute commanded joint torque as a fraction of that drive's cap. Self-contacts counts MuJoCo contact points. The tracking time measures frame submission to worker response, excluding sensor, smoothing, dynamics and display latency.

## Médiathèque references

Select **Video** to open a local file or search the live Médiathèque catalog. Try `#solo #hands` or `#body dance`. Words match across titles, dates, creators and descriptions. Tag buttons combine with each other and the search text. **Whole catalog** includes non-video assets with links to their archive pages. Animations use their video versions.

Browsing leaves the current take intact. Selecting a video replaces it. Copy the Kilnfall URL to share the selected archive video. Local files stay on your device and aren't included in shared links.

**Study → Médiathèque** streams one CMU motion file on demand. Try [Chin rest](https://languel.github.io/mediatheque/site/#/cmu-everyday-chin-rest-13-04), [Coffee mug](https://languel.github.io/mediatheque/site/#/cmu-everyday-coffee-mug-137-26) or [Direct traffic](https://languel.github.io/mediatheque/site/#/cmu-everyday-direct-traffic-13-26). The menu opens an upper-body view. The source link gives the clip and credits.

These studies use shoulder-relative arm paths, approximate head angles and the existing planted lower body. Chin rest loops 12.7–17.7 seconds of CMU 13_04, with a reach correction near the face to account for the puppet’s proportions. The BVH has limited hand data, so the studies use the resting finger controls. Use Camera or Video for actual finger and face detection. Run `node archive-check.mjs` to exercise all three sources.

## Repeat a gesture

1. Choose the hand and face trackers in Camera or Video. Select **Record motion**, perform the gesture, then select **Loop take**. The take starts looping automatically at 12 seconds. The tab keeps the landmark coordinates and expression data in memory. It saves no video or audio and uploads nothing.
2. The preview shows landmarks from the take. During replay the source video is paused and camera tracks are disabled. **½ speed** slows the simulation so you can inspect the same movement. Pause, hold and restart work on the take.
3. Change **Estimate elbows**, **Confidence response**, smoothing or joint limits during the loop. Each pass starts from the first pose with fresh physics and tracking history. The tracker selections stay fixed for the take because they change what is captured.
4. **Clear** discards the take and resumes the source. Stopping or changing input also discards the take.

## SOMA Human

Select **SOMA Human · Male** or **SOMA Human · Female** under **Stage** while live, looping or paused. Try the [male](https://languel.github.io/kilnfall/?character=portrait&focus=face) and [female](https://languel.github.io/kilnfall/?character=female&focus=face) presets. The presets share joint positions, dynamics and export channels. The differences in face and body contours, hair, suit and skin are visual. The collar and cuffs follow the skinned mesh, with the sleeve boundaries perpendicular to each forearm. The head is subdivided from the existing SOMA mesh. The build bakes diffuse visibility from 144 directions. The browser generates skin, eyes, teeth, tapered hair strands, moving brows and lashes, clothing and regional facial deformations. These are artistic approximations. The actor’s proportions calibrate movement without changing the avatar’s identity.

Choose a **Médiathèque** clip in Face view to run the same tracker on [Demenÿ speaking](https://languel.github.io/kilnfall/?character=portrait&focus=face&clip=speech), [Maria’s wink](https://languel.github.io/kilnfall/?character=portrait&focus=face&clip=wink), [Cesare opening his eyes](https://languel.github.io/kilnfall/?character=portrait&focus=face&clip=eyes) or [Fred Ott sneezing](https://languel.github.io/kilnfall/?character=portrait&focus=face&clip=sneeze). The two GIF sources use Médiathèque’s MP4 encodes for video timing. All clips run the same body, hand and face tracking pipeline. The older footage includes heavy makeup, head turns and blurred frames. Tracking can drop during quick movement. Use the speed menu beside the source timeline to play at 0.25× through 2×. Tracking follows the video, so recording a take captures the selected speed. Drag the timeline to pause on any frame. The 12-second recording limit also applies to excerpts from longer clips. **Compare → Source** shows the film alongside the avatar and seeks to captured media timestamps on replay. Live camera replay shows landmarks only. The source follows the **Mirror input** setting, including title cards.

## Iris and expression tracking

Choose **Iris** from the character menu under **Stage**. It loads a textured, clothed MakeHuman avatar on demand (8.7 MiB) and reuses the SOMA motion controller. Different limb lengths can shift its hand and foot contacts. Try **Study → Preview expressions**, or select **Face** in the view menu with Camera or Video. Choose **Full body** to return to a wide shot.

Iris maps all 51 non-neutral MediaPipe expression channels across skin, eyeballs, brows, lashes, teeth and tongue. **Controller → Face** has separate controls for eyes and brows, gaze, and mouth and cheeks. The overall expression gain is under Motion. Look at the lens, relax your face and click **Set neutral face** to subtract a resting bias from incoming scores. The reference resets on a source change. Gaze is an estimate. This is a lightweight blendshape rig with no MetaHuman runtime or dependencies.

The [CC0 MPFB source](https://github.com/met4citizen/TalkingHead/tree/e3facf9551020fa19fdbc9d6abb92f223498abb6) was converted to WebP textures and meshopt compression. See [NOTICE.txt](NOTICE.txt) for credits. Run `node iris-check.mjs` against the local server to check model loading, the expression preview and character switching. Supply `TEST_VIDEO` with a cropped face clip to exercise live tracking and neutral calibration.

## Face view

In Puppet Studio, choose **Face** in the camera framing menu for facial controls, curves and export. With SOMA Human selected, the comparison menu is available there too. Face framing requests face detection even on small subjects. The hand views request more frequent hand updates. Changing views keeps the rest of the body tracked.

Open [Face view](https://languel.github.io/kilnfall/?character=portrait&focus=face) and choose **Compare → Human direct** to compare two responses to the same performance. The scripted preview exercises expression coupling. Use Camera or Video to see actual landmark influence.

1. Frame your face close enough to see both eyes. Relax for half a second and click **Set neutral face**. This takes the median of clear frames in the last 340 ms, up to 12 samples. It calibrates resting proportions and channel offsets. The avatar keeps its own facial identity.
2. Click **Record motion**, try a slow asymmetric smile, a wink, then say “mm”, “ee”, “oh”. Click **Loop take** and drag the timeline to pause on a frame. The preview shows recorded landmarks without storing camera images.
3. **Human direct** uses the calibrated, filtered expression scores. **Human solved** adds geometry and coordinated motion. Both views share the camera, mirror setting and timing. Choose **SOMA** for the simpler rig, **Iris** for the MakeHuman comparison or **Solved only** for a single close-up.
4. **Landmark influence** uses distances measured in a head-relative frame for eyelids, gaze, brows, lip separation, mouth corners and jaw. Small faces, profile views and cropped landmarks reduce the weight. **Expression coupling** coordinates eyes, cheeks and mouth and drives six additional Iris shapes for cheek lift, compressed brows, rounded lips and chin tension. Try both sliders at zero for a baseline. **Use solved curves** enables the enhanced response on SOMA Human and Iris in single views.

The curve monitor shows selected channels before controller gains. When the face disappears during playback, the studio uses the nose and ears from body tracking for head orientation. Without reliable landmarks, the affected joints briefly hold, then ease toward rest with subtle breathing, small head movements and paired blinks. Hidden arms have a longer grace period for gestures. Pause and Hold pose stop the idle clock. The Direct comparison and exported landmark data remain observation-based. A large change in scale, position or orientation must persist for 350 ms before another face can take over. Similar-looking shots can still switch inadvertently. Single-camera depth and gaze are estimates. Extreme expressions can still cause lip or eyelid intersections.

**Expression corrections** scales Landmark influence and Expression coupling together. At zero, the solved curves follow calibrated direct scores with smoothing and blink protection. The character’s own joint limits, skin deformation and gain settings still apply. The control works on paused frames, loops and exports.

### Unreal interchange

During a loop, **Unreal CSV** downloads the solved, mirrored-as-displayed expression curves with controller gains. Enable Epic’s [Live Link Face Importer](https://dev.epicgames.com/documentation/en-us/unreal-engine/API/PluginIndex/LiveLinkFaceImporter) in Unreal, restart the editor if prompted, then import the CSV in the Content Browser. The result is a Level Sequence with a Live Link track. A target character still needs a compatible subject and curve mapping.

The export samples at 60 fps by linear interpolation. It includes 51 expression channels and estimated head rotation in radians. The required tongue-out and six eye rotation fields stay at zero. Gaze uses the eye-look curves. Character-specific mesh deformations stay in the browser. This is file interchange only. Live streaming and final playback on a MetaHuman are unverified.

**Capture JSON** preserves take timestamps, unmirrored source scores, matrices, the 478-point mesh when visible, calibration, gains and solved curves. Treat these downloads as sensitive face data. Save before clearing the take or switching sources.

With the dev server running, use `TEST_VIDEO=/path/to/face.mp4 CSV_FILE=/tmp/Kilnfall.csv node lab-check.mjs` to check the comparison, tracking, scrubber and downloads in Chrome.

## Calls and cropped cameras

With **Auto view** and either **Steady** or **Original** selected, Camera and Video switch to a portrait view when the hips stay outside the frame or lose confidence. With Steady selected, the camera leaves room for small movements and follows the head or upper torso when it approaches the edge of the shot. Head rotation is shared across the cervical joints. Visible joints keep moving. If the wrist disappears, the solver holds the last reliable hand shape and elbow bend. When the whole arm disappears it retains the last arm target. A sustained full-body view restores travel. Restart to set a new center.

**Portrait anchor** starts in **Outline** mode. It searches for paired contrast edges below the jaw, marked in gold in the source preview. The percentage reports how consistently the detected edges agree on a center. A dead zone rejects small shifts. Sustained movement can lean the torso by up to seven degrees. If both edges are hard to see, the torso holds its last position. A patterned background, collar, occlusion or camera pan can fool this estimate. **Fixed torso** suppresses torso motion entirely. **Follow** restores the original eye-following camera and pose-based lean. In Puppet studio, full-body tracking resumes when the hips return.

Gold markers and **Face** in the preview indicate face detection. **Motion → Facial expression** scales jaw, smile, brow, eyelid and lip movement independently of head movement. A local MediaPipe worker returns a head transform and named blendshape scores. The simpler SOMA adapter in face.js uses a subset for its jaw and approximate procedural expressions. The sculpted face has no detailed eye or tongue rig. This runs inside the browser and does not connect directly to Zoom or use audio.

## Confidence and tracker selection

In Camera or Video, **Hands → Auto** searches the whole frame when wrists are weak, close or crossed. For small visible hands it uses wrist crops, also retrying for a missing hand after a full-frame search. Try **Full frame** for calls, **Wrist crops** for distant performers and **Body only** to explicitly use coarse finger estimates. **Face → Auto** skips small faces, **Always** tries each frame and **Off** uses basic head motion. Off skips inference, but the models still load.

Blue lines mark raw hand detections. **21 points** means the dedicated hand model is driving that side. **Held** uses the last reliable finger pose, easing toward rest during prolonged loss. **Waiting** needs a clear observation. In a cropped shot the solver requires two spatially consistent hand detections to take control. When knuckles remain near the chin, **chin** indicates a face-relative wrist reference. It guides the arm toward the character’s chin, bridges up to 450 ms of lost hand data and releases on a clear withdrawal. This estimates proximity in the image and cannot establish physical contact.

**Wrist correction** reports the fraction of each solved wrist position supplied by a matched hand or the temporary chin reference, independent of finger influence. Association uses the wrist estimate, elbow reach, recent hand location and handedness. Quality is a heuristic using pixel size, coverage and pose visibility. A hand location can correct the forearm when the shoulder and elbow are reliable.

**Estimate elbows** uses a confident wrist from pose or hand tracking when the elbow disappears and both shoulders remain visible. The solver preserves the puppet’s arm lengths and favors the last clear bend for up to 450 ms, then bends down and outward. Dashed amber arms and an asterisk beside the wrist weight mark these estimates. Turn this off to hold the last tracked arm instead. Depth and bend direction are guesses. Overlapping hands, profile views and mirrored recordings remain difficult.

**Motion → Confidence response** controls extra smoothing, softer drive and increased damping for uncertain channels. Zero restores the fixed response without disabling wrist correction.

## Comparing scene motion with in-place playback

**Scene motion** defaults on for video and camera. The first reliable torso sets the origin. It resets for each new clip, loop or restart. **Recenter** sets the current estimate to zero. Hold a pose and switch Scene motion off and on for a direct comparison. The grid stays fixed. Zoom out or right-drag to pan for longer moves.

- X is estimated lateral travel, positive to the right in the front view. Z is estimated travel toward the recording camera. Values are approximate metres before foot correction. Mirror flips X. **Depth scale** adjusts the forward estimate. Set it to zero to keep only lateral translation.
- **Ankle trails** shows about 0.85 seconds of recent motion. Teal follows SOMA’s left ankle and purple follows its right. The preview traces 2D detections and the stage shows floor projections of the solved ankles. Look for a moving trail on the floor while the corresponding foot is planted in the preview. The two projections have different scales.
- travel.js estimates scale from multiple projected limb and torso lengths. Hip position and scale changes give root translation under a fixed-camera approximation with nominal focal length equal to image height. Panning, zoom, occlusion and foreshortening can mimic movement. Translation is applied after dynamics, before the visual foot solver. In scene mode a slow, low source ankle also steers a bounded translation correction. This is assisted puppetry, without simulated free-body locomotion.

## Dialing in the controller

Hover over a label or focus it with Tab for a short explanation. **Hold pose** freezes the input while the physical controller continues settling, so you can compare different settings on one target. **Release** resumes input. The transport pause button freezes simulation too. **Reset** in the Controller header restores every tuning group.

- **Motion** sets drive strength, damping and input smoothing. Increase damping for oscillation. A steady but awkward pose usually needs a target adjustment.
- **Motion → Pelvic tilt** lets the pelvis follow the height difference between confidently tracked hips. It ignores the first 3° and caps the target at 18°. Compare 0% and 100% on [McCracken at 15.1 s](https://languel.github.io/kilnfall/?clip=lancement-du-poids-par-l-athlete-americain-mccraken-1900&character=portrait&focus=full&at=15.1). The torso and thighs compensate for the tilt, and the foot solver preserves ankle targets within leg reach and contact limits.
- **Shoulders** limits elevation, shares elevation with the collarbone and restricts extreme sweep and twist at high reach. Try the Reach study and hold near the peak. The elevation cap is a target and other limits may reduce it further. These controls approximate shoulder mechanics.
- **Shoulder contour** in **Controller → Shoulders** fills the notch at the top of the shoulder on lateral reaches. Pause **Study → Reach** with the arm near horizontal and compare 0% (original) with 100% (default). It changes the SOMA and SOMA Human surfaces only. The effect fades overhead. Iris uses its own mesh.
- **Hands** reports **21 points** when the dedicated hand model supplies the hand skeleton. The solver estimates individual base, middle and tip bends in palm coordinates and tracks lateral spread and thumb movement. When neighboring fingertips are close, the solver narrows their spread and supports flexion at the knuckles of tucked fingers before checking collisions. **Joint detail** blends those angles with a single curl per digit. Gesture influence controls the overall contribution, including the fallback. Only **Body only** uses the pose model’s wrist, pinky and index for coarse curl. The other modes hold the last trusted finger shape on loss. Wrist follow is independent. Occluded fingertips and small or blurry hands can give wrong bends.
- **Hand priority** varies with the source. Away from the body, the controller softens extreme arm and wrist angles. Near the torso or head, high-confidence hand measurements can supply up to 80% of wrist placement even when the pose model is confident. A clear face contact takes priority over a competing fingertip pair. Joint limits and collision checks remain active.
- **Face contact** gives a tracked fingertip near the brow, temple, cheek, nose, mouth or chin priority over the elbow estimate. It adjusts the arm within joint limits while keeping collision checks active. Lower this for gestures passing in front of the face. A single camera cannot reliably distinguish overlap from touch.
- **Fingertip contact** guides both arms toward a shared contact when two confidently tracked fingertips meet in the image. Live tracking favors the current pair, waits for a second hand observation before applying full influence and bridges 50 ms of missed contact. Paused seeks show the settled target. Corrections are capped at 15° per joint and fade out for distant hands. Lower this if hands pass in front of one another at different depths. Set it to zero to solve arms independently.
- **Finger separation** adjusts how strongly the solver separates overlapping fingers. It checks finger bones against each other and the palm, then applies up to 9° of wrist correction near the opposite hand, forearm, head or torso. Lower it for tight pinches. Bend limits and reduced sideways spread on curled fingers remain active at zero. These are approximate capsule contacts, so skin can still overlap. Intentional crossed-finger signs may be softened.
- For close-up gestures try **Hands → Full frame** and select **Left hand** or **Right hand** in the view menu under the character name. These are the character’s sides after mirroring. Blue lines show detected hand landmarks. A clearly classified hand can drive fingers without a body, though the arm then has no position reference.
- **Feet** shows locks during camera and file playback. Try zero lock to compare. Increase lock to reduce sliding, increase contact height for noisy floor estimates or reduce step release distance for shuffles. Study feet use the original physical anchors.
- **Early release** compares the rising ankle with the toe and, when visible, the heel. A heel lift alone keeps the toe pivot. Set it to zero to use only the simulated foot’s speed, height and drift for individual steps.
- **Jump height** scales the estimated clearance when the shoulders, hips and both feet rise together. The Feet panel reports takeoff, airborne motion and landing. Zero keeps the lower foot grounded. Use a fixed camera with room under both feet. Camera movement, motion blur and cropped feet can produce missed or false jumps.

## Implementation and bounds

- A fresh browser solver, informed by the [Unstill figure study](https://github.com/languel/unstill). No timeline, saved state, or dependency on Unstill. The 77-joint mesh comes from [Improteca](https://github.com/languel/improteca)’s conversion of NVIDIA MotionBricks SOMA. See [credits](NOTICE.txt). Run `npm run prepare` after editing tracker.js. Public assets and builds stay local. The optional sample is cropped from RGB MoCap's demo. Check asset terms before sharing a build.
- tracker.js runs MediaPipe in a dedicated worker with one frame in flight. motion.js estimates torso orientation and head angles, solves arm elevation, sweep, roll and elbow flexion, and estimates pelvis yaw, hip flexion, abduction, thigh twist and knee flexion for each side. Heel and toe landmarks guide foot heading and airborne pitch. Partial occlusions, foreshortening, turns beyond the torso range and loss of depth can give wrong poses. The physical controller freezes when there is no usable pose, face or hand input.
- rig.js builds a MuJoCo model with 26 driven hinges and two supported pelvis slides. Commands pass through smoothing and slew limits. Bias compensation plus proportional and derivative control is torque-limited at each hinge. The pelvis slides have external support. Study mode pins ankle centers with soft equality constraints. Video and Camera disable those constraints. support.js uses a short history of observed landmarks to estimate takeoff and landing. The renderer lifts the entire pose above the lower sole, heel or forefoot and releases both locks in flight. Vertical movement comes from image measurements. The solver does not simulate ground reaction forces or floor friction. feet.js applies a second, visual two-link solve for near-ground feet. Drift, rapid motion or lifting releases an anchor. This does not feed forces back into MuJoCo. Planted feet may still slide, especially at the reach limit. Capsules and a sphere handle selected self-contacts including opposite thighs and shins. A visual lock that would deepen leg overlap releases. Skin, fingers and feet have no independent collision response. The engine targets 240 fixed steps per simulated second and caps catch-up after display stalls.
- view.js maps simulated world transforms onto the SOMA bind pose. hands.js uses estimated palm direction, smoothed per-digit curl and procedural knuckle bends. The jaw rotates around its bind pivot and procedural facial shapes deform the skin. This prototype has no arbitrary rig importer, muscle model, validated physiological parameters, locomotion or free balance. Mass, gains, joint limits and torque values are design estimates.

## Verification

Run `npm test`, then `npm run build` and `node pages-test.mjs` with Chrome installed to reproduce the main CI checks. The browser test starts a preview under `/kilnfall/`. It exercises presentation, themes, camera modes, clip playback, tracking, character colors and face comparison. See the [handoff](HANDOFF.md#regression-checks) for visual checks.

With the local server running, `node wardrobe-check.mjs` captures the face, hairline, nape and both cuffs of each preset. Run `node portrait-check.mjs` to capture expression studies and character comparisons. Run `CHECK_STILL=1 node anchor-check.mjs` to measure rendered neck jitter during speech. Run `node cut-check.mjs` to compare rendered pixels over the Metropolis cut. Run `node film-check.mjs` to check detection and curve ranges on the four remote clips.

Run `npm test` for 20 seconds of scripted movement, torque checks, study anchor drift, soft limit overshoot, contact detection, independent leg lifts, mirrored retargeting, mode switching gain stress tests, foot locks and release, finger curl and shoulder constraints. Run `node tuning-check.mjs` with the server and sample available for a controller and tooltip check. With the dev server running and Chrome installed, `node browser.mjs` exercises the controls, video, tracking and a synthetic camera in headless Chrome. It writes local screenshots. `npm run build` creates a local production build for serving at the root of a loopback HTTP server.

With the dev server running, `node travel-check.mjs` checks the scene controls. Run `node sample-track.mjs && node drift.mjs` for the local sliding comparison. The first command records detected sample landmarks in an ignored log. The second replays them through MuJoCo and compares mean horizontal ankle speed while the source ankle has high stillness confidence and the rendered ankle is low. This diagnostic uses the same detection cues as the controller, so it cannot independently validate foot contact or the distance traveled.

## Local GNM Edge experiment

This optional tracker for Puppet Studio uses [Google GNM Prediction](https://github.com/google/GNM/tree/5ab1f4a650fd3e324e7550373461057c73b05065/gnm/prediction) GLR Edge XXS v4. MediaPipe locates the face and supplies pose and expression scores. The solved response blends in GNM eyelid apertures, inner lip separation, mouth width and corner heights based on predicted uncertainty. The landmark overlay shows the 729 GNM samples. The direct response and exported MediaPipe mesh keep their existing format. This experiment does not run the GNM 3D fitter or change the character mesh.

With Python 3.12 and uv, run these commands from this repository. The first launch downloads the model and dependencies.

```sh
git clone https://github.com/google/GNM.git ../GNM
git -C ../GNM checkout 5ab1f4a650fd3e324e7550373461057c73b05065
uv venv --python 3.12 ../GNM/.venv
uv pip install --python ../GNM/.venv/bin/python -e '../GNM[predict]'
../GNM/.venv/bin/python gnm_local.py
```

Run `npm run dev` in another terminal after the usual studio setup. Open [speech](http://127.0.0.1:5193/?character=portrait&focus=face&gnm=1&clip=speech) or [wink](http://127.0.0.1:5193/?character=portrait&focus=face&gnm=1&clip=wink). Switch **Face → Auto** for the baseline. For a clean comparison, clear any neutral calibration before switching. Choose **Face → GNM Edge** under **Motion source** in the local studio. MediaPipe Auto is the default. On GitHub Pages, choose **GNM Edge · local** and follow **Open locally** to carry the library clip, paused time, character and framing to the local studio. Local files and camera streams stay in their original tab. While selected, it sends 448 × 448 face crops to the local Python process on port 5195. The service keeps no recordings. Small crops, timeouts and service failures fall back to MediaPipe. Stop the service with Ctrl+C.

With GNM Edge selected, **GNM influence** sets the maximum contribution of reliable GNM eye and lip measurements. At zero, the solver uses MediaPipe geometry. GNM still runs so you can compare the same captured frame. Choose Auto to stop GNM processing.

Run `node gnm-check.mjs` with Chrome and both services running to measure worker latency on the two clips and test offline fallback. The measurements exclude rendering. Peak differences describe signal range, not tracking accuracy.

## ASL hand studies

Choose **Video → ASL hand studies** for six local excerpts from three public-domain ASL presentations. The picker links to each original and lists the time range. The clips live in Kilnfall independently of Médiathèque. They retain the original 1080-pixel height and frame rate, with the sides cropped and audio removed. See [NOTICE.txt](NOTICE.txt) for credits.

Start with [palm rotation](https://languel.github.io/kilnfall/?clip=asl-palm-turn) at 0.5×, then try [crossing and release](https://languel.github.io/kilnfall/?clip=asl-cross-and-release) to check occlusion and hand identity. Select **Left hand** or **Right hand** for a closer view. The footage is unannotated. Clip titles describe movements and do not assign sign meanings.
