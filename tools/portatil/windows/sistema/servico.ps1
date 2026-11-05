# Gerencia o início automático do DashMonitor (Agendador de Tarefas do Windows).
# Uso: servico.ps1 instalar | remover | parar | iniciar
param([Parameter(Mandatory = $true)][ValidateSet('instalar', 'remover', 'parar', 'iniciar')][string]$acao)
$ErrorActionPreference = 'Stop'
$raiz = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$tarefa = 'DashMonitor'

function Ler-Porta {
  $linha = Get-Content (Join-Path $raiz 'config.env') | Where-Object { $_ -match '^\s*PORT\s*=\s*(\d+)' } | Select-Object -First 1
  if ($linha -and $linha -match '(\d+)') { return [int]$Matches[1] } else { return 3000 }
}

function Parar-DashMonitor {
  Stop-ScheduledTask -TaskName $tarefa -ErrorAction SilentlyContinue
  $alvo = Join-Path $raiz 'app\src\server.js'
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
    Where-Object { $_.CommandLine -and $_.CommandLine.Contains($alvo) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Get-CimInstance Win32_Process -Filter "Name='cmd.exe'" |
    Where-Object { $_.CommandLine -and $_.CommandLine.Contains('executar-servico.bat') -and $_.CommandLine.Contains($raiz) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  $dados = Join-Path $raiz 'dados\postgres'
  if (Test-Path (Join-Path $dados 'postmaster.pid')) {
    & (Join-Path $raiz 'pgsql\bin\pg_ctl.exe') stop -D $dados -m fast -w -t 30 2>$null | Out-Null
  }
}

switch ($acao) {
  'instalar' {
    $porta = Ler-Porta
    $exec = Join-Path $raiz 'sistema\executar-servico.bat'
    $a = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c `"$exec`"" -WorkingDirectory $raiz
    $g = New-ScheduledTaskTrigger -AtStartup
    $c = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries `
         -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
    $p = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
    Register-ScheduledTask -TaskName $tarefa -Action $a -Trigger $g -Settings $c -Principal $p `
      -Description 'DashMonitor - monitoramento dos Salões de Assembleia' -Force | Out-Null
    Remove-NetFirewallRule -DisplayName $tarefa -ErrorAction SilentlyContinue
    New-NetFirewallRule -DisplayName $tarefa -Direction Inbound -Action Allow -Protocol TCP -LocalPort $porta -Profile Any | Out-Null
    Parar-DashMonitor
    Start-ScheduledTask -TaskName $tarefa
    Write-Host ""
    Write-Host "Inicio automatico instalado. O DashMonitor ja esta rodando em segundo plano"
    Write-Host "e vai iniciar sozinho sempre que o computador ligar (mesmo sem ninguem logado)."
    Write-Host "Acesse: http://localhost:$porta   (outros computadores: http://IP-DESTE-PC:$porta)"
  }
  'remover' {
    Parar-DashMonitor
    Unregister-ScheduledTask -TaskName $tarefa -Confirm:$false -ErrorAction SilentlyContinue
    Remove-NetFirewallRule -DisplayName $tarefa -ErrorAction SilentlyContinue
    Write-Host "Inicio automatico removido e DashMonitor parado."
  }
  'parar'   { Parar-DashMonitor; Write-Host "DashMonitor parado." }
  'iniciar' { Start-ScheduledTask -TaskName $tarefa; Write-Host "DashMonitor iniciado em segundo plano." }
}
