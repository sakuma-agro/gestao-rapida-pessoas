-- Balanço de massa: link do PDF da nota e respostas para o auditor (30/12/2026)
alter table public.cp_notas_fiscais add column if not exists evid_url text;
create table if not exists public.cert_balanco_respostas (
  id uuid primary key default gen_random_uuid(),
  cultura_id uuid not null references public.cp_culturas(id),
  safra_id uuid not null references public.cp_safras(id),
  variedade text not null default '',
  ponto text not null,
  resposta text,
  criado_por text,
  atualizado_em timestamptz not null default now(),
  unique (safra_id, variedade, ponto)
);
alter table public.cert_balanco_respostas enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='cert_balanco_respostas') then
    create policy cbr_ler on public.cert_balanco_respostas for select to authenticated using (public.app_pode('cert'));
    create policy cbr_gravar on public.cert_balanco_respostas for insert to authenticated with check (public.app_pode('cert'));
    create policy cbr_trocar on public.cert_balanco_respostas for update to authenticated using (public.app_pode('cert')) with check (public.app_pode('cert'));
  end if;
end $$;
