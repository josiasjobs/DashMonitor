@echo off
chcp 65001 >nul
rem Solicita permissão de administrador, se necessário
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

rem Para o DashMonitor, copia a pasta "dados" para "backups\dados-AAAA-MM-DD_HHMM" e inicia novamente.
cd /d "%~dp0"
for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyyy-MM-dd_HHmm"') do set "DATA=%%i"
echo Parando o DashMonitor para copiar o banco de dados...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0sistema\servico.ps1" parar
robocopy "%~dp0dados" "%~dp0backups\dados-%DATA%" /E /NFL /NDL /NJH /NJS /R:1 /W:1 /XF postmaster.pid
schtasks /query /tn DashMonitor >nul 2>&1 && powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0sistema\servico.ps1" iniciar
echo.
echo Backup salvo em: %~dp0backups\dados-%DATA%
echo Copie essa pasta para um pendrive. Para restaurar: pare o DashMonitor e substitua a pasta "dados".
pause
