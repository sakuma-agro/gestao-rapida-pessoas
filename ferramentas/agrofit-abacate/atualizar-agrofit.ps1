<#
.SYNOPSIS
    Rotina mensal completa do AGROFIT Abacate: baixa o relatorio do mes e
    gera a analise comparativa com o mes anterior.

.DESCRIPTION
    Passo 1 - chama baixar-agrofit.ps1 (download + validacao do PDF).
    Passo 2 - chama comparar_agrofit.py, que le o PDF do mes e o do mes
              anterior e gera agrofit-analise-<mes>-<ano>.pdf no padrao
              visual SAKUMA.

    Tudo e registrado em agrofit-agendado.log, na pasta desta skill.
    E este script que a tarefa agendada do Windows executa.

    IMPORTANTE: arquivo em ASCII puro de proposito. O PowerShell 5.1 le .ps1
    sem BOM usando a codepage ANSI e corromperia acentos. Nao insira
    caracteres acentuados aqui.

.PARAMETER SomenteBaixar
    Faz apenas o download, sem gerar a analise.

.PARAMETER SomenteAnalisar
    Pula o download e so refaz a analise com os PDFs ja existentes.

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File atualizar-agrofit.ps1
#>

[CmdletBinding()]
param(
    [datetime] $Data = (Get-Date),
    [string]   $Destino,
    [switch]   $Detalhado,
    [switch]   $SomenteBaixar,
    [switch]   $SomenteAnalisar,
    [string]   $Log
)

$ErrorActionPreference = 'Stop'
$pasta = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Log) { $Log = Join-Path $pasta 'agrofit-agendado.log' }

function Registrar([string] $texto) {
    $linha = ('{0}  {1}' -f (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), $texto)
    Write-Output $linha
    Add-Content -LiteralPath $Log -Value $linha -Encoding UTF8
}

function Registrar-Saida($saida) {
    foreach ($l in $saida) {
        if ("$l".Trim()) { Add-Content -LiteralPath $Log -Value ("                       " + $l) -Encoding UTF8 }
    }
}

# --- Descobre um Python utilizavel -------------------------------------------
# Preferencia pelo venv criado por configurar-agendamento-agrofit.ps1, que ja
# tem pdfplumber e reportlab. Sem ele, tenta o Python do sistema.
function Obter-Python {
    $venv = Join-Path $pasta '.venv\Scripts\python.exe'
    if (Test-Path -LiteralPath $venv) { return $venv }

    foreach ($cmd in @('py', 'python', 'python3')) {
        $exe = Get-Command $cmd -ErrorAction SilentlyContinue
        if ($exe) {
            $args = if ($cmd -eq 'py') { @('-3', '-c', 'import sys; print(sys.executable)') }
                    else { @('-c', 'import sys; print(sys.executable)') }
            $caminho = & $exe.Source @args 2>$null
            if ($LASTEXITCODE -eq 0 -and $caminho) { return $caminho.Trim() }
        }
    }
    return $null
}

Registrar "=== inicio da rotina AGROFIT Abacate ==="

# --- Passo 1: download --------------------------------------------------------
$codigoDownload = 0
if (-not $SomenteAnalisar) {
    $baixar = Join-Path $pasta 'baixar-agrofit.ps1'
    if (-not (Test-Path -LiteralPath $baixar)) {
        Registrar "ERRO: baixar-agrofit.ps1 nao encontrado em $pasta"
        exit 2
    }

    $argsBaixar = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $baixar,
                    '-Data', $Data.ToString('yyyy-MM-dd'))
    if ($Destino)   { $argsBaixar += @('-Destino', $Destino) }
    if ($Detalhado) { $argsBaixar += '-Detalhado' }

    Registrar "Passo 1/2 - baixando o relatorio do mes..."
    # Linha por linha, e nao $saida = ... de uma vez: guardando numa variavel,
    # nada ia para o log enquanto o download nao terminasse. Quando a rotina
    # era interrompida no meio - 07/12/2026 - o log ficava sem o motivo.
    & powershell.exe @argsBaixar 2>&1 | ForEach-Object { Registrar-Saida $_ }
    $codigoDownload = $LASTEXITCODE

    if ($codigoDownload -ne 0) {
        Registrar "ERRO: download falhou (exit $codigoDownload). Analise nao sera gerada."
        Registrar "=== fim - exit $codigoDownload ==="
        exit $codigoDownload
    }
    Registrar "Download concluido."
}

if ($SomenteBaixar) {
    Registrar "=== fim - exit 0 (somente download) ==="
    exit 0
}

# --- Passo 2: analise comparativa --------------------------------------------
$python = Obter-Python
if (-not $python) {
    Registrar "ERRO: Python nao encontrado. O download funcionou, mas a analise"
    Registrar "      comparativa precisa de Python. Instale de python.org e rode"
    Registrar "      configurar-agendamento-agrofit.ps1 de novo para preparar o ambiente."
    Registrar "=== fim - exit 6 ==="
    exit 6
}

$comparar = Join-Path $pasta 'comparar_agrofit.py'
if (-not (Test-Path -LiteralPath $comparar)) {
    Registrar "ERRO: comparar_agrofit.py nao encontrado em $pasta"
    Registrar "=== fim - exit 5 ==="
    exit 5
}

$argsPy = @($comparar)
if ($Destino) { $argsPy += @('--pasta', $Destino) }

Registrar "Passo 2/2 - comparando com o mes anterior ($python)..."
# O Python escreve em UTF-8. Sem avisar o console, os acentos chegavam
# embaralhados no log ("Certificaþ§es" em vez de "Certificacoes").
$env:PYTHONIOENCODING = 'utf-8'
$encAntes = [Console]::OutputEncoding
[Console]::OutputEncoding = [Text.Encoding]::UTF8
try {
    & $python @argsPy 2>&1 | ForEach-Object { Registrar-Saida $_ }
    $codigoAnalise = $LASTEXITCODE
} finally {
    [Console]::OutputEncoding = $encAntes
}

switch ($codigoAnalise) {
    0 { Registrar "Analise gerada." }
    4 { Registrar "Sem mes anterior na pasta - nada a comparar ainda. Normal no primeiro mes."
        $codigoAnalise = 0 }
    default { Registrar "ERRO: a analise falhou (exit $codigoAnalise)." }
}

Registrar "=== fim - exit $codigoAnalise ==="
Add-Content -LiteralPath $Log -Value '' -Encoding UTF8
exit $codigoAnalise
