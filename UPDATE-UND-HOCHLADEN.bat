@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul
cd /d "%~dp0"

echo ==============================================
echo   Wimmelbuch Studio - Pruefen, Bauen, Hochladen
echo ==============================================
echo.

echo [1/6] Pruefe JavaScript-Syntax unter src\...
for /r src %%F in (*.js *.mjs) do (
  node --check "%%F"
  if errorlevel 1 (
    echo.
    echo FEHLER: Syntax-Fehler in "%%F". Upload abgebrochen.
    pause
    exit /b 1
  )
)

echo.
echo [2/6] Pruefe alle Wimmelbuecher (Web-Assets)...
call npm test
if errorlevel 1 (
  echo.
  echo FEHLER: Validierung fehlgeschlagen. Upload abgebrochen.
  pause
  exit /b 1
)

echo.
echo [3/6] Fuehre Unit-Tests aus...
call npm run test:unit
if errorlevel 1 (
  echo.
  echo FEHLER: Unit-Tests fehlgeschlagen. Upload abgebrochen.
  pause
  exit /b 1
)

echo.
echo [4/6] Baue GitHub-Pages-PWA (dist\pages)...
call npm run build
if errorlevel 1 (
  echo.
  echo FEHLER: Build fehlgeschlagen. Upload abgebrochen.
  pause
  exit /b 1
)

echo.
echo [5/6] Pruefe Git-Status vor dem Speichern...
set "CURRENT_BRANCH="
for /f "delims=" %%B in ('git branch --show-current') do set "CURRENT_BRANCH=%%B"
echo Aktueller Branch: !CURRENT_BRANCH!
echo.

set "HAS_CHANGES="
for /f "delims=" %%L in ('git status --short') do set "HAS_CHANGES=1"
if not defined HAS_CHANGES (
  echo Keine Aenderungen vorhanden. Nichts zum Speichern oder Hochladen.
  pause
  exit /b 0
)

echo Folgende Dateien wurden geaendert oder neu angelegt:
echo ----------------------------------------------
git status --short
echo ----------------------------------------------
echo.

set "COMMIT_MSG="
set /p "COMMIT_MSG=Kurze Beschreibung der Aenderung (leer = Abbruch): "
if not defined COMMIT_MSG (
  echo.
  echo Abgebrochen: Keine Commit-Beschreibung eingegeben. Es wurde nichts hochgeladen.
  pause
  exit /b 0
)
set "COMMIT_MSG=!COMMIT_MSG:"='!"

echo.
set "CONFIRM="
set /p "CONFIRM=Jetzt committen und hochladen? (J/N): "
if /i not "!CONFIRM!"=="J" (
  echo.
  echo Abgebrochen. Es wurde nichts gestaged, committet oder hochgeladen.
  pause
  exit /b 0
)

git add .
if errorlevel 1 (
  echo.
  echo FEHLER: git add fehlgeschlagen.
  pause
  exit /b 1
)

git diff --cached --quiet
if errorlevel 1 (
  git commit -m "!COMMIT_MSG!"
  if errorlevel 1 (
    echo.
    echo FEHLER: Git-Commit fehlgeschlagen.
    pause
    exit /b 1
  )
) else (
  echo Keine neuen Aenderungen zum Speichern.
)

echo.
echo [6/6] Lade Aenderungen zu GitHub hoch...
git remote get-url origin >nul 2>&1
if errorlevel 1 (
  echo.
  echo HINWEIS: Es ist noch kein GitHub-Repository verbunden - "origin" fehlt.
  echo Bitte folge zuerst ANLEITUNG-HANDY.md oder schick mir den GitHub-Link im Chat.
  pause
  exit /b 0
)

git push
if errorlevel 1 (
  echo.
  echo FEHLER beim Hochladen (git push). Pruefe Internetverbindung und Anmeldung.
  pause
  exit /b 1
)

echo.
echo FERTIG! GitHub Pages aktualisiert deine App automatisch in ca. 1 Minute.
pause
