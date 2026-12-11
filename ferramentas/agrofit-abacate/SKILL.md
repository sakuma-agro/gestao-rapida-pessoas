---
name: agrofitabacate
description: Rotina mensal do AGROFIT/MAPA para a cultura Abacate na Certificação Campo — baixa o Relatório Consolidado de Produtos Formulados em PDF e, na sequência, gera automaticamente a análise comparativa com o mês anterior (produtos que entraram, que saíram e que tiveram alteração) em PDF no padrão SAKUMA. Use quando o usuário pedir "relatório AGROFIT", "AGROFIT abacate", "agrofitabacate", "atualizar AGROFIT", "baixar agrofit do mês", "comparar AGROFIT", "o que entrou e saiu do AGROFIT", ou quando a tarefa agendada mensal (dia 5) disparar.
---

# AGROFIT Abacate

Rotina mensal da Certificação Campo. **Baixar e comparar são um passo só**: toda
vez que o relatório do mês é salvo, a análise comparativa é gerada em seguida.
Nunca rode só o download — a análise é o que a auditoria lê.

## Como executar

Um comando faz tudo:

```bash
powershell -NoProfile -ExecutionPolicy Bypass -File "C:\Users\Sakuma\Desktop\agrofit-rotina\atualizar-agrofit.ps1"
```

Passo 1 — baixa o Relatório Consolidado do AGROFIT (cultura Abacate) e salva em
`C:\NUVEM\OneDrive\1 - ADM - PRINCIPAL\6 - Certificações\3 - ANEXOS\AN 109 - AGROFIT (campo)\<ano>`
como `agrofit-<mes>-<ano>.pdf` (ex.: `agrofit-dez-26.pdf`).

Passo 2 — lê esse PDF e o do mês anterior, compara registro a registro e grava
`agrofit-analise-<mes>-<ano>.pdf` na mesma pasta.

O passo 2 também lê os arquivos que as pessoas salvam à mão, com outro nome
(`18 - Agrofit - Dezembro 2026.pdf`, `Agrofit - Dez..pdf`). Como o nome não
distingue um relatório de uma análise já gerada — a análise de setembro foi
salva como `Agrofit - Set..pdf` —, cada candidato é aberto antes de ser aceito:
relatório tem centenas de produtos, análise tem zero. Em janeiro ele procura
dezembro na pasta do ano anterior.

Tudo fica registrado em `agrofit-agendado.log`, na pasta da rotina.

### Variações

| Situação | Comando |
|---|---|
| Refazer só a análise, sem baixar de novo | `atualizar-agrofit.ps1 -SomenteAnalisar` |
| Só baixar (raro — evite) | `atualizar-agrofit.ps1 -SomenteBaixar` |
| Mês diferente do atual | `atualizar-agrofit.ps1 -Data 2026-07-05` |
| Comparar dois arquivos específicos | `python comparar_agrofit.py --antigo A.pdf --novo B.pdf` |
| Relatório detalhado em vez do consolidado | `baixar-agrofit.ps1 -Detalhado` |

O `-Detalhado` traz o relatório completo do MAPA (~5 MB, contra ~65 KB do
consolidado) e só existe em `baixar-agrofit.ps1` — a análise comparativa é feita
sobre o consolidado. Cuidado: ele grava com o mesmo nome
`agrofit-<mes>-<ano>.pdf`, então rodar as duas variações no mesmo mês faz a
segunda substituir a primeira e a comparação passa a ler o arquivo errado. Se
precisar dos dois, passe `-Destino` diferente.

## O que a análise traz

Comparação **pelo número de registro no MAPA** (não pelo nome comercial — assim
um produto que só troca de marca aparece como alteração, não como saída seguida
de entrada):

- **Entraram** — passaram a constar no relatório neste mês
- **Saíram** — deixaram de constar; não podem ser aplicados no abacate enquanto
  não voltarem
- **Alterações** — mudou registrante, classe, classe toxicológica, classe
  ambiental ou ingrediente ativo em produto que já estava na lista

