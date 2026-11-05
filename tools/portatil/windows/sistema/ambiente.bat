@echo off
rem Variáveis comuns aos scripts do DashMonitor (não é preciso executar este arquivo)
for %%i in ("%~dp0..") do set "RAIZ=%%~fi"
set "NODE=%RAIZ%\node\node.exe"
set "DASH_CONFIG=%RAIZ%\config.env"
set "DADOS_DIR=%RAIZ%\dados"
set "PG_DIR=%RAIZ%\pgsql"
set "DB_EMBUTIDO=true"
