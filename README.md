# Bio Buzz Logger and Timer

Team tools for the FTC 2026-27 season (**BIOBUZZ**), served as one local website. Every phone, laptop, or TV on
the same network sees the same match clock and the same saved data.

| Page | URL | What it does |
|---|---|---|
| Home | `/` | Links to everything, plus a live mini match clock |
| Match timer | `/timer` | 30 s AUTO → 8 s transition → 2:00 TELEOP, synced across every device. "Flowers open" at 1:00 left. Display mode goes fullscreen with controls that appear when you hover the bottom edge (tap the clock on touch screens); `/timer?display` opens straight into it. Soft chime sounds with a per-device volume slider, event countdowns |
| Shot tracker | `/shot-tracker` | One key per ball (in / rim / airball / dud / misfire). **Export CSV** downloads it; **Save to repo** writes it to `logs/` |
| Shot tracker v2 | `/shot-tracker-v2` | Click where each ball went on a drawing of the CELL's red rim (manual fig 9-11 shape); hold to grow a "somewhere in here" circle. Works out in / far / near / left / right and inches past the rim. Same CSV columns plus `x_in, y_in, r_in`, saved as `logs/shots_v2_*.csv` |
| Camera | `/cam` | A USB webcam over the up CELL calls each ball and saves it with a ~2 s clip to `data/cam`. Live camera view or a ball map, 16:9 layout, Calibrate (click the 5 rim corners), and a **Demo** source with fake shots to try it without a camera. See "Camera shot tracker" below |
| Camera review | `/cam-review` | The balls the camera wasn't sure about, with their clips (scrub, slow-mo, path drawn on top). Fix a call with one key; Save to repo writes `logs/shots_cam_<day>.csv` |
| Split screen | `/split` | Two pages on one screen (the TV): match timer on one side, camera on the other by default, or any two pages. Drag the divider, swap, stack top/bottom, fullscreen (the top bar hides and comes back at the top edge). Bookmarkable: `/split?left=timer&right=cam&split=40` |
| Logs & data | `/data` | **Download all (.zip)** of `logs/` + `data/` from any device; a **backup folder** that gets a copy after every save (point it at OneDrive / Google Drive / a USB stick); every file listed for download |
| Score calculator | `/score` | One alliance's BIOBUZZ score with official point values and RPs. **Save match** adds it to `data/scores.json`; history table with averages and CSV download |

## Run it

Needs Node 18+ and nothing else (no `npm install`).

```bash
node server.js
```

It prints the addresses to open: `http://localhost:8420` on this computer, and `http://<this computer's IP>:8420`
for other devices on the same Wi-Fi. Options:

```bash
PORT=3000 PIN=1234 node server.js
```

`PIN` (optional) makes timer controls and deleting saved matches ask for a PIN, so people watching can't
start or reset the match.

### Run on startup (macOS)

On the team's Mac it runs as a LaunchAgent, `~/Library/LaunchAgents/com.biobuzz.site.plist`: it starts at login
and restarts within ~5 s if it crashes. Output goes to `~/Library/Logs/biobuzz-site.log`. The plist points at
this checkout's folder and an nvm Node path, so update `WorkingDirectory` / the node path if either moves
(e.g. after merging to `main`), then reload:

```bash
launchctl bootout gui/$(id -u)/com.biobuzz.site; launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.biobuzz.site.plist
```

Turn it off for good: `launchctl bootout gui/$(id -u)/com.biobuzz.site && rm ~/Library/LaunchAgents/com.biobuzz.site.plist`.
Pages and CSS are read fresh on every request, so HTML changes show up on reload; `server.js` changes need the
reload command above.

### Run on the Windows TV laptop

See [`WINDOWS_SETUP.md`](WINDOWS_SETUP.md): a step-by-step brief (written so another agent can follow it) for the
no-screen laptop on the TV. `scripts/windows/` has `start-site.bat` (server in a restart loop),
`start-site-hidden.vbs`, `open-tv.bat` (Edge fullscreen on `/split`) and `install-autostart.ps1` (Startup shortcuts,
optional firewall rule and power settings).

