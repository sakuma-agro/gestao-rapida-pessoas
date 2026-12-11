<#
.SYNOPSIS
    Baixa o Relatorio Consolidado (PDF) de Produtos Formulados do AGROFIT/MAPA
    filtrado pela cultura Abacate e salva na pasta da Certificacao Campo.

.DESCRIPTION
    Reproduz exatamente o que a pagina faz ao selecionar
    Indicacao de Uso = Culturas, Cultura = Abacate, Tipo de Relatorio =
    Consolidado e clicar em "Relatorio Detalhado/Consolidado PDF" em:
      https://agrofit.agricultura.gov.br/agrofit_cons/!ap_produto_form_rep_cons

    O botao da pagina faz POST para !chamar_relatorio_agrofit_cons, que devolve
    um HTML abrindo um popup para o Oracle Reports (/dev60cgi/rwcgi60). Este
    script chama esse endpoint final direto, sem navegador.

    IMPORTANTE: este arquivo e mantido em ASCII puro de proposito. O PowerShell
    5.1 le arquivos .ps1 sem BOM usando a codepage ANSI do sistema, o que
    corromperia acentos do caminho de destino e criaria pastas erradas.
    Os caracteres acentuados do caminho sao montados via [char] abaixo.
    Nao insira caracteres acentuados diretamente neste arquivo.

.PARAMETER Data
    Data de referencia para o nome do arquivo. Padrao: hoje.

.PARAMETER Destino
    Pasta de destino. Padrao: pasta AGROFIT da Certificacao Campo.

.PARAMETER Detalhado
    Se informado, baixa o relatorio DETALHADO em vez do CONSOLIDADO.

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File baixar-agrofit.ps1
#>

[CmdletBinding()]
param(
    [datetime] $Data = (Get-Date),
    [string]   $Destino,
    [switch]   $Detalhado,
    [int]      $Tentativas = 3
)

$ErrorActionPreference = 'Stop'
$ProgressPreference    = 'SilentlyContinue'

# --- Caminho de destino (acentos montados por codigo; ver nota acima) ---------
if (-not $Destino) {
    $cc = [char]0xE7   # c-cedilha
    $ot = [char]0xF5   # o-til
    # A pasta mudou na reorganizacao de 30/10/2026: antes era
    # "6.2 - Certificacao Campo\AGROFIT", que nao existe mais. Agora fica em
    # "3 - ANEXOS", numa subpasta por ano.
    $Destino = 'C:\NUVEM\OneDrive\1 - ADM - PRINCIPAL\' +
               '6 - Certifica' + $cc + $ot + 'es\3 - ANEXOS\' +
               'AN 109 - AGROFIT (campo)\' + $Data.ToString('yyyy')
}

# --- Parametros do relatorio (espelham o formulario do AGROFIT) ---------------
$idCultura = 463    # Abacate

if ($Detalhado) {
    $tipoRelatorio = 'DETALHADO'
    $relatorio     = 'produtosdetalhado_cons_pub.rdf'
    $minimoBytes   = 100KB
} else {
    $tipoRelatorio = 'CONSOLIDADO'
    $relatorio     = 'produtos_consolidado.rdf'
    $minimoBytes   = 10KB    # o consolidado do abacate fica na casa de 60-70 KB
}

$url = 'https://agrofit.agricultura.gov.br/dev60cgi/rwcgi60?agrofit_cons&' + $relatorio +
       '&p_tipo_aplicacao=C' +
       "&p_id_cultura=$idCultura" +
       "&p_tipo_relatorio=$tipoRelatorio" +
       '&p_origem_report=WEB' +
       '&p_tipo_produto=FORM' +
       '&p_id_classificacao_amb=&p_nm_marca_comercial=&p_id_praga_inseto=&p_id_praga=' +
       '&p_id_planta_daninha=&p_id_tecnica_aplicacao=&p_nr_cnpj=&p_id_classe=' +
       '&p_id_cultura_planta=&p_id_cultura_praga=&p_id_ingrediente_ativo=' +
       '&p_id_classificacao_tox=&p_id_registrante_empresa=&p_id_produto_formulado_tecnico=' +
       '&p_nm_ingrediente_ativo=&p_nr_registro=&p_id_cultura_inseto=' +
       '&paramform=no'

