-- =====================================================================
-- ATLAS SAÚDE — PARTE H: CERTIFICADO DIGITAL NA NUVEM (POR GESTOR)
-- =====================================================================
-- (já aplicada em 17/12/2026 pelo conector do Supabase)
-- O que faz (pode rodar mais de uma vez, não apaga dados):
--   1. Cria a pasta PRIVADA "certificados" no Storage (até 100 KB por arquivo).
--   2. Cada gestor só lê, grava e apaga a própria subpasta (o id da conta
--      de login dele). Nem o administrador acessa o certificado de outro.
--   3. Ajusta a regra geral de arquivos da gestão para NÃO alcançar essa pasta.
--
-- Onde rodar: painel do Supabase > SQL Editor > colar tudo > Run.
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit)
values ('certificados', 'certificados', false, 102400)
on conflict (id) do update set public = false, file_size_limit = 102400;

-- Regra geral da gestão: todos os arquivos, MENOS os certificados
drop policy if exists atlas_storage_gestao on storage.objects;
create policy atlas_storage_gestao on storage.objects
  for all to authenticated
  using (public.atlas_is_gestao() and bucket_id <> 'certificados')
  with check (public.atlas_is_gestao() and bucket_id <> 'certificados');

-- Certificados: cada gestor só a própria pasta
drop policy if exists atlas_storage_certificado_proprio on storage.objects;
create policy atlas_storage_certificado_proprio on storage.objects
  for all to authenticated
  using (bucket_id = 'certificados' and public.atlas_is_gestao()
         and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'certificados' and public.atlas_is_gestao()
              and (storage.foldername(name))[1] = auth.uid()::text);

select 'Pasta de certificados pronta: cada gestor acessa só o próprio.' as resultado;
