-- Melhorias e anomalias do LOP (16/12/2026, pedido do Guilherme).
-- Quem tem login envia, de qualquer tela, o print + a descrição (botão 💡 no topo).
-- O Claude só lê e analisa depois de perguntar ao Guilherme (regra dele, 16/12/2026); escreve em `analise`
-- e passa para 'aguardando'. O admin decide em LOP - Principal › Melhorias e anomalias.
-- Situações: recebida → em_analise → aguardando → aprovada / ajuste → publicada;
--            ou resolvida (não era erro do app) / recusada.
-- Print no Drive: chave lop/melhoria/<id>/print-….jpg (função arquivos).
create table public.app_melhorias (
  id bigint generated always as identity primary key,
  tipo text not null default 'melhoria' check (tipo in ('melhoria','anomalia')),
  onde text,
  descricao text not null check (length(trim(descricao)) > 0),
  situacao text not null default 'recebida'
    check (situacao in ('recebida','em_analise','aguardando','aprovada','ajuste','publicada','resolvida','recusada')),
  analise text, previa text, versao text, resposta text,
  criado_por text not null default public.app_email(),
  criado_nome text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  decidido_por text, decidido_em timestamptz
);
create index app_melhorias_situacao on public.app_melhorias (situacao, criado_em);
alter table public.app_melhorias enable row level security;
revoke all on public.app_melhorias from anon;
grant select, insert, update on public.app_melhorias to authenticated;
grant usage on sequence public.app_melhorias_id_seq to authenticated;
create policy app_melhorias_le on public.app_melhorias for select to authenticated
  using (public.app_admin() or lower(criado_por) = public.app_email());
create policy app_melhorias_insere on public.app_melhorias for insert to authenticated
  with check (public.app_usuario() and lower(criado_por) = public.app_email() and situacao = 'recebida');
create policy app_melhorias_altera on public.app_melhorias for update to authenticated
  using (public.app_admin()) with check (public.app_admin());
-- arquivo_pode ganhou: when p_area = 'lop' and p_tipo = 'melhoria' then public.app_usuario()
