-- =====================================================================
-- ATLAS SAÚDE — DESFAZ A PARTE D (setor e módulo no banco)
-- =====================================================================
-- Volta a regra da Parte B: qualquer gestor logado alcança os dados de
-- gestão. O banco continua fechado para quem não fez login.
-- =====================================================================
do $$
declare
  r record;
begin
  for r in select tablename, policyname from pg_policies
            where schemaname = 'public'
              and policyname in ('atlas_gestao_setor', 'atlas_gestao_modulo') loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
    execute format('drop policy if exists atlas_gestao on public.%I', r.tablename);
    execute format(
      'create policy atlas_gestao on public.%I for all to authenticated '
      || 'using (public.atlas_is_gestao()) with check (public.atlas_is_gestao())', r.tablename);
  end loop;
end;
$$;
