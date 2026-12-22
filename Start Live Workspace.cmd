@echo off
rem Double-click this file to start the shared live workspace on this Windows laptop.
rem Teammates then open the link it prints and sign in with the team passcode.
title DECA Book - live workspace
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Node.js is not installed.
  echo   Get the LTS version from https://nodejs.org , install it, then double-click this file again.
  echo.
  pause
  exit /b 1
)
where git >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Git is not installed.
  echo   Get it from https://git-scm.com/download/win , install it, then double-click this file again.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\parse5" (
  echo.
  echo   First start: installing what the book needs. This takes a minute...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo   The install failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
)

if defined CI goto run
where cloudflared >nul 2>nul
if errorlevel 1 (
  if not exist "%LOCALAPPDATA%\Microsoft\WinGet\Links\cloudflared.exe" (
    where winget >nul 2>nul
    if not errorlevel 1 (
      echo.
      echo   Installing the free tool that gives your team a link to this laptop...
      winget install --id Cloudflare.cloudflared -e --accept-source-agreements --accept-package-agreements
    )
  )
)

:run
node scripts\live.mjs %*
echo.
if not defined CI pause
