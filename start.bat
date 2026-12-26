@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
    echo Please install Node.js 22.18 or newer. See README.md.
    pause
    exit /b 1
)
node scripts/run-full.mjs --auto
if errorlevel 1 pause
