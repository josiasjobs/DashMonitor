@echo off
chcp 65001 >nul
rem Solicita permissão de administrador, se necessário
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0sistema\servico.ps1" instalar
pause
