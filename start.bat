@echo off
title Alakata - Asta-Bot
cd /d "%~dp0"
echo Verification des dependances...
call npm install --no-audit --no-fund --loglevel=error
echo ==========================================
echo   Panel : http://localhost:3000
echo ==========================================
node index.js
echo.
echo Bot arrete. Appuie sur une touche pour fermer.
pause
