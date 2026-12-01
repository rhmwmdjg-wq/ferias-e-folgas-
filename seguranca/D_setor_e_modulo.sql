-- =====================================================================
-- ATLAS SAÚDE — SEGURANÇA — PARTE D: SETOR E MÓDULO DE CADA GESTOR
-- =====================================================================
-- O que faz: o banco passa a respeitar o que está marcado em
-- "Gerenciar Gestores", e não só a tela.
--   * Setores: o gestor só lê e grava servidores dos setores dele, e as
--     férias, folgas, banco de horas e solicitações desses servidores.
--   * Módulos: ofícios, notificações, frotas, protocolo de entrega, ponto
--     de credenciados e fechamento de ponto só abrem para quem tem o
--     módulo marcado.
--   * Admin continua vendo tudo. Gestor sem setor ou sem módulo marcado
--     continua vendo tudo (igual à tela hoje).
--
-- ATENÇÃO — só rode DEPOIS das Partes A e B.
-- Para desfazer: "Z_desfazer_setor_e_modulo.sql".
-- =====================================================================

do $$
begin
  if to_regprocedure('public.atlas_is_gestao()') is null then
    raise exception 'Rode primeiro as Partes A e B.';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Funções de apoio
-- ---------------------------------------------------------------------

-- Setores e módulos do gestor logado (lidos do cadastro dele).
create or replace function public.atlas_meu_cadastro_gestor()
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
           'setores', coalesce(to_jsonb(g.setores), '[]'::jsonb),
           'modulos', coalesce(to_jsonb(g.modulos), '[]'::jsonb))
    from public.gestores g
   where g.id::text = public.atlas_id()
   limit 1
$$;

-- O gestor logado pode mexer em servidores deste setor?
create or replace function public.atlas_pode_setor(p_setor text)
returns boolean
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  if public.atlas_is_admin() then return true; end if;
  if not public.atlas_is_gestao() then return false; end if;
  v := public.atlas_meu_cadastro_gestor() -> 'setores';
  if v is null or jsonb_typeof(v) <> 'array' or jsonb_array_length(v) = 0 then
    return true;
  end if;
  return p_setor is not null and v ? p_setor;
end;
$$;

-- O gestor logado pode mexer nos registros deste servidor?
create or replace function public.atlas_pode_servidor(p_srv_id text)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select case
    when public.atlas_is_admin() then true
    when not public.atlas_is_gestao() then false
    else coalesce((select public.atlas_pode_setor(s.setor::text)
                     from public.servidores s where s.id::text = p_srv_id limit 1),
                  public.atlas_pode_setor(null))
  end
$$;

-- O gestor logado tem este módulo marcado?
create or replace function public.atlas_pode_modulo(p_modulo text)
returns boolean
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  if public.atlas_is_admin() then return true; end if;
  if not public.atlas_is_gestao() then return false; end if;
  v := public.atlas_meu_cadastro_gestor() -> 'modulos';
  if v is null or jsonb_typeof(v) <> 'array' or jsonb_array_length(v) = 0 then
    return true;
  end if;
  return v ? p_modulo;
end;
$$;

revoke all on function public.atlas_meu_cadastro_gestor() from public, anon;
revoke all on function public.atlas_pode_setor(text) from public, anon;
revoke all on function public.atlas_pode_servidor(text) from public, anon;
revoke all on function public.atlas_pode_modulo(text) from public, anon;
grant execute on function public.atlas_meu_cadastro_gestor() to authenticated;
grant execute on function public.atlas_pode_setor(text) to authenticated;
grant execute on function public.atlas_pode_servidor(text) to authenticated;
grant execute on function public.atlas_pode_modulo(text) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Setores
-- ---------------------------------------------------------------------
drop policy if exists atlas_gestao on public.servidores;
drop policy if exists atlas_gestao_setor on public.servidores;
create policy atlas_gestao_setor on public.servidores for all to authenticated
  using (public.atlas_is_gestao() and public.atlas_pode_setor(setor::text))
  with check (public.atlas_is_gestao() and public.atlas_pode_setor(setor::text));

do $$
declare
  v_tab text;
  v_col text;
begin
  foreach v_tab in array array['programacoes', 'folgas', 'banco_horas', 'solicitacoes'] loop
    select quote_ident(column_name) into v_col
      from information_schema.columns
     where table_schema = 'public' and table_name = v_tab and lower(column_name) = 'srvid'
     order by (column_name = 'srvId') desc
     limit 1;
    if v_col is null then
      raise notice 'Tabela % sem coluna srvId: mantida sem filtro de setor.', v_tab;
      continue;
    end if;
    execute format('drop policy if exists atlas_gestao on public.%I', v_tab);
    execute format('drop policy if exists atlas_gestao_setor on public.%I', v_tab);
    execute format(
      'create policy atlas_gestao_setor on public.%I for all to authenticated '
      || 'using (public.atlas_is_gestao() and public.atlas_pode_servidor(%s::text)) '
      || 'with check (public.atlas_is_gestao() and public.atlas_pode_servidor(%s::text))',
      v_tab, v_col, v_col);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Módulos
-- ---------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('oficios',            '''oficios'''),
      ('notificacoes',       '''notificacoes'''),
      ('destinatarios',      '''oficios'',''notificacoes'''),
      ('emissores',          '''oficios'',''notificacoes'''),
      ('veiculos',           '''veiculos'''),
      ('protocolos_entrega', '''protocolo'''),
      ('itens_protocolo',    '''protocolo'''),
      ('credenciados',       '''ponto'''),
      ('ponto_mensal',       '''ponto'''),
      ('ponto_folhas',       '''pontomensal'''),
      ('ponto_historico',    '''pontomensal''')
    ) as t(tabela, modulos)
  loop
    if to_regclass('public.' || r.tabela) is null then continue; end if;
    execute format('drop policy if exists atlas_gestao on public.%I', r.tabela);
    execute format('drop policy if exists atlas_gestao_modulo on public.%I', r.tabela);
    execute format(
      'create policy atlas_gestao_modulo on public.%I for all to authenticated '
      || 'using (public.atlas_is_gestao() and (select bool_or(public.atlas_pode_modulo(m)) from unnest(array[%s]) m)) '
      || 'with check (public.atlas_is_gestao() and (select bool_or(public.atlas_pode_modulo(m)) from unnest(array[%s]) m))',
      r.tabela, r.modulos, r.modulos);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Conferência: regras de cada tabela
-- ---------------------------------------------------------------------
select tablename as tabela, string_agg(policyname, ', ' order by policyname) as regras
  from pg_policies
 where schemaname = 'public'
 group by tablename
 order by 1;
