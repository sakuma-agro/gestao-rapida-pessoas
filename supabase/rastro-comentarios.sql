-- Comentários dos cartões do Rastro (07/12/2026). Só inclui e lê: ninguém apaga nem edita.
-- Comentário de tarefa "Só eu vejo" só aparece para o dono (a consulta a cron_tarefas passa pelo RLS dela).
create table if not exists public.cron_comentarios (
  id uuid primary key default gen_random_uuid(),
  chave text not null,
  tarefa_id uuid references public.cron_tarefas(id),
  vez date,
  titulo text,
  texto text not null check (length(texto) between 1 and 1000),
  tipo text not null default 'comentario' check (tipo in ('comentario','bloqueio')),
  autor text,
  autor_email text not null default public.app_email(),
  criado_em timestamptz not null default now()
);
create index if not exists cron_comentarios_chave on public.cron_comentarios(chave, criado_em desc);
alter table public.cron_comentarios enable row level security;
revoke all on public.cron_comentarios from anon, authenticated;
grant select, insert on public.cron_comentarios to authenticated;
create policy cron_comentarios_ver on public.cron_comentarios for select to authenticated
  using (public.app_pode('cronograma') and (tarefa_id is null or exists (select 1 from public.cron_tarefas t where t.id = tarefa_id)));
create policy cron_comentarios_incluir on public.cron_comentarios for insert to authenticated
  with check (public.app_pode('cronograma') and autor_email = public.app_email() and (tarefa_id is null or exists (select 1 from public.cron_tarefas t where t.id = tarefa_id)));
