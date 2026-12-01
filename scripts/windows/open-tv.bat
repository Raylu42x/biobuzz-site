@echo off
rem Opens the TV view: Microsoft Edge, fullscreen, no browser bars, on the split screen (timer + camera).
rem Uses its own Edge profile so the camera permission, once allowed, is remembered.
rem   open-tv.bat            -> /split
rem   open-tv.bat /timer?display
set "PAGE=%~1"
if "%PAGE%"=="" set "PAGE=/split"
if "%PORT%"=="" set "PORT=8420"
rem wait for the server (up to ~60 s after login)
set /a tries=0
:wait
curl -s -o nul "http://localhost:%PORT%/api/time" && goto open
set /a tries+=1
if %tries% geq 60 goto open
timeout /t 1 /nobreak > nul
goto wait
:open
set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE%" set "EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
start "" "%EDGE%" --user-data-dir="%LOCALAPPDATA%\BIOBUZZ\edge-profile" --no-first-run --start-fullscreen --autoplay-policy=no-user-gesture-required --app="http://localhost:%PORT%%PAGE%"
