# Horímetro do Agro para o LOP

Tira do Sistema Agro, sozinho, todo dia, os horímetros e os usos de implemento,
e deixa um arquivo pronto para importar no LOP — Máquinas e Patrimônio >
Manutenções > Horímetros > Matriz.

Antes era preciso entrar no Agro, tirar o relatório "Operações Mecanizadas
Analítico" na mão e salvar. Era isso que vinha sendo feito: a última vez foi em
**28/10/2026**, com o arquivo `horimetros 2810.csv`.

Esta pasta fica em `ferramentas/agro-horimetro` dentro do repositório do LOP,
e é daqui que a tarefa agendada roda. **Os arquivos gerados não entram no
repositório** (ele é público): `saida/`, os `.log` e o `bens.txt` ficam só
nesta máquina.

## O que roda sozinho

Todo dia às **5h30** o Windows chama o `rodar.bat`. Ele lê o Agro dos últimos
45 dias e grava o arquivo em `saida\horimetros AAAA-MM-DD.csv`.
Arquivos com mais de 30 dias são apagados sozinhos.

O que aconteceu na última vez fica em `ultima-execucao.log`.

## O que você faz

1. No LOP: **Máquinas e Patrimônio > Manutenções > Horímetros**, no menu da
   esquerda. Escolhe a fazenda **Matriz** (Quebra Cocão é lançada à mão).
2. Toca em **Buscar do Agro**. O botão já mostra a data do arquivo, quantos
   lançamentos e quantas máquinas vêm nele.
3. Confere a lista do que vai mudar e toca em **Gravar**.

O **📎 Escolher o arquivo** continua ali para quando você quiser importar algo
na mão, ou se o envio do dia tiver falhado.

Só o administrador importa o arquivo; quem não é vê um aviso.

Nessa mesma tela fica o painel de último horímetro por máquina, com a data e
há quantos dias — amarelo a partir de 7 dias, vermelho a partir de 30. É onde
se vê rápido se o lançamento no Agro está atrasado.

**A conferência continua sendo sua, de propósito.** O contador de implemento é
acumulado: se entrar errado, não se corrige sozinho. A tela mostra antes de
gravar quais leituras andaram para trás e quais códigos o cadastro não conhece.
Vale os dez segundos.

Importar duas vezes o mesmo arquivo **não soma duas vezes** — cada lançamento
tem uma identificação própria calculada a partir dos dados dele.

## Conferir antes de importar

Se quiser ver o que vai entrar sem abrir o app:

    python conferir.py "saida\horimetros 2026-12-09.csv"

Esse programa é uma cópia fiel do leitor do LOP. Ele diz quantos lançamentos
entram, quais horímetros sobem, quais estão andando para trás e se algum
código ficou de fora. Não grava nada.

O arquivo `bens.txt` é a lista de máquinas do LOP usada por essa conferência.
Ele não vem no repositório; é gerado a partir do banco com:

    select string_agg(codigo || '|' || coalesce(unidade_controle::text,'') || '|' ||
             coalesce(leitura_atual::text,'') || '|' ||
             case when leitura_por_importacao is false then 'N' else 'S' end,
             ';' order by codigo)
    from manutencao.equipamentos where ativo;

Quando entrar máquina nova no cadastro ele fica desatualizado — é só para
conferência, não atrapalha a importação de verdade.

## Rodar na mão

    python agro_horimetro.py                        45 dias para trás
    python agro_horimetro.py 90                     90 dias para trás
    python agro_horimetro.py 2026-01-01 2026-12-31  período escolhido
    python agro_horimetro.py --simular              só mostra, não grava

## O botão "Buscar do Agro"

Depois de gerar o arquivo, a rotina manda uma cópia dele para o Supabase, e é
de lá que o botão lê. Por isso ele funciona de qualquer aparelho — celular
incluído — e não só no computador da fazenda.

Antes tentamos o caminho direto, a página do LOP conversando com um
programinha aqui na máquina. **Não funciona:** o Chrome barra uma página
publicada de alcançar a própria máquina. Ele abre a conexão e não manda o
pedido, sem erro nenhum na tela. Testado nos dois endereços: travou no
publicado e funcionou no local.

Como é a ligação:

- o token fica em `token.txt`, ao lado deste arquivo, e **não vai para o git**
  (o banco guarda só o sha-256 dele, em `public.sync_tokens`)
- quem recebe é a função `agro-horimetro`, que só escreve
- quem lê é o app, direto na tabela `manutencao.agro_arquivo`, que só deixa
  quem está logado ler
- ficam guardados os **últimos 10 dias**; o resto a própria função apaga

Sem token, ou sem internet, o arquivo é gerado do mesmo jeito e fica na pasta
`saida` para importar na mão. A rotina avisa no log quando não conseguiu mandar.

## O aviso de atraso

O arquivo só pode trazer o que foi lançado no Agro. Se ninguém lançou a
operação de ontem, não existe horímetro de ontem — e a rotina rodar sem
reclamar daria a impressão errada de que está tudo em dia.

Por isso, quando o lançamento mais recente do Agro tiver **mais de 3 dias**,
o resumo sai com um aviso em destaque. O arquivo é gerado normalmente; o
aviso é só para você saber que o atraso está no lançamento, não aqui.

Para mudar esse prazo, é a linha `DIAS_AVISO_ATRASO` no começo do
`agro_horimetro.py`.

## Detalhes que importam

- **Só leitura.** Nada é escrito no banco do Agro. A leitura é local
  (embedded) e o servidor está em SuperClassic, então não atrapalha quem
  estiver usando o sistema.
- **Formato.** O arquivo sai no mesmo formato do relatório da Realtec, de
  propósito. Num arquivo de tabela simples o app usaria um mapa de colunas
  antigo (`parametros.mapa_realtec`) e leria as colunas trocadas, sem avisar.
  No formato do relatório ele monta as colunas sozinho.
- **Máximo de 3 implementos** por lançamento. O Agro aceita até 4; a tela de
  importação do LOP só guarda 3. Quando acontecer, o programa avisa quantos
  ficaram de fora.
- **Bem sem código** (`T.01`, `P.25`) preenchido no Agro fica de fora, porque
  não há como saber de que máquina se trata. O programa avisa quais foram.
- A tarefa agendada roda **só com o usuário logado** nesta máquina
  (`SAKUMASRV`). Para rodar com a máquina bloqueada é preciso informar a senha
  do Windows no Agendador de Tarefas — isso fica com você.

## Arquivos

| Arquivo | Para que serve |
|---|---|
| `agro_horimetro.py` | lê o Agro e gera o arquivo |
| `conferir.py` | simula o leitor do LOP e diz o que entraria |
| `rodar.bat` | o que o Agendador de Tarefas chama |
| `bens.txt` | lista de máquinas do LOP, usada só pelo `conferir.py` |
| `saida\` | os arquivos gerados |
| `ultima-execucao.log` | o que aconteceu na última vez |
