-- =====================================================================
-- ATLAS SAÚDE — SEGURANÇA — PARTE E: PORTAL DO SERVIDOR
-- =====================================================================
-- O que faz:
--   1. Primeiro acesso: o servidor cria a própria senha no portal,
--      confirmando matrícula + CPF + data de nascimento.
--      - Só vale para quem ainda não tem senha pessoal (sem conta, ou com
--        senha provisória/antiga marcada para troca).
--      - Limite de 5 tentativas por matrícula por hora e 40 erros por hora
--        no total (contra quem tenta adivinhar dados).
--   2. O servidor passa a ver as PRÓPRIAS autorizações de férias.
--   3. Pedido de férias pelo portal: só servidor EFETIVO (regra do
--      município). Folga continua liberada para todos.
--
-- Pré-requisito: Partes A e B já rodadas (já estão, desde 01/12/2026).
-- Pode rodar mais de uma vez. Não mexe nas regras da gestão.
--
-- Onde rodar: painel do Supabase > SQL Editor > colar tudo > Run.
-- =====================================================================

do $$
begin
  if to_regprocedure('public.atlas__upsert_login(text,text,text,boolean)') is null then
    raise exception 'Rode primeiro a Parte A (A_contas_de_login.sql).';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Registro das tentativas de primeiro acesso (só o banco enxerga)
-- ---------------------------------------------------------------------
create table if not exists public.atlas_primeiro_acesso_tentativas (
  id         bigserial primary key,
  matricula  text not null,
  sucesso    boolean not null default false,
  criado_em  timestamptz not null default now()
);
alter table public.atlas_primeiro_acesso_tentativas enable row level security;
revoke all on public.atlas_primeiro_acesso_tentativas from anon, authenticated;
-- Gestão pode consultar (auditoria); ninguém grava por fora da função.
drop policy if exists atlas_pa_gestao_ler on public.atlas_primeiro_acesso_tentativas;
grant select on public.atlas_primeiro_acesso_tentativas to authenticated;
create policy atlas_pa_gestao_ler on public.atlas_primeiro_acesso_tentativas
  for select to authenticated using (public.atlas_is_gestao());

-- ---------------------------------------------------------------------
-- 2. Função de primeiro acesso (chamada pela tela do portal, sem login)
-- ---------------------------------------------------------------------
create or replace function public.atlas_primeiro_acesso(
  p_matricula text, p_cpf text, p_nascimento date, p_senha_hash text
) returns text
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_mat    text := btrim(coalesce(p_matricula, ''));
  v_cpf    text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_srv_id text;
  v_meta   jsonb;
  v_existe boolean;
begin
  if v_mat = '' or length(v_mat) > 30 or length(v_cpf) <> 11 or p_nascimento is null then
    raise exception 'Preencha matrícula, CPF e data de nascimento.';
  end if;
  if p_senha_hash is null or p_senha_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Senha em formato inválido.';
  end if;

  -- Limites de tentativa
  if (select count(*) from public.atlas_primeiro_acesso_tentativas
       where matricula = v_mat and criado_em > now() - interval '1 hour') >= 5 then
    raise exception 'Muitas tentativas para esta matrícula. Aguarde 1 hora ou procure a Coordenação.';
  end if;
  if (select count(*) from public.atlas_primeiro_acesso_tentativas
       where not sucesso and criado_em > now() - interval '1 hour') >= 40 then
    raise exception 'O primeiro acesso está temporariamente indisponível. Tente mais tarde.';
  end if;

  select s.id::text into v_srv_id
    from public.servidores s
   where btrim(s.matricula::text) = v_mat
     and regexp_replace(coalesce(s.cpf::text, ''), '\D', '', 'g') = v_cpf
     and left(coalesce(s.nascimento::text, ''), 10) = to_char(p_nascimento, 'YYYY-MM-DD')
   limit 1;

  if v_srv_id is null then
    -- Devolve o aviso em vez de "raise": assim a tentativa fica gravada (o raise desfaria o insert).
    insert into public.atlas_primeiro_acesso_tentativas (matricula, sucesso) values (v_mat, false);
    return 'Os dados não conferem com o cadastro. Confira ou procure a Coordenação.';
  end if;

  select u.raw_app_meta_data, true into v_meta, v_existe
    from auth.users u
   where u.email = public.atlas_email('servidores', v_srv_id);

  if coalesce(v_existe, false) and coalesce(v_meta ->> 'trocar_senha', 'false') <> 'true' then
    insert into public.atlas_primeiro_acesso_tentativas (matricula, sucesso) values (v_mat, false);
    return 'Você já tem senha pessoal. Entre com ela ou peça à Coordenação para redefinir.';
  end if;

  perform public.atlas__upsert_login('servidores', v_srv_id, p_senha_hash, false);
  insert into public.atlas_primeiro_acesso_tentativas (matricula, sucesso) values (v_mat, true);
  return 'ok';
end;
$$;

revoke all on function public.atlas_primeiro_acesso(text, text, date, text) from public;
grant execute on function public.atlas_primeiro_acesso(text, text, date, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. O servidor logado é efetivo?
-- ---------------------------------------------------------------------
create or replace function public.atlas_servidor_efetivo() returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.servidores s
     where s.id::text = public.atlas_id()
       and lower(coalesce(s.vinculo::text, 'efetivo')) = 'efetivo'
  )
$$;
revoke all on function public.atlas_servidor_efetivo() from public, anon;
grant execute on function public.atlas_servidor_efetivo() to authenticated;

-- ---------------------------------------------------------------------
-- 4. Regras do servidor
-- ---------------------------------------------------------------------
-- 4.1 Solicitações: cria/edita/exclui as próprias enquanto pendentes;
--     férias só se for efetivo.
drop policy if exists atlas_servidor_criar on public.solicitacoes;
create policy atlas_servidor_criar on public.solicitacoes for insert to authenticated
  with check (
    public.atlas_role() = 'servidor'
    and "srvId"::text = public.atlas_id()
    and status = 'pendente'
    and (tipo = 'folga' or public.atlas_servidor_efetivo())
  );

drop policy if exists atlas_servidor_editar on public.solicitacoes;
create policy atlas_servidor_editar on public.solicitacoes for update to authenticated
  using (public.atlas_role() = 'servidor' and "srvId"::text = public.atlas_id() and status = 'pendente')
  with check (
    public.atlas_role() = 'servidor'
    and "srvId"::text = public.atlas_id()
    and status = 'pendente'
    and (tipo = 'folga' or public.atlas_servidor_efetivo())
  );

-- 4.2 Autorizações de férias: o servidor lê as próprias.
drop policy if exists atlas_servidor_ler on public.autorizacoes;
create policy atlas_servidor_ler on public.autorizacoes for select to authenticated
  using (public.atlas_role() = 'servidor' and "srvId"::text = public.atlas_id());

-- ---------------------------------------------------------------------
-- 5. Conferência
-- ---------------------------------------------------------------------
select tablename as tabela, policyname as regra, cmd as operacao
  from pg_policies
 where schemaname = 'public'
   and (policyname like 'atlas_servidor%' or tablename = 'atlas_primeiro_acesso_tentativas')
 order by 1, 2;
