-- Kits de primeiros socorros (07/12/2026): Vistorias e Segurança › Equipamentos › Primeiros socorros.
-- Cada kit é cadastrado uma vez; os itens ficam numa lista com nome, quantidade e validade.
-- itens = [{"nome":"Gaze estéril","qtd":"10 un","validade":"2027-05-31"}, ...]
create table if not exists vistorias.kits_socorro (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id),
  codigo text not null,
  unidade text,
  local text,
  itens jsonb not null default '[]'::jsonb,
  obs text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists kits_socorro_unidade_idx on vistorias.kits_socorro (unidade);

drop trigger if exists kits_socorro_atualizado on vistorias.kits_socorro;
create trigger kits_socorro_atualizado before update on vistorias.kits_socorro
  for each row execute function vistorias.marca_atualizacao();

alter table vistorias.kits_socorro enable row level security;
drop policy if exists kit_ler on vistorias.kits_socorro;
drop policy if exists kit_inserir on vistorias.kits_socorro;
drop policy if exists kit_alterar on vistorias.kits_socorro;
drop policy if exists kit_apagar on vistorias.kits_socorro;
create policy kit_ler     on vistorias.kits_socorro for select to authenticated using (vistorias.pode_usar());
create policy kit_inserir on vistorias.kits_socorro for insert to authenticated with check (vistorias.pode_usar() and user_id = auth.uid());
create policy kit_alterar on vistorias.kits_socorro for update to authenticated using (vistorias.pode_usar()) with check (vistorias.pode_usar());
create policy kit_apagar  on vistorias.kits_socorro for delete to authenticated using (vistorias.eh_admin());
grant select, insert, update, delete on vistorias.kits_socorro to authenticated;
grant select on vistorias.kits_socorro to service_role;

notify pgrst, 'reload schema';
