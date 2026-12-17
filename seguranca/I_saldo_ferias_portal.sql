-- =====================================================================
-- ATLAS SAÚDE — PARTE I: SALDO DE FÉRIAS NO PORTAL DO SERVIDOR
-- (já aplicada em 17/12/2026 pelo conector do Supabase; pode rodar de novo)
--   1. A planilha de saldo do RH (configuração "feriasSaldoRH", com todos os
--      servidores) fica visível só para a gestão.
--   2. Função atlas_meu_saldo_ferias(): o servidor logado recebe só o próprio saldo.
-- =====================================================================
drop policy if exists atlas_config_ler on public.configuracoes;
create policy atlas_config_ler on public.configuracoes
  for select to authenticated
  using (chave <> 'comprovantes' and (chave <> 'feriasSaldoRH' or public.atlas_is_gestao()));

create or replace function public.atlas_meu_saldo_ferias()
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select case when public.atlas_role() = 'servidor' then (
    select jsonb_build_object('dataBase', x.v ->> 'dataBase', 'item', x.v -> 'itens' -> public.atlas_id())
      from (
        select case when jsonb_typeof(c.valor::jsonb) = 'string' then (c.valor::jsonb #>> '{}')::jsonb
                    else c.valor::jsonb end as v
          from public.configuracoes c where c.chave = 'feriasSaldoRH' limit 1
      ) x
  ) else null end
$$;
revoke all on function public.atlas_meu_saldo_ferias() from public, anon;
grant execute on function public.atlas_meu_saldo_ferias() to authenticated;