### Online version (GitHub Pages)

**https://ftc.kervian.com** runs the same pages with no server, for trying the tools or using one on a single
device. `scripts/build-pages.js` copies each page to its URL and adds `public/static.js`, which answers the pages'
server calls inside the browser. `.github/workflows/pages.yml` builds and publishes it on every push to `main`.
- Everything saves **only in that browser on that device** (localStorage; camera clips in IndexedDB). Nothing is
  uploaded.
- Data gets out **only as downloads**: each page's CSV export, and one zip of everything on **Logs & data**. The
  "Save to repo" buttons, saved-file lists and backup folder are hidden there.
- The timer stays in step between tabs and both sides of the split screen on one device, but **not between devices**.
- The camera works there too (the site is HTTPS), with the camera plugged into the device showing `/cam`.

Domain: `CNAME` holds `ftc.kervian.com`. In Cloudflare DNS, `ftc` is a CNAME to `raylu42x.github.io`. Leave it
**DNS only (grey cloud)** until GitHub has issued the HTTPS certificate; after that, proxied with SSL "Full" works.

## Camera shot tracker

Why it's built this way, the camera options and what's next: [`CV_PLAN.md`](CV_PLAN.md).

**Setup:** hang the webcam (the team's Brio 101) above the up CELL, looking down at it, so
the whole red rim and about a foot around it are in view. Plug it into the computer that will show `/cam` (the page
reads the camera in the browser, which only works on `localhost`). Open `/cam`, pick the camera, press **Start**, then
**Calibrate** and click the rim's 5 corners in the order shown (near-left, near-right, right shoulder, far point, left
shoulder; "near" is the flat side the robot shoots at). The corners are saved in `data/cam/calib.json`; redo it if the
camera moves. Lock the camera's exposure short if you can (blur is the enemy), and keep people out of the view.

**How it calls a ball** (all in `public/cam.html`): each frame is shrunk to 320 px and compared with a slowly
learned background; ball-sized moving blobs within 16 in of the rim are followed frame to frame. The path is mapped
onto the opening in inches (a homography from the 5 corners, `public/cell.js`), then:
- comes to rest inside the cell → **IN**
- crosses the opening and keeps going past the far rim → **FAR** (over)
- turns back sharply near a rim → that rim, **close**
- passes beside the cell → **LEFT / RIGHT**, close / off / way off by the gap (same 3 / 9 in cut-offs as Tracker v2)
- dies at the near rim without getting in → **NEAR** (short / under)
- anything else, or disappearing instead of stopping → marked **needs a look**

From straight above, height is a guess, so the review page is part of the plan, not an afterthought. A ball that sits
still for 3 frames (one resting in the cell, the gap left when it's picked up) is folded into the background so it
doesn't count again. "Too much moving" (a person or robot in view) pauses detection for that frame.

**Saved data:** `data/cam/shots.json` (every call: time, spot, outcome, the camera's original call, confidence, the
path, the rim corners used) and `data/cam/clips/<id>.json` (JPEG frames, ~1 MB a ball; not committed). The review
page's CSV has the shot trackers' columns plus `source, auto_outcome, auto_miss, conf, reviewed`, so `join_shots.py`
can read it. `epoch_ms` is when the ball's path ended, on the server clock.

**Tested with:** the Demo only (fake balls drawn on a fake cell, run frame by frame at 30 and 15 fps: in, over,
near-rim bounce, left 4 in off, right 2 in off all called right). Not yet with a real camera, real balls or gym
lighting: expect to tune `threshold` (the Sensitivity slider), the blob size limits and the call rules in `classify()`
once there's real footage. A phone video of practice can be loaded as **Video file…** to tune without the robot.

## Where data goes

- `logs/`: shot tracker CSVs saved with **Save to repo**. Commit them to keep them.
- `data/scores.json`: every saved match from the score calculator. Commit it to keep the season history.
- `data/cam/`: camera calls (`shots.json`, `calib.json`; commit them) and their clips (`clips/`, not committed).
- `data/timer.json`: the timer's mode and event list (not committed; it's per-machine state).
- **Getting it all off the computer:** `/data` downloads everything as one zip (from any device), or set a backup
  folder there (or `BACKUP_DIR=...` when starting the server) and the server copies `logs/` and `data/` into
  `<folder>/BIOBUZZ data/` a few seconds after every save, and on startup. It only adds and overwrites. Only the
  computer running the site can change the folder. The setting lives in `data/backup.json` (not committed).
