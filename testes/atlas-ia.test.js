// Testes da Atlas IA 2.0, com dados FICTÍCIOS.  Rodar:  node --test testes/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const RAIZ = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const emDias = (n) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() + n); return iso(d); };
const J = (x) => JSON.parse(JSON.stringify(x)); // objetos criados em outro contexto

const SRV = [
  { id: 'a1', nome: 'JOANA TESTE DA SILVA', matricula: '9001', setor: 'UBS MARIA DAS FLORES', cargo: 'Enfermeira', vinculo: 'efetivo', admissao: '2015-03-10', cpf: '111.222.333-44' },
  { id: 'a2', nome: 'MARIA EXEMPLO SOUZA', matricula: '9002', setor: 'UBS MARIA DAS FLORES', cargo: 'Enfermeira', vinculo: 'efetivo', admissao: '2016-05-01' },
  { id: 'a3', nome: 'CARLOS FICTICIO DIAS', matricula: '9003', setor: 'AMBULATORIO', cargo: 'Motorista', vinculo: 'contratado', admissao: '2024-01-01' },
  { id: 'a4', nome: 'CARLOS MODELO NUNES', matricula: '9004', setor: 'AMBULATORIO', cargo: 'Vigia', vinculo: 'efetivo', admissao: '2018-01-01' }
];
function carregar(dados, acessiveis) {
  const db = Object.assign({ servidores: SRV, programacoes: [], folgas: [], bancoHoras: [], solicitacoes: [], config: {} }, dados);
  const ctx = { console, setTimeout: () => 0, setInterval: () => 0, MESES_PT: ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'],
    document: { readyState: 'loading', getElementById: () => null, addEventListener() {}, querySelector: () => null },
    DB: { servidores: () => db.servidores, programacoes: () => db.programacoes, folgas: () => db.folgas, bancoHoras: () => db.bancoHoras, solicitacoes: () => db.solicitacoes, config: () => db.config, gestores: () => [] },
    getServidoresAcessiveis: () => acessiveis || db.servidores };
  ctx.getProgramacoesAcessiveis = () => { const ids = new Set(ctx.getServidoresAcessiveis().map(s => s.id)); return db.programacoes.filter(p => ids.has(p.srvId)); };
  ctx.window = ctx; vm.createContext(ctx);
  ['ferias-saldo.js', 'ferias-saldo-rh.js', 'cobertura.js', 'ferias.js', 'atlas-ia.js'].forEach(f => vm.runInContext(ler(f), ctx, { filename: f }));
  ctx.AIA.prepararBase();
  return ctx;
}
const novo = () => ({ consultas: {}, blocos: [], fontes: [] });

