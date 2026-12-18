/* =====================================================================
   ATLAS IA 2.0 — conversa ligada aos dados do sistema
   ---------------------------------------------------------------------
   Como funciona:
     1. a pessoa pergunta; os nomes de servidores viram códigos (S001...)
        aqui no navegador, antes de qualquer envio;
     2. a função "atlas-ia" (Supabase) confere login, módulo e limites e
        fala com o modelo de IA, que escolhe quais consultas precisa;
     3. as consultas rodam AQUI, com os mesmos motores das telas (FS =
        saldo de férias, COB = cobertura, feriasConflitos), sobre os dados
        que o banco liberou para este login;
     4. a resposta volta, os códigos viram nomes de novo, e tabelas e
        gráficos são montados com os números exatos da consulta — a IA
        escolhe o que mostrar, mas não digita os valores.
   Nenhuma ferramenta grava, aprova ou envia nada.
===================================================================== */
(function () {
  'use strict';
  const AIA = window.AIA = {};
  const FUNCAO = 'atlas-ia';
  const MAX_LINHAS_IA = 40;     // linhas de detalhe enviadas ao modelo por consulta
  const MAX_VOLTAS = 8;
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

  // ===================== utilidades =====================
  const e = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (t) => String(t || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim();
  const dataDe = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); if (!m) return null; const d = new Date(+m[1], +m[2] - 1, +m[3]); return d.getMonth() === +m[2] - 1 ? d : null; };
  const isoDe = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const hoje = () => isoDe(new Date());
  const somar = (s, n) => { const d = dataDe(s); d.setDate(d.getDate() + n); return isoDe(d); };
  const br = (s) => { const d = dataDe(s); return d ? d.toLocaleDateString('pt-BR') : '—'; };
  const dias = (a, b) => { const x = dataDe(a), y = dataDe(b); return !x || !y || y < x ? 0 : Math.round((y - x) / 86400000) + 1; };
  const n1 = (v) => Math.round((Number(v) || 0) * 10) / 10;
  const rotMes = (k) => MESES[+k.slice(5, 7) - 1] + '/' + k.slice(2, 4);
  const toast = (m, t) => { if (typeof toastMsg === 'function') toastMsg(m, t || 'info'); };
  const conta = (lista, chave) => { const o = {}; lista.forEach(x => { const k = chave(x); o[k] = (o[k] || 0) + 1; }); return o; };
  const grupo = (obj, nome) => { const k = Object.keys(obj).sort((a, b) => a.localeCompare(b, 'pt-BR')); return { rotulos: k, series: [{ nome: nome, valores: k.map(x => n1(obj[x])) }] }; };
  const grupoMes = (obj, nome) => { const k = Object.keys(obj).sort(); return { rotulos: k.map(rotMes), series: [{ nome: nome, valores: k.map(x => n1(obj[x])) }] }; };

  // ===================== base e códigos =====================
  const ativos = () => (typeof getServidoresAcessiveis === 'function' ? getServidoresAcessiveis() : DB.servidores());
  const efetivo = (s) => String((s && s.vinculo) || '').toLowerCase() !== 'contratado';
  const setorDe = (s) => (s && s.setor) || 'Sem setor';

  let B = null; // { srvs, porId, codDe, porCod }
  /** Fotografia da base usada numa pergunta. Cada servidor acessível ganha um código. */
  AIA.prepararBase = function () {
    const srvs = ativos().slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
    B = { srvs: srvs, porId: {}, codDe: {}, porCod: {} };
    srvs.forEach((s, i) => { const c = 'S' + String(i + 1).padStart(3, '0'); B.porId[s.id] = s; B.codDe[s.id] = c; B.porCod[c] = s; });
    return B;
  };

  const LIGA = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E']);
  /** Troca nomes e matrículas de servidores por códigos. Nome ambíguo vira "(S001 ou S002)". */
  AIA.codificar = function (texto) {
    if (!B) AIA.prepararBase();
    const nomes = B.srvs.map(s => ({ cod: B.codDe[s.id], t: norm(s.nome).split(' ').filter(x => x && !LIGA.has(x)) }));
    const doSetor = new Set(); B.srvs.forEach(s => norm(s.setor).split(' ').forEach(x => { if (x) doSetor.add(x); }));
    const mats = {}; B.srvs.forEach(s => { if (s.matricula) mats[String(s.matricula).trim()] = B.codDe[s.id]; });
    let t = String(texto || '').replace(/(matr[íi]cula|matr?\.?)(\s*(?:n[ºo°.]*)?\s*:?\s*)(\d{1,8})\b/gi, (m, a, b, n) => mats[n] ? mats[n] : m);

    const pal = []; const re = /[\p{L}\p{N}]+/gu; let m;
    while ((m = re.exec(t))) pal.push({ i: m.index, f: m.index + m[0].length, n: norm(m[0]) });
    const trocas = [];
    for (let i = 0; i < pal.length; i++) {
      const w = pal[i].n;
      if (w.length < 3 || LIGA.has(w) || /\d/.test(w)) continue;
      // candidatos com a posição da última palavra casada (as palavras têm de vir na ordem do nome)
      let cand = nomes.map(x => ({ x: x, p: x.t.indexOf(w) })).filter(c => c.p >= 0);
      if (!cand.length) continue;
      let fim = i, usadas = 1, foraDoSetor = !doSetor.has(w);
      const umaSo = cand.filter(c => c.p === 0);
      for (let j = i + 1; j < pal.length; j++) {
        if (/[.,;:!?\n()]/.test(t.slice(pal[j - 1].f, pal[j].i))) break;
        const y = pal[j].n;
        if (LIGA.has(y)) continue;
        const prox = cand.map(c => ({ x: c.x, p: c.x.t.indexOf(y, c.p + 1) })).filter(c => c.p >= 0);
        if (!prox.length) break;
        cand = prox; fim = j; usadas++; if (!doSetor.has(y)) foraDoSetor = true;
      }
      if (!foraDoSetor) { i = fim; continue; }            // "Maria das Dores" da UBS, não de pessoa
      if (usadas === 1) { if (!umaSo.length) continue; cand = umaSo; }  // sobrenome solto não basta
      const cods = cand.map(c => c.x.cod);
      trocas.push({ i: pal[i].i, f: pal[fim].f, por: cods.length === 1 ? cods[0] : cods.length <= 6 ? '(' + cods.join(' ou ') + ')' : '[nome com ' + cods.length + ' servidores possíveis]' });
      i = fim;
    }
    trocas.reverse().forEach(x => { t = t.slice(0, x.i) + x.por + t.slice(x.f); });
    return t;
  };
  /** Devolve os nomes no lugar dos códigos. */
  AIA.decodificar = function (texto) {
    return String(texto || '').replace(/\bS\d{3,4}\b/g, c => (B && B.porCod[c] ? B.porCod[c].nome : c));
  };

  // ===================== filtros =====================
  class ErroConsulta extends Error {}
  function acharSetor(v) {
    if (!v) return '';
    const lista = Array.from(new Set(B.srvs.map(setorDe)));
    const alvo = norm(v);
    const igual = lista.find(x => norm(x) === alvo); if (igual) return igual;
    const pals = alvo.split(' ').filter(x => !LIGA.has(x) && x !== 'UBS' && x !== 'UNIDADE' && x !== 'SETOR');
    const ok = pals.length ? lista.filter(x => { const t = norm(x).split(' '); return pals.every(p => t.some(y => y.startsWith(p) || (y.length > 4 && p.startsWith(y)))); }) : [];
    if (ok.length === 1) return ok[0];
    throw new ErroConsulta((ok.length ? 'Mais de um setor combina com "' + v + '": ' + ok.join('; ') : 'Setor "' + v + '" não encontrado entre os setores liberados para este usuário. Disponíveis: ' + lista.sort().join('; ')) + '.');
  }
  function acharSrv(v) {
    if (!v) return null;
    const s = B.porCod[String(v).trim().toUpperCase()];
    if (!s) throw new ErroConsulta('Servidor ' + v + ' não encontrado entre os liberados para este usuário.');
    return s;
  }
  function acharData(v, padrao, rotulo) {
    if (!v) { if (padrao) return padrao; throw new ErroConsulta('Informe a ' + rotulo + '.'); }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !dataDe(v)) throw new ErroConsulta('Data inválida: ' + v + '.');
    return v;
  }
  function periodo(a, iniPadrao, fimPadrao) {
    const ini = acharData(a.inicio, iniPadrao, 'data inicial'), fim = acharData(a.fim, fimPadrao, 'data final');
    if (fim < ini) throw new ErroConsulta('A data final é anterior à inicial.');
    if (dias(ini, fim) > 1100) throw new ErroConsulta('Intervalo longo demais.');
    return { ini, fim };
  }
  function escopo(a) {
    const s = acharSrv(a.servidor), setor = acharSetor(a.setor);
    const srvs = s ? [s] : B.srvs.filter(x => !setor || setorDe(x) === setor);
    return { srvs, ids: new Set(srvs.map(x => x.id)), srv: s, setor, filtros: [s ? s.nome : '', setor ? 'setor ' + setor : ''].filter(Boolean) };
  }
  const datasFolga = (f) => (Array.isArray(f.dataItems) && f.dataItems.length ? f.dataItems.map(x => x && x.data) : String(f.data || '').split(',').map(x => x.trim())).filter(x => dataDe(x));
  // Férias: só de efetivos (regra do município), com a situação calculada pelo motor de saldo
  function parcelas(ids) {
    const progs = DB.programacoes(), out = [];
    B.srvs.forEach(s => { if (ids.has(s.id) && efetivo(s)) FS.parcelas(s.id, progs).forEach(p => out.push(Object.assign({ s: s }, p))); });
    return out;
  }
  const PES = [['nome', 'Servidor'], ['setor', 'Setor'], ['cargo', 'Cargo']];
  const pes = (s) => ({ srv: s.id, nome: s.nome, setor: setorDe(s), cargo: s.cargo || 'Sem cargo' });

  // ===================== ferramentas (somente leitura) =====================
  const F = AIA.ferramentas = {};

  F.consultar_servidores = function (a) {
    const x = escopo(a); let l = x.srvs;
    if (a.vinculo) { l = l.filter(s => efetivo(s) === (a.vinculo === 'efetivo')); x.filtros.push('vínculo ' + a.vinculo); }
    if (a.cargo) {
      const alvo = norm(a.cargo).split(' ').map(p => p.replace(/(OES|AS|OS|ES|S|A|O)$/, '')).filter(p => p.length > 2);
      l = l.filter(s => { const t = norm(s.cargo) + ' ' + norm(COB.categoria(s.cargo)); return alvo.every(p => t.includes(p)); });
      x.filtros.push('cargo contém "' + a.cargo + '"');
    }
    return { titulo: 'Servidores', fonte: 'Cadastro de Servidores', periodo: 'situação de hoje', filtros: x.filtros.concat('só ativos'),
      totais: { servidores: l.length, efetivos: l.filter(efetivo).length, contratados: l.filter(s => !efetivo(s)).length },
      grupos: { por_setor: grupo(conta(l, setorDe), 'Servidores'), por_categoria: grupo(conta(l, s => COB.categoria(s.cargo)), 'Servidores'), por_vinculo: grupo(conta(l, s => efetivo(s) ? 'Efetivo' : 'Contratado'), 'Servidores') },
      colunas: PES.concat([['vinculo', 'Vínculo'], ['admissao', 'Admissão']]),
      linhas: l.slice().sort((p, q) => String(p.nome).localeCompare(String(q.nome), 'pt-BR')).map(s => Object.assign(pes(s), { vinculo: efetivo(s) ? 'Efetivo' : 'Contratado', admissao: br(s.admissao) })) };
  };

  F.consultar_saldos = function (a) {
    const x = escopo(a), linhas = [], obs = []; let sem = 0, un = 'dias', fonte;
    const meta = { ferias: 'Férias regulamentares', ferias_premio: 'Férias-prêmio', folgas: 'Folgas', horas: 'Banco de horas' };
    if (!meta[a.tipo]) throw new ErroConsulta('Informe o tipo de saldo.');
    if (a.tipo === 'ferias' || a.tipo === 'ferias_premio') {
      const base = FS.baseRH();
      if (!base) throw new ErroConsulta('A planilha de saldo do RH ainda não foi importada no Painel de Saldos; sem ela não há saldo oficial de férias.');
      const progs = DB.programacoes(), tipo = a.tipo === 'ferias' ? 'anual' : 'premio';
      fonte = 'Painel de Saldos (planilha do RH de ' + br(base.dataBase) + ' + períodos completados − férias autorizadas)';
      if (x.srvs.some(s => !efetivo(s))) obs.push('Contratados ficam de fora: o saldo de férias do RH é só de efetivos.');
      x.srvs.filter(efetivo).forEach(s => {
        const t = FS.saldoTotal(s.id, tipo, progs);
        if (!t) { sem++; return; }
        linhas.push(Object.assign(pes(s), { saldo: t.saldo, inicial: t.inicial, creditos: t.creditos, usado: t.usado, previsto: t.previsto, proximo: t.proximo ? br(t.proximo) : '—' }));
      });
      if (sem) obs.push(sem + ' efetivo(s) do filtro sem saldo informado na planilha do RH.');
    } else if (a.tipo === 'folgas') {
      fonte = 'Banco de Folgas (créditos − dias usados)';
      const s0 = {}; DB.folgas().forEach(f => { s0[f.srvId] = (s0[f.srvId] || 0) + (f.tipo === 'credito' ? 1 : -1) * (Number(f.qtd) || 0); });
      x.srvs.forEach(s => { if (s.id in s0) linhas.push(Object.assign(pes(s), { saldo: n1(s0[s.id]) })); });
    } else {
      un = 'horas'; fonte = 'Banco de Horas (geradas − pagas ou compensadas)';
      const s0 = {}; DB.bancoHoras().forEach(r => { s0[r.srvId] = (s0[r.srvId] || 0) + (Number(r.horasGeradas) || 0) - (Number(r.horasPagas) || 0); });
      x.srvs.forEach(s => { if (s.id in s0) linhas.push(Object.assign(pes(s), { saldo: n1(s0[s.id]) })); });
    }
    let l = linhas;
    if (a.somente === 'positivo') l = l.filter(r => r.saldo > 0); else if (a.somente === 'negativo') l = l.filter(r => r.saldo < 0);
    if (a.somente && a.somente !== 'todos') x.filtros.push('saldo ' + a.somente);
    l.sort((p, q) => (a.ordem === 'menor' ? p.saldo - q.saldo : q.saldo - p.saldo) || p.nome.localeCompare(q.nome, 'pt-BR'));
    const ps = {}; l.forEach(r => { ps[r.setor] = (ps[r.setor] || 0) + r.saldo; });
    const col = PES.concat([['saldo', 'Saldo (' + un + ')']]);
    if (un === 'dias' && a.tipo !== 'folgas') col.push(['inicial', 'Planilha do RH'], ['creditos', 'Completados depois'], ['usado', 'Autorizado/gozado'], ['previsto', 'Só programado'], ['proximo', 'Próximo período']);
    return { titulo: 'Saldo — ' + meta[a.tipo], fonte, periodo: 'saldo de hoje', filtros: x.filtros,
      totais: { servidores: l.length, soma: n1(l.reduce((t, r) => t + r.saldo, 0)), unidade: un, com_saldo_positivo: l.filter(r => r.saldo > 0).length, com_saldo_negativo: l.filter(r => r.saldo < 0).length },
      grupos: { por_setor: grupo(ps, 'Saldo (' + un + ')') }, colunas: col, linhas: l, obs };
  };

  F.consultar_ferias = function (a) {
    const x = escopo(a), p = periodo(a, hoje(), a.inicio ? somar(a.inicio, 365) : somar(hoje(), 365));
    let l = parcelas(x.ids).filter(r => r.inicio <= p.fim && r.fim >= p.ini);
    if (a.criterio === 'comecam') { l = l.filter(r => r.inicio >= p.ini); x.filtros.push('só as que começam no período'); }
    if (a.situacao === 'autorizada') l = l.filter(r => r.situacao !== 'prevista'); else if (a.situacao === 'nao_autorizada') l = l.filter(r => r.situacao === 'prevista');
    if (a.situacao && a.situacao !== 'todas') x.filtros.push(a.situacao === 'autorizada' ? 'autorizadas ou já gozadas' : 'sem autorização');
    const mes = {}, set = {}; const visto = new Set();
    l.forEach(r => {
      let k = (r.inicio < p.ini ? p.ini : r.inicio).slice(0, 7); const ate = (r.fim > p.fim ? p.fim : r.fim).slice(0, 7);
      while (k <= ate) { if (!visto.has(k + r.s.id)) { visto.add(k + r.s.id); mes[k] = (mes[k] || 0) + 1; } const d = dataDe(k + '-01'); d.setMonth(d.getMonth() + 1); k = isoDe(d).slice(0, 7); }
      (set[setorDe(r.s)] || (set[setorDe(r.s)] = new Set())).add(r.s.id);
    });
    const ps = {}; Object.keys(set).forEach(k => { ps[k] = set[k].size; });
    return { titulo: 'Férias', fonte: 'Programar Férias e Autorizações', periodo: br(p.ini) + ' a ' + br(p.fim), filtros: x.filtros.concat('só efetivos'),
      totais: { periodos: l.length, comecam_no_periodo: l.filter(r => r.inicio >= p.ini).length, ja_em_andamento_no_inicio_do_periodo: l.filter(r => r.inicio < p.ini).length, servidores: new Set(l.map(r => r.s.id)).size, autorizadas_ou_gozadas: l.filter(r => r.situacao !== 'prevista').length, sem_autorizacao: l.filter(r => r.situacao === 'prevista').length },
      grupos: { por_mes: grupoMes(mes, 'Servidores de férias'), por_setor: grupo(ps, 'Servidores de férias') },
      colunas: PES.concat([['tipo', 'Tipo'], ['inicio', 'Início'], ['fim', 'Fim'], ['dias', 'Dias'], ['situacao', 'Situação']]),
      linhas: l.sort((r, q) => r.inicio.localeCompare(q.inicio)).map(r => Object.assign(pes(r.s), { tipo: r.tipo === 'premio' ? 'Prêmio' : 'Regulamentares', inicio: br(r.inicio), fim: br(r.fim), dias: r.dias, situacao: r.situacao === 'prevista' ? 'só programada' : r.situacao })) };
  };

  F.consultar_folgas = function (a) {
    const x = escopo(a), p = periodo(a, somar(hoje(), -180), somar(hoje(), 90));
    const linhas = [], mesC = {}, mesU = {}, set = {}; let cred = 0, uso = 0;
    DB.folgas().forEach(f => {
      if (!x.ids.has(f.srvId)) return;
      const c = f.tipo === 'credito'; if (a.tipo === 'credito' && !c || a.tipo === 'uso' && c) return;
      const ds = datasFolga(f).filter(d => d >= p.ini && d <= p.fim); if (!ds.length) return;
      // uso com vários dias: conta o peso só dos dias dentro do período
      let q = Number(f.qtd) || 0;
      if (!c && Array.isArray(f.dataItems) && f.dataItems.length) q = f.dataItems.filter(i => ds.includes(i.data)).reduce((t, i) => t + (Number(i.peso) || 1), 0);
      const k = ds[0].slice(0, 7), alvo = c ? mesC : mesU; alvo[k] = (alvo[k] || 0) + q;
      if (c) cred += q; else { uso += q; const st = setorDe(B.porId[f.srvId]); set[st] = (set[st] || 0) + q; }
      linhas.push(Object.assign(pes(B.porId[f.srvId]), { ord: ds[0], tipo: c ? 'Crédito' : 'Folga usada ou marcada', datas: ds.map(br).join(', '), qtd: n1(q) }));
    });
    const ms = Array.from(new Set(Object.keys(mesC).concat(Object.keys(mesU)))).sort();
    if (a.tipo && a.tipo !== 'todos') x.filtros.push(a.tipo === 'credito' ? 'só créditos' : 'só folgas usadas');
    return { titulo: 'Folgas', fonte: 'Banco de Folgas', periodo: br(p.ini) + ' a ' + br(p.fim), filtros: x.filtros,
      totais: { lancamentos: linhas.length, dias_creditados: n1(cred), dias_usados_ou_marcados: n1(uso) },
      grupos: { por_mes: { rotulos: ms.map(rotMes), series: [{ nome: 'Créditos', valores: ms.map(m => n1(mesC[m])) }, { nome: 'Usadas', valores: ms.map(m => n1(mesU[m])) }] }, usadas_por_setor: grupo(set, 'Dias usados') },
      colunas: PES.concat([['tipo', 'Lançamento'], ['datas', 'Data(s)'], ['qtd', 'Dias']]), linhas: linhas.sort((r, q) => q.ord.localeCompare(r.ord)) };
  };

  F.consultar_banco_horas = function (a) {
    const x = escopo(a), h = hoje().slice(0, 7), d = dataDe(h + '-01'), ult = Math.floor(Number(a.ultimos_meses)) || 0; d.setMonth(d.getMonth() - ((ult > 0 ? Math.min(ult, 60) : 6) - 1));
    const ini = (ult > 0 ? '' : a.mes_inicio) || isoDe(d).slice(0, 7), fim = ult > 0 ? h : a.mes_fim || (a.mes_inicio && a.mes_inicio > h ? a.mes_inicio : h);
    [ini, fim].forEach(m => { if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw new ErroConsulta('Mês inválido: ' + m + '.'); });
    if (fim < ini) throw new ErroConsulta('O mês final é anterior ao inicial.');
    const por = {}, mes = {}, set = {}; let g = 0, pg = 0, n = 0;
    DB.bancoHoras().forEach(r => {
      if (!x.ids.has(r.srvId)) return;
      const k = r.ano + '-' + String(Number(r.mes) + 1).padStart(2, '0'); if (k < ini || k > fim) return; // no banco o mês vai de 0 a 11
      const hg = Number(r.horasGeradas) || 0, hp = Number(r.horasPagas) || 0; g += hg; pg += hp; n++;
      const o = por[r.srvId] || (por[r.srvId] = [0, 0]); o[0] += hg; o[1] += hp;
      const m = mes[k] || (mes[k] = [0, 0]); m[0] += hg; m[1] += hp;
      const st = setorDe(B.porId[r.srvId]); const q = set[st] || (set[st] = [0, 0]); q[0] += hg; q[1] += hp;
    });
    const dois = (o, rot) => { const k = Object.keys(o).sort(); return { rotulos: k.map(rot), series: [{ nome: 'Geradas', valores: k.map(y => n1(o[y][0])) }, { nome: 'Pagas ou compensadas', valores: k.map(y => n1(o[y][1])) }] }; };
    return { titulo: 'Banco de horas', fonte: 'Banco de Horas', periodo: rotMes(ini) + ' a ' + rotMes(fim), filtros: x.filtros,
      totais: { lancamentos: n, servidores: Object.keys(por).length, horas_geradas: n1(g), horas_pagas_ou_compensadas: n1(pg), diferenca_no_periodo: n1(g - pg) },
      grupos: { por_mes: dois(mes, rotMes), por_setor: dois(set, y => y) },
      colunas: PES.concat([['geradas', 'Geradas (h)'], ['pagas', 'Pagas/compensadas (h)'], ['dif', 'Diferença (h)']]),
      linhas: Object.keys(por).map(id => Object.assign(pes(B.porId[id]), { geradas: n1(por[id][0]), pagas: n1(por[id][1]), dif: n1(por[id][0] - por[id][1]) })).sort((r, q) => q.geradas - r.geradas),
      obs: ['"Diferença" é só do período; o saldo acumulado está em consultar_saldos.'] };
  };

  F.consultar_ausencias = function (a) {
    const x = escopo(a), p = periodo(a); if (dias(p.ini, p.fim) > 366) throw new ErroConsulta('Use no máximo 366 dias.');
    const mapa = COB.ausenciasNoIntervalo(p.ini, p.fim), por = {}, dia = {}, mes = {}, set = {};
    Object.keys(mapa).sort().forEach(d => mapa[d].forEach((tipo, id) => {
      if (!x.ids.has(id)) return;
      const o = por[id] || (por[id] = { dias: 0, tipos: {}, ini: d, fim: d }); o.dias++; o.fim = d; o.tipos[tipo] = (o.tipos[tipo] || 0) + 1;
      dia[d] = (dia[d] || 0) + 1;
      const k = d.slice(0, 7); (mes[k] || (mes[k] = new Set())).add(id);
      const st = setorDe(B.porId[id]); (set[st] || (set[st] = new Set())).add(id);
    }));
    const tam = (o) => { const r = {}; Object.keys(o).forEach(k => { r[k] = o[k].size; }); return r; };
    const pico = Object.keys(dia).sort((r, q) => dia[q] - dia[r] || r.localeCompare(q))[0];
    const g = { por_setor: grupo(tam(set), 'Pessoas fora'), por_mes: grupoMes(tam(mes), 'Pessoas fora') };
    if (dias(p.ini, p.fim) <= 62) { const ks = Object.keys(dia).sort(); g.por_dia = { rotulos: ks.map(d => br(d).slice(0, 5)), series: [{ nome: 'Pessoas fora', valores: ks.map(d => dia[d]) }] }; }
    return { titulo: 'Ausências', fonte: 'Mapa de Ausências (férias e folgas; atestados não entram)', periodo: br(p.ini) + ' a ' + br(p.fim), filtros: x.filtros,
      totais: { pessoas_fora: Object.keys(por).length, quadro_do_filtro: x.srvs.length, dia_com_mais_ausencias: pico ? br(pico) : 'nenhum', ausentes_nesse_dia: pico ? dia[pico] : 0 },
      grupos: g, colunas: PES.concat([['dias', 'Dias fora'], ['de', 'Primeiro dia'], ['ate', 'Último dia'], ['tipos', 'Motivo (dias)']]),
      linhas: Object.keys(por).map(id => Object.assign(pes(B.porId[id]), { ord: por[id].ini, dias: por[id].dias, de: br(por[id].ini), ate: br(por[id].fim), tipos: Object.keys(por[id].tipos).map(t => t + ': ' + por[id].tipos[t]).join('; ') })).sort((r, q) => r.ord.localeCompare(q.ord)) };
  };

  F.analisar_cobertura = function (a) {
    const x = escopo({ setor: a.setor }), p = periodo(a); if (dias(p.ini, p.fim) > 366) throw new ErroConsulta('Use no máximo 366 dias.');
    const l = COB.resumir(COB.analisar(p.ini, p.fim, { setor: x.setor }));
    const set = {}; l.forEach(g => { set[g.setor] = (set[g.setor] || 0) + g.dias.length; });
    return { titulo: 'Cobertura das unidades', fonte: 'Cobertura (Mapa de Ausências), dias úteis', periodo: br(p.ini) + ' a ' + br(p.fim), filtros: x.filtros,
      totais: { alertas: l.length, descobertas: l.filter(g => g.nivel === 'descoberta').length, atencao: l.filter(g => g.nivel !== 'descoberta').length },
      grupos: { dias_com_alerta_por_setor: grupo(set, 'Dias com alerta') },
      colunas: [['setor', 'Unidade'], ['categoria', 'Categoria'], ['nivel', 'Nível'], ['total', 'Equipe'], ['qtd', 'Dias'], ['de', 'De'], ['ate', 'Até'], ['ausentes', 'Ausentes']],
      linhas: l.map(g => ({ setor: g.setor, categoria: g.categoria, nivel: g.nivel === 'descoberta' ? 'Descoberta (ninguém presente)' : 'Atenção (metade ou mais fora)', total: g.total, qtd: g.dias.length, de: br(g.dias.slice().sort()[0]), ate: br(g.dias.slice().sort().pop()), ausentes: Array.from(g.nomes).join('; ') })),
      obs: ['Os dias podem não ser seguidos. Cargos com uma só pessoa só geram alerta para médico, enfermeiro e técnico.'] };
  };

  F.verificar_conflitos = function (a) {
    const x = escopo({ setor: a.setor });
    const R = feriasConflitos({ setor: x.setor, escopo: 'futuro', tipo: a.tipo && a.tipo !== 'todos' ? a.tipo : '' });
    const l = R.conflitos, st = (c) => c.prog.autorizado ? 'autorizada' : 'só programada';
    const lado = (c) => isoDe(c.ini).split('-').reverse().join('/') + ' a ' + isoDe(c.fim).split('-').reverse().join('/') + ' (' + st(c) + ')';
    return { titulo: 'Conflitos de férias', fonte: 'Auditoria de conflitos (Programar Férias)', periodo: 'em curso e futuras', filtros: x.filtros.concat('só efetivos'),
      totais: { conflitos: l.length, mesma_data: l.filter(c => c.tipo === 'data').length, mesmo_mes: l.filter(c => c.tipo === 'mes').length },
      grupos: { por_setor: grupo(conta(l, c => c.setor), 'Conflitos') },
      colunas: [['setor', 'Unidade'], ['cargo', 'Cargo'], ['nome', 'Servidor 1'], ['p1', 'Férias 1'], ['nome2', 'Servidor 2'], ['p2', 'Férias 2'], ['detalhe', 'Conflito']],
      linhas: l.map(c => ({ srv: c.a.srv.id, srv2: c.b.srv.id, setor: c.setor, cargo: c.cargo, nome: c.a.srv.nome, p1: lado(c.a), nome2: c.b.srv.nome, p2: lado(c.b), detalhe: c.detalhe })) };
  };

  F.consultar_solicitacoes = function (a) {
    const x = escopo(a), h = hoje();
    const l = DB.solicitacoes().filter(s => x.ids.has(s.srvId) && (!a.status || a.status === 'todos' || s.status === a.status));
    if (a.status && a.status !== 'todos') x.filtros.push('situação ' + a.status);
    const ini = (s) => (Array.isArray(s.periodos) && s.periodos[0] && s.periodos[0].inicio) || (Array.isArray(s.dataItems) && s.dataItems[0] && s.dataItems[0].data) || s.inicio;
    const linhas = l.map(s => { const c = String(s.recebidoEm || s.criadoEm || '').slice(0, 10); return Object.assign(pes(B.porId[s.srvId]), { ord: c, tipo: String(s.tipo || '').replace(/_/g, ' '), para: br(ini(s)), pedida: br(c), espera: s.status === 'pendente' && dataDe(c) ? dias(c, h) - 1 : '', status: s.status }); });
    return { titulo: 'Solicitações', fonte: 'Solicitações (Portal do Servidor e gestão)', periodo: 'todo o histórico', filtros: x.filtros,
      totais: { pedidos: l.length, pendentes: l.filter(s => s.status === 'pendente').length, autorizados: l.filter(s => s.status === 'autorizado').length, negados: l.filter(s => s.status === 'negado').length },
      grupos: { por_situacao: grupo(conta(l, s => s.status || 'sem situação'), 'Pedidos'), por_setor: grupo(conta(l, s => setorDe(B.porId[s.srvId])), 'Pedidos') },
      colunas: PES.concat([['tipo', 'Tipo'], ['para', 'Para'], ['pedida', 'Pedida em'], ['espera', 'Dias esperando'], ['status', 'Situação']]), linhas: linhas.sort((r, q) => r.ord.localeCompare(q.ord)) };
  };

  F.simular_ferias = function (a) {
    const s = acharSrv(a.servidor); if (!s) throw new ErroConsulta('Informe o servidor.');
    if (!efetivo(s)) throw new ErroConsulta('Este servidor é contratado. A programação de férias é feita só com efetivos.');
    const ini = acharData(a.inicio, '', 'data de início'), n = Math.floor(Number(a.dias));
    if (!(n >= 1 && n <= 90)) throw new ErroConsulta('Informe de 1 a 90 dias.');
    const fim = somar(ini, n - 1), lista = []; for (let i = 0; i < n; i++) lista.push(somar(ini, i));
    const t = FS.baseRH() ? FS.saldoTotal(s.id, 'anual', null, ini) : null;
    const cargo = norm(s.cargo), colegas = B.srvs.filter(c => c.id !== s.id && efetivo(c) && setorDe(c) === setorDe(s) && norm(c.cargo) === cargo);
    const pc = parcelas(new Set(colegas.map(c => c.id))).filter(r => r.inicio <= fim && r.fim >= ini);
    const proprias = parcelas(new Set([s.id])).filter(r => r.inicio <= fim && r.fim >= ini);
    const folgas = []; DB.folgas().forEach(f => { if (f.srvId === s.id && f.tipo !== 'credito') datasFolga(f).forEach(d => { if (d >= ini && d <= fim) folgas.push(br(d)); }); });
    const cob = COB.resumir(COB.verificarNovoAfastamento(s.id, lista, 'Férias simuladas'));
    const pz = prazos(), antec = dias(hoje(), ini) - 1;
    return { titulo: 'Simulação de férias', fonte: 'Saldos, Programar Férias e Cobertura (simulação, nada foi gravado)', periodo: br(ini) + ' a ' + br(fim), filtros: [s.nome],
      totais: { servidor: B.codDe[s.id], dias: n, divisao_permitida: FS.combinacaoOk([n]) ? 'sim' : 'não (o município aceita 30, 15+15, 10+10+10 ou 20+10)',
        saldo_na_data_de_inicio: t ? t.saldo + ' dias' : 'sem saldo do RH cadastrado', saldo_depois: t ? (t.saldo - n) + ' dias' : 'não calculado', so_programado_sem_autorizacao: t ? t.previsto + ' dias' : '—',
        antecedencia_dias: antec, prazo_minimo_do_decreto: pz ? pz.feriasAnualDias + ' dias (' + pz.decreto + ')' : 'não cadastrado',
        colegas_efetivos_mesmo_cargo: colegas.length, colegas_de_ferias_no_periodo: new Set(pc.map(r => r.s.id)).size,
        ferias_do_proprio_no_periodo: proprias.length ? proprias.map(r => br(r.inicio) + ' a ' + br(r.fim) + ' (' + r.situacao + ')').join('; ') : 'nenhuma', folgas_do_proprio_no_periodo: folgas.join(', ') || 'nenhuma',
        alerta_de_cobertura: cob.length ? cob.map(g => g.categoria + ' em ' + g.setor + ': ' + (g.nivel === 'descoberta' ? 'DESCOBERTA' : 'atenção') + ' em ' + g.dias.length + ' dia(s) útil(eis)').join('; ') : 'nenhum' },
      grupos: {}, colunas: PES.concat([['inicio', 'Início'], ['fim', 'Fim'], ['situacao', 'Situação']]),
      linhas: pc.map(r => Object.assign(pes(r.s), { inicio: br(r.inicio), fim: br(r.fim), situacao: r.situacao === 'prevista' ? 'só programada' : r.situacao })), obs: ['As linhas são os colegas do mesmo cargo e setor de férias no período.'] };
  };

  function prazos() { let v = (DB.config() || {}).prazosDecreto; if (typeof v === 'string') { try { v = JSON.parse(v); } catch (x) { v = null; } } return v && v.decreto ? v : null; }
  F.consultar_normas = function () {
    const p = prazos(), l = [];
    if (p) {
      l.push({ tema: 'Prazo para pedir folga', regra: p.folgaDiasUteis + ' dias úteis de antecedência', origem: p.decreto });
      l.push({ tema: 'Prazo para pedir férias regulamentares', regra: p.feriasAnualDias + ' dias de antecedência', origem: p.decreto });
      l.push({ tema: 'Prazo para pedir férias-prêmio', regra: p.feriasPremioDias + ' dias de antecedência', origem: p.decreto });
    }
    const R = 'Regra cadastrada no Atlas pela Coordenação';
    l.push({ tema: 'Divisão das férias', regra: '30 dias, 15+15, 10+10+10 ou 20+10', origem: R }, { tema: 'Férias-prêmio', regra: FS.direito('premio') + ' dias a cada 5 anos de efetivo exercício', origem: R },
      { tema: 'Programação de férias', regra: 'Só servidores efetivos; a autorização emitida é o que define as férias', origem: R }, { tema: 'Folga sem saldo', regra: 'Pode ser pedida; se a coordenação aceitar, fica saldo devedor a compensar', origem: R });
    return { titulo: 'Regras cadastradas', fonte: 'Prazos do decreto e regras do Atlas', periodo: 'vigentes no sistema', filtros: [], totais: { regras: l.length }, grupos: {},
      colunas: [['tema', 'Assunto'], ['regra', 'Regra'], ['origem', 'Fonte']], linhas: l, obs: ['O texto integral do decreto e do estatuto ainda não está no Atlas; para outros pontos, confira a norma.'] };
  };

  F.resumo_geral = function () {
    const h = hoje(), ids = new Set(B.srvs.map(s => s.id)), ps = parcelas(ids), em = somar(h, 30);
    const fora = COB.ausenciasNoIntervalo(h, h)[h] || new Map(); let fer = 0, fol = 0; fora.forEach((t, id) => { if (ids.has(id)) { if (t === 'Folga') fol++; else fer++; } });
    const aut = ps.filter(r => r.situacao === 'prevista' && r.inicio >= h && r.inicio <= em);
    const sol = DB.solicitacoes().filter(s => ids.has(s.srvId) && s.status === 'pendente').length;
    const negF = F.consultar_saldos({ tipo: 'folgas', somente: 'negativo' }).linhas.length, negH = F.consultar_saldos({ tipo: 'horas', somente: 'negativo' }).linhas.length;
    const cob = COB.resumir(COB.analisar(h, em, { soCriticas: true })).filter(g => g.nivel === 'descoberta');
    return { titulo: 'Resumo geral', fonte: 'Servidores, Férias, Folgas, Horas, Solicitações e Cobertura', periodo: 'hoje e próximos 30 dias', filtros: [],
      totais: { servidores_ativos: B.srvs.length, de_ferias_hoje: fer, de_folga_hoje: fol, ferias_que_comecam_em_30_dias: ps.filter(r => r.inicio >= h && r.inicio <= em).length, delas_sem_autorizacao: aut.length,
        em_ferias_hoje_sem_autorizacao: ps.filter(r => r.situacao === 'prevista' && r.inicio <= h && r.fim >= h).length, solicitacoes_pendentes: sol, conflitos_de_ferias_futuros: feriasConflitos({ escopo: 'futuro' }).conflitos.length,
        saldo_de_folga_negativo: negF, saldo_de_horas_negativo: negH, categorias_criticas_descobertas_em_30_dias: cob.length },
      grupos: { quadro_por_setor: grupo(conta(B.srvs, setorDe), 'Servidores') },
      colunas: PES.concat([['inicio', 'Início'], ['fim', 'Fim'], ['situacao', 'Situação']]),
      linhas: aut.sort((r, q) => r.inicio.localeCompare(q.inicio)).map(r => Object.assign(pes(r.s), { inicio: br(r.inicio), fim: br(r.fim), situacao: 'sem autorização' })), obs: ['As linhas são as férias que começam em até 30 dias sem autorização.'] };
  };

  // ===================== execução de uma ferramenta =====================
  let _sync = null; // hora da última sincronização com a nuvem
  const carimbo = () => (_sync || new Date()).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) + (_sync ? '' : ' (cópia deste navegador)');

  /** Roda a ferramenta e devolve só o que pode ir ao modelo: códigos, nunca nomes. */
  AIA.executar = function (nome, args, estado) {
    args = args && typeof args === 'object' ? args : {};
    try {
      if (nome === 'mostrar_tabela' || nome === 'mostrar_grafico') {
        const c = estado.consultas[args.consulta];
        if (!c) throw new ErroConsulta('Consulta ' + args.consulta + ' não existe. Disponíveis: ' + (Object.keys(estado.consultas).join(', ') || 'nenhuma') + '.');
        const base = { titulo: AIA.decodificar(String(args.titulo || c.titulo).slice(0, 140)), fonte: c.fonte, periodo: c.periodo };
        if (nome === 'mostrar_tabela') {
          if (!c.linhas.length) throw new ErroConsulta('Essa consulta não tem linhas.');
          estado.blocos.push(Object.assign(base, { tipo: 'tabela', colunas: c.colunas, linhas: c.linhas.slice(0, 500).map(l => c.colunas.map(k => l[k[0]] == null ? '' : l[k[0]])) }));
        } else {
          const g = Object.prototype.hasOwnProperty.call(c.grupos, args.grupo) ? c.grupos[args.grupo] : null;
          if (!g) throw new ErroConsulta('Agrupamento inexistente. Disponíveis: ' + (Object.keys(c.grupos).join(', ') || 'nenhum') + '.');
          if (!g.rotulos.length) throw new ErroConsulta('Esse agrupamento está vazio.');
          estado.blocos.push(Object.assign(base, { tipo: 'grafico', formato: args.tipo === 'linha' ? 'linha' : 'barras', rotulos: g.rotulos, series: g.series }));
        }
        return { ok: true, aviso: 'Já exibido ao usuário.' };
      }
      if (!Object.prototype.hasOwnProperty.call(F, nome)) throw new ErroConsulta('Ferramenta desconhecida.');
      const r = F[nome](args);
      const id = 'C' + (Object.keys(estado.consultas).length + 1);
      estado.consultas[id] = r;
      estado.fontes.push({ titulo: r.titulo, fonte: r.fonte, periodo: r.periodo, filtros: r.filtros, em: carimbo() });
      const chaves = r.colunas.map(c => c[0]);
      const linhas = r.linhas.slice(0, MAX_LINHAS_IA).map(l => {
        const o = {};
        chaves.forEach(k => {
          if (k === 'nome') { o.servidor = B.codDe[l.srv] || '?'; return; }
          if (k === 'nome2') { o.servidor2 = B.codDe[l.srv2] || '?'; return; }
          o[k] = typeof l[k] === 'string' && k === 'ausentes' ? AIA.codificarLista(l[k]) : l[k];
        });
        return o;
      });
      const grupos = {}; Object.keys(r.grupos).forEach(g => { const x = r.grupos[g]; const o = {}; x.rotulos.forEach((t, i) => { o[t] = x.series.length === 1 ? x.series[0].valores[i] : Object.fromEntries(x.series.map(s => [s.nome, s.valores[i]])); }); grupos[g] = o; });
      return { consulta: id, fonte: r.fonte, periodo: r.periodo, filtros: r.filtros.map(f => { const s = B.srvs.find(x => x.nome === f); return s ? B.codDe[s.id] : f; }), dados_de: carimbo(), totais: r.totais, grupos: grupos,
        total_de_linhas: r.linhas.length, linhas: linhas, linhas_omitidas: Math.max(0, r.linhas.length - linhas.length), observacoes: r.obs || [] };
    } catch (err) {
      if (!(err instanceof ErroConsulta)) console.error('Atlas IA, ferramenta', nome, err);
      return { erro: err instanceof ErroConsulta ? err.message : 'Não foi possível fazer esta consulta.' };
    }
  };
  // "Fulano; Beltrana" -> códigos (comparação pelo nome completo)
  AIA.codificarLista = (t) => t.split('; ').map(n => { const s = B.srvs.find(x => x.nome === n); return s ? B.codDe[s.id] : 'servidor'; }).join('; ');

  // ===================== conversa =====================
  let msgs = [];            // [{id, papel:'user'|'ia', texto, blocos, fontes, util}]
  let conversaId = null, conversas = [], cfg = null, uso = null, ocupada = false, pedidoAtual = 0;

  async function chamar(corpo) {
    const s = (await supabaseClient.auth.getSession()).data.session;
    if (!s) throw new Error('Sua sessão expirou. Entre de novo no Atlas.');
    let r;
    try {
      r = await fetch(SB_URL + '/functions/v1/' + FUNCAO, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + s.access_token }, body: JSON.stringify(corpo) });
    } catch (err) { throw new Error('Sem conexão com a Atlas IA. O restante do sistema continua funcionando.'); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { const x = new Error(d.erro || 'A Atlas IA não respondeu (código ' + r.status + ').'); x.codigo = d.codigo; throw x; }
    return d;
  }

  /** Uma pergunta completa: envia, executa as consultas pedidas e devolve a resposta final. */
  AIA.conversar = async function (texto, anteriores, pagina, aviso, enviar) {
    AIA.prepararBase();
    const estado = { consultas: {}, blocos: [], fontes: [] };
    const conteudos = anteriores.slice(-8).map(m => ({ role: m.papel === 'ia' ? 'model' : 'user', parts: [{ text: AIA.codificar(m.texto).slice(0, 6000) }] }));
    while (conteudos.length && conteudos[0].role !== 'user') conteudos.shift();
    conteudos.push({ role: 'user', parts: [{ text: AIA.codificar(texto) }] });
    for (let v = 0; v < MAX_VOLTAS; v++) {
      const d = await (enviar || chamar)({ acao: 'conversar', conteudos: conteudos, pagina: pagina || '' });
      if (d.uso) uso = d.uso;
      const partes = d.conteudo.parts, pedidos = partes.filter(p => p.functionCall);
      if (!pedidos.length) {
        const t = partes.filter(p => p.text && !p.thought).map(p => p.text).join('').trim();
        return { texto: AIA.decodificar(t) || 'Não consegui montar uma resposta. Tente reformular a pergunta.', blocos: estado.blocos, fontes: estado.fontes };
      }
      conteudos.push({ role: 'model', parts: partes });
      if (aviso) aviso(pedidos.map(p => p.functionCall.name));
      conteudos.push({ role: 'user', parts: pedidos.map(p => ({ functionResponse: Object.assign({ name: p.functionCall.name, response: AIA.executar(p.functionCall.name, p.functionCall.args, estado) }, p.functionCall.id ? { id: p.functionCall.id } : {}) })) });
    }
    throw new Error('A pergunta exigiu consultas demais. Tente dividi-la em partes.');
  };

  // ===================== histórico na nuvem =====================
  async function carregarConversas() {
    const { data, error } = await supabaseClient.from('ai_conversations').select('id,titulo,atualizado_em').order('atualizado_em', { ascending: false }).limit(60);
    if (!error) { conversas = data || []; desenharLista(); }
  }
  async function guardar(pergunta, resposta) {
    if (cfg && cfg.historico === false) return;
    try {
      if (!conversaId) {
        const { data, error } = await supabaseClient.from('ai_conversations').insert({ titulo: pergunta.texto.replace(/\s+/g, ' ').slice(0, 80) }).select('id').single();
        if (error) throw error; conversaId = data.id;
      } else await supabaseClient.from('ai_conversations').update({ atualizado_em: new Date().toISOString() }).eq('id', conversaId);
      const t0 = Date.now();
      const { data, error } = await supabaseClient.from('ai_messages').insert([
        { conversa_id: conversaId, papel: 'user', texto: pergunta.texto, consultas: {}, criado_em: new Date(t0 - 1).toISOString() },
        { conversa_id: conversaId, papel: 'ia', texto: resposta.texto.slice(0, 39000), consultas: { blocos: resposta.blocos, fontes: resposta.fontes }, criado_em: new Date(t0).toISOString() }
      ]).select('id,papel');
      if (error) throw error;
      const r = data.find(x => x.papel === 'ia'); if (r) resposta.id = r.id;
      carregarConversas();
    } catch (err) { console.warn('Atlas IA: conversa não guardada.', err.message || err); }
  }

  // ===================== tela =====================
  const $ = (id) => document.getElementById(id);
  const ATALHOS = [
    ['Quem está fora hoje?', 'Quem está de férias ou de folga hoje, por unidade?'],
    ['Férias sem autorização', 'Quais férias começam nos próximos 30 dias e ainda não têm autorização?'],
    ['Unidades com risco', 'Quais unidades podem ficar descobertas nos próximos 60 dias e por quê?'],
    ['Horas extras', 'Compare as horas geradas e as pagas nos últimos 6 meses, por mês, com gráfico.'],
    ['Conflitos de férias', 'Quais são os conflitos de férias mais graves e o que você sugere?'],
    ['Saldos negativos', 'Quem está com saldo de folgas ou de horas negativo?']
  ];
  const NOME_CONSULTA = { resumo_geral: 'o panorama geral', consultar_servidores: 'os servidores', consultar_saldos: 'os saldos', consultar_ferias: 'as férias', consultar_folgas: 'as folgas', consultar_banco_horas: 'o banco de horas', consultar_ausencias: 'as ausências', analisar_cobertura: 'a cobertura das unidades', verificar_conflitos: 'os conflitos de férias', consultar_solicitacoes: 'as solicitações', simular_ferias: 'a simulação', consultar_normas: 'as regras', mostrar_tabela: 'a tabela', mostrar_grafico: 'o gráfico' };

  AIA.formatar = function (texto) {
    const linha = (t) => t.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/`([^`\n]+)`/g, '<code>$1</code>');
    const out = []; let lista = '';
    const fechar = () => { if (lista) { out.push('</' + lista + '>'); lista = ''; } };
    e(texto).split('\n').forEach(l => {
      const t = l.trim(); let m;
      if ((m = /^[-*•]\s+(.*)$/.exec(t))) { if (lista !== 'ul') { fechar(); out.push('<ul>'); lista = 'ul'; } out.push('<li>' + linha(m[1]) + '</li>'); }
      else if ((m = /^(\d+)[.)]\s+(.*)$/.exec(t))) { if (lista !== 'ol') { fechar(); out.push('<ol start="' + m[1] + '">'); lista = 'ol'; } out.push('<li>' + linha(m[2]) + '</li>'); }
      else { if (t || lista !== 'ol') { if (t) fechar(); } if ((m = /^#{1,4}\s+(.*)$/.exec(t))) out.push('<h4>' + linha(m[1]) + '</h4>'); else if (t) out.push('<p>' + linha(t) + '</p>'); }
    });
    fechar();
    return out.join('');
  };

  function montar() {
    const raiz = $('aia-raiz'); if (!raiz || raiz.dataset.pronta) return;
    raiz.dataset.pronta = '1';
    raiz.innerHTML =
      '<aside class="aia-lado" id="aia-lado"><button type="button" class="aia-nova" onclick="AIA.nova()"><i class="fa-solid fa-plus"></i> Nova conversa</button><div class="aia-lado-tit">Suas conversas</div><div id="aia-lista" class="aia-lista"></div></aside>' +
      '<div class="aia-chat" id="aia-chat"><div class="aia-topo"><button type="button" class="aia-ico aia-so-cel" onclick="AIA.alternarLista()" aria-label="Ver conversas"><i class="fa-solid fa-clock-rotate-left"></i></button><div class="aia-marca"><span class="aia-selo"><i class="fa-solid fa-wand-magic-sparkles"></i></span><div><strong>Atlas IA</strong><small id="aia-contexto"></small></div></div><span id="aia-uso" class="aia-uso"></span><button type="button" class="aia-ico aia-so-gaveta" onclick="AIA.nova()" aria-label="Nova conversa"><i class="fa-solid fa-plus"></i></button><button type="button" class="aia-ico aia-so-gaveta" onclick="AIA.fecharGaveta()" aria-label="Fechar"><i class="fa-solid fa-xmark"></i></button></div>' +
      '<div class="aia-msgs" id="aia-msgs" aria-live="polite"></div>' +
      '<form class="aia-entrada" onsubmit="event.preventDefault();AIA.enviar()"><textarea id="aia-texto" rows="1" maxlength="3000" placeholder="Pergunte à Atlas IA" aria-label="Sua pergunta"></textarea><button type="button" class="aia-ico" id="aia-voz" onclick="AIA.voz()" aria-label="Ditar a pergunta" hidden><i class="fa-solid fa-microphone"></i></button><button type="submit" class="aia-enviar" id="aia-enviar" aria-label="Enviar"><i class="fa-solid fa-arrow-up"></i></button></form>' +
      '<div class="aia-rodape">A IA consulta e sugere; quem decide é o gestor. Os nomes dos servidores do cadastro viram códigos antes do envio. Não digite CPF nem dados de saúde.</div></div>';
    const t = $('aia-texto');
    t.addEventListener('input', () => { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 160) + 'px'; });
    t.addEventListener('keydown', ev => { if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); AIA.enviar(); } });
    if (window.SpeechRecognition || window.webkitSpeechRecognition) $('aia-voz').hidden = false;
    desenhar();
    iniciar();
  }
  let _iniciada = false;
  async function iniciar() {
    if (_iniciada) return; _iniciada = true;
    try {
      const { data } = await supabaseClient.from('ai_settings').select('*').eq('id', 1).maybeSingle(); cfg = data || null;
      const s = await chamar({ acao: 'status' });
      if (!s.pronta) aviso('A Atlas IA está instalada, mas falta o administrador cadastrar a chave do Gemini no Supabase (segredo GEMINI_API_KEY). As ferramentas prontas continuam funcionando.');
      carregarConversas();
    } catch (err) { _iniciada = false; aviso(err.message); }
  }
  function aviso(t) { const m = $('aia-msgs'); if (!m) return; let a = $('aia-aviso'); if (!a) { a = document.createElement('div'); a.id = 'aia-aviso'; a.className = 'aia-aviso'; m.parentNode.insertBefore(a, m); } a.textContent = t; }

  function desenharLista() {
    const l = $('aia-lista'); if (!l) return;
    l.innerHTML = conversas.length ? conversas.map(c => '<div class="aia-item' + (c.id === conversaId ? ' ativa' : '') + '"><button type="button" onclick="AIA.abrir(\'' + e(c.id) + '\')" title="' + e(c.titulo) + '">' + e(c.titulo) + '<small>' + new Date(c.atualizado_em).toLocaleDateString('pt-BR') + '</small></button><button type="button" class="aia-ico" onclick="AIA.excluir(\'' + e(c.id) + '\')" aria-label="Excluir conversa"><i class="fa-solid fa-trash"></i></button></div>').join('')
      : '<p class="aia-vazio">' + (cfg && cfg.historico === false ? 'O histórico está desligado nas configurações.' : 'As conversas que você fizer aparecem aqui. Só você vê as suas.') + '</p>';
  }

  function htmlBloco(b, i, j) {
    const cab = '<div class="aia-bloco-cab"><strong>' + e(b.titulo) + '</strong><small>' + e(b.periodo) + '</small>';
    if (b.tipo === 'tabela') return '<div class="aia-bloco">' + cab + '<button type="button" class="aia-mini" onclick="AIA.csv(' + i + ',' + j + ')">Baixar planilha (CSV)</button></div><div class="aia-rolar"><table><thead><tr>' + b.colunas.map(c => '<th>' + e(c[1]) + '</th>').join('') + '</tr></thead><tbody>' +
      b.linhas.map(l => '<tr>' + l.map(v => '<td' + (typeof v === 'number' ? ' class="num"' : '') + '>' + e(typeof v === 'number' ? v.toLocaleString('pt-BR') : v) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div></div>';
    return '<div class="aia-bloco">' + cab + '</div><div class="aia-graf" style="height:' + (b.formato === 'barras' && b.rotulos.length > 5 ? Math.min(90 + b.rotulos.length * 26 * b.series.length, 560) : 260) + 'px"><canvas id="aia-g-' + i + '-' + j + '" role="img" aria-label="' + e(b.titulo + ': ' + b.rotulos.slice(0, 20).map((r, k) => r + ' ' + b.series.map(s => s.valores[k]).join('/')).join('; ')) + '"></canvas></div></div>';
  }
  const graficos = [];
  function desenharGraficos() {
    graficos.splice(0).forEach(g => g.destroy());
    if (typeof Chart === 'undefined') return;
    const css = getComputedStyle(document.documentElement), tx = css.getPropertyValue('--text').trim() || '#1e293b', bd = css.getPropertyValue('--border-mid').trim() || 'rgba(0,0,0,.12)';
    const cor = ['#11768c', '#2fa36f', '#c98a1b'];
    msgs.forEach((m, i) => (m.blocos || []).forEach((b, j) => {
      const el = $('aia-g-' + i + '-' + j); if (!el) return;
      const deitado = b.formato === 'barras' && b.rotulos.length > 5;
      const val = { beginAtZero: true, grid: { color: bd }, ticks: { color: tx, precision: 0 }, border: { display: false } }, cat = { grid: { display: false }, ticks: { color: tx, autoSkip: !deitado } };
      graficos.push(new Chart(el, { type: b.formato === 'linha' ? 'line' : 'bar',
        data: { labels: b.rotulos, datasets: b.series.map((s, k) => ({ label: s.nome, data: s.valores, backgroundColor: cor[k % 3], borderColor: cor[k % 3], borderWidth: b.formato === 'linha' ? 2 : 0, borderRadius: 4, maxBarThickness: 34, tension: 0, pointRadius: 3 })) },
        options: { responsive: true, maintainAspectRatio: false, animation: false, indexAxis: deitado ? 'y' : 'x', plugins: { legend: { display: b.series.length > 1, labels: { color: tx, boxWidth: 12 } } }, scales: deitado ? { x: val, y: cat } : { y: val, x: cat } } }));
    }));
  }

  function desenhar(pensando) {
    const m = $('aia-msgs'); if (!m) return;
    if (!msgs.length) {
      m.innerHTML = '<div class="aia-inicio"><h3>Como posso ajudar hoje?</h3><p>Consulto férias, folgas, horas, cobertura e solicitações direto nos dados do Atlas.</p><div class="aia-atalhos">' + ATALHOS.map((a, i) => '<button type="button" onclick="AIA.atalho(' + i + ')"><strong>' + e(a[0]) + '</strong><span>' + e(a[1]) + '</span></button>').join('') + '</div></div>';
    } else {
      m.innerHTML = msgs.map((x, i) => x.papel === 'user' ? '<div class="aia-user">' + e(x.texto) + '</div>'
        : '<div class="aia-ia"><div class="aia-txt">' + AIA.formatar(x.texto) + '</div>' + (x.blocos || []).map((b, j) => htmlBloco(b, i, j)).join('') +
          (x.fontes && x.fontes.length ? '<details class="aia-fontes"><summary>Dados consultados (' + x.fontes.length + ')</summary><ul>' + x.fontes.map(f => '<li><strong>' + e(f.titulo) + '</strong>: ' + e(f.fonte) + '. Período: ' + e(f.periodo) + (f.filtros.length ? '. Filtros: ' + e(f.filtros.join(', ')) : '') + '. Dados de ' + e(f.em) + '.</li>').join('') + '</ul></details>' : '') +
          '<div class="aia-acoes"><button type="button" class="aia-mini" onclick="AIA.copiar(' + i + ')">Copiar</button><button type="button" class="aia-mini" onclick="AIA.imprimir(' + i + ')">Imprimir ou salvar PDF</button>' +
          (x.id ? '<button type="button" class="aia-mini' + (x.util === true ? ' sim' : '') + '" onclick="AIA.avaliar(' + i + ',true)" aria-label="Resposta útil"><i class="fa-solid fa-thumbs-up"></i></button><button type="button" class="aia-mini' + (x.util === false ? ' sim' : '') + '" onclick="AIA.avaliar(' + i + ',false)" aria-label="Resposta não ajudou"><i class="fa-solid fa-thumbs-down"></i></button>' : '') + '</div></div>').join('') +
        (pensando ? '<div class="aia-pensando" id="aia-pensando"><span></span>' + e(pensando) + '</div>' : '');
      desenharGraficos();
      const ult = m.lastElementChild; if (ult) m.scrollTop = pensando ? m.scrollHeight : Math.max(0, ult.offsetTop - m.offsetTop - 70);
    }
    const u = $('aia-uso'); if (u) u.textContent = uso ? uso.usadas + ' de ' + uso.limite + ' chamadas hoje' : '';
    const b = $('aia-enviar'); if (b) b.disabled = ocupada;
  }

  function telaAtual() { const p = document.querySelector('.tab-panel.active'), t = p && $('tab-' + p.id.replace('panel-', '')); const l = t && t.querySelector('.tab-label'); return l ? l.textContent.trim() : ''; }

  AIA.atalho = (i) => { $('aia-texto').value = ATALHOS[i][1]; AIA.enviar(); };
  AIA.enviar = async function () {
    const campo = $('aia-texto'), texto = campo.value.trim();
    if (ocupada || !texto) return;
    const vez = ++pedidoAtual, anteriores = msgs.slice(), p = { papel: 'user', texto: texto };
    msgs.push(p); campo.value = ''; campo.style.height = 'auto'; ocupada = true; desenhar('Pensando...');
    try {
      const r = await AIA.conversar(texto, anteriores, telaAtual(), nomes => { const el = $('aia-pensando'); if (el && vez === pedidoAtual) el.lastChild.textContent = 'Consultando ' + Array.from(new Set(nomes.map(n => NOME_CONSULTA[n] || 'os dados'))).join(', ') + '...'; });
      if (vez !== pedidoAtual) return; // a pessoa trocou de conversa no meio
      const resp = Object.assign({ papel: 'ia' }, r); msgs.push(resp);
      await guardar(p, resp);
      if (vez !== pedidoAtual) return;
      const a = $('aia-aviso'); if (a) a.remove();
    } catch (err) {
      if (vez !== pedidoAtual) return;
      console.error(err); msgs = anteriores; campo.value = texto; aviso(err.message || 'Não foi possível responder.');
    } finally { if (vez === pedidoAtual) { ocupada = false; desenhar(); } }
  };
  function soltar() { pedidoAtual++; ocupada = false; }
  AIA.nova = function () { soltar(); msgs = []; conversaId = null; const a = $('aia-aviso'); if (a) a.remove(); desenhar(); desenharLista(); $('aia-lado').classList.remove('aberta'); $('aia-texto').focus(); };
  AIA.abrir = async function (id) {
    soltar();
    const { data, error } = await supabaseClient.from('ai_messages').select('id,papel,texto,consultas,ai_feedback(util)').eq('conversa_id', id).order('criado_em');
    if (error) return toast('Não foi possível abrir a conversa.', 'error');
    conversaId = id;
    msgs = data.map(x => { const c = x.consultas || {}, f = Array.isArray(x.ai_feedback) ? x.ai_feedback[0] : x.ai_feedback; return { id: x.id, papel: x.papel, texto: x.texto, blocos: c.blocos || [], fontes: c.fontes || [], util: f ? f.util : undefined }; });
    $('aia-lado').classList.remove('aberta'); desenhar(); desenharLista();
  };
  AIA.excluir = async function (id) {
    if (!confirm('Excluir esta conversa? Não dá para desfazer.')) return;
    const { error } = await supabaseClient.from('ai_conversations').delete().eq('id', id);
    if (error) return toast('Não foi possível excluir.', 'error');
    if (id === conversaId) AIA.nova(); carregarConversas();
  };
  AIA.avaliar = async function (i, util) {
    const m = msgs[i]; const { error } = await supabaseClient.from('ai_feedback').upsert({ mensagem_id: m.id, util: util });
    if (error) return toast('Não foi possível registrar a avaliação.', 'error');
    m.util = util; const b = document.querySelectorAll('#aia-msgs > div')[i].querySelectorAll('.aia-acoes .aia-mini'); b[2].classList.toggle('sim', util); b[3].classList.toggle('sim', !util);
  };
  AIA.alternarLista = () => $('aia-lado').classList.toggle('aberta');

  // ---------- exportação ----------
  const celula = (v) => { let t = typeof v === 'number' ? String(v).replace('.', ',') : String(v == null ? '' : v); if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
  AIA.gerarCsv = (b) => '\ufeff' + [b.colunas.map(c => c[1])].concat(b.linhas).map(l => l.map(celula).join(';')).join('\r\n');
  AIA.csv = function (i, j) {
    const b = msgs[i].blocos[j], a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([AIA.gerarCsv(b)], { type: 'text/csv;charset=utf-8' }));
    a.download = (norm(b.titulo).toLowerCase().replace(/ /g, '-') || 'atlas-ia') + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  AIA.copiar = function (i) { const t = msgs[i].texto + (msgs[i].blocos || []).filter(b => b.tipo === 'tabela').map(b => '\n\n' + b.titulo + '\n' + [b.colunas.map(c => c[1])].concat(b.linhas).map(l => l.join('\t')).join('\n')).join(''); navigator.clipboard.writeText(t).then(() => toast('Copiado!', 'success'), () => toast('Não foi possível copiar.', 'error')); };
  AIA.imprimir = function (i) {
    const m = msgs[i], w = window.open('', '_blank'); if (!w) return toast('Permita pop-ups para imprimir.', 'warning');
    const blocos = (m.blocos || []).map((b, j) => { if (b.tipo === 'tabela') return htmlBloco(b, i, j).replace(/<button.*?<\/button>/g, ''); const c = $('aia-g-' + i + '-' + j); return '<h4>' + e(b.titulo) + '</h4>' + (c ? '<img src="' + c.toDataURL() + '" style="max-width:100%">' : ''); }).join('');
    w.document.write('<html lang="pt-BR"><head><title>Atlas IA</title><style>body{font:13px/1.5 Arial,sans-serif;max-width:900px;margin:28px auto;padding:0 20px;color:#111}h2{font-size:17px;color:#0e5a6b}h4{margin:16px 0 4px}.q{background:#eef5f6;padding:8px 12px;font-weight:bold}table{border-collapse:collapse;width:100%;font-size:11px;margin:6px 0 14px}th,td{border:1px solid #bbb;padding:4px 6px;text-align:left}th{background:#eef5f6}tr{page-break-inside:avoid}small{color:#555}</style></head><body><h2>Atlas IA — Coordenação da Atenção Primária à Saúde de Itacarambi</h2><p class="q">' + e((msgs[i - 1] || {}).texto || '') + '</p>' + AIA.formatar(m.texto) + blocos +
      '<p><small>Fontes: ' + ((m.fontes || []).map(f => e(f.titulo + ' (' + f.fonte + '; ' + f.periodo + (f.filtros.length ? '; ' + f.filtros.join(', ') : '') + '; dados de ' + f.em + ')')).join(' · ') || 'nenhuma consulta ao sistema') + '.<br>Texto gerado com apoio de inteligência artificial em ' + new Date().toLocaleString('pt-BR') + '. Confira antes de decidir.</small></p></body></html>');
    w.document.close(); w.focus(); setTimeout(() => w.print(), 250);
  };
  AIA.voz = function () {
    const R = window.SpeechRecognition || window.webkitSpeechRecognition, r = new R(), b = $('aia-voz');
    r.lang = 'pt-BR'; b.classList.add('ouvindo');
    r.onresult = ev => { const t = $('aia-texto'); t.value = (t.value + ' ' + ev.results[0][0].transcript).trim(); t.dispatchEvent(new Event('input')); t.focus(); };
    r.onerror = () => toast('Não consegui ouvir. Confira a permissão do microfone.', 'warning'); r.onend = () => b.classList.remove('ouvindo'); r.start();
  };

  // ---------- abas da Central e configurações ----------
  AIA.aba = function (qual) {
    ['conversa', 'ferramentas', 'config'].forEach(a => { const p = $('aia-aba-' + a), b = $('aia-bt-' + a); if (p) p.hidden = a !== qual; if (b) { b.classList.toggle('ativa', a === qual); b.setAttribute('aria-selected', a === qual); } });
    if (qual === 'config') desenharConfig();
  };
  async function desenharConfig() {
    const c = $('aia-aba-config'); c.innerHTML = '<p class="aia-vazio">Carregando...</p>';
    const desde = new Date(Date.now() - 30 * 86400000).toISOString();
    const [a, u] = await Promise.all([supabaseClient.from('ai_settings').select('*').eq('id', 1).maybeSingle(), supabaseClient.from('ai_usage').select('usuario_id,situacao,tokens_entrada,tokens_saida').gte('criado_em', desde).order('id', { ascending: false }).limit(1000)]);
    if (a.error || !a.data) { c.innerHTML = '<p class="aia-vazio">Não foi possível carregar as configurações.</p>'; return; }
    cfg = a.data; const o = (v, t) => '<option value="' + v + '"' + (cfg.modo === v ? ' selected' : '') + '>' + t + '</option>', por = {};
    (u.data || []).forEach(x => { const p = por[x.usuario_id] || (por[x.usuario_id] = [0, 0, 0, 0]); p[0]++; if (x.situacao === 'erro') p[1]++; p[2] += x.tokens_entrada; p[3] += x.tokens_saida; });
    const nome = id => { const g = (DB.gestores() || []).find(x => x.id === id); return g ? g.nome : id; }, f = v => v.toLocaleString('pt-BR');
    c.innerHTML = '<div class="aia-cfg"><h3>Configurações da Atlas IA</h3><label class="aia-chk"><input type="checkbox" id="aia-c-ativo"' + (cfg.ativo ? ' checked' : '') + '> Atlas IA ligada</label><label class="aia-chk"><input type="checkbox" id="aia-c-hist"' + (cfg.historico ? ' checked' : '') + '> Guardar o histórico de conversas</label><div class="aia-cfg-grade"><div class="field"><label for="aia-c-modo">Escolha do modelo</label><select id="aia-c-modo">' + o('automatico', 'Automática (recomendado)') + o('economico', 'Sempre o econômico') + o('avancado', 'Sempre o avançado') + '</select></div><div class="field"><label for="aia-c-lu">Chamadas por pessoa, por dia</label><input type="number" id="aia-c-lu" min="0" max="5000" value="' + cfg.limite_usuario_dia + '"></div><div class="field"><label for="aia-c-lt">Chamadas no total, por dia</label><input type="number" id="aia-c-lt" min="0" max="20000" value="' + cfg.limite_total_dia + '"></div><div class="field"><label for="aia-c-me">Modelo econômico</label><input id="aia-c-me" value="' + e(cfg.modelo_economico) + '"></div><div class="field"><label for="aia-c-ma">Modelo avançado</label><input id="aia-c-ma" value="' + e(cfg.modelo_avancado) + '"></div></div><p class="aia-vazio">Cada pergunta usa em geral de 2 a 4 chamadas. Alterar registros e enviar mensagens não são possíveis pela Atlas IA nesta versão.</p><button type="button" class="btn btn-primary" onclick="AIA.salvarConfig()">Salvar</button></div>' +
      '<div class="aia-cfg"><h3>Consumo dos últimos 30 dias</h3>' + (Object.keys(por).length ? '<div class="aia-rolar"><table><thead><tr><th>Pessoa</th><th>Chamadas</th><th>Com erro</th><th>Tokens enviados</th><th>Tokens recebidos</th></tr></thead><tbody>' + Object.keys(por).sort((x, y) => por[y][0] - por[x][0]).map(k => '<tr><td>' + e(nome(k)) + '</td>' + por[k].map(v => '<td class="num">' + f(v) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>' + ((u.data || []).length >= 1000 ? '<p class="aia-vazio">Mostrando as 1.000 chamadas mais recentes.</p>' : '') : '<p class="aia-vazio">Nenhum uso ainda.</p>') + '</div>';
  }
  AIA.salvarConfig = async function () {
    const s = JSON.parse(sessionStorage.getItem('ferias_sessao') || '{}'), num = id => Math.max(0, Math.floor(Number($(id).value) || 0));
    const n = { ativo: $('aia-c-ativo').checked, historico: $('aia-c-hist').checked, modo: $('aia-c-modo').value, limite_usuario_dia: num('aia-c-lu'), limite_total_dia: num('aia-c-lt'), modelo_economico: $('aia-c-me').value.trim(), modelo_avancado: $('aia-c-ma').value.trim(), atualizado_em: new Date().toISOString(), atualizado_por: s.nome || '' };
    if (!/^[a-z0-9.-]+$/.test(n.modelo_economico) || !/^[a-z0-9.-]+$/.test(n.modelo_avancado)) return toast('Nome de modelo inválido.', 'warning');
    const { data, error } = await supabaseClient.from('ai_settings').update(n).eq('id', 1).select('id');
    if (error || !data || !data.length) return toast('Não foi possível salvar. Só o administrador pode mudar.', 'error');
    cfg = Object.assign(cfg || {}, n); toast('Configurações salvas.', 'success');
  };

  // ---------- botão flutuante e gaveta ----------
  function podeUsar() { let s = {}; try { s = JSON.parse(sessionStorage.getItem('ferias_sessao') || '{}'); } catch (x) { /* sem sessão */ } const b = $('tab-iagestao'); return (s.role === 'admin' || s.role === 'gestor') && !!b && b.style.display !== 'none' ? s : null; }
  AIA.abrirGaveta = function () {
    montar(); $('aia-gaveta-corpo').appendChild($('aia-chat')); $('aia-gaveta').classList.add('aberta'); $('aia-fab').hidden = true;
    const t = telaAtual(); $('aia-contexto').textContent = t ? 'Você está em ' + t : ''; desenhar(ocupada ? 'Pensando...' : ''); $('aia-texto').focus();
  };
  AIA.fecharGaveta = function () { devolver(); atualizarFab(); const f = $('aia-fab'); if (f && !f.hidden) f.focus(); };
  function devolver() { const g = $('aia-gaveta'); if (g && g.classList.contains('aberta')) { g.classList.remove('aberta'); $('aia-raiz').appendChild($('aia-chat')); } const c = $('aia-contexto'); if (c) c.textContent = 'Consulta os dados do Atlas em tempo real'; }
  function atualizarFab() {
    const f = $('aia-fab'); if (!f) return; const s = podeUsar(), p = $('panel-iagestao');
    if (!s) devolver();
    f.hidden = !s || (p && p.classList.contains('active')) || $('aia-gaveta').classList.contains('aberta');
    const c = $('aia-bt-config'); if (c) c.hidden = !(s && s.role === 'admin');
  }

  function ligar() {
    const f = document.createElement('div');
    f.innerHTML = '<button type="button" id="aia-fab" class="aia-fab" hidden onclick="AIA.abrirGaveta()"><i class="fa-solid fa-wand-magic-sparkles"></i><span>Atlas IA</span></button><div id="aia-gaveta" class="aia-gaveta" role="dialog" aria-label="Atlas IA"><div id="aia-gaveta-corpo"></div></div>';
    while (f.firstChild) document.body.appendChild(f.firstChild);
    document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && $('aia-gaveta').classList.contains('aberta')) AIA.fecharGaveta(); });
    const st = window.showTab; if (typeof st === 'function') window.showTab = function (t) { const r = st.apply(this, arguments); if (t === 'iagestao') { devolver(); montar(); desenhar(ocupada ? 'Pensando...' : ''); } atualizarFab(); return r; };
    const sy = window.syncComSupabase; if (typeof sy === 'function') window.syncComSupabase = async function () { const r = await sy.apply(this, arguments); if (r) _sync = new Date(); return r; };
    // Atalhos antigos ("Perguntar à IA" na ficha, parecer nas Solicitações) abrem as ferramentas prontas
    const ia = window.iaAbrir; if (typeof ia === 'function') window.iaAbrir = function () { AIA.aba('ferramentas'); return ia.apply(this, arguments); };
    setInterval(atualizarFab, 2000); atualizarFab();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ligar); else ligar();
})();
