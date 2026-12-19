@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ==============================================
echo   Wimmelbuch Studio - Pruefen, Bauen, Hochladen
echo ==============================================
echo.

echo [1/4] Pruefe alle Wimmelbuecher (Web-Assets)...
call npm test
if errorlevel 1 (
  echo.
  echo FEHLER: Validierung fehlgeschlagen. Upload abgebrochen.
  pause
  exit /b 1
)

echo.
echo [2/4] Baue GitHub-Pages-PWA (dist\pages)...
call npm run build
if errorlevel 1 (
  echo.
  echo FEHLER: Build fehlgeschlagen. Upload abgebrochen.
  pause
  exit /b 1
)

echo.
echo [3/4] Speichere Aenderungen in Git...
git add .
git diff --cached --quiet
if errorlevel 1 (
  git commit -m "Wimmelbuch aktualisiert"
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
echo [4/4] Lade Aenderungen zu GitHub hoch...
git remote get-url origin >nul 2>&1
if errorlevel 1 (
  echo.
  echo HINWEIS: Es ist noch kein GitHub-Repository verbunden ("origin" fehlt).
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
