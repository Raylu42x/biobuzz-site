# Windows TV laptop: setup brief (for an agent or a person)

You are setting up the BIOBUZZ team site (FTC 2026-27) on a **Windows laptop whose built-in screen doesn't work**. It
drives a **TV over HDMI**, and that TV is its only display. When you're done, the laptop should, with nobody touching it:

1. start the site at login and keep it running (restart it if it crashes),
2. open the TV view: Microsoft Edge, fullscreen, on **`/split`**, with the **match timer on one side and the camera
   shot tracker on the other**,
3. let phones and other laptops on the same network open the site (timer remote, shot trackers, score),
4. copy every saved log somewhere off the laptop (a backup folder, ideally a cloud-synced one).

Read `README.md` for what each page does. This file covers only the Windows move.

## What you're working with

- **The code:** a zero-dependency Node.js server (`server.js`) plus static pages in `public/`. There's no
  `npm install` and no build step. Node 18 or newer is enough; install the current LTS.
- **Getting the code:** it arrives as a **handoff zip** (`biobuzz-handoff-<date>.zip`). Inside it, `biobuzz-site/` is
  the whole project: the code, pages, these scripts and docs, plus all of `logs/` and `data/` (saved shot logs and
  matches, some deliberately not in git) and the git history (`.git`, branch **`agent/web-scaffold-site`**; `main`
  has only the initial commit). The code is also public at https://github.com/Raylu42x/biobuzz-site
  (code only, no logs or data). Move `biobuzz-site` to its permanent place (step 1). Read
  `HANDOFF.md` at the top of the zip first, then this file, then `CV_PLAN.md` for the camera.
- **The Mac stays in use** as the team's portable host for away events. The two computers don't sync with each
  other: each keeps its own logs. To bring the Mac's logs over, download its **Download all (.zip)** on `/data` and
  copy the files into this laptop's `logs/` folder (file names are timestamped, so they don't clash).
