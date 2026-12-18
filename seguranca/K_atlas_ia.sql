-- =====================================================================
-- ATLAS SAÚDE — PARTE K: ATLAS IA 2.0
-- =====================================================================
-- Só ACRESCENTA tabelas novas (prefixo ai_). Não altera nenhum registro
-- nem tabela existente. Pode rodar mais de uma vez.
--
-- Quem acessa: administrador e gestores com o módulo "Central de IA".
--   * Conversas, mensagens e avaliações: cada um vê SÓ as próprias.
--   * Uso e auditoria: gravados só pelo servidor; ninguém altera pelo site.
--   * Configurações: a gestão lê, só o administrador muda.
--
-- Para desfazer (apaga as conversas): K_atlas_ia_desfazer.sql
-- =====================================================================

create table if not exists public.ai_settings (
  id                  integer primary key default 1 check (id = 1),
  ativo               boolean not null default true,
  modo                text not null default 'automatico' check (modo in ('automatico', 'economico', 'avancado')),
  modelo_economico    text not null default 'gemini-3.5-flash-lite',
  modelo_avancado     text not null default 'gemini-3.8-flash',
  limite_usuario_dia  integer not null default 100 check (limite_usuario_dia between 0 and 5000),
  limite_total_dia    integer not null default 300 check (limite_total_dia between 0 and 20000),
  historico           boolean not null default true,
  atualizado_em       timestamptz not null default now(),
  atualizado_por      text
);
insert into public.ai_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.ai_conversations (
  id            uuid primary key default gen_random_uuid(),
  usuario_id    text not null default public.atlas_id(),
  titulo        text not null default 'Nova conversa' check (length(titulo) <= 120),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists ai_conversations_usuario_idx on public.ai_conversations (usuario_id, atualizado_em desc);

create table if not exists public.ai_messages (
  id          uuid primary key default gen_random_uuid(),
  conversa_id uuid not null references public.ai_conversations (id) on delete cascade,
  usuario_id  text not null default public.atlas_id(),
  papel       text not null check (papel in ('user', 'ia')),
  texto       text not null check (length(texto) <= 40000),
  consultas   jsonb not null default '[]'::jsonb,
  criado_em   timestamptz not null default now()
);
create index if not exists ai_messages_conversa_idx on public.ai_messages (conversa_id, criado_em);

create table if not exists public.ai_feedback (
  mensagem_id uuid primary key references public.ai_messages (id) on delete cascade,
  usuario_id  text not null default public.atlas_id(),
  util        boolean not null,
  criado_em   timestamptz not null default now()
);

-- Uma linha por chamada ao modelo (sem o conteúdo da conversa)
create table if not exists public.ai_usage (
  id             bigint generated always as identity primary key,
  usuario_id     text not null,
  modelo         text,
  situacao       text not null default 'reservada' check (situacao in ('reservada', 'ok', 'erro')),
  tokens_entrada integer not null default 0,
  tokens_saida   integer not null default 0,
  criado_em      timestamptz not null default now()
);
create index if not exists ai_usage_criado_idx on public.ai_usage (criado_em, usuario_id);

-- Metadados do que a IA consultou (sem nomes, textos ou valores)
create table if not exists public.ai_audit_logs (
  id          bigint generated always as identity primary key,
  usuario_id  text not null,
  evento      text not null,
  ferramentas text[] not null default '{}',
  pagina      text,
  criado_em   timestamptz not null default now()
);
create index if not exists ai_audit_logs_criado_idx on public.ai_audit_logs (criado_em desc);

-- ---------------------------------------------------------------------
-- Permissões
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['ai_settings','ai_conversations','ai_messages','ai_feedback','ai_usage','ai_audit_logs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

grant select, update on public.ai_settings to authenticated;
grant select, insert, update, delete on public.ai_conversations to authenticated;
grant select, insert, delete on public.ai_messages to authenticated;
grant select, insert, update on public.ai_feedback to authenticated;
grant select on public.ai_usage, public.ai_audit_logs to authenticated;

drop policy if exists ai_settings_ler on public.ai_settings;
create policy ai_settings_ler on public.ai_settings for select to authenticated
  using ((select public.atlas_is_gestao()) and (select public.atlas_pode_modulo('iagestao')));
drop policy if exists ai_settings_admin on public.ai_settings;
create policy ai_settings_admin on public.ai_settings for update to authenticated
  using ((select public.atlas_is_admin())) with check ((select public.atlas_is_admin()));

drop policy if exists ai_conversations_proprias on public.ai_conversations;
create policy ai_conversations_proprias on public.ai_conversations for all to authenticated
  using ((select public.atlas_is_gestao()) and (select public.atlas_pode_modulo('iagestao')) and usuario_id = (select public.atlas_id()))
  with check ((select public.atlas_is_gestao()) and (select public.atlas_pode_modulo('iagestao')) and usuario_id = (select public.atlas_id()));

-- A mensagem só entra em conversa da própria pessoa (a subconsulta respeita a regra acima)
drop policy if exists ai_messages_proprias on public.ai_messages;
create policy ai_messages_proprias on public.ai_messages for all to authenticated
  using ((select public.atlas_is_gestao()) and (select public.atlas_pode_modulo('iagestao')) and usuario_id = (select public.atlas_id()))
  with check ((select public.atlas_is_gestao()) and (select public.atlas_pode_modulo('iagestao')) and usuario_id = (select public.atlas_id())
    and exists (select 1 from public.ai_conversations c where c.id = conversa_id));

drop policy if exists ai_feedback_proprio on public.ai_feedback;
create policy ai_feedback_proprio on public.ai_feedback for all to authenticated
  using ((select public.atlas_is_gestao()) and usuario_id = (select public.atlas_id()))
  with check ((select public.atlas_is_gestao()) and usuario_id = (select public.atlas_id())
    and exists (select 1 from public.ai_messages m where m.id = mensagem_id));

drop policy if exists ai_usage_ler on public.ai_usage;
create policy ai_usage_ler on public.ai_usage for select to authenticated
  using ((select public.atlas_is_admin()) or ((select public.atlas_is_gestao()) and usuario_id = (select public.atlas_id())));

drop policy if exists ai_audit_ler on public.ai_audit_logs;
create policy ai_audit_ler on public.ai_audit_logs for select to authenticated
  using ((select public.atlas_is_admin()));

-- ---------------------------------------------------------------------
-- Reserva de uso: confere os limites e registra a chamada de uma vez só
-- (a trava impede que dois pedidos simultâneos furem o limite).
-- Só o servidor (service_role) pode chamar.
-- ---------------------------------------------------------------------
create or replace function public.ai_reservar_uso(p_usuario text)
returns jsonb
language plpgsql security invoker
set search_path = public, pg_temp
as $$
declare
  c       public.ai_settings;
  v_ini   timestamptz := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  v_meu   integer;
  v_total integer;
  v_id    bigint;
begin
  perform pg_advisory_xact_lock(hashtext('ai_reservar_uso'));
  select * into c from public.ai_settings where id = 1;
  select count(*) filter (where usuario_id = p_usuario), count(*)
    into v_meu, v_total
    from public.ai_usage where criado_em >= v_ini;

  if not coalesce(c.ativo, false) then
    return jsonb_build_object('ok', false, 'motivo', 'desligada');
  elsif v_meu >= c.limite_usuario_dia then
    return jsonb_build_object('ok', false, 'motivo', 'limite_usuario', 'limite', c.limite_usuario_dia);
  elsif v_total >= c.limite_total_dia then
    return jsonb_build_object('ok', false, 'motivo', 'limite_total', 'limite', c.limite_total_dia);
  end if;

  insert into public.ai_usage (usuario_id) values (p_usuario) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'usadas', v_meu + 1, 'limite', c.limite_usuario_dia,
    'modo', c.modo, 'economico', c.modelo_economico, 'avancado', c.modelo_avancado);
end;
$$;
revoke all on function public.ai_reservar_uso(text) from public, anon, authenticated;
grant execute on function public.ai_reservar_uso(text) to service_role;