Diferenças só de acentuação, caixa ou pontuação são ignoradas — o portal do MAPA
regrava o mesmo dado com grafias diferentes e isso geraria alarme falso todo mês.

O PDF sai no padrão visual SAKUMA, **sem bloco de assinatura e sem linha de
responsável no rodapé**: é documento gerado por rotina automática, ninguém o
assina. O rodapé leva apenas a identificação do documento.

## Agendamento mensal

O download **não** roda na nuvem — o portal do MAPA só é alcançável a partir da
máquina do usuário. O agendamento é feito no Agendador de Tarefas do Windows:

```bash
powershell -NoProfile -ExecutionPolicy Bypass -File "C:\Users\Sakuma\Desktop\agrofit-rotina\configurar-agendamento-agrofit.ps1"
```

Esse script prepara o Python da rotina (cria `.venv` e instala `pdfplumber` e
`reportlab`) e cria a tarefa **AGROFIT Abacate (mensal)**, que roda todo dia 5 às
08:00 chamando `atualizar-agrofit.ps1`. Se o PC estiver desligado na hora, roda
assim que o Windows voltar (`StartWhenAvailable`).

Dia/hora diferentes: `-Dia 10 -Hora 07:30`. Desfazer: `-Remover`.

Verificações:

```powershell
Get-ScheduledTask -TaskName 'AGROFIT Abacate (mensal)' | Get-ScheduledTaskInfo
Start-ScheduledTask -TaskName 'AGROFIT Abacate (mensal)'   # testar sem esperar
Get-Content "C:\Users\Sakuma\Desktop\agrofit-rotina\agrofit-agendado.log" -Tail 30
```

## Arquivos

| Arquivo | Papel |
|---|---|
| `atualizar-agrofit.ps1` | Orquestra a rotina: download + análise. É o que a tarefa agendada chama |
| `baixar-agrofit.ps1` | Só o download do PDF do MAPA, com validação e retentativas |
| `comparar_agrofit.py` | Lê os dois PDFs, compara e monta a análise |
| `configurar-agendamento-agrofit.ps1` | Prepara o Python e registra a tarefa mensal |
| `sakuma/` | Cópia do gerador de PDF da skill `sktrello`, com o rodapé sem responsável |

`sakuma/` é cópia proposital, não descuido: a rotina roda sem sessão da Claude
aberta e não pode depender de a skill `sktrello` estar instalada na máquina. Se
o padrão visual da SAKUMA mudar, atualize `sakuma/scripts/gerar_relatorio.py` —
mantendo o ajuste do rodapé, que é a única diferença em relação ao original.

## Depois de rodar

Confirme ao usuário o caminho dos dois PDFs e resuma em poucas linhas o que
entrou e o que saiu. Códigos de saída de `atualizar-agrofit.ps1`:

- `0` — download e análise concluídos (ou primeiro mês, sem base de comparação);
- `1` — o portal do MAPA não respondeu nas 3 tentativas; o arquivo do mês **não**
  foi gravado (não invente que deu certo);
- `2` — a pasta de destino não existe (OneDrive movido/não sincronizado);
- `3` — o download deu certo, mas o arquivo de destino estava travado (PDF aberto
  no visualizador ou OneDrive sincronizando). Feche o PDF e rode de novo;
- `5` — o download funcionou, mas a análise falhou (PDF ilegível ou layout do
  MAPA mudou);
- `6` — Python não encontrado. Rode `configurar-agendamento-agrofit.ps1`.

## Ao editar os `.ps1`: mantenha ASCII puro

Nenhum dos `.ps1` contém caractere acentuado — os acentos do caminho de destino
são montados via `[char]0xE7` etc. Isso é proposital: o PowerShell 5.1 lê
arquivos `.ps1` sem BOM usando a codepage ANSI, e um acento gravado direto no
arquivo vira `Ã§`, fazendo o script gravar numa pasta fantasma
(`6 - CertificaÃ§Ãµes`) em vez da pasta real. Não digite acentos nesses arquivos.
Os `.py` são UTF-8 e podem ter acentos normalmente.

