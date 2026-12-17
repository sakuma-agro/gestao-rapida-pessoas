-- Cada rodada da atualização de horímetros pelo Agro (17/12/2026).
-- Lida pelo painel "Última atualização" (manutencoes/js/ultima-atualizacao.js).
-- Escrita pela função agro-horimetro (automática e botão "Atualizar agora").
create table if not exists manutencao.agro_execucoes (
  id uuid primary key default gen_random_uuid(),
  executado_em timestamptz not null default now(),
  como text not null default 'automatica',      -- automatica | manual
  pedido_por text,
  arquivo text,
  arquivo_gerado_em timestamptz,
  agro_ate date,
  lancamentos int default 0,
  bens int default 0,
  leituras_novas int default 0,
  usos_novos int default 0,
  nao_subiram jsonb default '[]'::jsonb,
  saltos jsonb default '[]'::jsonb,
  sem_cadastro text[] default '{}',
  erro text
);
create index if not exists agro_execucoes_quando on manutencao.agro_execucoes (executado_em desc);
alter table manutencao.agro_execucoes enable row level security;
create policy agro_execucoes_ler on manutencao.agro_execucoes
  for select to authenticated using (public.app_pode('manutencoes') or public.app_admin());
grant select on manutencao.agro_execucoes to authenticated;
grant all on manutencao.agro_execucoes to service_role;
