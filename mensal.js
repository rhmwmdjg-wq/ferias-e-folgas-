/* =====================================================================
   RELATÓRIO MENSAL DA APS  +  AVISOS DE FÉRIAS PELO WHATSAPP
   ---------------------------------------------------------------------
   • Relatório Mensal: resumo do mês para a Secretaria (férias, folgas,
     horas extras, atestados enviados ao RH, solicitações, cobertura das
     unidades e saldos de férias), pronto para imprimir/salvar em PDF e
     assinar na aba Assinatura Digital.
   • Avisos de Férias: lista do dia com quem começa as férias nos próximos
     dias e quem volta amanhã, com a mensagem pronta para o WhatsApp do
     servidor. O WhatsApp não permite envio automático sem um serviço pago;
     aqui cada aviso abre o WhatsApp já preenchido e fica marcado como enviado.
===================================================================== */
(function () {
  'use strict';
  const e = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dataDe = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const fd = (s) => { const d = dataDe(s); return d ? d.toLocaleDateString('pt-BR') : '—'; };
  const somar = (s, n) => { const d = dataDe(s); d.setDate(d.getDate() + n); return iso(d); };
  const hojeIso = () => iso(new Date());
  const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  const srvs = () => (typeof getServidoresAcessiveis === 'function' ? getServidoresAcessiveis() : DB.servidores());
  const fmtH = (h) => (typeof fmtHoras === 'function' ? fmtHoras(h || 0) : (Math.round((h || 0) * 100) / 100) + 'h');
  const toast = (m, t) => { if (typeof toastMsg === 'function') toastMsg(m, t || 'info'); };

  // ---------- menu e painéis ----------
  function criarMenu(id, icone, rotulo, depoisDe, rotuloModulo) {
    if (!document.getElementById('tab-' + id)) {
      const ref = document.getElementById(depoisDe); if (!ref) return;
      const b = document.createElement('button');
      b.className = 'tab-btn'; b.id = 'tab-' + id;
      b.setAttribute('onclick', "showTab('" + id + "')");
      b.innerHTML = '<i class="fa-solid ' + icone + '"></i><span class="tab-label">' + rotulo + '</span><span class="badge" id="badge-' + id + '" style="display:none">0</span>';
      ref.insertAdjacentElement('afterend', b);
    }
    if (typeof MODULOS_SISTEMA !== 'undefined' && !MODULOS_SISTEMA.some(m => m.id === id)) MODULOS_SISTEMA.push({ id: id, tab: 'tab-' + id, label: rotuloModulo || rotulo });
  }
  function criarPainel(id, html) {
    if (document.getElementById('panel-' + id)) return;
    const ref = document.querySelector('.tab-panel'); if (!ref) return;
    const p = document.createElement('div');
    p.className = 'tab-panel'; p.id = 'panel-' + id; p.innerHTML = html;
    ref.parentNode.appendChild(p);
  }

  function montar() {
    criarMenu('relmensal', 'fa-file-lines', 'Relatório Mensal', 'tab-relatorio', 'Relatório Mensal');
    criarMenu('avisos', 'fa-comment-dots', 'Avisos de Férias', 'tab-ferias', 'Avisos de Férias (WhatsApp)');
    const agora = new Date();
    const mesAtual = agora.getFullYear() + '-' + String(agora.getMonth() + 1).padStart(2, '0');
    criarPainel('relmensal', `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px">
        <div class="section-title" style="margin:0">📑 Relatório Mensal da Atenção Primária</div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <input type="month" id="rm-mes" value="${mesAtual}" onchange="RM.render()" style="width:auto">
          <button class="btn btn-primary btn-sm" onclick="RM.imprimir()">🖨️ Imprimir / salvar PDF</button>
        </div>
      </div>
      <div class="mx-note" style="font-size:.78rem;margin-bottom:12px">Resumo para a Secretaria de Saúde. Para assinar digitalmente: imprima como PDF e assine na aba <strong>Assinatura Digital</strong>.</div>
      <div id="rm-corpo"></div>`);
    criarPainel('avisos', `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px">
        <div class="section-title" style="margin:0">📲 Avisos de Férias pelo WhatsApp</div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:.8rem">
          Avisar o início com <input type="number" id="av-dias" min="1" max="30" value="${diasAntecedencia()}" style="width:64px" onchange="AV.salvarDias(this.value)"> dia(s) de antecedência
        </div>
      </div>
      <div class="mx-note" style="font-size:.78rem;margin-bottom:12px">Cada botão abre o WhatsApp do servidor com a mensagem pronta; depois de enviar, o aviso fica marcado. Só entram férias <strong>autorizadas</strong>.</div>
      <div id="av-corpo"></div>`);
  }

  // ===================== RELATÓRIO MENSAL =====================
  const RM = window.RM = {};
  let _atestados = null;

  async function carregarAtestados() {
    if (_atestados) return _atestados;
    let logs = [];
    try {
      // a tabela de logs na nuvem tem as colunas em minúsculas (registroid, criadoem)
      const { data, error } = await supabaseClient.from('logs').select('*').ilike('detalhes', 'Enviou atestado de %').limit(2000);
      if (!error && Array.isArray(data)) logs = data;
      try { JSON.parse(localStorage.getItem('srv_logs') || '[]').filter(l => /^Enviou atestado de /.test(String(l.detalhes || ''))).forEach(l => { if (!logs.some(x => x.id === l.id)) logs.push(l); }); } catch (err2) { /* sem locais */ }
    } catch (err) { /* sem conexão */ }
    _atestados = logs.map(l => {
      const m = /^Enviou atestado de (.+?) \((.+?)\) por e-mail ao RH/.exec(String(l.detalhes || ''));
      if (!m) return null;
      const dur = m[2]; const n = parseInt(dur, 10);
      const quando = l.criadoEm || l.criadoem || '';
      return { nome: m[1], srvId: l.registroId || l.registroid || '', dias: /^meio/.test(dur) ? 0.5 : (isNaN(n) ? 0 : n), pericia: /perícia/.test(dur), em: quando ? iso(new Date(quando)) : '' };
    }).filter(Boolean);
    return _atestados;
  }

  function periodoDoMes() {
    const v = (document.getElementById('rm-mes') || {}).value || hojeIso().slice(0, 7);
    const [a, m] = v.split('-').map(Number);
    return { ano: a, mes: m - 1, ini: iso(new Date(a, m - 1, 1)), fim: iso(new Date(a, m, 0)), rotulo: MESES[m - 1] + ' de ' + a };
  }

  async function dados() {
    const P = periodoDoMes();
    const lista = srvs(); const ids = new Set(lista.map(s => s.id));
    const porId = {}; lista.forEach(s => { porId[s.id] = s; });
    // Férias no mês
    const ferias = [];
    DB.programacoes().forEach(p => {
      if (!ids.has(p.srvId) || !p.inicio) return;
      const f = p.retorno ? somar(p.retorno, -1) : (p.fim || p.inicio);
      if (f < P.ini || p.inicio > P.fim) return;
      const a = p.inicio < P.ini ? P.ini : p.inicio, b = f > P.fim ? P.fim : f;
      const dias = Math.round((dataDe(b) - dataDe(a)) / 86400000) + 1;
      ferias.push({ s: porId[p.srvId], p, a, b, dias, tipo: p.tipo === 'premio' ? 'Prêmio' : 'Regulamentar', sit: p.autorizado ? 'Autorizada' : (p.concluido ? 'Concluída' : 'Prevista') });
    });
    ferias.sort((x, y) => x.a.localeCompare(y.a) || x.s.nome.localeCompare(y.s.nome));
    // Folgas usufruídas no mês
    const folgas = {};
    DB.folgas().forEach(fo => {
      if (fo.tipo !== 'debito' || !ids.has(fo.srvId)) return;
      const itens = Array.isArray(fo.dataItems) && fo.dataItems.length ? fo.dataItems : String(fo.data || '').split(',').map(d => ({ data: d.trim(), peso: 1 }));
      itens.forEach(di => { if (di.data >= P.ini && di.data <= P.fim) folgas[fo.srvId] = (folgas[fo.srvId] || 0) + (Number(di.peso) || 1); });
    });
    // Banco de horas lançado para o mês
    const horas = {};
    DB.bancoHoras().forEach(r => {
      if (!ids.has(r.srvId) || Number(r.ano) !== P.ano || Number(r.mes) !== P.mes) return;
      const h = horas[r.srvId] || (horas[r.srvId] = { g: 0, p: 0 });
      h.g += Number(r.horasGeradas) || 0; h.p += Number(r.horasPagas) || 0;
    });
    // Atestados enviados ao RH no mês
    const atest = (await carregarAtestados()).filter(x => x.em >= P.ini && x.em <= P.fim && (!x.srvId || ids.has(x.srvId)));
    // Solicitações
    const sols = DB.solicitacoes().filter(s => ids.has(s.srvId));
    const recebidas = sols.filter(s => String(s.criadoEm || '').slice(0, 10) >= P.ini && String(s.criadoEm || '').slice(0, 10) <= P.fim);
    const decididas = sols.filter(s => s.decididoEm && String(s.decididoEm).slice(0, 10) >= P.ini && String(s.decididoEm).slice(0, 10) <= P.fim);
    // Cobertura
    const cob = typeof COB !== 'undefined' ? COB.resumir(COB.analisar(P.ini, P.fim, {})) : [];
    // Saldos de férias (efetivos)
    const acumulando = [], semSaldo = [];
    if (typeof FS !== 'undefined' && FS.saldoTotal && FS.baseRH && FS.baseRH()) {
      lista.filter(s => String(s.vinculo || '').toLowerCase() !== 'contratado').forEach(s => {
        const t = FS.saldoTotal(s.id, 'anual'); if (!t) return;
        if (t.acumulado) acumulando.push({ s, saldo: t.saldo });
        const l = FS.saldoNaLinhaDoTempo(s.id, 'anual');
        if (l && l.saldo < 0) semSaldo.push({ s, falta: -l.saldo, data: l.data });
      });
      acumulando.sort((a, b) => b.saldo - a.saldo);
    }
    const totFolgas = Object.values(folgas).reduce((a, n) => a + n, 0);
    const totHg = Object.values(horas).reduce((a, h) => a + h.g, 0), totHp = Object.values(horas).reduce((a, h) => a + h.p, 0);
    return { P, porId, ferias, folgas, horas, atest, recebidas, decididas, cob, acumulando, semSaldo, totFolgas, totHg, totHp };
  }

  function tabela(cab, linhas, vazio) {
    if (!linhas.length) return '<p class="rm-vazio">' + (vazio || 'Nada no período.') + '</p>';
    return '<table class="rm-t"><thead><tr>' + cab.map(c => '<th>' + c + '</th>').join('') + '</tr></thead><tbody>' +
      linhas.map(l => '<tr>' + l.map(c => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
  }

  function htmlRelatorio(D) {
    const k = (v, r) => '<div class="rm-k"><b>' + v + '</b><span>' + r + '</span></div>';
    const autorizadas = D.decididas.filter(s => s.status === 'autorizado').length, negadas = D.decididas.filter(s => s.status === 'negado').length;
    const nomeF = Object.keys(D.folgas).map(id => [e(D.porId[id].nome), e(D.porId[id].setor || ''), String(D.folgas[id]).replace('.', ',')]).sort((a, b) => a[0].localeCompare(b[0]));
    const nomeH = Object.keys(D.horas).map(id => [e(D.porId[id].nome), e(D.porId[id].setor || ''), fmtH(D.horas[id].g), fmtH(D.horas[id].p)]).sort((a, b) => a[0].localeCompare(b[0]));
    return '<div class="rm-ks">' +
      k(new Set(D.ferias.map(f => f.s.id)).size, 'servidores com férias no mês') +
      k(D.ferias.reduce((a, f) => a + f.dias, 0), 'dias de férias no mês') +
      k(String(D.totFolgas).replace('.', ','), 'dias de folga usufruídos') +
      k(fmtH(D.totHg), 'horas extras geradas') +
      k(fmtH(D.totHp), 'horas extras pagas') +
      k(D.atest.length, 'atestados enviados ao RH') +
      k(D.recebidas.length, 'solicitações recebidas') +
      k(D.cob.filter(g => g.nivel === 'descoberta').length, 'situações de unidade descoberta') +
      '</div>' +
      '<h3>1. Férias no mês</h3>' + tabela(['Servidor', 'Unidade', 'Tipo', 'Período no mês', 'Dias', 'Situação'],
        D.ferias.map(f => [e(f.s.nome), e(f.s.setor || ''), f.tipo, fd(f.a) + ' a ' + fd(f.b), f.dias, f.sit]), 'Nenhuma férias no mês.') +
      '<h3>2. Folgas usufruídas</h3>' + tabela(['Servidor', 'Unidade', 'Dias'], nomeF, 'Nenhuma folga no mês.') +
      '<h3>3. Banco de horas (lançamentos do mês)</h3>' + tabela(['Servidor', 'Unidade', 'Horas geradas', 'Horas pagas'], nomeH, 'Nenhum lançamento para o mês.') +
      '<h3>4. Atestados enviados ao RH</h3>' + tabela(['Data', 'Profissional', 'Duração', 'Perícia'],
        D.atest.map(a => [fd(a.em), e(a.nome), a.dias === 0.5 ? 'meio período' : a.dias + ' dia(s)', a.pericia ? 'Sim' : '—']), 'Nenhum atestado enviado pelo sistema no mês.') +
      '<h3>5. Solicitações do Portal do Servidor</h3><p>Recebidas no mês: <b>' + D.recebidas.length + '</b> · decididas no mês: <b>' + D.decididas.length + '</b> (' + autorizadas + ' autorizadas, ' + negadas + ' negadas) · pendentes hoje: <b>' + DB.solicitacoes().filter(s => s.status === 'pendente').length + '</b></p>' +
      '<h3>6. Cobertura das unidades (dias úteis)</h3>' + tabela(['Unidade', 'Categoria', 'Situação', 'Dias', 'Ausentes'],
        D.cob.map(g => [e(g.setor), e(g.categoria) + ' (' + g.total + ')', g.nivel === 'descoberta' ? 'Sem ninguém' : 'Metade ou mais fora', e(g.faixas.join(', ')), e(g.nomes.join(', '))]), 'Nenhuma unidade descoberta no mês.') +
      '<h3>7. Saldo de férias — pontos de atenção</h3>' +
      tabela(['Acumulando 2+ períodos', 'Unidade', 'Saldo (dias)'], D.acumulando.map(x => [e(x.s.nome), e(x.s.setor || ''), x.saldo]), 'Ninguém acumulando dois períodos ou mais.') +
      (D.semSaldo.length ? tabela(['Férias autorizadas sem saldo', 'Unidade', 'Faltam', 'Em'], D.semSaldo.map(x => [e(x.s.nome), e(x.s.setor || ''), x.falta + ' dias', fd(x.data)])) : '');
  }

  const CSS = '.rm-ks{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:10px 0 16px}.rm-k{border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px}.rm-k b{display:block;font-size:20px}.rm-k span{font-size:10px;color:#475569;text-transform:uppercase}' +
    'h3{font-size:13px;margin:16px 0 6px;padding:4px 8px;background:#f1f5f9;border-left:4px solid #0f766e}.rm-t{width:100%;border-collapse:collapse;font-size:10.5px}.rm-t th,.rm-t td{border:1px solid #cbd5e1;padding:4px 6px;text-align:left;vertical-align:top}.rm-t th{background:#f8fafc}.rm-vazio{color:#64748b;font-style:italic;font-size:11px}p{font-size:11px}';

  RM.render = async function () {
    const box = document.getElementById('rm-corpo'); if (!box) return;
    box.innerHTML = '<p style="color:var(--muted)">Montando o relatório…</p>';
    try {
      const D = await dados();
      RM._ultimo = D;
      box.innerHTML = '<style>#rm-corpo ' + CSS.replace(/}(?=.)/g, '}#rm-corpo ') + '#rm-corpo .rm-k{border-color:var(--border)}#rm-corpo .rm-k span{color:var(--muted)}#rm-corpo h3{background:var(--surface);color:var(--text)}#rm-corpo .rm-t th{background:var(--surface)}#rm-corpo .rm-t th,#rm-corpo .rm-t td{border-color:var(--border)}</style>' +
        '<div class="card" style="padding:16px"><div style="font-weight:700;font-size:1rem;margin-bottom:4px">' + e(D.P.rotulo) + '</div>' + htmlRelatorio(D) + '</div>';
    } catch (err) { console.error(err); box.innerHTML = '<div class="mx-note warn">Não foi possível montar o relatório: ' + e(err.message || err) + '</div>'; }
  };

  RM.imprimir = async function () {
    const D = RM._ultimo && RM._ultimo.P.ini === periodoDoMes().ini ? RM._ultimo : await dados();
    const cfg = DB.config ? DB.config() : {};
    const imgE = typeof getImg === 'function' ? getImg('esq') : '', imgD = typeof getImg === 'function' ? getImg('dir') : '';
    const w = window.open('', '_blank'); if (!w) return toast('Permita pop-ups para imprimir.', 'error');
    w.document.write('<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>Relatório Mensal APS - ' + e(D.P.rotulo) + '</title><style>body{font-family:Arial,sans-serif;color:#0f172a;margin:22px;font-size:11px}' +
      '.cab{display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid #0f766e;padding-bottom:8px;margin-bottom:10px}.cab img{max-height:62px;max-width:120px}.cab .c{text-align:center;flex:1}.cab h1{font-size:15px;margin:0 0 3px;text-transform:uppercase}' + CSS + '@page{size:A4;margin:14mm}</style></head><body onload="window.print()">' +
      '<div class="cab">' + (imgE ? '<img src="' + imgE + '">' : '<span></span>') + '<div class="c"><h1>Relatório Mensal da Atenção Primária à Saúde</h1><div>' + e(cfg.nomeOrganizacao || 'Coordenação da Atenção Primária à Saúde') + '</div><div><b>' + e(D.P.rotulo) + '</b> · emitido em ' + new Date().toLocaleDateString('pt-BR') + '</div></div>' + (imgD ? '<img src="' + imgD + '">' : '<span></span>') + '</div>' +
      htmlRelatorio(D) + (typeof getAssinaturaCoordenador === 'function' ? getAssinaturaCoordenador() : '') + '</body></html>');
    w.document.close();
    if (DB.saveLog) DB.saveLog('Documento', 'Emitiu o Relatório Mensal da APS de ' + D.P.rotulo, 'relatorio', D.P.ini);
  };

  // ===================== AVISOS DE FÉRIAS =====================
  const AV = window.AV = {};
  function diasAntecedencia() { const v = parseInt((DB.config && DB.config() || {}).avisosFeriasDias, 10); return v > 0 ? v : 5; }
  function enviados() {
    let v = (DB.config && DB.config() || {}).avisosFeriasEnviados;
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (err) { v = {}; } }
    return v && typeof v === 'object' ? v : {};
  }
  AV.salvarDias = async function (v) {
    const n = Math.max(1, Math.min(30, parseInt(v, 10) || 5));
    const cfg = DB.config(); cfg.avisosFeriasDias = n; await DB.saveConfig(cfg); AV.render();
  };

  AV.lista = function () {
    const hj = hojeIso(), lim = somar(hj, diasAntecedencia()), amanha = somar(hj, 1);
    const env = enviados();
    const porId = {}; srvs().forEach(s => { porId[s.id] = s; });
    const out = [];
    DB.programacoes().forEach(p => {
      const s = porId[p.srvId]; if (!s || !p.autorizado || !p.inicio) return;
      const fim = p.fim || p.inicio, retorno = p.retorno || somar(fim, 1);
      if (p.inicio > hj && p.inicio <= lim) out.push({ chave: p.id + ':inicio', tipo: 'inicio', s, p, quando: p.inicio, retorno, enviado: env[p.id + ':inicio'] });
      if (retorno === amanha || retorno === hj) out.push({ chave: p.id + ':retorno', tipo: 'retorno', s, p, quando: retorno, retorno, enviado: env[p.id + ':retorno'] });
    });
    return out.sort((a, b) => (a.enviado ? 1 : 0) - (b.enviado ? 1 : 0) || a.quando.localeCompare(b.quando));
  };

  function mensagem(x) {
    const nome = (x.s.nome || '').split(' ')[0];
    const tipo = x.p.tipo === 'premio' ? 'férias-prêmio' : 'férias';
    const fim = x.p.fim || x.p.inicio;
    return x.tipo === 'inicio'
      ? `Olá, ${nome}! 🌴\n\nLembrete da Coordenação da APS: suas ${tipo} começam em *${fd(x.p.inicio)}* e vão até *${fd(fim)}*. O retorno ao trabalho é em *${fd(x.retorno)}*.\n\nSe precisar organizar alguma pendência antes de sair, fale com a sua gerência. Boas férias!`
      : `Olá, ${nome}! 👋\n\nLembrete da Coordenação da APS: suas ${tipo} terminam e o retorno ao trabalho é em *${fd(x.retorno)}*.\n\nBem-vindo(a) de volta!`;
  }
  function linkWhats(tel, texto) {
    let n = String(tel || '').replace(/\D/g, '');
    if (n.length >= 10 && n.length <= 11) n = '55' + n;
    return 'https://wa.me/' + n + '?text=' + encodeURIComponent(texto);
  }

  AV.enviar = async function (chave) {
    const x = AV.lista().find(i => i.chave === chave); if (!x) return;
    if (!String(x.s.telefone || '').replace(/\D/g, '')) return toast('Sem telefone no cadastro de ' + x.s.nome + '.', 'warning');
    window.open(linkWhats(x.s.telefone, mensagem(x)), '_blank');
    const cfg = DB.config(); const env = enviados(); env[chave] = new Date().toISOString();
    // guarda só os últimos 400 avisos
    const ks = Object.keys(env).sort((a, b) => String(env[b]).localeCompare(String(env[a]))).slice(0, 400);
    cfg.avisosFeriasEnviados = ks.reduce((o, k) => { o[k] = env[k]; return o; }, {});
    await DB.saveConfig(cfg);
    AV.render();
  };
  AV.copiar = function (chave) {
    const x = AV.lista().find(i => i.chave === chave); if (!x) return;
    navigator.clipboard.writeText(mensagem(x)).then(() => toast('Mensagem copiada.', 'success'));
  };

  AV.render = function () {
    const box = document.getElementById('av-corpo');
    const lista = AV.lista();
    const pend = lista.filter(x => !x.enviado).length;
    const bd = document.getElementById('badge-avisos'); if (bd) { bd.style.display = pend ? '' : 'none'; bd.textContent = pend; }
    if (!box) return;
    if (!lista.length) { box.innerHTML = '<div class="empty"><div class="icon">📲</div><p>Nenhum aviso para hoje: ninguém começa férias autorizadas nos próximos ' + diasAntecedencia() + ' dia(s) nem volta amanhã.</p></div>'; return; }
    box.innerHTML = '<div class="table-wrap card" style="padding:0"><table><thead><tr><th>Servidor</th><th>Aviso</th><th>Quando</th><th>Telefone</th><th></th></tr></thead><tbody>' +
      lista.map(x => '<tr' + (x.enviado ? ' style="opacity:.55"' : '') + '><td><strong>' + e(x.s.nome) + '</strong><div style="font-size:.7rem;color:var(--muted)">' + e(x.s.setor || '') + '</div></td>' +
        '<td>' + (x.tipo === 'inicio' ? '🌴 Início das férias' : '👋 Retorno ao trabalho') + '</td><td>' + fd(x.quando) + '</td>' +
        '<td>' + (String(x.s.telefone || '').replace(/\D/g, '') ? e(x.s.telefone) : '<span style="color:var(--danger)">sem telefone</span>') + '</td>' +
        '<td style="white-space:nowrap">' + (x.enviado ? '<span class="tag tag-green" style="font-size:.65rem">✓ enviado ' + new Date(x.enviado).toLocaleDateString('pt-BR') + '</span> ' : '') +
        '<button class="btn btn-success btn-sm" onclick="AV.enviar(\'' + e(x.chave) + '\')">💬 ' + (x.enviado ? 'Reenviar' : 'Enviar') + '</button> ' +
        '<button class="btn btn-ghost btn-sm" onclick="AV.copiar(\'' + e(x.chave) + '\')" title="Copiar a mensagem">📋</button></td></tr>').join('') +
      '</tbody></table></div>';
  };

  // ---------- ganchos ----------
  function instalar() {
    montar();
    if (typeof window.showTab === 'function' && !window.showTab.__mensal) {
      const orig = window.showTab;
      const novo = function (tab) {
        const r = orig.apply(this, arguments);
        if (tab === 'relmensal') RM.render();
        if (tab === 'avisos') AV.render();
        return r;
      };
      Object.keys(orig).forEach(k => { novo[k] = orig[k]; });
      novo.__mensal = true;
      window.showTab = novo;
    }
    setTimeout(function () { try { AV.render(); } catch (err) { /* ainda sem dados */ } }, 4000);
    setInterval(function () { try { if (sessionStorage.getItem('ferias_sessao')) AV.render(); } catch (err) { /* ignora */ } }, 300000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', instalar); else instalar();
})();
