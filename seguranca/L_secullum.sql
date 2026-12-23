-- =====================================================================
-- ATLAS SAÚDE — PARTE L: PONTO ELETRÔNICO (SECULLUM RH), SÓ LEITURA
-- ---------------------------------------------------------------------
-- Guarda no Atlas uma cópia das batidas e dos afastamentos do Secullum,
-- somente de quem está no cadastro do Atlas (cruzamento por CPF ou PIS).
-- Quem grava é a função de borda atlas-secullum. Pelo site, só o
-- administrador lê; ninguém altera batida.
-- A integração nasce DESLIGADA e só liga com a autorização registrada.
-- =====================================================================
create table if not exists public.secullum_config (
  id int primary key default 1 check (id = 1),
  ativo boolean not null default false,
  "autorizadoPor" text not null default '',
  documento text not null default '',
  modo text not null default 'teste' check (modo in ('teste', 'completo')),
  "servidoresTeste" text[] not null default '{}' check (cardinality("servidoresTeste") <= 3),
  "atualizadoEm" timestamptz not null default now(),
  constraint secullum_exige_autorizacao check (not ativo or (length(btrim("autorizadoPor")) > 2 and length(btrim(documento)) > 2))
);
insert into public.secullum_config (id) values (1) on conflict (id) do nothing;

create table if not exists public.secullum_vinculos (
  "srvId" text primary key,
  departamento text, funcao text, demissao date,
  "sincronizadoEm" timestamptz not null default now()
);

create table if not exists public.secullum_batidas (
  id bigint primary key,            -- id da batida na fonte de dados do Secullum
  "srvId" text not null,
  data date not null,
  hora text not null check (hora ~ '^[0-2][0-9]:[0-5][0-9]$'),
  tipo smallint,                    -- 0 original, 1 manual, 2 pré-assinalada, 3 desconsiderada
  origem smallint,                  -- 1 relógio, 2 manual, 4 a 7 app/web, 8 integração
  "sincronizadoEm" timestamptz not null default now()
);
create index if not exists secullum_batidas_srv_data on public.secullum_batidas ("srvId", data);
create index if not exists secullum_batidas_data on public.secullum_batidas (data);

-- O motivo do afastamento NÃO é copiado: pode conter informação de saúde.
create table if not exists public.secullum_afastamentos (
  "srvId" text not null, inicio date not null, fim date not null,
  justificativa text not null default '',
  "sincronizadoEm" timestamptz not null default now(),
  primary key ("srvId", inicio, fim, justificativa)
);

create table if not exists public.secullum_sync (
  id uuid primary key default gen_random_uuid(),
  acao text not null, modo text, inicio date, fim date,
  ok boolean, resumo jsonb not null default '{}'::jsonb, erro text,
  por text, "criadoEm" timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['secullum_config','secullum_vinculos','secullum_batidas','secullum_afastamentos','secullum_sync'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
    execute format('drop policy if exists secullum_admin_ler on public.%I', t);
    execute format('create policy secullum_admin_ler on public.%I for select to authenticated using ((select public.atlas_is_admin()))', t);
  end loop;
end $$;
grant update (ativo, "autorizadoPor", documento, modo, "servidoresTeste", "atualizadoEm") on public.secullum_config to authenticated;
drop policy if exists secullum_admin_config on public.secullum_config;
create policy secullum_admin_config on public.secullum_config for update to authenticated
  using ((select public.atlas_is_admin())) with check ((select public.atlas_is_admin()));