- `sounds/`: drop real match sounds here to replace the built-in tones (see `sounds/README.txt`).

## How the sync works

`server.js` owns the clock. When someone presses START, it records the server time and pushes the new state
to every open page over Server-Sent Events (`/events`). Each page measures its own clock offset against the
server (`/api/time`, lowest round-trip of 6 tries, re-checked every 20 s) and counts down locally from the
shared start time, so all devices agree to within a few tens of milliseconds even if their clocks are wrong.

The shot tracker uses the same offset (`public/sync.js`), so presses from a phone are stamped on the server
computer's clock. Run the server on the Mac you pull robot logs to, and `join_shots.py` in the robot repo
(`TeamCode/docs/tools/shot_tracker/`) lines them up the same way it does now.

## Files

```
server.js                 the whole backend: pages, timer state, SSE, logs, scores, camera, zip export, backup
public/index.html         home
public/timer.html         match timer (from biobuzz-countdown)
public/shot_tracker.html  shot tracker (from the robot repo's docs/tools/shot_tracker)
public/shot_tracker_v2.html  click-on-the-hive shot tracker
public/cam.html           camera shot tracker (detection, calls, clips)
public/cam_review.html    review and fix the camera's calls
public/cell.js            CELL shape and camera-pixels-to-inches math for the camera pages
public/split.html         two pages side by side (timer + camera on the TV)
public/data.html          logs & data: zip download, backup folder, file list
public/score.html         score calculator
public/sync.js            shared nav bar + server clock (Sync.now()); no nav and shared fullscreen inside /split
scripts/windows/          start / autostart scripts for the Windows TV laptop (see WINDOWS_SETUP.md)
WINDOWS_SETUP.md          setup brief for the Windows TV laptop
public/static.js          online version only: stands in for the server inside the browser
scripts/build-pages.js    builds the online version into _site/ (GitHub Pages)
.github/workflows/pages.yml  publishes it to ftc.kervian.com on every push to main
CNAME                     the online version's domain
CV_PLAN.md                camera tracking plan: decisions, hardware, status, next steps
public/common.css         nav bar styles (every page uses the timer's dark honey look)
```

## Scoring reference

Point values come from the BIOBUZZ Game Manual, Section 10 (TU05), Table 10-2:

| Achievement | AUTO | TELEOP |
|---|---|---|
| LEAVE (per robot) | 3 | |
| PARK in loading zone (per robot) | 5 | 5 |
| HIVE TIP | 20 | 20 |
| POLLEN/NECTAR left in an upward CELL | | 2 |
| Bottom NECTAR bonus (per FLOWER) | | 5 |
| POLLEN/NECTAR in an owned FLOWER | | 2 |
| POLLEN/NECTAR in our GARDEN | | 1 |
| MINOR / MAJOR foul (to the other alliance) | 5 / 20 | 5 / 20 |

RPs: WIN 3, TIE 1, SWARM (LEAVE + PARK points ≥ 16), POLLINATOR 1 (≥ 4 tips), POLLINATOR 2 (≥ 7 tips). Those
thresholds are for regular events; regionals and Worlds are still TBA, so the calculator has a Custom option.
If a Team Update changes the values, edit `ITEMS` and `compute()` in `public/score.html`.

## Decisions

- **No dependencies, Server-Sent Events instead of WebSockets.** The timer only needs server → client pushes;
  controls are plain POSTs. SSE works in every browser with Node's built-in `http`, so there's nothing to install
  at a competition with bad internet. The countdown server already worked this way, so it became the base.
- **"Endgame" moved from 0:30 to 1:00 left, renamed "Flowers open".** BIOBUZZ has no endgame period; the real
  milestone is FLOWER scoring opening and all NECTAR being allowed in with 60 s left (manual 10.1, G410).
  Change `ENDGAME_MS` in `public/timer.html` to move it.
