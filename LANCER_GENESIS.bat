@echo off
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel%==0 (
  node server.mjs 8080 --open
) else (
  where python >nul 2>nul
  if %errorlevel%==0 (
    start "" http://localhost:8080
    python -m http.server 8080
  ) else (
    echo Node.js est requis : installez-le depuis https://nodejs.org puis relancez ce fichier.
    pause
  )
)
