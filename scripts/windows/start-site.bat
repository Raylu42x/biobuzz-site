@echo off
rem BIOBUZZ site: runs "node server.js" from the project folder and restarts it if it ever stops.
rem Output goes to %LOCALAPPDATA%\BIOBUZZ\server.log. Optional settings (uncomment):
rem   set PORT=8420
rem   set PIN=1234
rem   set BACKUP_DIR=C:\Users\team\OneDrive
cd /d "%~dp0..\.."
if not exist "%LOCALAPPDATA%\BIOBUZZ" mkdir "%LOCALAPPDATA%\BIOBUZZ"
:loop
echo [%date% %time%] starting server >> "%LOCALAPPDATA%\BIOBUZZ\server.log"
node server.js >> "%LOCALAPPDATA%\BIOBUZZ\server.log" 2>&1
echo [%date% %time%] server stopped, restarting in 3 s >> "%LOCALAPPDATA%\BIOBUZZ\server.log"
timeout /t 3 /nobreak > nul
goto loop
