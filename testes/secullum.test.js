const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = import('../supabase/functions/atlas-secullum/regras.mjs');
const ctx = { window: {} }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'secullum.js'), 'utf8'), ctx);
const SEC = ctx.window.SEC;

test('cruza por CPF, depois PIS, e nunca liga documento repetido', async () => {
  const { indice } = await R;
  const f = indice([{ id: 'a', cpf: '012.345.678-90', pis: '1' }, { id: 'b', cpf: '', pis: '120.00000.00-1' }, { id: 'c', cpf: '11122233344' }, { id: 'd', cpf: '11122233344' }]);
  assert.strictEqual(f('1234567890', ''), 'a');
  assert.strictEqual(f(null, '12000000001'), 'b');
  assert.strictEqual(f('11122233344', ''), null);
  assert.strictEqual(f('', ''), null);
  assert.strictEqual(f('99999999999', ''), null);
});
test('batidas: aceita os dois formatos da API e descarta quem não é do Atlas', async () => {
  const { batidas, indice } = await R;
  const f = indice([{ id: 'a', cpf: '01234567890' }]);
  const r = batidas([
    { Id: '10', FuncionarioCpf: '012.345.678-90', Data: '2026-12-01T00:00:00', Hora: '07:02', Tipo: '0', Origem: '1' },
    { id: 11, funcionarioCpf: '01234567890', data: '01/12/2026', hora: '1899-12-30T11:00:00', tipo: 1, origem: 2 },
    { id: 12, funcionarioCpf: '55555555555', data: '2026-12-01', hora: '08:00' },
    { id: 13, funcionarioCpf: '01234567890', data: '2026-12-01', hora: '' }], f);
  assert.deepStrictEqual(r.linhas.map(x => [x.id, x.data, x.hora, x.origem]), [[10, '2026-12-01', '07:02', 1], [11, '2026-12-01', '11:00', 2]]);
  assert.strictEqual(r.semServidor, 1); assert.strictEqual(r.ignoradas, 1);
});
test('vínculo ativo vale mais que o demitido; motivo do afastamento não é guardado', async () => {
  const { vinculos, afastamentos, indice } = await R;
  const f = indice([{ id: 'a', cpf: '01234567890' }]);
  const v = vinculos([{ Cpf: '01234567890', Demissao: '2020-01-01T00:00:00' }, { Cpf: '01234567890', Demissao: null, Departamento: { Descricao: 'APS' } }], f);
  assert.deepStrictEqual(v, [{ srvId: 'a', horario: null, departamento: 'APS', funcao: '', demissao: null }]);
  const a = afastamentos([{ Cpf: '01234567890', Inicio: '2026-12-01T00:00:00', Fim: '2026-12-05T00:00:00', Motivo: 'sigiloso', JustificativaNome: 'ATEST' }], f);
  assert.ok(!JSON.stringify(a).includes('sigiloso')); assert.strictEqual(a[0].fim, '2026-12-05');
});
test('período de até 31 dias', async () => {
  const { periodoOk } = await R;
  assert.ok(periodoOk('2026-12-01', '2026-12-31'));
  assert.ok(!periodoOk('2026-12-01', '2027-01-01'));
  assert.ok(!periodoOk('2026-02-01', '2026-02-30'));
  assert.ok(!periodoOk('2026-12-10', '2026-12-01'));
});
test('soma do dia: pares, dia incompleto e batida desconsiderada', () => {
  const b = (data, hora, tipo) => ({ data, hora, tipo: tipo || 0 });
  const r = SEC.porDia([b('2026-12-01', '13:00'), b('2026-12-01', '07:00'), b('2026-12-01', '11:00'), b('2026-12-01', '17:05'), b('2026-12-01', '07:01', 3), b('2026-12-02', '07:00')]);
  assert.strictEqual(r[0].minutos, 485); assert.strictEqual(SEC.fmtMin(485), '8h05');
  assert.ok(r[1].incompleto); assert.strictEqual(r[1].minutos, 0);
  assert.strictEqual(SEC.limitesMes('2028-02').fim, '2028-02-29');
});
test('a função só consulta o Secullum', () => {
  const t = fs.readFileSync(path.join(__dirname, '..', 'supabase/functions/atlas-secullum/index.ts'), 'utf8');
  assert.strictEqual((t.match(/method: "POST"/g) || []).length, 0); // o POST do login fica em entrar.ts
  assert.ok(!/method: "(DELETE|PUT|PATCH)"/.test(t));
});
test('horários: semanal é avaliado; escala, noturno e semana incompleta não', async () => {
  const { horarios, vinculos, indice, hojeBrasilia } = await R;
  const sem = (x) => [0, 1, 2, 3, 4, 5, 6].map(d => Object.assign({ DiaSemana: d }, d < 5 ? x : {}));
  const h = horarios([{ Id: 9, Numero: 5, Descricao: 'HORARIO PADRAO', Dias: sem({ Entrada1: '07:00', Saida1: '11:00', Entrada2: '13:00', Saida2: '17:00' }) },
    { Id: 2, Numero: 3, Descricao: 'DIURNO 12X36 DIAS PARES', Dias: sem({ Entrada1: '07:00', Saida1: '19:00' }) },
    { Id: 3, Numero: 8, Descricao: 'X', Dias: sem({ Entrada1: '19:00', Saida1: '07:00' }) }, { Id: 4, Numero: 9, Descricao: 'Y', Dias: [] }]);
  assert.deepStrictEqual(h.map(x => x.escala), [false, true, true, true]);
  assert.deepStrictEqual(h[0].dias[0], { e1: 420, s1: 660, e2: 780, s2: 1020, livre: false });
  assert.strictEqual(h[0].dias[6].e1, null);
  const f = indice([{ id: 'a', cpf: '01234567890' }]);
  assert.strictEqual(vinculos([{ Cpf: '01234567890', HorarioId: 9 }], f, h)[0].horario, 5);
  assert.strictEqual(vinculos([{ Cpf: '01234567890', Horario: { Numero: 3 } }], f, h)[0].horario, 3);
  assert.strictEqual(hojeBrasilia(new Date('2026-12-23T02:30:00Z')), '2026-12-22');
});
