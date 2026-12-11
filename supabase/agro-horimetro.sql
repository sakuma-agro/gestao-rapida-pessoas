-- Horímetro do Agro: o arquivo que o sakumasrv manda para o LOP (11/12/2026).
--
-- A rotina das 5h30 (ferramentas/agro-horimetro) tira o relatório de operações
-- mecanizadas do Sistema Agro e manda para a função "agro-horimetro", que grava
-- aqui. O botão "Buscar do Agro", na tela Horímetros > Matriz, lê a última linha.
--
-- Por que passa pelo Supabase, e não direto: o Chrome barra uma página publicada
-- de alcançar um programa rodando na própria máquina. Assim funciona de qualquer
-- aparelho, celular incluído.

create table if not exists manutencao.agro_arquivo (
  id                 uuid primary key default gen_random_uuid(),
  nome               text        not null,
  conteudo           text        not null,
  bytes              integer     not null,
  gerado_em          timestamptz not null,
  recebido_em        timestamptz not null default now(),
  lancamentos        integer,
  maquinas           integer,
  primeira_data      date,
  ultima_data        date,
  -- data do lançamento mais recente que existe no Agro: é o que deixa o app
  -- avisar que o atraso está no lançamento, e não na importação
  ultimo_lancamento  date
);

comment on table manutencao.agro_arquivo is
  'Relatório de operações mecanizadas que o sakumasrv tira do Agro todo dia. Escrito pela função agro-horimetro; lido pelo botão Buscar do Agro.';

create index if not exists agro_arquivo_recente
  on manutencao.agro_arquivo (gerado_em desc);

alter table manutencao.agro_arquivo enable row level security;

-- Só quem está logado lê. Nada para anon.
drop policy if exists agro_arquivo_leitura on manutencao.agro_arquivo;
create policy agro_arquivo_leitura
  on manutencao.agro_arquivo
  for select
  to authenticated
  using (true);

-- Ninguém grava pelo app: só a função, que roda com service_role.
revoke insert, update, delete on manutencao.agro_arquivo from authenticated, anon;
grant  select                 on manutencao.agro_arquivo to   authenticated;

grant usage                        on schema manutencao   to service_role;
grant select, insert, delete       on manutencao.agro_arquivo to service_role;

-- O token do sakumasrv fica em public.sync_tokens, só o sha-256 (mesma tabela
-- do onedrive-sync). O texto do token vive em ferramentas/agro-horimetro/token.txt,
-- que não vai para o git. Para trocar: gerar outro, gravar o hash aqui e o
-- texto no token.txt.
--   insert into public.sync_tokens (nome, hash, criado_em)
--   values ('sakumasrv-agro-horimetro', '<sha-256 do token>', now());