# --- Nome do arquivo: agrofit-ago-26.pdf --------------------------------------
$meses = @('jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez')
$nome  = 'agrofit-{0}-{1}.pdf' -f $meses[$Data.Month - 1], $Data.ToString('yy')

# A pasta deve existir. Se nao existir, aborta em vez de criar - um caminho
# errado (OneDrive movido, acento corrompido) criaria uma arvore fantasma.
# Nota: com $ErrorActionPreference = 'Stop', Write-Error lanca excecao e o script
# morre com exit 1 antes de chegar no 'exit N'. Por isso os erros finais usam
# WriteErrorLine, que escreve em stderr sem abortar, preservando o codigo de saida.
if (-not (Test-Path -LiteralPath $Destino -PathType Container)) {
    $Host.UI.WriteErrorLine("Pasta de destino nao encontrada: $Destino")
    exit 2
}

$destinoFinal = Join-Path $Destino $nome
$temp         = Join-Path ([IO.Path]::GetTempPath()) ('agrofit-' + [Guid]::NewGuid().ToString('N') + '.pdf')

# --- Download com validacao e retentativas ------------------------------------
$ok = $false
for ($i = 1; $i -le $Tentativas -and -not $ok; $i++) {
    try {
        Write-Output "Tentativa $i de ${Tentativas}: baixando AGROFIT (cultura Abacate, $tipoRelatorio)..."
        Invoke-WebRequest -Uri $url -OutFile $temp -UseBasicParsing -TimeoutSec 120 | Out-Null

        $tamanho = (Get-Item -LiteralPath $temp).Length
        if ($tamanho -lt $minimoBytes) { throw "Arquivo muito pequeno ($tamanho bytes) - provavel erro do servidor." }

        $fs = [IO.File]::OpenRead($temp)
        try {
            $buf = New-Object byte[] 5
            $fs.Read($buf, 0, 5) | Out-Null
        } finally { $fs.Close() }
        $magic = [Text.Encoding]::ASCII.GetString($buf)
        if ($magic -ne '%PDF-') { throw "Conteudo nao e PDF (assinatura: '$magic')." }

        $ok = $true
    }
    catch {
        Write-Warning "Falha na tentativa ${i}: $($_.Exception.Message)"
        if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue }
        if ($i -lt $Tentativas) { Start-Sleep -Seconds 30 }
    }
}

if (-not $ok) {
    $Host.UI.WriteErrorLine("Nao foi possivel baixar o relatorio do AGROFIT apos $Tentativas tentativas.")
    exit 1
}

# So substitui o arquivo do mes depois que o novo download foi validado.
# Usa [IO.File]::Copy em vez de Move-Item: em pastas sincronizadas pelo OneDrive
# o Move-Item -Force falha com "nao e possivel criar um arquivo ja existente".
# O destino tambem pode estar temporariamente travado (OneDrive sincronizando,
# PDF aberto no visualizador), entao tenta algumas vezes antes de desistir.
$gravou = $false
for ($j = 1; $j -le 6 -and -not $gravou; $j++) {
    try {
        [IO.File]::Copy($temp, $destinoFinal, $true)
        $gravou = $true
    }
    catch [IO.IOException] {
        Write-Warning "Destino em uso (tentativa $j de 6): $($_.Exception.Message)"
        if ($j -lt 6) { Start-Sleep -Seconds 10 }
    }
}

Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue

if (-not $gravou) {
    $Host.UI.WriteErrorLine("Download OK, mas nao foi possivel gravar em '$destinoFinal' - arquivo em uso. Feche o PDF (ou aguarde o OneDrive terminar de sincronizar) e rode de novo.")
    exit 3
}

$fi = Get-Item -LiteralPath $destinoFinal
Write-Output "OK ($tipoRelatorio): $($fi.FullName)"
Write-Output ('Tamanho: {0:N0} KB' -f ($fi.Length / 1KB))
exit 0
