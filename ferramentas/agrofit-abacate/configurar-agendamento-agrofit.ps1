<#
.SYNOPSIS
    Prepara o ambiente e registra no Agendador de Tarefas do Windows a rotina
    mensal do AGROFIT Abacate (download + analise comparativa).

.DESCRIPTION
    Faz duas coisas:

    1. Prepara o Python da skill - cria um ambiente virtual em .venv dentro da
       pasta da skill e instala pdfplumber e reportlab, usados para ler os PDFs
       do MAPA e gerar a analise. Sem isso o download funciona, mas a
       comparacao mensal nao.

    2. Cria a tarefa "AGROFIT Abacate (mensal)", que roda todo dia 5 as 08:00 e
       chama atualizar-agrofit.ps1. Se o computador estiver desligado na hora,
       a tarefa roda assim que o Windows voltar (StartWhenAvailable).

    A saida de cada execucao vai para agrofit-agendado.log, na pasta da skill.

    Este arquivo e mantido em ASCII puro de proposito - o PowerShell 5.1 le
    .ps1 sem BOM usando a codepage ANSI e corromperia acentos. Nao insira
    caracteres acentuados aqui.

.PARAMETER PastaSkill
    Pasta da skill agrofitabacate.
    Padrao: a pasta deste script, ou %USERPROFILE%\Desktop\agrofit-rotina

.PARAMETER Dia
    Dia do mes em que a tarefa roda (1 a 28). Padrao: 5.

.PARAMETER Hora
    Horario no formato HH:mm. Padrao: 08:00.

.PARAMETER PularPython
    Nao mexe no ambiente Python, so registra a tarefa.

.PARAMETER Remover
    Remove a tarefa em vez de criar.

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File configurar-agendamento-agrofit.ps1

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File configurar-agendamento-agrofit.ps1 -Dia 10 -Hora 07:30
#>

[CmdletBinding()]
param(
    [string] $PastaSkill,
    [ValidateRange(1,28)]
    [int]    $Dia  = 5,
    [ValidatePattern('^\d{1,2}:\d{2}$')]
    [string] $Hora = '08:00',
    [string] $NomeTarefa = 'AGROFIT Abacate (mensal)',
    [switch] $PularPython,
    [switch] $Remover
)

$ErrorActionPreference = 'Stop'

# --- Remocao ------------------------------------------------------------------
if ($Remover) {
    if (Get-ScheduledTask -TaskName $NomeTarefa -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskName $NomeTarefa -Confirm:$false
        Write-Output "Tarefa removida: $NomeTarefa"
    } else {
        Write-Output "Nenhuma tarefa chamada '$NomeTarefa' encontrada."
    }
    exit 0
}

# --- Localiza a pasta da skill ------------------------------------------------
if (-not $PastaSkill) {
    $aqui = Split-Path -Parent $MyInvocation.MyCommand.Path
    if (Test-Path -LiteralPath (Join-Path $aqui 'atualizar-agrofit.ps1')) {
        $PastaSkill = $aqui
    } else {
        $PastaSkill = Join-Path $env:USERPROFILE 'Desktop\agrofit-rotina'
    }
}

$obrigatorios = @('atualizar-agrofit.ps1', 'baixar-agrofit.ps1', 'comparar_agrofit.py')
$faltando = $obrigatorios | Where-Object { -not (Test-Path -LiteralPath (Join-Path $PastaSkill $_)) }
if ($faltando) {
    $Host.UI.WriteErrorLine("Arquivos da skill nao encontrados em: $PastaSkill")
    $faltando | ForEach-Object { $Host.UI.WriteErrorLine("  faltando: $_") }
    $Host.UI.WriteErrorLine("Passe o caminho certo com -PastaSkill 'C:\...\agrofitabacate'.")
    exit 2
}
$PastaSkill = (Resolve-Path -LiteralPath $PastaSkill).Path
$atualizar  = Join-Path $PastaSkill 'atualizar-agrofit.ps1'
$log        = Join-Path $PastaSkill 'agrofit-agendado.log'

# --- Passo 1: ambiente Python -------------------------------------------------
function Obter-PythonSistema {
    foreach ($cmd in @('py', 'python', 'python3')) {
        $exe = Get-Command $cmd -ErrorAction SilentlyContinue
        if (-not $exe) { continue }
        $a = if ($cmd -eq 'py') { @('-3', '-c', 'import sys; print(sys.executable)') }
             else { @('-c', 'import sys; print(sys.executable)') }
        $caminho = & $exe.Source @a 2>$null
        if ($LASTEXITCODE -eq 0 -and $caminho) { return "$caminho".Trim() }
    }
    return $null
}

$venvPython = Join-Path $PastaSkill '.venv\Scripts\python.exe'
$pythonOk   = $false

