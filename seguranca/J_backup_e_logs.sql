-- =====================================================================
-- ATLAS SAÚDE — PARTE J: BACKUP SEMANAL AUTOMÁTICO + CORREÇÃO DOS LOGS
-- (já aplicada em 17/12/2026 pelo conector do Supabase; registro)
--
-- 1. Logs de auditoria: as colunas estavam em minúsculas (usuarioid, criadoem...)
--    e o sistema grava usuarioId, criadoEm...; toda gravação era recusada e a
--    tabela ficava vazia. Colunas renomeadas e id passou a texto.
-- 2. Pasta privada "backups" (só o admin lê pelo site).
-- 3. Tabela interna atlas_backup_config (token do agendamento; sem acesso pelo site).
-- 4. Função atlas__disparar_backup() e agendamento pg_cron "atlas-backup-semanal"
--    (domingo 06:00 UTC = 03:00 de Brasília), que chama a função de borda
--    atlas-backup (supabase/functions/atlas-backup).
-- =====================================================================
do $$
declare par record;
begin
  for par in select * from (values ('usuarioid','usuarioId'),('usuarionome','usuarioNome'),('usuariorole','usuarioRole'),('registroid','registroId'),('criadoem','criadoEm')) as t(antigo, novo)
  loop
    if exists (select 1 from information_schema.columns where table_schema='public' and table_name='logs' and column_name=par.antigo)
       and not exists (select 1 from information_schema.columns where table_schema='public' and table_name='logs' and column_name=par.novo) then
      execute format('alter table public.logs rename column %I to %I', par.antigo, par.novo);
    end if;
  end loop;
end $$;
alter table public.logs alter column id type text using id::text;
alter table public.logs alter column "criadoEm" set default now();

insert into storage.buckets (id, name, public, file_size_limit)
values ('backups', 'backups', false, 52428800)
on conflict (id) do update set public = false;

drop policy if exists atlas_storage_gestao on storage.objects;
create policy atlas_storage_gestao on storage.objects
  for all to authenticated
  using (public.atlas_is_gestao() and bucket_id not in ('certificados', 'backups'))
  with check (public.atlas_is_gestao() and bucket_id not in ('certificados', 'backups'));

drop policy if exists atlas_storage_backups_admin on storage.objects;
create policy atlas_storage_backups_admin on storage.objects
  for select to authenticated
  using (bucket_id = 'backups' and public.atlas_is_admin());

create table if not exists public.atlas_backup_config (
  id int primary key default 1,
  token text not null default encode(extensions.gen_random_bytes(32), 'hex'),
  url text not null default 'https://svzsdaaidmdmyitsrjau.supabase.co/functions/v1/atlas-backup'
);
alter table public.atlas_backup_config enable row level security;
revoke all on public.atlas_backup_config from anon, authenticated;
insert into public.atlas_backup_config (id) values (1) on conflict (id) do nothing;

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create or replace function public.atlas__disparar_backup()
returns bigint
language sql security definer
set search_path = public, extensions, pg_temp
as $$
  select net.http_post(
    url := c.url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-backup-token', c.token),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) from public.atlas_backup_config c where c.id = 1
$$;
revoke all on function public.atlas__disparar_backup() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'atlas-backup-semanal';
select cron.schedule('atlas-backup-semanal', '0 6 * * 0', 'select public.atlas__disparar_backup();');
