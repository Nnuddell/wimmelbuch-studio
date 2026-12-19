@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ==============================================
echo   Wimmelbuch Studio - Lokal starten
echo ==============================================
echo.
echo Oeffnet im Browser: http://localhost:3000/?book=herr-niemand-weltreise
echo (Zum Beenden einfach dieses Fenster schliessen.)
echo.

start "" "http://localhost:3000/?book=herr-niemand-weltreise"
call npm run dev
pause