## Contexto técnico (caso o site mude)

Página de origem:
`https://agrofit.agricultura.gov.br/agrofit_cons/!ap_produto_form_rep_cons`
(menu **Relatórios → Produtos Formulados**).

Campos relevantes do formulário `formulario`:

| Campo na tela | Parâmetro | Valor |
|---|---|---|
| Indicação de Uso = Culturas | `p_tipo_aplicacao` | `C` |
| Cultura = Abacate | `p_id_cultura` | `463` |
| Tipo de Relatório = Consolidado | `p_tipo_relatorio` | `CONSOLIDADO` |
| (implícito) | `p_relatorio` | `produtos_consolidado.rdf` |

O botão "Relatório Detalhado/Consolidado PDF" chama `validarFormulario(1)`, que
define `p_relatorio` conforme o radio marcado — `produtos_consolidado.rdf` para
CONSOLIDADO, `produtosdetalhado_cons_pub.rdf` para DETALHADO — e faz POST para
`!chamar_relatorio_agrofit_cons`. Esse POST devolve um HTML que abre um popup
para o Oracle Reports em `/dev60cgi/rwcgi60?agrofit_cons&<rdf>&<params>&paramform=no`
— é esse endereço final que devolve `application/pdf`, e é ele que o script chama
direto (sem navegador). Se parar de funcionar, reabra a página, inspecione o
`onclick` do botão e atualize `$idCultura` / `$relatorio` no script.

### Leitura do PDF

`comparar_agrofit.py` lê a tabela pela **coordenada X** de cada palavra (limites
em `COLS`, tirados do cabeçalho do próprio relatório) e delimita o corpo da
tabela por posição — abaixo do cabeçalho, acima do rodapé. Não filtre linha por
conteúdo: registrantes como "Gowan **Produtos** Agrícolas" repetem palavras do
cabeçalho e um filtro textual descarta produtos reais (aconteceu, custou 3
produtos silenciosamente sumidos).

O cabeçalho do MAPA imprime "Qtd. Produtos" e esse número **deve bater** com o
que o parser extrai (em ago/26 e set/26: 173 e 173). Se não bater, o parser está
perdendo linhas — investigue, não registre como divergência do portal.

Isso já aconteceu: até set/26 a rotina extraía 171 e a análise trazia uma
ressalva dizendo que a diferença era do MAPA. Não era. `RE_REG` exigia 4 dígitos
no número de registro e engolia os produtos de registro curto — 908 (Funguran
Verde) e 798 (Redshield 750). A linha deles não abria produto novo, entrava como
continuação do produto anterior: sumiam da análise **e** contaminavam marca,
classe e registrante de quem estava acima. Hoje `RE_REG` aceita de 1 a 7 dígitos
e a ressalva de procedência só aparece se houver divergência de verdade.

Dois cuidados na leitura de cada linha, ambos aprendidos com alarme falso:

- **Ordene as palavras da linha por `x0` antes de montar as células.** O Oracle
  Reports imprime a mesma linha com décimos de ponto de diferença no topo de
  cada palavra, e isso muda de um mês para o outro. Ordenar por `(top, x0)`
  fazia uma palavra com topo 0,2 pt menor ser lida antes das que estão à
  esquerda dela — o registro 4605 (Argenfrut RV) saía como "óleo mineral
  (hidrocarbonetos 845,75 alifáticos)" num mês e "845,75 óleo mineral
  (hidrocarbonetos alifáticos)" no outro, virando alteração fantasma de
  ingrediente ativo.
- **A fronteira I.A./Concentração em x=360 não é limpa.** Alguns valores são
  impressos logo à esquerda dela (845,75 sai em x0=358,2), deixando o número no
  nome do ingrediente e só a unidade na concentração. O parser devolve esse
  número para a concentração; é seguro porque nenhum ingrediente do relatório
  tem dígito no nome (verificado: zero casos em 173 produtos).
