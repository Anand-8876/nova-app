@echo off
rem Starts Nova: the Python backend (model, voice, Whisper) and the web UI, then opens the browser.
rem Double-click this file. Close the two "Nova" windows to stop everything.
title Nova launcher
cd /d "%~dp0"

set "PY=%USERPROFILE%\anaconda3\envs\nova\python.exe"
if not exist "%PY%" (
  echo Could not find the nova Python environment at %PY%
  pause
  exit /b 1
)

rem Backend on port 8000 (skip if it is already running)
curl -s -o nul http://127.0.0.1:8000/health
if errorlevel 1 (
  echo Starting Nova backend...
  start "Nova backend" cmd /k ""%PY%" -m uvicorn backend.main:app --host 127.0.0.1 --port 8000"
) else (
  echo Nova backend is already running.
)

rem Web UI on port 5174 (skip if it is already running)
curl -s -o nul http://localhost:5174/
if errorlevel 1 (
  echo Starting Nova UI...
  start "Nova UI" cmd /k "cd /d frontend && npm run dev"
) else (
  echo Nova UI is already running.
)

echo Waiting for the model to load...
:wait
timeout /t 2 /nobreak >nul
curl -s -o nul http://localhost:5174/api/health
if errorlevel 1 goto wait

echo Nova is ready. Opening http://localhost:5174
start "" http://localhost:5174
timeout /t 3 >nul
