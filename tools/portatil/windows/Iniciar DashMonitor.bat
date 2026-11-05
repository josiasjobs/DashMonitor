@echo off
chcp 65001 >nul
title DashMonitor
call "%~dp0sistema\ambiente.bat"
cd /d "%RAIZ%"
echo ============================================================
echo   DashMonitor - monitoramento dos Saloes de Assembleia
echo   Acesse no navegador: http://localhost:3000
echo   Para PARAR: feche esta janela ou pressione Ctrl+C
echo ============================================================
"%NODE%" "%RAIZ%\app\src\server.js"
echo.
echo O DashMonitor foi encerrado.
pause
