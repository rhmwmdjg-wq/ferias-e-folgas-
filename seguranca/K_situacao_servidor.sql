-- ATLAS SAÚDE — PARTE K: situação do servidor (já aplicada em 17/12/2026 pelo conector)
alter table public.servidores add column if not exists "situacao" text not null default 'ativo';
alter table public.servidores add column if not exists "desligadoEm" text;
alter table public.servidores add column if not exists "desligamentoObs" text;
notify pgrst, 'reload schema';