- **Camera:** the team's camera is a **Logitech Brio 101** (USB webcam, 1080p/720p at up to 30 fps). Plug it straight
  into the laptop. The page reads the camera in the browser, and browsers only allow that on `localhost`, so the
  camera must be plugged into this laptop and viewed on this laptop. (The C920 seen on the Mac is a team member's
  own camera, not the team's.)
  - **iPhone SE (2nd gen) with iVCam, at 60 fps** (the team's choice for higher frame rate; the Brio does 30). Install
    **iVCam** on the phone (App Store) and the **iVCam client** on this laptop (e2esoft.com/ivcam), plus **iTunes**
    for the iPhone USB driver (iVCam's docs require it; if the phone isn't detected, use the desktop installer from
    apple.com instead of the Microsoft Store version). Check Device Manager shows "Apple Mobile Device USB Driver" and
    that the "Apple Mobile Device Service" is running. Plug straight into the laptop, not a hub. The client picks USB
    over Wi-Fi by itself. In the iVCam client
    set **1280×720 at 60 fps** and the back camera. In `/cam`, pick the iVCam camera in Source and press Start: the
    status line shows the real fps, which should read about 60 (the page asks for 720p up to 60 fps). The free version
    adds a watermark, which is fine (it doesn't move, so the tracker ignores it). Keep the phone on a charger with
    auto-lock off. iVCam's client should start with Windows so the camera is there after a reboot.
- **Display:** the TV is the only screen, so everything must work at TV resolution (1920×1080 is typical).

## Steps

Do them in order. Ask the person you're working with before the steps marked **(ask)**: they change system settings.

1. **Put the project somewhere permanent**, for example `C:\BIOBUZZ\site`. Avoid Desktop/Downloads, and avoid a
   OneDrive-synced folder for the project itself: OneDrive can lock files while the server writes them.
2. **Install Node.js LTS** if `node -v` fails:
   ```powershell
   winget install OpenJS.NodeJS.LTS
   ```
   Open a new terminal afterwards so `node` is on PATH.
3. **Smoke test** from the project folder:
   ```powershell
   node server.js
   ```
   It prints `http://localhost:8420` plus the laptop's network addresses. Open `http://localhost:8420` in Edge, then
   `/split`, `/cam` (choose **Demo (fake shots)** → **Start**; fake balls should get called), and `/data`. Stop it with
   Ctrl+C.
4. **Autostart (ask about `-Firewall` and `-Power`).** From `scripts\windows`, in PowerShell (as Administrator if
   using `-Firewall`):
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\install-autostart.ps1 -Firewall -Power
   ```
   - Adds two shortcuts to the user's Startup folder: **BIOBUZZ site** (runs `start-site-hidden.vbs`, which runs
     `start-site.bat`: `node server.js` in a restart loop, logging to `%LOCALAPPDATA%\BIOBUZZ\server.log`) and
     **BIOBUZZ TV** (runs `open-tv.bat`: waits for the server, then opens Edge as a fullscreen app window on `/split`).
   - `-Firewall` opens TCP 8420 inbound on Private/Domain networks so phones can connect. Also set the Wi-Fi network's
     profile to **Private** in Windows settings, or the rule won't apply.
   - `-Power`: on the charger, never sleep and do nothing when the lid closes (a laptop with a dead screen usually sits
     closed).
   - `-NoTv` leaves out the TV shortcut; `-Remove` deletes both shortcuts.
   - The laptop must **sign in automatically** for Startup shortcuts to run with no screen or keyboard. Ask the person
     how they want to handle that (a local account with no password, or `netplwiz` auto-login). Don't set a password
     for them.
5. **TV display.** Make the TV the only display (Win+P → "Second screen only", or turn off the internal panel in
   Display settings). Use 1920×1080 with scaling at 100–150%, whatever keeps the timer digits and camera cards readable
   from across the room.
6. **Allow the camera once.** The TV window uses its own Edge profile (`%LOCALAPPDATA%\BIOBUZZ\edge-profile`), so the
   permission sticks after one yes:
   - In the camera side of `/split`, pick the camera (**iVCam** or **Brio 101**) in Source and press **Start**.
   - Edge asks for camera permission; allow it. That permission is the person's to give: ask them to click Allow
     (don't click it for them).
   - Then press **Calibrate** and click the 5 rim corners in the order the banner says. The corners are saved
     server-side in `data/cam/calib.json`.
   - Don't switch `open-tv.bat` to Edge's `--kiosk`. Kiosk runs InPrivate, so it forgets the camera permission and
     page settings on every boot. That's why it uses `--app` + `--start-fullscreen` with a dedicated profile.
7. **Backup folder (ask where).** Open `http://localhost:8420/data` **on the laptop** (only the laptop itself can
   change this) and set the folder.
   - Best is a cloud-synced folder the team can reach: OneDrive, Google Drive for desktop or Dropbox, for example
     `C:\Users\<user>\OneDrive\BIOBUZZ`. A USB stick drive letter also works.
   - After every save, the server copies `logs/` and `data/` into `<folder>\BIOBUZZ data\`. It never deletes there.
   - Alternatively set the `BACKUP_DIR` environment variable in `start-site.bat`.
   - Camera clips (~1 MB per ball) are left out unless that box is ticked.
8. **Reboot and verify** (checklist below).

## Verify (all of these, after a reboot)

- [ ] Within about a minute of login, the TV shows `/split` fullscreen: timer on one side, camera on the other. Moving
      the mouse to the top edge shows the split bar (page pickers, swap, top/bottom, sizes, Fullscreen).
- [ ] The camera side shows the live Brio picture after **Start**, and a thrown ball (or the Demo) gets a call.
- [ ] From a phone on the same network, `http://<laptop IP>:8420/timer` works, and **START** there starts the clock on
      the TV within a fraction of a second.
- [ ] `/data` shows the logs, **Download all (.zip)** works from a phone, and the backup line says "Last backup …".
- [ ] Killing `node.exe` in Task Manager brings the site back within ~5 s (the restart loop).
- [ ] `%LOCALAPPDATA%\BIOBUZZ\server.log` shows the startup lines with no errors.

## Things that will bite

- **No Wi-Fi at competitions.** Phones can't reach the laptop without a shared network. Options: turn on the laptop's
  **Mobile hotspot** (Settings → Network → Mobile hotspot; works with no internet) and have phones join it, or use a
  travel router. The timer and camera on the TV need no network at all.
- **Fullscreen and popups.** Browsers only allow fullscreen after a click. `open-tv.bat` uses `--start-fullscreen`, so
  no click is needed. The pages avoid `confirm()` popups (they knock Edge out of fullscreen), so keep it that way in
  any changes.
- **Keys in the split screen** go to whichever side was clicked last. F (fullscreen) works from either side.
- **Sound:** the timer's chimes play through the laptop's default audio output. Set that to the TV (HDMI) in Windows
  sound settings. The timer side also has its own sound toggle and volume.
- **Windows Update restarts** can take the TV down mid-event. Set active hours, or pause updates before competitions
  (ask first).
- **Updating the site later:** replace the files (keep `logs/` and `data/`), then restart. The quickest restart is a
  reboot, or end `node.exe` in Task Manager and the loop restarts it with the new code. Page and CSS changes show up
  on a browser reload with no restart.
- **Ports:** 8420 by default. To change it, set `PORT` in `start-site.bat` and the same `PORT` before `open-tv.bat`.

## Where things are

| What | Where |
|---|---|
| Site code | the project folder (e.g. `C:\BIOBUZZ\site`) |
| Saved shot logs (CSV) | `logs\` |
| Matches, camera calls, calibration | `data\` (`scores.json`, `cam\shots.json`, `cam\calib.json`, `cam\clips\`) |
| Backup copy | `<backup folder>\BIOBUZZ data\` |
| Server log | `%LOCALAPPDATA%\BIOBUZZ\server.log` |
| TV browser profile | `%LOCALAPPDATA%\BIOBUZZ\edge-profile` |
| Startup shortcuts | `shell:startup` → "BIOBUZZ site", "BIOBUZZ TV" |
| Windows scripts | `scripts\windows\` |

## What was tested before handoff

- **Tested on the Mac:** `/split` (timer + camera side by side and top/bottom, swapping sides without restarting the
  camera, the Demo calling balls inside the split), `/data` (zip download opens cleanly, backup copies into a folder,
  other devices can't change the folder), the camera page's stacked layout in half a 16:9 screen.
- **Not tested** (no Windows machine was available): the Windows scripts themselves (`*.bat`, `*.vbs`, `*.ps1`). If
  one misbehaves, fix it and note what you changed in this file.
