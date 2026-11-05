@echo off
rem Executado pelo Agendador de Tarefas (inicio automatico). Reinicia o DashMonitor se ele parar.
call "%~dp0ambiente.bat"
cd /d "%RAIZ%"
if not exist "%DADOS_DIR%" mkdir "%DADOS_DIR%"
:loop
echo [%date% %time%] Iniciando DashMonitor >> "%DADOS_DIR%\dashmonitor.log"
"%NODE%" "%RAIZ%\app\src\server.js" >> "%DADOS_DIR%\dashmonitor.log" 2>&1
ping -n 6 127.0.0.1 >nul
goto loop