if ($PularPython) {
    Write-Output "Ambiente Python: pulado (-PularPython)."
    $pythonOk = Test-Path -LiteralPath $venvPython
} else {
    $py = Obter-PythonSistema
    if (-not $py) {
        Write-Warning "Python nao encontrado no sistema."
        Write-Warning "O download mensal vai funcionar, mas a analise comparativa nao."
        Write-Warning "Instale o Python (https://www.python.org/downloads/windows/),"
        Write-Warning "marque 'Add python.exe to PATH' e rode este script de novo."
    } else {
        Write-Output "Python encontrado: $py"
        if (-not (Test-Path -LiteralPath $venvPython)) {
            Write-Output "Criando ambiente virtual em $PastaSkill\.venv ..."
            & $py -m venv (Join-Path $PastaSkill '.venv')
            if ($LASTEXITCODE -ne 0) {
                $Host.UI.WriteErrorLine("Falha ao criar o ambiente virtual.")
                exit 3
            }
        }
        Write-Output "Instalando pdfplumber e reportlab (pode demorar 1-2 min)..."
        & $venvPython -m pip install --quiet --upgrade pip
        & $venvPython -m pip install --quiet pdfplumber reportlab
        if ($LASTEXITCODE -ne 0) {
            Write-Warning "Falha ao instalar as dependencias. Sem internet ou proxy bloqueando?"
            Write-Warning "Tente manualmente: $venvPython -m pip install pdfplumber reportlab"
        } else {
            & $venvPython -c "import pdfplumber, reportlab; print('  dependencias OK')"
            $pythonOk = ($LASTEXITCODE -eq 0)
        }
    }
}

# --- Passo 2: registro da tarefa ---------------------------------------------
$partes = $Hora.Split(':')
$agora  = Get-Date
$inicio = Get-Date -Year $agora.Year -Month $agora.Month -Day $Dia `
                   -Hour ([int]$partes[0]) -Minute ([int]$partes[1]) -Second 0
if ($inicio -le $agora) { $inicio = $inicio.AddMonths(1) }

# Montado como XML (em vez de New-ScheduledTaskTrigger) porque o cmdlet nao
# oferece gatilho mensal, e o equivalente via CIM usa mascara de bits em
# DaysOfMonth - facil de errar. No XML o dia e literal.
function Esc([string] $t) { [System.Security.SecurityElement]::Escape($t) }

$argumentos = '-NoProfile -ExecutionPolicy Bypass -File "{0}"' -f $atualizar
$usuario    = [Security.Principal.WindowsIdentity]::GetCurrent().Name

$xml = @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>AGROFIT Abacate: baixa o Relatorio Consolidado do MAPA e gera a analise comparativa com o mes anterior, para a Certificacao Campo.</Description>
  </RegistrationInfo>
  <Triggers>
    <CalendarTrigger>
      <StartBoundary>$($inicio.ToString('yyyy-MM-ddTHH:mm:ss'))</StartBoundary>
      <Enabled>true</Enabled>
      <ScheduleByMonth>
        <DaysOfMonth><Day>$Dia</Day></DaysOfMonth>
        <Months>
          <January/><February/><March/><April/><May/><June/>
          <July/><August/><September/><October/><November/><December/>
        </Months>
      </ScheduleByMonth>
    </CalendarTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>$(Esc $usuario)</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings>
      <StopOnIdleEnd>false</StopOnIdleEnd>
      <RestartOnIdle>false</RestartOnIdle>
    </IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT1H</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>powershell.exe</Command>
      <Arguments>$(Esc $argumentos)</Arguments>
      <WorkingDirectory>$(Esc $PastaSkill)</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
"@

Register-ScheduledTask -TaskName $NomeTarefa -Xml $xml -Force | Out-Null
$info = Get-ScheduledTask -TaskName $NomeTarefa | Get-ScheduledTaskInfo

Write-Output ""
Write-Output "Tarefa criada: $NomeTarefa"
Write-Output "  Skill   : $PastaSkill"
Write-Output "  Quando  : todo dia $Dia as $Hora (se o PC estiver desligado, roda ao ligar)"
Write-Output ("  Proxima : " + $info.NextRunTime)
Write-Output "  Log     : $log"
if ($pythonOk) {
    Write-Output "  Analise : ativa (download + comparativo mensal em PDF)"
} else {
    Write-Output "  Analise : INATIVA - so o download vai rodar (falta Python/dependencias)"
}
Write-Output ""
Write-Output "Testar agora, sem esperar o dia ${Dia}:"
Write-Output ("  Start-ScheduledTask -TaskName '{0}'" -f $NomeTarefa)
Write-Output "Remover:"
Write-Output ("  powershell -NoProfile -ExecutionPolicy Bypass -File '{0}' -Remover" -f $PSCommandPath)
exit 0
