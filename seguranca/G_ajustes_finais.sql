-- =====================================================================
-- ATLAS SAÚDE — SEGURANÇA — PARTE G: AJUSTES FINAIS
-- =====================================================================
-- O que faz (pode rodar mais de uma vez, não apaga dados):
--   1. Reabrir o ponto mensal fechado passa a ser só do ADMINISTRADOR,
--      conferido pelo próprio banco (antes era uma senha escrita no
--      código da página, que qualquer pessoa podia ler).
--   2. Fixa o "search_path" das funções apontadas pelo verificador de
--      segurança do Supabase (evita que alguém troque o comportamento
--      delas criando objetos com o mesmo nome).
--
-- Onde rodar: painel do Supabase > SQL Editor > colar tudo > Run.
-- =====================================================================

-- 1. Ponto mensal: só o admin reabre um mês fechado
create or replace function public.atlas__ponto_reabrir_so_admin()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if coalesce(old.fechado, false) = true and coalesce(new.fechado, false) = false
     and not public.atlas_is_admin() then
    raise exception 'Somente o administrador pode reabrir um mês de ponto fechado.';
  end if;
  return new;
end;
$$;

drop trigger if exists atlas_ponto_reabrir_so_admin on public.ponto_folhas;
create trigger atlas_ponto_reabrir_so_admin
  before update on public.ponto_folhas
  for each row execute function public.atlas__ponto_reabrir_so_admin();

-- 2. search_path fixo nas funções
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as assinatura
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('atlas_role', 'atlas_id', 'atlas_is_gestao', 'atlas_is_admin', 'atlas_email',
                         'atlas__carimbar_recebimento', 'salvar_evento', 'deletar_evento',
                         'salvar_veiculo', 'deletar_veiculo')
  loop
    execute format('alter function %s set search_path = public, pg_temp', f.assinatura);
  end loop;
end;
$$;

select 'Ajustes finais aplicados.' as resultado;
