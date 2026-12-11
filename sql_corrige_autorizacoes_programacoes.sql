-- =====================================================================
-- CORREÇÃO: autorizações de férias não chegavam à nuvem
-- Rodar UMA vez no Supabase: painel do projeto > SQL Editor > New query
-- > colar tudo > Run. Só RENOMEIA e ADICIONA colunas. Não apaga dados.
--
-- Problema 1: a tabela "autorizacoes" foi criada sem aspas, então o
--   Postgres deixou todas as colunas em minúsculas (srvid, dataemissao...).
--   O sistema envia srvId, dataEmissao... e a nuvem recusava a gravação.
-- Problema 2: a tabela "programacoes" não tem as colunas que marcam a
--   férias como autorizada, então o ✅ Autorizado ficava só no computador.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) AUTORIZACOES: devolve os nomes das colunas ao padrão do sistema
-- ---------------------------------------------------------------------
DO $$
DECLARE par record;
BEGIN
  FOR par IN SELECT * FROM (VALUES
      ('srvid',            'srvId'),
      ('srvnome',          'srvNome'),
      ('srvmatricula',     'srvMatricula'),
      ('srvsetor',         'srvSetor'),
      ('srvcargo',         'srvCargo'),
      ('srvadmissao',      'srvAdmissao'),
      ('tipoferias',       'tipoFerias'),
      ('tercomes',         'tercoMes'),
      ('periodoref',       'periodoRef'),
      ('textoautorizacao', 'textoAutorizacao'),
      ('tipoparc',         'tipoParc'),
      ('coordenadorcargo', 'coordenadorCargo'),
      ('dataemissao',      'dataEmissao')
    ) AS t(antigo, novo)
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema='public' AND table_name='autorizacoes' AND column_name=par.antigo)
       AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema='public' AND table_name='autorizacoes' AND column_name=par.novo)
    THEN
      EXECUTE format('ALTER TABLE public.autorizacoes RENAME COLUMN %I TO %I', par.antigo, par.novo);
      RAISE NOTICE 'autorizacoes: % renomeada para %', par.antigo, par.novo;
    END IF;
  END LOOP;
END $$;

-- Garante as colunas que possam não existir em nenhuma das duas grafias
ALTER TABLE public.autorizacoes ADD COLUMN IF NOT EXISTS "srvId"            text;
ALTER TABLE public.autorizacoes ADD COLUMN IF NOT EXISTS "srvNome"          text;
ALTER TABLE public.autorizacoes ADD COLUMN IF NOT EXISTS "srvMatricula"     text;
ALTER TABLE public.autorizacoes ADD COLUMN IF NOT EXISTS "srvSetor"         text;
ALTER TABLE public.autorizacoes ADD COLUMN IF NOT EXISTS "srvCargo"         text;
ALTER TABLE public.autorizacoes ADD COLUMN IF NOT EXISTS "srvAdmissao"      text;
ALTER TABLE public.autorizacoes ADD COLUMN IF NOT EXISTS "tipoFerias"       text;
ALTER TABLE public.autorizacoes ADD COLUMN IF NOT EXISTS "periodos"         jsonb;
ALTER TABLE public.autorizacoes ADD COLUMN IF NOT EXISTS "tercoMes"         text;
ALTER TABLE public.autorizacoes ADD COLUMN IF NOT EXISTS "periodoRef"       text;
ALTER TABLE public.autorizacoes ADD COLUMN IF NOT EXISTS "obs"              text;
ALTER TABLE public.autorizacoes ADD COLUMN IF NOT EXISTS "textoAutorizacao" text;
ALTER TABLE public.autorizacoes ADD COLUMN IF NOT EXISTS "tipoParc"         text;
ALTER TABLE public.autorizacoes ADD COLUMN IF NOT EXISTS "coordenador"      text;
ALTER TABLE public.autorizacoes ADD COLUMN IF NOT EXISTS "coordenadorCargo" text;
ALTER TABLE public.autorizacoes ADD COLUMN IF NOT EXISTS "dataEmissao"      text;

-- ---------------------------------------------------------------------
-- 2) PROGRAMACOES: colunas que faltavam (autorização e parcelamento)
-- ---------------------------------------------------------------------
ALTER TABLE public.programacoes ADD COLUMN IF NOT EXISTS "periodo"          text;
ALTER TABLE public.programacoes ADD COLUMN IF NOT EXISTS "parcelamento"     integer;
ALTER TABLE public.programacoes ADD COLUMN IF NOT EXISTS "parcela"          integer;
ALTER TABLE public.programacoes ADD COLUMN IF NOT EXISTS "autorizado"       boolean DEFAULT false;
ALTER TABLE public.programacoes ADD COLUMN IF NOT EXISTS "autorizadoEm"     text;
ALTER TABLE public.programacoes ADD COLUMN IF NOT EXISTS "autorizadoPor"    text;
ALTER TABLE public.programacoes ADD COLUMN IF NOT EXISTS "autorizadoManual" boolean DEFAULT false;

-- ---------------------------------------------------------------------
-- 3) Atualiza o cache de colunas da API do Supabase
-- ---------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';
