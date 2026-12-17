/* =====================================================================
   SALDO ACUMULADO INFORMADO PELO RH
   ---------------------------------------------------------------------
   O RH envia uma planilha com quantos MESES de férias regulamentares e
   de férias-prêmio cada servidor tem acumulados numa data (data-base).
   Aqui ela é importada e guardada na configuração do sistema (chave
   "feriasSaldoRH", na nuvem). A partir daí:

     saldo atual = meses do RH × 30 dias
                   − dias das parcelas AUTORIZADAS com início na
                     data-base ou depois

   Assim, cada autorização emitida vai abatendo do saldo do RH. Quando o
   RH mandar uma planilha nova, é só importar de novo (com a nova data).
===================================================================== */
(function () {
  'use strict';
  const FS = window.FS || (window.FS = {});
  const CHAVE = 'feriasSaldoRH';

  const e = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dataLocal = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  const fd = (s) => { const d = dataLocal(s); return d ? d.toLocaleDateString('pt-BR') : '—'; };
  const isoHoje = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const toast = (m, t, d) => { if (typeof toastMsg === 'function') toastMsg(m, t || 'info', d); };
  const norm = (t) => String(t || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const normMat = (m) => String(m == null ? '' : m).trim().replace(/\.0+$/, '').replace(/^0+(?=\d)/, '').toUpperCase();

  // ---------- leitura da base ----------
  FS.baseRH = function () {
    let v = (DB.config() || {})[CHAVE];
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (err) { v = null; } }
    return v && v.itens && v.dataBase ? v : null;
  };

  // Soma automática das férias-prêmio por quinquênio (padrão: ligada; chave "feriasPremioAuto" = false desliga)
  FS.premioAutomatico = function () {
    const v = (DB.config() || {}).feriasPremioAuto;
    return !(v === false || v === 'false');
  };

  FS.definirPremioAuto = async function (ligado) {
    const cfg = DB.config();
    cfg.feriasPremioAuto = !!ligado;
    await DB.saveConfig(cfg);
    if (DB.saveLog) DB.saveLog('Férias', (ligado ? 'Ligou' : 'Desligou') + ' a soma automática das férias-prêmio por quinquênio', 'config', 'feriasPremioAuto');
    toast(ligado ? 'Férias-prêmio: +90 dias a cada 5 anos de admissão, somados automaticamente.' : 'Soma automática das férias-prêmio desligada (vale só a planilha do RH).', 'info', 6000);
    if (FS.atualizarTelas) FS.atualizarTelas();
  };

  // "1 mês e 15 dias" a partir de dias
  FS.fmtMeses = function (dias) {
    const neg = dias < 0; let d = Math.abs(dias);
    const m = Math.floor(d / 30); d = d % 30;
    const p = [];
    if (m) p.push(m + (m === 1 ? ' mês' : ' meses'));
    if (d || !m) p.push(d + (d === 1 ? ' dia' : ' dias'));
    return (neg ? '− ' : '') + p.join(' e ');
  };

  // Aniversários de admissão (datas ISO) depois de 'depois' e até 'ate' (inclusive).
  // Cada aniversário = mais um período aquisitivo completo = +30 dias de férias regulamentares.
  FS.aniversariosAdmissao = function (admissao, depois, ate) {
    const a = dataLocal(admissao), d0 = dataLocal(depois), d1 = dataLocal(ate);
    if (!a || !d0 || !d1) return [];
    const out = [];
    for (let ano = d0.getFullYear(); ano <= d1.getFullYear() + 1; ano++) {
      if (ano <= a.getFullYear()) continue;
      const dt = new Date(ano, a.getMonth(), a.getDate());
      if (dt.getMonth() !== a.getMonth()) dt.setDate(0); // 29/02 em ano não bissexto -> 28/02
      if (dt > d0 && dt <= d1) out.push(dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0'));
    }
    return out;
  };
  FS.proximoAniversario = function (admissao, apos) {
    const a = dataLocal(admissao), d = dataLocal(apos);
    if (!a || !d) return '';
    const l = FS.aniversariosAdmissao(admissao, apos, (d.getFullYear() + 1) + '-12-31');
    return l[0] || '';
  };

  /** Saldo total do servidor para o tipo ('anual' | 'premio'), ou null se o RH não informou.
   *  Férias regulamentares: soma +30 dias a cada aniversário de admissão depois da data-base
   *  da planilha, até a data 'ate' (padrão: hoje). Na autorização, use 'ate' = início das férias. */
  FS.saldoTotal = function (srvId, tipo, programacoes, ate) {
    const b = FS.baseRH(); if (!b) return null;
    const it = b.itens[srvId]; if (!it) return null;
    const meses = tipo === 'premio' ? it.prem : it.reg;
    if (meses == null || isNaN(meses)) return null;
    const inicial = Math.round(Number(meses) * 30);
    const hoje = isoHoje();
    const limite = ate && ate > hoje ? ate : hoje;
    let adquiridos = [], proximo = '', creditoUnit = 30;
    const srv = DB.servidores().find(s => s.id === srvId);
    if (srv && srv.admissao) {
      if (tipo === 'anual') {
        adquiridos = FS.aniversariosAdmissao(srv.admissao, b.dataBase, limite);
        proximo = FS.proximoAniversario(srv.admissao, limite);
      } else if (FS.premioAutomatico()) {
        // Férias-prêmio: a cada 5 anos de efetivo exercício (quinquênio), +90 dias
        creditoUnit = FS.direito('premio');
        const quinq = (d) => (Number(d.slice(0, 4)) - Number(String(srv.admissao).slice(0, 4))) % 5 === 0;
        adquiridos = FS.aniversariosAdmissao(srv.admissao, b.dataBase, limite).filter(quinq);
        proximo = FS.aniversariosAdmissao(srv.admissao, limite, (Number(limite.slice(0, 4)) + 6) + '-12-31').filter(quinq)[0] || '';
      }
    }
    const creditos = adquiridos.length * creditoUnit;
    const pars = FS.parcelas(srvId, programacoes).filter(p => p.tipo === tipo && p.inicio >= b.dataBase);
    const usado = pars.filter(p => p.situacao !== 'prevista').reduce((a, p) => a + p.dias, 0);
    const previsto = pars.filter(p => p.situacao === 'prevista').reduce((a, p) => a + p.dias, 0);
    const saldo = inicial + creditos - usado;
    return { meses: Number(meses), inicial, creditos, adquiridos, proximo, unidade: creditoUnit, total: inicial + creditos, usado, previsto, saldo,
      acumulado: tipo === 'anual' && saldo >= 60, dataBase: b.dataBase, parcelas: pars, ate: limite };
  };

  /** Saldo considerando os períodos que se completam até o início de CADA parcela futura:
   *  devolve o menor saldo ao longo do tempo (se ficar negativo em algum momento, faltou período). */
  FS.saldoNaLinhaDoTempo = function (srvId, tipo, programacoes) {
    const base = FS.saldoTotal(srvId, tipo, programacoes); if (!base) return null;
    const hoje = isoHoje();
    const futuras = base.parcelas.filter(p => p.situacao !== 'prevista' && p.inicio > hoje).map(p => p.inicio);
    let pior = null;
    [hoje].concat(futuras).forEach(d => {
      const t = FS.saldoTotal(srvId, tipo, programacoes, d);
      // no dia d contam só as parcelas que começam até d
      const usadoAte = t.parcelas.filter(p => p.situacao !== 'prevista' && p.inicio <= d).reduce((a, p) => a + p.dias, 0);
      const s = t.total - usadoAte;
      if (pior === null || s < pior.saldo) pior = { data: d, saldo: s };
    });
    return pior;
  };

  // ---------- importação ----------
  let _xlsx = null;
  function carregarXLSX() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (_xlsx) return _xlsx;
    _xlsx = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
      s.onload = () => window.XLSX ? res(window.XLSX) : rej(new Error('XLSX indisponível'));
      s.onerror = () => { _xlsx = null; rej(new Error('Falha ao carregar a biblioteca de Excel')); };
      document.head.appendChild(s);
    });
    return _xlsx;
  }

  /** Lê as linhas da planilha do RH. Retorna { linhas:[{mat,nome,setor,cargo,reg,prem,cont}], dataSugerida, aba } */
  FS.lerPlanilhaRH = function (X, buf) {
    const wb = X.read(buf, { type: 'array' });
    for (const nomeAba of wb.SheetNames) {
      const ws = wb.Sheets[nomeAba];
      const rows = X.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true });
      // acha o cabeçalho
      let h = -1, cMat = -1, cNome = -1, cSetor = -1, cCargo = -1, cReg = -1, cPrem = -1;
      for (let i = 0; i < Math.min(rows.length, 40) && h < 0; i++) {
        const r = rows[i].map(norm);
        const iMat = r.findIndex(x => x.startsWith('MATRICULA'));
        const iFer = r.findIndex(x => x.includes('FERIAS') && !x.includes('PREMIO'));
        if (iMat >= 0 && iFer >= 0) {
          h = i; cMat = iMat; cReg = iFer;
          cNome = r.findIndex(x => x === 'NOME' || x.startsWith('NOME'));
          cSetor = r.findIndex(x => x.startsWith('SETOR') || x.startsWith('LOTACAO'));
          cCargo = r.findIndex(x => x.startsWith('CARGO'));
          cPrem = r.findIndex(x => x.includes('PREMIO'));
        }
      }
      if (h < 0) continue;
      const num = (v) => { if (typeof v === 'number') return v; const t = String(v).trim().replace(',', '.'); return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null; };
      const linhas = [];
      for (let i = h + 1; i < rows.length; i++) {
        const r = rows[i];
        const mat = normMat(r[cMat]);
        const nome = cNome >= 0 ? String(r[cNome] || '').trim() : '';
        if (!mat || !nome || !/^\d/.test(mat)) continue;
        const vReg = r[cReg], vPrem = cPrem >= 0 ? r[cPrem] : '';
        const cont = /CONT/i.test(String(vReg)) || /CONT/i.test(String(vPrem));
        linhas.push({ mat, nome, setor: cSetor >= 0 ? String(r[cSetor] || '').trim() : '', cargo: cCargo >= 0 ? String(r[cCargo] || '').trim() : '',
          reg: num(vReg), prem: num(vPrem), cont });
      }
      let dataSugerida = '';
      const m = /(\d{2})[-_.\/](\d{2})[-_.\/](\d{4})/.exec(nomeAba);
      if (m) dataSugerida = m[3] + '-' + m[2] + '-' + m[1];
      return { linhas, dataSugerida, aba: nomeAba };
    }
    throw new Error('Não encontrei a tabela (coluna "Matrícula" e coluna de férias) na planilha.');
  };

  /** Casa as linhas com os servidores do sistema: por matrícula, depois por nome. */
  FS.casarLinhasRH = function (linhas) {
    const srvs = DB.servidores();
    const porMat = new Map(), porNome = new Map();
    srvs.forEach(s => { porMat.set(normMat(s.matricula), s); porNome.set(norm(s.nome), s); });
    const res = { ok: [], cont: [], semCadastro: [], semValor: [] };
    linhas.forEach(l => {
      if (l.cont) { res.cont.push(l); return; }
      let s = porMat.get(l.mat);
      let como = 'matrícula';
      if (s && norm(s.nome).split(' ')[0] !== norm(l.nome).split(' ')[0]) {
        // matrícula bate mas o nome não: confere pelo nome
        const s2 = porNome.get(norm(l.nome));
        if (s2) { s = s2; como = 'nome (matrícula diferente no sistema)'; }
        else como = 'matrícula (nome diferente: confira)';
      }
      if (!s) { s = porNome.get(norm(l.nome)); como = 'nome'; }
      if (!s) { res.semCadastro.push(l); return; }
      if (l.reg == null && l.prem == null) { res.semValor.push(l); return; }
      res.ok.push({ l, s, como });
    });
    return res;
  };

  let _previa = null;

  function garantirModal() {
    let m = document.getElementById('modal-fs-rh');
    if (m) return m;
    m = document.createElement('div');
    m.className = 'modal-bg'; m.id = 'modal-fs-rh';
    m.innerHTML = '<div class="modal" style="max-width:820px">' +
      '<h3>📥 Importar saldo de férias do RH</h3>' +
      '<p style="font-size:.8rem;color:var(--muted);margin:4px 0 14px">Planilha do RH com os <strong>meses</strong> de férias regulamentares e de férias-prêmio acumulados por servidor. ' +
      'O saldo de cada um passa a ser: meses × 30 dias, menos as parcelas autorizadas com início a partir da data-base.</p>' +
      '<div class="form-row cols-2" style="align-items:flex-end">' +
      '<div class="field"><label>Arquivo (.xls ou .xlsx) *</label><input type="file" id="fs-rh-arquivo" accept=".xls,.xlsx,.ods" onchange="FS.lerArquivoRH(this)"></div>' +
      '<div class="field"><label>Data-base da planilha *</label><input type="date" id="fs-rh-data" onchange="FS.renderPreviaRH()"></div>' +
      '</div>' +
      '<label style="display:flex;gap:8px;align-items:center;font-size:.8rem;margin:4px 0 12px"><input type="checkbox" id="fs-rh-cadastro" checked> Atualizar também "Férias acumuladas" (regulam./prêmio) no cadastro de cada servidor</label>' +
      '<div id="fs-rh-previa"></div>' +
      '<div class="modal-footer"><button class="btn btn-ghost" onclick="fecharModal(\'modal-fs-rh\')">Cancelar</button>' +
      '<button class="btn btn-primary" id="fs-rh-confirmar" disabled onclick="FS.confirmarImportacaoRH()">✅ Importar saldos</button></div></div>';
    m.addEventListener('click', ev => { if (ev.target === m) m.classList.remove('open'); });
    document.body.appendChild(m);
    return m;
  }

  FS.abrirImportacaoRH = function () {
    _previa = null;
    const m = garantirModal();
    m.querySelector('#fs-rh-arquivo').value = '';
    const b = FS.baseRH();
    m.querySelector('#fs-rh-previa').innerHTML = b
      ? '<div class="mx-note" style="font-size:.78rem">Base atual: planilha de <strong>' + fd(b.dataBase) + '</strong>' + (b.arquivo ? ' (' + e(b.arquivo) + ')' : '') + ', ' + Object.keys(b.itens).length + ' servidores, importada em ' + (b.importadoEm ? new Date(b.importadoEm).toLocaleDateString('pt-BR') : '—') + (b.importadoPor ? ' por ' + e(b.importadoPor) : '') + '. Importar uma nova substitui essa base.</div>'
      : '';
    m.querySelector('#fs-rh-confirmar').disabled = true;
    m.classList.add('open');
  };

  FS.lerArquivoRH = async function (input) {
    const f = input.files && input.files[0]; if (!f) return;
    const box = document.getElementById('fs-rh-previa');
    box.innerHTML = '<p style="color:var(--muted)">Lendo a planilha…</p>';
    try {
      const X = await carregarXLSX();
      const buf = await f.arrayBuffer();
      const lido = FS.lerPlanilhaRH(X, buf);
      _previa = { arquivo: f.name, aba: lido.aba, linhas: lido.linhas, casado: FS.casarLinhasRH(lido.linhas) };
      const dt = document.getElementById('fs-rh-data');
      if (lido.dataSugerida) dt.value = lido.dataSugerida;
      else if (!dt.value) dt.value = isoHoje();
      FS.renderPreviaRH();
    } catch (err) {
      console.error(err);
      _previa = null;
      box.innerHTML = '<div class="mx-note warn">Não consegui ler a planilha: ' + e(err.message || err) + '</div>';
      document.getElementById('fs-rh-confirmar').disabled = true;
    }
  };

  FS.renderPreviaRH = function () {
    const box = document.getElementById('fs-rh-previa');
    if (!_previa || !box) return;
    const c = _previa.casado;
    const dataBase = document.getElementById('fs-rh-data').value;
    const totReg = c.ok.reduce((a, x) => a + (x.l.reg || 0), 0), totPrem = c.ok.reduce((a, x) => a + (x.l.prem || 0), 0);
    const alerta = c.ok.filter(x => x.como !== 'matrícula');
    let html = '<div class="mx-kpis" style="margin-bottom:10px">' +
      '<div class="mx-kpi ok"><div class="mx-kpi-val">' + c.ok.length + '</div><div class="mx-kpi-lbl">Servidores encontrados</div></div>' +
      '<div class="mx-kpi"><div class="mx-kpi-val">' + totReg + '</div><div class="mx-kpi-lbl">Meses de férias regulam.</div></div>' +
      '<div class="mx-kpi"><div class="mx-kpi-val">' + totPrem + '</div><div class="mx-kpi-lbl">Meses de férias-prêmio</div></div>' +
      '<div class="mx-kpi"><div class="mx-kpi-val">' + c.cont.length + '</div><div class="mx-kpi-lbl">Contratados (ignorados)</div></div>' +
      '<div class="mx-kpi ' + (c.semCadastro.length ? 'bad' : '') + '"><div class="mx-kpi-val">' + c.semCadastro.length + '</div><div class="mx-kpi-lbl">Não achados no sistema</div></div></div>';
    if (c.semCadastro.length) html += '<div class="mx-note warn" style="font-size:.78rem">Não encontrei no cadastro do Atlas (nem por matrícula nem por nome):' +
      '<div style="margin-top:6px;display:flex;flex-direction:column;gap:4px">' + c.semCadastro.map((l, i) =>
        '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span>' + e(l.nome) + ' · mat. ' + e(l.mat) + (l.setor ? ' · ' + e(l.setor) : '') + (l.cargo ? ' · ' + e(l.cargo) : '') + '</span>' +
        '<button class="btn btn-ghost btn-sm" onclick="FS.cadastrarDaPlanilha(' + i + ')">➕ Cadastrar no Atlas</button></div>').join('') + '</div>' +
      (c.semCadastro.length > 1 ? '<button class="btn btn-primary btn-sm" style="margin-top:8px" onclick="FS.cadastrarDaPlanilha(-1)">➕ Cadastrar todos (' + c.semCadastro.length + ')</button>' : '') +
      '<div style="margin-top:6px">Depois de cadastrar, complete a <strong>data de admissão</strong>, o nascimento e o telefone em Servidores: a admissão é usada para somar os novos períodos de férias.</div></div>';
    if (alerta.length) html += '<div class="mx-note warn" style="font-size:.78rem">Confira: ' + alerta.map(x => e(x.l.nome) + ' → ' + e(x.s.nome) + ' (por ' + e(x.como) + ')').join('; ') + '.</div>';
    if (!dataBase) html += '<div class="mx-note warn" style="font-size:.78rem">Informe a data-base da planilha.</div>';
    html += '<div class="table-wrap" style="max-height:320px;overflow:auto"><table style="font-size:.78rem"><thead><tr><th>Mat.</th><th>Servidor (planilha → sistema)</th><th class="mx-num">Regulam. (meses)</th><th class="mx-num">Prêmio (meses)</th><th class="mx-num">Saldo em dias</th></tr></thead><tbody>' +
      c.ok.map(x => '<tr><td>' + e(x.l.mat) + '</td><td>' + e(x.l.nome) + (norm(x.l.nome) !== norm(x.s.nome) ? '<div style="font-size:.7rem;color:var(--muted)">→ ' + e(x.s.nome) + '</div>' : '') + '</td>' +
        '<td class="mx-num">' + (x.l.reg == null ? '—' : x.l.reg) + '</td><td class="mx-num">' + (x.l.prem == null ? '—' : x.l.prem) + '</td>' +
        '<td class="mx-num">' + ((x.l.reg || 0) * 30) + ' + ' + ((x.l.prem || 0) * 30) + ' prêmio</td></tr>').join('') +
      '</tbody></table></div>';
    box.innerHTML = html;
    document.getElementById('fs-rh-confirmar').disabled = !(c.ok.length && dataBase);
  };

  // Cadastra no Atlas quem está na planilha do RH e não existe no sistema (i = -1: todos)
  FS.cadastrarDaPlanilha = async function (i) {
    if (!_previa) return;
    const faltam = _previa.casado.semCadastro;
    const alvo = i < 0 ? faltam.slice() : [faltam[i]].filter(Boolean);
    if (!alvo.length) return;
    if (!confirm('Cadastrar ' + (alvo.length === 1 ? alvo[0].nome : alvo.length + ' servidores') + ' no Atlas com os dados da planilha do RH (matrícula, nome, setor e cargo), como efetivo(s)?\n\nDepois, complete a data de admissão em Servidores.')) return;
    const lista = DB.servidores().slice();
    const novos = [];
    const gerarId = () => (typeof uid === 'function' ? uid(12) : Math.random().toString(36).slice(2, 14));
    alvo.forEach(l => {
      if (lista.some(s => String(s.matricula).trim() === l.mat)) return;
      const n = { id: gerarId(), matricula: l.mat, nome: l.nome.toUpperCase(), nascimento: '', admissao: '', setor: l.setor || '', cargo: l.cargo || '',
        telefone: '', cpf: '', pis: '', vinculo: 'efetivo', feriasReg: l.reg || 0, feriasPrem: l.prem || 0, foto: '' };
      lista.push(n); novos.push(n);
    });
    if (!novos.length) return toast('Já estavam cadastrados.', 'info');
    await DB.saveServidores(lista, novos);
    if (DB.saveLog) DB.saveLog('Cadastro', 'Cadastrou a partir da planilha do RH: ' + novos.map(n => n.nome + ' (' + n.matricula + ')').join(', '), 'servidores', novos.map(n => n.id).join(','));
    _previa.casado = FS.casarLinhasRH(_previa.linhas);
    FS.renderPreviaRH();
    toast(novos.length + ' servidor(es) cadastrado(s). Complete a data de admissão em Servidores.', 'success', 7000);
  };

  FS.confirmarImportacaoRH = async function () {
    if (!_previa) return;
    const dataBase = document.getElementById('fs-rh-data').value;
    if (!dataBase) { toast('Informe a data-base da planilha.', 'error'); return; }
    const atualizarCadastro = document.getElementById('fs-rh-cadastro').checked;
    const c = _previa.casado;
    if (!confirm('Importar o saldo de férias de ' + c.ok.length + ' servidores, com data-base ' + fd(dataBase) + '?\n\n' +
      'A partir daqui, cada parcela autorizada com início em ' + fd(dataBase) + ' ou depois será abatida desse saldo.' +
      (FS.baseRH() ? '\n\nA base anterior será substituída.' : ''))) return;
    const quem = (typeof getAssinanteAtual === 'function' ? (getAssinanteAtual() || {}).nome : '') || '';
    const itens = {};
    c.ok.forEach(x => { itens[x.s.id] = { reg: x.l.reg == null ? 0 : x.l.reg, prem: x.l.prem == null ? 0 : x.l.prem, mat: x.l.mat, nome: x.l.nome }; });
    const base = { dataBase, arquivo: _previa.arquivo, aba: _previa.aba, importadoEm: new Date().toISOString(), importadoPor: quem, itens };
    const cfg = DB.config();
    cfg[CHAVE] = base;
    await DB.saveConfig(cfg);
    if (atualizarCadastro) {
      const srvs = DB.servidores();
      const mudados = [];
      srvs.forEach(s => {
        const it = itens[s.id]; if (!it) return;
        if ((s.feriasReg || 0) !== it.reg || (s.feriasPrem || 0) !== it.prem) { s.feriasReg = it.reg; s.feriasPrem = it.prem; mudados.push(s); }
      });
      if (mudados.length) await DB.saveServidores(srvs, mudados);
    }
    if (DB.saveLog) DB.saveLog('Férias', 'Importou saldo de férias do RH (' + _previa.arquivo + ', data-base ' + fd(dataBase) + ') para ' + c.ok.length + ' servidores', 'config', CHAVE);
    document.getElementById('modal-fs-rh').classList.remove('open');
    toast('Saldo do RH importado para ' + c.ok.length + ' servidores (data-base ' + fd(dataBase) + ').', 'success', 7000);
    _previa = null;
    if (FS.atualizarTelas) FS.atualizarTelas();
  };
})();
