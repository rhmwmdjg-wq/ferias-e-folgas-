-- =====================================================================
-- ATLAS SAÚDE — PARTE M: HORÁRIOS DO SECULLUM E RELATÓRIO DE PONTO DO DIA
-- ---------------------------------------------------------------------
-- secullum_sincronizar_agora(): pede a busca das batidas de hoje.
-- secullum_relatorio(): atrasos, sem batida e incompletos, já calculados.
-- As duas só rodam pelo painel/conector do Supabase ou pela função de borda;
-- não são acessíveis pelo site. O relatório não traz CPF nem motivo.
-- =====================================================================
create table if not exists public.secullum_horarios (
  numero int primary key, descricao text not null default '',
  escala boolean not null default false,      -- 12x36, plantão, noturno...: não avaliado
  dias jsonb not null default '{}'::jsonb,    -- "0" (segunda) a "6" (domingo)
  "sincronizadoEm" timestamptz not null default now()
);
alter table public.secullum_horarios enable row level security;
revoke all on public.secullum_horarios from anon, authenticated;
grant select on public.secullum_horarios to authenticated;
grant select, insert, update, delete on public.secullum_horarios to service_role;
drop policy if exists secullum_admin_ler on public.secullum_horarios;
create policy secullum_admin_ler on public.secullum_horarios for select to authenticated using ((select public.atlas_is_admin()));

alter table public.secullum_vinculos add column if not exists horario int;
alter table public.secullum_config add column if not exists "toleranciaMin" int not null default 10 check ("toleranciaMin" between 0 and 60);

create table if not exists public.secullum_chave (
  id int primary key default 1 check (id = 1),
  token text not null default encode(extensions.gen_random_bytes(32), 'hex'),
  url text not null default 'https://svzsdaaidmdmyitsrjau.supabase.co/functions/v1/atlas-secullum'
);
alter table public.secullum_chave enable row level security;
revoke all on public.secullum_chave from anon, authenticated;
grant select on public.secullum_chave to service_role;
insert into public.secullum_chave (id) values (1) on conflict (id) do nothing;

create or replace function public.secullum_sincronizar_agora() returns text
language sql security invoker set search_path = public, extensions, pg_temp as $$
  select 'Busca pedida (nº ' || net.http_post(
    url := c.url, headers := jsonb_build_object('Content-Type', 'application/json', 'x-secullum-token', c.token),
    body := '{"acao":"sincronizar"}'::jsonb, timeout_milliseconds := 140000) || '). Aguarde cerca de 1 minuto e rode secullum_relatorio().'
  from public.secullum_chave c where c.id = 1
$$;
revoke all on function public.secullum_sincronizar_agora() from public, anon, authenticated, service_role;

