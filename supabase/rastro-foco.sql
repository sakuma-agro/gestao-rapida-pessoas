-- Rastro › ▶ Focar (08/12/2026, pedido do Guilherme): cada bloco de foco feito
-- (25 min, ou menos quando a pessoa conclui ou para antes). O relógio roda no
-- aparelho; aqui fica só o tempo feito e o motivo da parada.
create table if not exists public.cron_foco (
  id uuid primary key,
  chave text not null,                 -- item do Rastro (a vez, na rotina)
  tarefa_id uuid references public.cron_tarefas(id),
  pessoa_id text not null references public.reu_pessoas(id),
  titulo text,
  inicio timestamptz not null,
  segundos integer not null check (segundos between 0 and 1500),
  bloco boolean not null default false, -- conta como bloco feito
  motivo text,                          -- por que parou
  autor_email text not null default public.app_email(),
  criado_em timestamptz not null default now()
);
create index if not exists cron_foco_inicio on public.cron_foco(inicio desc);
alter table public.cron_foco enable row level security;
revoke all on public.cron_foco from anon, authenticated;
grant select, insert, update on public.cron_foco to authenticated;
create policy cron_foco_ver on public.cron_foco for select to authenticated
  using (public.app_pode('cronograma') and (tarefa_id is null or exists (select 1 from public.cron_tarefas t where t.id = tarefa_id)));
create policy cron_foco_incluir on public.cron_foco for insert to authenticated
  with check (public.app_pode('cronograma') and autor_email = public.app_email() and (tarefa_id is null or exists (select 1 from public.cron_tarefas t where t.id = tarefa_id)));
-- só para o reenvio da fila sem internet (upsert) não falhar
create policy cron_foco_reenviar on public.cron_foco for update to authenticated
  using (public.app_pode('cronograma') and autor_email = public.app_email())
  with check (public.app_pode('cronograma') and autor_email = public.app_email());
