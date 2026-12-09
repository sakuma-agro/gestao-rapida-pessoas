-- SST › Armários › Mapa dos armários (09/12/2026, prévia aprovada por ele)
--
-- Pedido do Guilherme: saber quem tem armário em cada vestiário (começou pela
-- Faca), por um mapa que desenha a parede — cada porta com o número e o nome,
-- em fileiras, e uma folha para pendurar no vestiário.
--
-- Antes disso o número do armário só existia no navegador de quem imprimia a
-- etiqueta (js/etiquetas.js, localStorage 'gr-etiquetas-armarios'), então não
-- havia como responder "quem tem armário na Faca". Agora o lugar é do banco.
--
-- Um registro por PORTA. A porta existe mesmo vazia (é a parede), por isso
-- situacao 'livre' e funcionario_id nulo são normais.
--   ocupado  = tem dono (funcionario_id, ou nome_livre para quem não é do cadastro)
--   livre    = porta boa, sem dono
--   reserva  = guardada (visitante, troca de turno)
--   quebrado = porta ou fechadura com problema, não entregar
-- Trancado por app_pode_algum('{sst,epis}'), igual à brigada.

create table if not exists public.sst_armarios (
  id             uuid primary key default gen_random_uuid(),
  fazenda        text not null,
  vestiario      text not null default 'Único',
  numero         text not null,
  ordem          int  not null default 0,          -- posição na parede (fileira × coluna vem da tela)
  fileira        int  not null default 1,
  situacao       text not null default 'livre' check (situacao in ('livre', 'ocupado', 'reserva', 'quebrado')),
  funcionario_id uuid references public.funcionarios(id) on delete set null,
  nome_livre     text,                              -- visitante ou quem ainda não está no cadastro
  observacao     text,
  atualizado_em  timestamptz not null default now(),
  atualizado_por text
);

create unique index if not exists sst_armarios_lugar
  on public.sst_armarios (fazenda, vestiario, numero);
create index if not exists sst_armarios_funcionario
  on public.sst_armarios (funcionario_id);

alter table public.sst_armarios enable row level security;

drop policy if exists logados_leem on public.sst_armarios;
create policy logados_leem on public.sst_armarios for select to authenticated using (true);

drop policy if exists modulo_insere on public.sst_armarios;
create policy modulo_insere on public.sst_armarios for insert to authenticated
  with check (app_pode_algum('{sst,epis}'::text[]));

drop policy if exists modulo_altera on public.sst_armarios;
create policy modulo_altera on public.sst_armarios for update to authenticated
  using (app_pode_algum('{sst,epis}'::text[])) with check (app_pode_algum('{sst,epis}'::text[]));

drop policy if exists modulo_apaga on public.sst_armarios;
create policy modulo_apaga on public.sst_armarios for delete to authenticated
  using (app_pode_algum('{sst,epis}'::text[]));