test('nomes e matrículas viram códigos, e voltam a nomes', () => {
  const { AIA } = carregar();
  assert.equal(AIA.codificar('Qual o saldo da Joana Teste da Silva?'), 'Qual o saldo da S001?');
  assert.equal(AIA.codificar('joana silva pode sair em janeiro?'), 'S001 pode sair em janeiro?');
  assert.equal(AIA.codificar('E a matrícula 9002?'), 'E a S002?');
  assert.equal(AIA.codificar('férias do Carlos'), 'férias do (S003 ou S004)');
  assert.equal(AIA.decodificar('S001 e S002'), 'JOANA TESTE DA SILVA e MARIA EXEMPLO SOUZA');
});
test('nome de unidade e palavra comum não viram pessoa', () => {
  const { AIA } = carregar();
  assert.equal(AIA.codificar('cobertura da UBS Maria das Flores em 15 dias'), 'cobertura da UBS Maria das Flores em 15 dias');
  assert.equal(AIA.codificar('Maria Souza da UBS Maria das Flores'), 'S002 da UBS Maria das Flores');
});
test('nada pessoal sai para o modelo em nenhuma ferramenta', () => {
  const ctx = carregar({
    programacoes: [{ id: 'p1', srvId: 'a1', tipo: 'anual', inicio: emDias(10), fim: emDias(24) }, { id: 'p2', srvId: 'a2', tipo: 'anual', inicio: emDias(12), fim: emDias(26), autorizado: true }],
    folgas: [{ id: 'f1', srvId: 'a1', tipo: 'debito', qtd: 1, motivo: 'motivo pessoal sigiloso', dataItems: [{ data: emDias(0), peso: 1 }] }],
    bancoHoras: [{ srvId: 'a3', ano: new Date().getFullYear(), mes: new Date().getMonth(), horasGeradas: 10, horasPagas: 4, obs: 'obs sigilosa' }],
    solicitacoes: [{ id: 's1', srvId: 'a1', srvNome: 'JOANA TESTE DA SILVA', tipo: 'folga', status: 'pendente', obs: 'obs sigilosa', recebidoEm: emDias(-5), dataItems: [{ data: emDias(3) }] }],
    config: { feriasSaldoRH: { dataBase: '2026-01-01', itens: { a1: { reg: 2, prem: 3 }, a2: { reg: 1, prem: 0 } } }, prazosDecreto: { decreto: 'Decreto X', folgaDiasUteis: 3, feriasAnualDias: 30, feriasPremioDias: 60 } }
  });
  const args = { inicio: emDias(-3), fim: emDias(40), tipo: 'ferias', servidor: undefined };
  Object.keys(ctx.AIA.ferramentas).forEach(n => {
    const a = n === 'simular_ferias' ? { servidor: 'S001', inicio: emDias(12), dias: 15 } : n === 'consultar_folgas' || n === 'verificar_conflitos' || n === 'consultar_solicitacoes' ? { inicio: args.inicio, fim: args.fim } : args;
    const r = ctx.AIA.executar(n, a, novo()), t = JSON.stringify(r);
    assert.ok(!r.erro, n + ': ' + r.erro);
    assert.ok(!/JOANA|SOUZA|FICTICIO|MODELO|9001|9002|111\.222|sigilos/i.test(t), n + ' deixou escapar dado pessoal: ' + t);
  });
  const r = ctx.AIA.executar('consultar_servidores', { servidor: 'S001' }, novo());
  assert.ok(!/JOANA/.test(JSON.stringify(r.filtros)));
});
test('saldo da conversa é igual ao do Painel de Saldos', () => {
  const ctx = carregar({ programacoes: [{ id: 'p1', srvId: 'a1', tipo: 'anual', inicio: '2026-06-01', fim: '2026-06-15', autorizado: true }], config: { feriasSaldoRH: { dataBase: '2026-01-01', itens: { a1: { reg: 2, prem: 0 } } } } });
  const r = ctx.AIA.executar('consultar_saldos', { tipo: 'ferias', servidor: 'S001' }, novo());
  assert.equal(r.linhas[0].saldo, ctx.FS.saldoTotal('a1', 'anual').saldo);
});
test('folgas e horas somam certo, inclusive meio período e mês de 0 a 11', () => {
  const ctx = carregar({ folgas: [{ srvId: 'a1', tipo: 'credito', qtd: 2, data: '2026-03-01' }, { srvId: 'a1', tipo: 'debito', qtd: 1.5, dataItems: [{ data: '2026-03-10', peso: 1 }, { data: '2026-04-02', peso: 0.5 }] }],
    bancoHoras: [{ srvId: 'a1', ano: 2026, mes: 0, horasGeradas: 8, horasPagas: 2 }, { srvId: 'a1', ano: 2025, mes: 11, horasGeradas: 5, horasPagas: 0 }] });
  const f = ctx.AIA.executar('consultar_folgas', { inicio: '2026-03-01', fim: '2026-03-31' }, novo());
  assert.equal(f.totais.dias_creditados, 2); assert.equal(f.totais.dias_usados_ou_marcados, 1);
  assert.equal(ctx.AIA.executar('consultar_saldos', { tipo: 'folgas' }, novo()).totais.soma, 0.5);
  const h = ctx.AIA.executar('consultar_banco_horas', { mes_inicio: '2026-01', mes_fim: '2026-01' }, novo());
  assert.equal(h.totais.horas_geradas, 8); assert.equal(h.totais.horas_pagas_ou_compensadas, 2);
});
test('gestor só alcança os setores dele', () => {
  const ctx = carregar({ programacoes: [{ id: 'p', srvId: 'a4', tipo: 'anual', inicio: emDias(1), fim: emDias(15) }] }, SRV.slice(0, 2));
  assert.equal(ctx.AIA.executar('consultar_servidores', {}, novo()).totais.servidores, 2);
  assert.equal(ctx.AIA.executar('consultar_ferias', {}, novo()).totais.periodos, 0);
  assert.equal(ctx.AIA.executar('consultar_ausencias', { inicio: emDias(0), fim: emDias(20) }, novo()).totais.pessoas_fora, 0);
  assert.match(ctx.AIA.executar('consultar_servidores', { setor: 'AMBULATORIO' }, novo()).erro, /não encontrado/);
  assert.match(ctx.AIA.executar('consultar_saldos', { tipo: 'folgas', servidor: 'S004' }, novo()).erro, /não encontrado/);
});
test('simulação avisa cobertura, recusa contratado e não grava', () => {
  const progs = [{ id: 'p2', srvId: 'a2', tipo: 'anual', inicio: emDias(40), fim: emDias(54), autorizado: true }];
  const ctx = carregar({ programacoes: progs }); const antes = JSON.stringify(progs);
  const r = ctx.AIA.executar('simular_ferias', { servidor: 'S001', inicio: emDias(40), dias: 15 }, novo());
  assert.equal(r.totais.colegas_de_ferias_no_periodo, 1); assert.match(r.totais.alerta_de_cobertura, /DESCOBERTA/);
  assert.match(ctx.AIA.executar('simular_ferias', { servidor: 'S003', inicio: emDias(40), dias: 15 }, novo()).erro, /contratado/);
  assert.equal(JSON.stringify(progs), antes);
});
test('entradas inválidas viram aviso, não erro', () => {
  const { AIA } = carregar();
  [['consultar_ferias', { inicio: '2026-02-31' }], ['consultar_ausencias', { inicio: '2026-01-10', fim: '2026-01-01' }], ['consultar_banco_horas', { mes_inicio: '2026-13' }], ['constructor', {}], ['mostrar_tabela', { consulta: 'C9' }], ['consultar_saldos', { tipo: 'ferias' }]]
    .forEach(([n, a]) => assert.ok(AIA.executar(n, a, novo()).erro, n));
});
test('tabela e gráfico usam os números da consulta', () => {
  const { AIA } = carregar(); const st = novo();
  AIA.executar('consultar_servidores', {}, st);
  assert.ok(AIA.executar('mostrar_grafico', { consulta: 'C1', grupo: 'por_setor', tipo: 'barras', titulo: 'Quadro' }, st).ok);
  assert.ok(AIA.executar('mostrar_tabela', { consulta: 'C1', titulo: 'Lista com S001' }, st).ok);
  assert.deepEqual(J(st.blocos[0].series[0].valores), [2, 2]);
  assert.equal(st.blocos[1].linhas.length, 4); assert.equal(st.blocos[1].titulo, 'Lista com JOANA TESTE DA SILVA');
  assert.match(AIA.gerarCsv({ colunas: [['a', 'A']], linhas: [['=1+1'], [2.5], ['a"b']] }), /"'=1\+1"\r\n"2,5"\r\n"a""b"/);
});
test('conversa completa: pede consulta, recebe códigos e devolve nomes', async () => {
  const { AIA } = carregar(); const enviados = [];
  const r = await AIA.conversar('Onde trabalha a Joana Silva?', [{ papel: 'user', texto: 'oi Maria Souza' }, { papel: 'ia', texto: 'Olá' }], 'Servidores', null, async c => {
    enviados.push(JSON.stringify(c));
    return enviados.length === 1 ? { conteudo: { role: 'model', parts: [{ functionCall: { name: 'consultar_servidores', args: { servidor: 'S001' } }, thoughtSignature: 'abc' }] } }
      : { conteudo: { role: 'model', parts: [{ text: 'pensando', thought: true }, { text: '**S001** está na UBS.' }] } };
  });
  assert.equal(r.texto, '**JOANA TESTE DA SILVA** está na UBS.'); assert.equal(r.fontes.length, 1);
  assert.ok(enviados.every(x => !/joana|souza/i.test(x))); assert.ok(enviados[1].includes('thoughtSignature'));
});
test('texto da IA não injeta HTML', () => {
  const { AIA } = carregar();
  assert.ok(!/<img|<script/.test(AIA.formatar('<img src=x onerror=alert(1)> **<script>**')));
});
test('ferramentas do servidor e do navegador são as mesmas', () => {
  const { AIA } = carregar(); const ts = ler('supabase/functions/atlas-ia/index.ts');
  const doServidor = Array.from(ts.matchAll(/^ {2}fn\("([a-z_]+)"/gm)).map(m => m[1]).sort();
  assert.deepEqual(doServidor, Object.keys(AIA.ferramentas).concat(['mostrar_tabela', 'mostrar_grafico']).sort());
});
test('férias que começam não se misturam com as em andamento', () => {
  const { AIA } = carregar({ programacoes: [{ id: 'p1', srvId: 'a1', tipo: 'anual', inicio: emDias(-5), fim: emDias(9) }, { id: 'p2', srvId: 'a2', tipo: 'anual', inicio: emDias(5), fim: emDias(19) }] });
  const p = { inicio: emDias(0), fim: emDias(30) };
  assert.equal(AIA.executar('consultar_ferias', p, novo()).totais.periodos, 2);
  const r = AIA.executar('consultar_ferias', { ...p, criterio: 'comecam' }, novo());
  assert.equal(r.totais.periodos, 1); assert.equal(r.linhas[0].servidor, 'S002');
});
test('"últimos N meses" conta N meses com o atual', () => {
  const d = new Date(), bancoHoras = Array.from({ length: 10 }, (_, i) => { const m = new Date(d.getFullYear(), d.getMonth() - i, 1); return { srvId: 'a1', ano: m.getFullYear(), mes: m.getMonth(), horasGeradas: 1, horasPagas: 0 }; });
  const { AIA } = carregar({ bancoHoras });
  [6, 3].forEach(n => assert.equal(AIA.executar('consultar_banco_horas', { ultimos_meses: n, mes_inicio: '2020-01' }, novo()).totais.horas_geradas, n));
  assert.equal(AIA.executar('consultar_banco_horas', {}, novo()).totais.horas_geradas, 6);
});