- **Shot tracker uses the newer copy from the robot repo** (with airball / dud / misfire and hold-for-miss-size),
  not the older one in the countdown zip. It still works opened straight from disk; only Save to repo needs the server.
- **Shot tracker v2 is a separate page, v1 stays.** v2 draws the CELL rim from manual fig 9-11: a "house" shape,
  flat side 20 in, straight sides 7.61 in, point 14 in from the flat side; ball 5.6 in. Around it, dimmed, is
  the rest of the HIVE Structure as the robot sees it (Section 9 TU06, fig 9-10: down CELL below, blue HIVE 25.5 in to
  the side, AprilTag cluster underneath). Both CELLs of a HIVE face outward, so after a tip you shoot from the other
  end, but the opening looks the same, which is why there is no flip. It is a picture for
  estimating by eye; the rim draws on top of the dots so it never gets buried. A click inside the rim is IN; outside, the nearest rim gives the direction and the
  distance past it gives close (< 3 in) / off (< 9 in) / way off, so its CSV still reads like v1's. More than 12 in past the rim is an airball. Change
  `W`, `SIDE`, `DEPTH`, `AIR_IN`, `CLOSE_IN`, `OFF_IN` at the top of its script if the real cell differs.
- **Camera tracking runs in the browser, not in Node or Python.** Nothing to install (no OpenCV), the same page shows
  the camera and the calls, and a 320 px analysis frame takes ~1.5 ms in plain JavaScript. The cost: the camera must
  be on the computer showing `/cam` (browsers only allow cameras on localhost/HTTPS).
- **One overhead camera plus a review page, not two cameras.** With the HIVE tied so the same CELL stays up, one
  camera (the Brio 101) over it sees balls from both sides. It can't measure height, so unsure calls are flagged for a person.
- **Clips are JPEG frames in JSON, not video files**, so the review page can step exactly one frame at a time and
  draw the path on each frame. About 1 MB per ball, kept out of git.
- **`join_shots.py` stays in the robot repo**, not copied here, so there's one copy to keep up to date.
- **Clock offset is rounded to whole ms** so CSV `epoch_ms` stays an integer.
- **Timer sounds are soft sine chimes**, not the original square/sawtooth beeps (they hurt). Everything runs through a
  volume knob and a 3.5 kHz low-pass. Real sound files in `sounds/` still override them by name.
- **Display mode toggles in place instead of loading `?display`**, because browsers only allow fullscreen straight
  from a click. A bookmarked `?display` page goes fullscreen on its first click.
- **Split screen is the real pages in two iframes**, not a new combined page, so the timer and camera keep one copy of
  their code and everything on them works. Inside `/split` the pages hide their nav bar and pass Fullscreen up to the
  split page (a click inside a frame counts as a click for the page around it). Swapping sides flips CSS `order`
  instead of moving the frames, because moving an iframe reloads it and would restart the camera. The camera page
  stacks the video above the cards when its space is narrow or tall (half a TV, a phone).
- **Logs leave the laptop by a backup folder, not by git or an upload service.** A folder works with whatever the team
  already has (OneDrive, Google Drive, Dropbox, a USB stick), needs no accounts or tokens on the site, and keeps working
  offline (the sync app catches up later). The zip is built in `server.js` with Node's built-in zlib, so there's still
  nothing to install.
- **The TV opens in an Edge app window with its own profile, not `--kiosk`.** Edge kiosk mode is InPrivate, so it
  would forget the camera permission and the page settings on every boot.

- **The online version reuses the real pages with a browser-side stand-in for the server**, not a separate copy.
  `static.js` answers the same `/api` calls from browser storage, so every page keeps one copy of its code and any fix
  shows up in both versions. Data leaves only as CSV and zip downloads: there's no account or cloud database to run,
  and the team's real logs stay on the team computer.

## License

[MIT](LICENSE), by FTC Team 35751 Toplight Robotics. Other FTC teams are welcome to use it, change it and share it. Source:
https://github.com/Raylu42x/biobuzz-site
