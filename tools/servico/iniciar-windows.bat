@echo off
REM Inicia o DashMonitor no Windows (instalacao manual).
REM Para iniciar junto com o Windows: Agendador de Tarefas > Criar Tarefa >
REM   Disparador "Ao iniciar o sistema", Acao "Iniciar programa" apontando para este arquivo,
REM   marcar "Executar estando o usuario conectado ou nao".
cd /d "%~dp0..\.."
:loop
node src\server.js
echo DashMonitor parou. Reiniciando em 5 segundos...
timeout /t 5 /nobreak >nul
goto loop
