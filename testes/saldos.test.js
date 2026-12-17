// Testes automáticos dos cálculos de saldo do Atlas Saúde.
// Rodar:  node --test testes/
// Rodam sozinhos no GitHub a cada atualização (.github/workflows/testes.yml).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const RAIZ = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const emDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };

// Carrega os módulos de saldo/cobertura com um "banco" falso
function carregar(dados) {
  const db = Object.assign({ servidores: [], programacoes: [], folgas: [], config: {} }, dados);
  const ctx = {
    console, setTimeout: () => 0, setInterval: () => 0,
    document: { readyState: 'complete', getElementById: () => null, addEventListener() {}, createElement: () => ({ style: {} }) },
    DB: {
      servidores: () => db.servidores, programacoes: () => db.programacoes, folgas: () => db.folgas,
      config: () => db.config, saveConfig: async (c) => { db.config = c; }, saveProgramacoes: async (p) => { db.programacoes = p; },
      autorizacoes: () => [], saveAutorizacao: async () => {}, saveLog: () => {}
    },
    toastMsg: () => {}, confirm: () => true
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  ['ferias-saldo.js', 'ferias-saldo-rh.js', 'cobertura.js'].forEach((f) => vm.runInContext(ler(f), ctx, { filename: f }));
  return { FS: ctx.FS, COB: ctx.COB, db };
}

const baseRH = (itens, dataBase) => ({ feriasSaldoRH: { dataBase: dataBase || '2026-09-28', itens } });

// ---------------- fracionamento ----------------
test('divisões de férias permitidas', () => {
  const { FS } = carregar();
  assert.ok(FS.combinacaoOk([30]));
  assert.ok(FS.combinacaoOk([15, 15]));
  assert.ok(FS.combinacaoOk([10, 10, 10]));
  assert.ok(FS.combinacaoOk([20, 10]));
  assert.ok(FS.combinacaoOk([10]));
  assert.ok(!FS.combinacaoOk([15, 10]));
  assert.ok(!FS.combinacaoOk([25]));
  assert.deepStrictEqual(Array.from(FS.proximasPermitidas([10])), [10, 20]);
  assert.deepStrictEqual(Array.from(FS.proximasPermitidas([15])), [15]);
});

test('normaliza o período de referência', () => {
  const { FS } = carregar();
  assert.strictEqual(FS.normRef('2024-2025'), '2024/2025');
  assert.strictEqual(FS.normRef('24/25'), '2024/2025');
  assert.strictEqual(FS.normRef(' 2024 / 2025 '), '2024/2025');
});

// ---------------- saldo por período ----------------
test('saldo do período desconta só parcelas autorizadas', () => {
  const { FS } = carregar({
    servidores: [{ id: 's', admissao: '2015-01-22' }],
    programacoes: [
      { id: 'a', srvId: 's', tipo: 'anual', periodo: '2024/2025', inicio: emDias(-40), fim: emDias(-31), autorizado: true },
      { id: 'b', srvId: 's', tipo: 'anual', periodo: '2024/2025', inicio: emDias(60), fim: emDias(69) }
    ]
  });
  const g = FS.resumo('s').find((x) => x.ref === '2024/2025');
  assert.strictEqual(g.gozado, 10);
  assert.strictEqual(g.previsto, 10);
  assert.strictEqual(g.saldo, 20);
});

test('"voltou antes" devolve os dias ao saldo', async () => {
  const fim = emDias(-71);
  const { FS, db } = carregar({
    servidores: [{ id: 's' }],
    programacoes: [{ id: 'a', srvId: 's', tipo: 'anual', periodo: '2024/2025', inicio: emDias(-100), fim, autorizado: true }]
  });
  assert.strictEqual(FS.resumo('s')[0].saldo, 0);
  await FS.ajustarFim('a', emDias(-91));
  assert.strictEqual(FS.resumo('s')[0].saldo, 20);
  assert.match(db.programacoes[0].obs, /20 dia\(s\) devolvido/);
});

// ---------------- saldo do RH ----------------
test('saldo do RH: meses x 30, menos autorizado depois da data-base', () => {
  const { FS } = carregar({
    servidores: [{ id: 's', admissao: '2015-03-10' }],
    config: baseRH({ s: { reg: 2, prem: 3 } }),
    programacoes: [
      { id: 'a', srvId: 's', tipo: 'anual', inicio: '2026-08-01', fim: '2026-08-30', autorizado: true }, // antes da base: não conta
      { id: 'b', srvId: 's', tipo: 'anual', inicio: '2026-10-05', fim: '2026-10-19', autorizado: true }  // 15 dias
    ]
  });
  const t = FS.saldoTotal('s', 'anual', null, '2026-12-01');
  assert.strictEqual(t.inicial, 60);
  assert.strictEqual(t.usado, 15);
  assert.strictEqual(t.saldo, 45);
});

test('férias regulamentares: +30 a cada aniversário de admissão após a planilha', () => {
  const { FS } = carregar({ servidores: [{ id: 's', admissao: '2016-12-30' }], config: baseRH({ s: { reg: 0, prem: 0 } }) });
  assert.strictEqual(FS.saldoTotal('s', 'anual', null, '2026-12-29').saldo, 0);
  assert.strictEqual(FS.saldoTotal('s', 'anual', null, '2026-12-30').saldo, 30);
  assert.strictEqual(FS.saldoTotal('s', 'anual', null, '2027-12-30').saldo, 60);
});

test('férias-prêmio: +90 a cada 5 anos (e pode ser desligado)', () => {
  const { FS, db } = carregar({ servidores: [{ id: 's', admissao: '2016-11-01' }], config: baseRH({ s: { reg: 0, prem: 1 } }) });
  const t = FS.saldoTotal('s', 'premio', null, '2026-12-01');
  assert.strictEqual(t.saldo, 30 + 90);
  assert.strictEqual(t.proximo, '2031-11-01');
  db.config.feriasPremioAuto = false;
  assert.strictEqual(FS.saldoTotal('s', 'premio', null, '2026-12-01').saldo, 30);
});

test('29/02 vira 28/02 em ano não bissexto', () => {
  const { FS } = carregar();
  assert.deepStrictEqual(Array.from(FS.aniversariosAdmissao('2016-02-29', '2026-01-01', '2027-12-31')), ['2026-02-28', '2027-02-28']);
});

test('sem saldo no início das férias é apontado na linha do tempo', () => {
  const { FS } = carregar({
    servidores: [{ id: 's', admissao: '2015-01-27' }],
    config: baseRH({ s: { reg: 0, prem: 0 } }, '2026-09-28'),
    programacoes: [{ id: 'a', srvId: 's', tipo: 'anual', inicio: emDias(25), fim: emDias(54), autorizado: true }]
  });
  const l = FS.saldoNaLinhaDoTempo('s', 'anual');
  assert.ok(l.saldo <= 0);
});

// ---------------- cobertura ----------------
test('cobertura: categoria sem ninguém e metade fora', () => {
  const seg = (() => { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); return iso(d); })(); // próxima segunda
  const { COB } = carregar({
    servidores: [
      { id: 'e1', setor: 'UBS A', cargo: 'ENFERMEIRO (A) APS' },
      { id: 't1', setor: 'UBS A', cargo: 'TECNICO DE ENFERMAGEM' }, { id: 't2', setor: 'UBS A', cargo: 'Técnico de Enfermagem' },
      { id: 'n1', setor: 'UBS A', cargo: 'NUTRICIONISTA' }
    ],
    programacoes: [{ id: 'p', srvId: 'e1', inicio: seg, fim: seg, autorizado: true }],
    folgas: [{ srvId: 't1', tipo: 'debito', dataItems: [{ data: seg, peso: 1 }] }, { srvId: 'n1', tipo: 'debito', data: seg }]
  });
  assert.strictEqual(COB.categoria('MEDICO CLINICO GERAL APS'), 'Médico(a)');
  const r = COB.analisar(seg, seg, {});
  const enf = r.find((x) => x.categoria === 'Enfermeiro(a)');
  const tec = r.find((x) => x.categoria === 'Técnico/aux. de enfermagem');
  assert.strictEqual(enf.nivel, 'descoberta');
  assert.strictEqual(tec.nivel, 'atencao');
  assert.ok(!r.some((x) => /Nutricionista/i.test(x.categoria)), 'cargo de uma pessoa só (não crítico) não alerta');
  assert.strictEqual(COB.verificarNovoAfastamento('t2', [seg]).filter((x) => x.nivel === 'descoberta').length, 1);
});
