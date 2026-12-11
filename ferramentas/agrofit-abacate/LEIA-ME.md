# AGROFIT Abacate — cópia de segurança

Esta é a cópia versionada da rotina que roda em
`C:\Users\Sakuma\Desktop\agrofit-rotina`. **A que roda é aquela**; esta aqui
existe para a rotina não se perder junto com a pasta.

Mexeu numa, copie para a outra.

## O que ela faz

Todo dia 5, às 8h, baixa o Relatório Consolidado do AGROFIT (cultura Abacate)
e gera a análise comparativa com o mês anterior, em PDF no padrão SAKUMA. Os
dois arquivos vão para a pasta do ano em
`6 - Certificações\3 - ANEXOS\AN 109 - AGROFIT (campo)`.

Se o computador estiver desligado às 8h, ela roda assim que ligar.

O `SKILL.md`, ao lado, é o manual completo.

## Para restaurar numa máquina

1. Copie esta pasta para onde ela vai ficar.
2. Crie o ambiente e agende, numa tacada:

   ```
   powershell -ExecutionPolicy Bypass -File configurar-agendamento-agrofit.ps1
   ```

   Ele monta o `.venv` (pdfplumber e reportlab), registra a tarefa mensal e
   mostra como testar sem esperar o dia 5.

## O que não está aqui

O `.venv` (70 MB, recriado pelo comando acima), o `__pycache__` e o
`agrofit-agendado.log`. O repositório é público e nada disso é código.

## Consertos de 11/12/2026

A rotina estava parada desde setembro. Quatro coisas:

- a pasta de destino tinha mudado de lugar na reorganização de 30/10 e o
  script gravava numa pasta que não existe mais;
- o comparador só reconhecia o nome que ele mesmo gera, e ignorava os
  arquivos que as pessoas salvam à mão. Agora lê os dois, e **abre cada um
  antes de aceitar**: na mesma pasta convivem relatórios e análises já
  geradas, com nomes parecidos, e o que separa é o conteúdo — relatório tem
  centenas de produtos, análise tem zero;
- o log só era escrito depois que o download terminava, então uma rotina
  interrompida não deixava rastro nenhum. Agora escreve linha por linha;
- a espera caiu de 600 para 120 segundos por tentativa.

E o agendamento mensal, que nunca tinha sido criado — por isso **novembro de
2026 não tem relatório**. Esse buraco não dá para preencher: o AGROFIT só
serve o relatório de hoje.

## Uma fragilidade

O site do AGROFIT derruba a conexão se o pedido não tiver cara de navegador.
Funciona porque o PowerShell já manda um identificador que ele aceita. Se o
MAPA apertar isso, o download para e vai ser preciso ajustar o cabeçalho.
