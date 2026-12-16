-- =====================================================================
-- ATLAS SAÚDE — PARTE F: COMPROVANTE ASSINADO, ALERTAS E PRAZOS
-- =====================================================================
-- O que faz:
--   1. Solicitações ganham: data/hora de recebimento gravada pelo banco
--      (não dá para o aparelho "voltar a data"), alertas (prazo do decreto,
--      saldo devedor, férias fora da programação), decisão (quem, quando,
--      motivo) e o comprovante assinado.
--   2. Pasta PRIVADA "comprovantes" no Storage: a gestão grava; cada
--      servidor só consegue baixar os comprovantes dele.
--   3. Conferência pública do comprovante pelo código/QR Code, sem login,
--      mostrando só o necessário para provar que o documento é verdadeiro.
--   4. Prazos do decreto guardados nas Configurações (ajustáveis no Atlas).
--
-- Pré-requisito: Partes A, B e E. Pode rodar mais de uma vez.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Colunas novas
-- ---------------------------------------------------------------------
alter table public.solicitacoes add column if not exists "recebidoEm"    timestamptz default now();
alter table public.solicitacoes add column if not exists alertas         jsonb;
alter table public.solicitacoes add column if not exists comprovante     jsonb;
alter table public.solicitacoes add column if not exists "motivoDecisao" text;
alter table public.solicitacoes add column if not exists "decididoPor"   text;
alter table public.solicitacoes add column if not exists "decididoEm"    timestamptz;

-- O banco carimba a hora em que recebeu o pedido (vale para o prazo do decreto).
create or replace function public.atlas__carimbar_recebimento() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new."recebidoEm" := now();
  else
    new."recebidoEm" := coalesce(old."recebidoEm", new."recebidoEm", now());
  end if;
  return new;
end;
$$;
drop trigger if exists atlas_carimbar_recebimento on public.solicitacoes;
create trigger atlas_carimbar_recebimento before insert or update on public.solicitacoes
  for each row execute function public.atlas__carimbar_recebimento();

-- ---------------------------------------------------------------------
-- 2. Regras do servidor: não pode gravar decisão nem comprovante
-- ---------------------------------------------------------------------
drop policy if exists atlas_servidor_criar on public.solicitacoes;
create policy atlas_servidor_criar on public.solicitacoes for insert to authenticated
  with check (
    public.atlas_role() = 'servidor'
    and "srvId"::text = public.atlas_id()
    and status = 'pendente'
    and (tipo = 'folga' or public.atlas_servidor_efetivo())
    and comprovante is null and "decididoPor" is null and "decididoEm" is null
  );

drop policy if exists atlas_servidor_editar on public.solicitacoes;
create policy atlas_servidor_editar on public.solicitacoes for update to authenticated
  using (public.atlas_role() = 'servidor' and "srvId"::text = public.atlas_id() and status = 'pendente')
  with check (
    public.atlas_role() = 'servidor'
    and "srvId"::text = public.atlas_id()
    and status = 'pendente'
    and (tipo = 'folga' or public.atlas_servidor_efetivo())
    and comprovante is null and "decididoPor" is null and "decididoEm" is null
  );

-- ---------------------------------------------------------------------
-- 3. Pasta privada de comprovantes
--    Caminho do arquivo: <id do servidor>/<id da solicitação>.pdf
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprovantes', 'comprovantes', false, 5242880, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['application/pdf'];

drop policy if exists atlas_storage_servidor_comprovante on storage.objects;
create policy atlas_storage_servidor_comprovante on storage.objects for select to authenticated
  using (
    bucket_id = 'comprovantes'
    and public.atlas_role() = 'servidor'
    and (storage.foldername(name))[1] = public.atlas_id()
  );

-- ---------------------------------------------------------------------
-- 4. Conferência pública (QR Code do comprovante)
-- ---------------------------------------------------------------------
create or replace function public.atlas_verificar_comprovante(p_token text)
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
           'codigo',        s.comprovante ->> 'codigo',
           'tipo',          s.tipo,
           'status',        s.status,
           'servidor',      coalesce(v.nome, s."srvNome"),
           'matricula',     v.matricula,
           'cargo',         v.cargo,
           'setor',         v.setor,
           'inicio',        s.inicio,
           'fim',           s.fim,
           'qtd',           s.qtd,
           'periodos',      s.periodos,
           'dataItems',     s."dataItems",
           'decididoEm',    s."decididoEm",
           'decididoPor',   s."decididoPor",
           'assinadoPor',   s.comprovante ->> 'assinadoPor',
           'assinadoEm',    s.comprovante ->> 'assinadoEm',
           'sha256',        s.comprovante ->> 'sha256',
           'cancelado',     coalesce((s.comprovante ->> 'cancelado')::boolean, false)
         )
    from public.solicitacoes s
    left join public.servidores v on v.id::text = s."srvId"::text
   where length(coalesce(p_token, '')) >= 16
     and s.comprovante ->> 'token' = p_token
   limit 1
$$;
revoke all on function public.atlas_verificar_comprovante(text) from public;
grant execute on function public.atlas_verificar_comprovante(text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. Prazos do decreto (valores iniciais; ajuste no Atlas > Solicitações)
-- ---------------------------------------------------------------------
insert into public.configuracoes (chave, valor)
values ('prazosDecreto', jsonb_build_object(
  'decreto', 'Decreto Municipal nº 016/2026',
  'folgaDiasUteis', 3,
  'feriasAnualDias', 30,
  'feriasPremioDias', 60
))
on conflict (chave) do nothing;

-- ---------------------------------------------------------------------
-- 6. Conferência
-- ---------------------------------------------------------------------
select 'colunas' as item, string_agg(column_name, ', ') as resultado
  from information_schema.columns
 where table_schema = 'public' and table_name = 'solicitacoes'
   and column_name in ('recebidoEm', 'alertas', 'comprovante', 'motivoDecisao', 'decididoPor', 'decididoEm')
union all
select 'pasta', id || ' (pública: ' || public || ')' from storage.buckets where id = 'comprovantes'
union all
select 'prazos', valor::text from public.configuracoes where chave = 'prazosDecreto';
