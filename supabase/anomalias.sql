-- Rastro › Anomalias (01/12/2026, pedido do Guilherme: "crie uma de anomalias
-- aonde iremos registrar e depois trabalhar em cima"; registrar pelo app e pelo QR).
-- Aplicado como migração cron_anomalias. Situações: aberta → tratando (ação
-- criada = tarefa no Rastro, tarefa_id) → resolvida. Origem: app, qr ou bloqueio.
create table if not exists public.cron_anomalias (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity,
  descricao text not null check (length(trim(descricao)) > 1),
  area text not null default 'esc',
  local text,
  situacao text not null default 'aberta' check (situacao in ('aberta','tratando','resolvida')),
  tarefa_id uuid references public.cron_tarefas(id) on delete set null,
  solucao text,
  resolvida_em date,
  origem text not null default 'app' check (origem in ('app','qr','bloqueio')),
  registrado_por_nome text,
  registrado_por_email text default public.app_email(),
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  atualizado_por text
);
create index if not exists cron_anomalias_sit on public.cron_anomalias (situacao) where ativo;
alter table public.cron_anomalias enable row level security;
create policy cron_anom_ver on public.cron_anomalias for select to authenticated using (public.app_pode('cronograma'));
create policy cron_anom_incluir on public.cron_anomalias for insert to authenticated with check (public.app_pode('cronograma'));
create policy cron_anom_alterar on public.cron_anomalias for update to authenticated using (public.app_pode('cronograma')) with check (public.app_pode('cronograma'));
grant select, insert, update on public.cron_anomalias to authenticated;
revoke all on public.cron_anomalias from anon;

-- QR da parede SEM LOGIN: anomalia.html chama cron_anomalia_publica com o código secreto.
create table if not exists public.cron_anom_config (
  id int primary key default 1 check (id = 1),
  chave_qr text not null default encode(extensions.gen_random_bytes(12), 'hex'),
  trocada_em timestamptz not null default now()
);
alter table public.cron_anom_config enable row level security;
revoke all on public.cron_anom_config from anon, authenticated;
insert into public.cron_anom_config (id) values (1) on conflict do nothing;
-- funções: cron_anomalia_publica(p_chave, p_nome, p_descricao, p_local) → número (anon),
-- cron_anom_chave_qr() (quem tem o Rastro), cron_anom_trocar_chave_qr() (admin).
-- Corpo igual ao de cmp_pedir_publico (supabase/compras.sql), limite de 40 por hora.
