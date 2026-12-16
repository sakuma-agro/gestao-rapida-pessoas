-- Quadro do Administrativo (16/12/2026, pedido do Guilherme)
-- Setor e código do mapa de tarefas + POP dentro do cartão da tarefa.
-- Só acrescenta campos; nada existente é apagado ou alterado. (Já aplicado no banco.)
alter table public.cron_tarefas add column if not exists setor text;   -- GC, GE, CP, SST, FIN, RH, AMB, CERT, DP
alter table public.cron_tarefas add column if not exists codigo text;  -- ex.: GC-01 (o mesmo do post-it do quadro)
alter table public.cron_tarefas add column if not exists pop jsonb;    -- objetivo, passos (texto + imagem), se der problema, links, versão/aprovação