create or replace function public.secullum_relatorio(p_agora timestamp default (now() at time zone 'America/Sao_Paulo'))
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
with par as (
  select p_agora::date d, (extract(hour from p_agora) * 60 + extract(minute from p_agora))::int agora,
         (extract(isodow from p_agora)::int - 1)::text dia, c."toleranciaMin" tol from secullum_config c where c.id = 1
), ult as (
  select max("criadoEm") em from secullum_sync, par where acao = 'sincronizar' and modo = 'completo' and ok and par.d between inicio and fim
), bat as (
  select b."srvId" id, array_agg(distinct (split_part(b.hora, ':', 1)::int * 60 + split_part(b.hora, ':', 2)::int) order by (split_part(b.hora, ':', 1)::int * 60 + split_part(b.hora, ':', 2)::int)) h
  from secullum_batidas b, par where b.data = par.d and b.tipo is distinct from 3 and split_part(b.hora, ':', 1)::int * 60 + split_part(b.hora, ':', 2)::int <= par.agora group by 1
), uso as (
  select distinct b."srvId" id from secullum_batidas b, par where b.data between par.d - 15 and par.d
), aus as (
  select distinct on (id) id, motivo from (
    select a."srvId" id, 'férias' motivo, 1 o from autorizacoes a cross join lateral jsonb_array_elements(case when jsonb_typeof(a.periodos) = 'array' then a.periodos else '[]'::jsonb end) p, par
      where p ->> 'inicio' <> '' and par.d::text >= p ->> 'inicio' and par.d::text < coalesce(nullif(p ->> 'retorno', ''), (nullif(p ->> 'fim', '')::date + 1)::text)
    union all select f."srvId", 'folga', 2 from folgas f cross join lateral jsonb_array_elements(case when jsonb_typeof(f."dataItems") = 'array' then f."dataItems" else '[]'::jsonb end) i, par
      where f.tipo = 'debito' and i ->> 'data' = par.d::text
    union all select x."srvId", 'afastamento', 3 from secullum_afastamentos x, par where par.d between x.inicio and x.fim
    union all select g."srvId", 'férias programadas (sem autorização emitida)', 4 from programacoes g, par
      where g.inicio <> '' and par.d::text between g.inicio and g.fim and coalesce(g.status, '') !~* 'cancel'
  ) t order by id, o
), base as (
  select s.id, s.nome, s.cargo, coalesce(nullif(btrim(s.setor), ''), 'Sem unidade') unidade, aus.motivo, bat.h, v."srvId" is not null achou,
         v.demissao is not null and v.demissao < par.d demitido, o.numero is not null tem_horario, coalesce(o.escala, false) escala, o.descricao,
         o.dias -> par.dia dj, par.agora, par.tol
  from servidores s cross join par left join aus on aus.id = s.id left join bat on bat.id = s.id
  left join secullum_vinculos v on v."srvId" = s.id left join secullum_horarios o on o.numero = v.horario
  where coalesce(s.situacao, 'ativo') = 'ativo'
), g as (
  select *, (dj ->> 'e1')::int e1, (dj ->> 's1')::int s1, (dj ->> 'e2')::int e2, coalesce((dj ->> 'livre')::boolean, false) livre,
    case when motivo is not null then 'justificado' when not achou then 'nao_encontrado'
         when demitido then 'conferir' when not tem_horario then 'sem_horario' when escala then 'conferir'
         when dj is null or dj ->> 'e1' is null then 'nao_trabalha_hoje' when not exists (select 1 from uso where uso.id = base.id) then 'nao_usa_ponto' else 'avaliar' end grupo
  from base
), r as (
  select *, h[1] b1,
    case when e2 is null or livre then null when h[1] >= s1 then h[1] when cardinality(h) >= 3 and h[3] <= e2 + 120 then h[3]
         when cardinality(h) = 2 and h[2] between (s1 + e2) / 2 and e2 + 60 then h[2] end ret
  from g
), av as (
  select *,
    h is null and agora > e1 + tol sem_batida,
    b1 is not null and (s1 is null or b1 < s1) and b1 > e1 + tol atraso_entrada,
    b1 is not null and s1 is not null and b1 >= s1 sem_manha,
    b1 is not null and b1 < s1 and e2 is not null and not livre and agora > e2 + tol and ret is null sem_retorno,
    b1 is not null and b1 < s1 and ret is not null and ret > e2 + tol atraso_retorno,
    cardinality(h) % 2 = 1 incompleto
  from r where grupo = 'avaliar'
), fmt as (
  select av.*, jsonb_build_object('unidade', unidade, 'nome', nome, 'cargo', cargo) pessoa,
    (select string_agg(lpad((x / 60)::text, 2, '0') || ':' || lpad((x % 60)::text, 2, '0'), ' ' order by x) from unnest(h) x) batidas,
    lpad((e1 / 60)::text, 2, '0') || ':' || lpad((e1 % 60)::text, 2, '0') pe1, lpad((e2 / 60)::text, 2, '0') || ':' || lpad((e2 % 60)::text, 2, '0') pe2
  from av
), n as (select count(*) filter (where agora > e1 + tol) dev, count(*) filter (where sem_batida) sem from av)
select jsonb_build_object(
  'referencia', to_char(p_agora, 'DD/MM/YYYY HH24:MI'),
  'atualizado_em', (select to_char(em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') from ult),
  'desatualizado', (select em is null or em < now() - interval '30 minutes' from ult),
  'tolerancia_minutos', (select tol from par),
  'aviso', (select case when dev >= 10 and sem > dev * 0.6 then 'Mais de 60% não têm batida: pode ser feriado, ponto facultativo ou falha de comunicação. Não trate como falta.' end from n),
  'totais', (select jsonb_build_object('avaliados', count(*), 'sem_batida', count(*) filter (where sem_batida), 'atraso_entrada', count(*) filter (where atraso_entrada),
     'sem_batida_de_manha', count(*) filter (where sem_manha), 'sem_retorno_almoco', count(*) filter (where sem_retorno), 'atraso_retorno', count(*) filter (where atraso_retorno), 'batidas_incompletas', count(*) filter (where incompleto)) from av),
  'sem_batida', (select coalesce(jsonb_agg(pessoa || jsonb_build_object('previsto', pe1) order by unidade, nome), '[]') from fmt where sem_batida),
  'atraso_entrada', (select coalesce(jsonb_agg(pessoa || jsonb_build_object('previsto', pe1, 'batidas', batidas, 'minutos', b1 - e1) order by unidade, nome), '[]') from fmt where atraso_entrada),
  'sem_batida_de_manha', (select coalesce(jsonb_agg(pessoa || jsonb_build_object('previsto', pe1, 'batidas', batidas) order by unidade, nome), '[]') from fmt where sem_manha),
  'sem_retorno_almoco', (select coalesce(jsonb_agg(pessoa || jsonb_build_object('previsto', pe2, 'batidas', batidas) order by unidade, nome), '[]') from fmt where sem_retorno),
  'atraso_retorno', (select coalesce(jsonb_agg(pessoa || jsonb_build_object('previsto', pe2, 'batidas', batidas, 'minutos', ret - e2) order by unidade, nome), '[]') from fmt where atraso_retorno),
  'batidas_incompletas', (select coalesce(jsonb_agg(pessoa || jsonb_build_object('batidas', batidas) order by unidade, nome), '[]') from fmt where incompleto),
  'conferir_escala', (select coalesce(jsonb_agg(jsonb_build_object('unidade', unidade, 'nome', nome, 'motivo', case when demitido then 'consta demissão no Secullum' else descricao end, 'bateu_hoje', h is not null) order by unidade, nome), '[]') from g where grupo = 'conferir'),
  'sem_horario_cadastrado', (select coalesce(jsonb_agg(jsonb_build_object('unidade', unidade, 'nome', nome, 'bateu_hoje', h is not null) order by unidade, nome), '[]') from g where grupo = 'sem_horario'),
  'sem_ponto_ha_15_dias', (select coalesce(jsonb_agg(jsonb_build_object('unidade', unidade, 'nome', nome, 'cargo', cargo) order by unidade, nome), '[]') from g where grupo = 'nao_usa_ponto'),
  'nao_encontrados_no_secullum', (select coalesce(jsonb_agg(jsonb_build_object('unidade', unidade, 'nome', nome) order by unidade, nome), '[]') from g where grupo = 'nao_encontrado'),
  'ausencias_justificadas', (select coalesce(jsonb_agg(jsonb_build_object('unidade', unidade, 'nome', nome, 'motivo', motivo) order by unidade, nome), '[]') from g where grupo = 'justificado')
)
$$;
revoke all on function public.secullum_relatorio(timestamp) from public, anon, authenticated;
grant execute on function public.secullum_relatorio(timestamp) to service_role;
