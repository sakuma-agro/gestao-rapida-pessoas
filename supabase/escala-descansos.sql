-- Escala de descansos (24/12/2026): DP › Gestão de jornada › Escala de descansos.
-- Uma linha por fazenda e período. É planejamento: não entra no cálculo de horas.
create table if not exists public.jor_escala_descansos (
  id uuid primary key default gen_random_uuid(),
  fazenda text not null,
  inicio date not null,                          -- sempre uma segunda-feira
  semanas int not null default 4 check (semanas between 1 and 5),
  minimos jsonb not null default '{}'::jsonb,    -- { "0": 1, "1": 3, … "6": 1 } (0 = domingo)
  pessoas jsonb not null default '[]'::jsonb,    -- [funcionario_id, …]
  descansos jsonb not null default '{}'::jsonb,  -- { funcionario_id: ["AAAA-MM-DD", …] }
  ativo boolean not null default true,
  criado_por text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists jor_escala_descansos_inicio on public.jor_escala_descansos (inicio);
alter table public.jor_escala_descansos enable row level security;
revoke all on public.jor_escala_descansos from anon;
grant select, insert, update, delete on public.jor_escala_descansos to authenticated;
create policy jornada_modulo on public.jor_escala_descansos for all to authenticated
  using (app_pode('jornada')) with check (app_pode('jornada'));
create trigger lop_atualizado before update on public.jor_escala_descansos
  for each row execute function marcar_atualizacao();
