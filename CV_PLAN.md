# Camera shot tracking (CV): the plan

The decisions, reasons and next steps for calling shots with a camera. `README.md` ("Camera shot tracker") has the
how-to. This file covers **why it's built this way and what's left**, so whoever picks it up next (a person or an
agent on the Windows laptop) doesn't have to start over.

## Goal

Call every shot the robot takes at the CELL automatically: **IN**, or how it missed (**FAR**/over, **NEAR**/short,
**LEFT**, **RIGHT**, and how far: close < 3 in, off < 9 in, way off). The calls go into the same CSV format as the
button shot trackers, so `join_shots.py` (in the robot repo) can join them to the robot's logs. Exact miss distances
are what CV adds over buttons: they're what's needed to fine-tune the shot table.

**Buttons stay.** The shot trackers (v1 and v2) already work and a person handles the hard cases well. CV runs next
to them, not instead of them, until real footage shows it's accurate.

## How we got here

1. **Two cameras (front + side)** was the first idea: one sees left/right, the other near/far and height. Dropped:
   two calibrations, two mounts and merging calls is a lot of setup for a team.
2. **One camera overhead** can't see height in a single frame (a ball over the cell and one dropping in look the
   same), but it can see **what the ball does next**: stops inside = in, keeps going past the far rim = over,
   sharp turn at a rim = rim hit, passes beside = left/right, dies at the near rim = short. That's what's built.
3. **Above one CELL, not between both.** The CELL is tilted, so a camera over it sees its rims. Centered between the
   two CELLs it would barely see either rim.
4. **Tie the HIVE so it doesn't tip**, so the same CELL always faces up and one camera covers shots from both sides.
5. **A review page is part of the design.** From above, some calls are guesses, so unsure ones are flagged "needs a
   look", and a person fixes them on `/cam-review` frame by frame.

## Hardware

| Camera | Verdict |
|---|---|
| **Logitech Brio 101** (the team's) | **Use this.** 1080p/720p, 30 fps max. Wider view (~70°) and better in dim light than the C270. |
| Logitech C270 (team has these) | Spare/testing. 720p, 30 fps, narrower (~55°), blurrier in gym light. |
| Logitech C920 | A team member's own camera, not the team's. 30 fps. |
| iPhone SE (2nd gen) + **iVCam** | **Chosen phone setup, at 720p 60 fps** (the only option here at 60 fps live; the Brio is 30). iVCam app on the phone + iVCam client on the laptop (e2esoft.com/ivcam), over **USB** (needs **iTunes** installed for the iPhone USB driver, per iVCam's docs; use the desktop installer from apple.com if the Store version doesn't get detected). Free version: all features, a static watermark (the tracker learns it as background, so it doesn't affect calls) and occasional ads. Charger on, auto-lock off, back camera. Camo and DroidCam lock HD / 60 fps / manual controls behind Pro. The phone's own 240 fps slow-mo is still the best footage for tuning (load with **Video file…**). |
| Global-shutter USB camera (Arducam/ELP, OV9281, ~$50–100, 100+ fps) | **The upgrade if rim calls matter.** No smear on fast balls, catches bounces. Plugs in like a webcam, no code changes. |
| Logitech C922 | 60 fps at 720p, about C920 price. Cheaper middle upgrade. |

**Frame rate and blur.** At ~15–25 ft/s the ball moves 3–5 in per frame at 60 fps and 6–10 in at 30 fps (ball is
5.6 in). 30 fps is enough for in / over / short / left / right; **rim hits are weak at 30 fps** (the bounce often
falls between frames) and expect more "needs a look". **Exposure matters more than fps**: webcams default to ~1/30 s
in gym light and smear the ball. Lock exposure short (~1/500 s) if the camera allows it, and light the HIVE well.
Two 30 fps cameras don't make 60 fps (USB webcams can't be phase-locked).

**Not a camera, but could help later:** a vibration sensor or mic on the rim flags rim hits better than any camera; an
IR break-beam across the opening confirms IN for certain. Neither says how a ball missed, so they'd go alongside the
camera. Nothing is built for them yet.

## What's built (all in the browser, no installs)

- `/cam`: live camera (or Demo, or a video file), 5-corner rim calibration (saved in `data/cam/calib.json`),
  ball detection (background subtraction on a 320 px frame, blob tracking within 16 in of the rim), the call rules in
  `classify()`, a picture of the latest ball, and a list of calls. Default layout is 16:9; stacks when narrow.
- `/cam-review`: every call with its clip (JPEG frames), step frame by frame, fix the outcome, export CSV.
- `public/cell.js`: CELL geometry (manual fig 9-11: flat side 20 in, straight sides 7.61 in, point 14 in) and the
  homography from the 5 clicked corners to inches.
- `/split`: timer and camera side by side for the TV.
- Saved data: `data/cam/shots.json` (calls), `data/cam/clips/` (frames, ~1 MB a ball, not in git).

**Why in the browser:** no OpenCV or Python to install at a competition; 320 px analysis takes ~1.5 ms in plain
JavaScript. Cost: the camera must be plugged into the computer showing `/cam`, because browsers only allow cameras on
`localhost` (or HTTPS).

## Status

- **Tested:** the Demo only (fake balls on a fake cell at 30 and 15 fps: in, over, near-rim bounce, left 4 in, right
  2 in all called right).
- **Not tested:** a real camera on real balls under gym lighting. That's the next step.

## Next steps (in order)

1. **Hang the camera over the up CELL** (the iPhone with iVCam at 60 fps, or the Brio 101 at 30) (whole red rim plus about a foot around it in view), on the Windows TV
   laptop. Calibrate the 5 corners on `/cam`.
2. **Record footage to tune with:** film a practice from about where the camera hangs, ideally iPhone 240 fps slow-mo,
   and keep the button shot tracker running at the same time so every ball has a known answer.
3. **Tune on that footage** (load it with **Video file…**): the Sensitivity slider (`threshold`), blob size limits,
   and the call rules in `classify()`. Compare the camera's calls with the button calls.
4. **Run live in practice** next to the buttons. Track how often the camera agrees and how many calls need a look.
5. **Decide on hardware:** compare the iPhone at 60 fps with the Brio at 30 on rim calls. If both are too weak, get a
   global-shutter camera. Nothing
   needs rebuilding for a new camera.
6. Later, maybe: a rim vibration sensor or break-beam for certain IN / rim calls.

## Reference

- Game manual excerpt with the HIVE/CELL drawings: `reference/BIOBUZZ_CM_Section9_TU06.pdf` in the handoff zip
  (Section 9, TU06; figs 9-10 and 9-11). Not committed to git.
