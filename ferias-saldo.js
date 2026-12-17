/* =====================================================================
   SALDO DE FÉRIAS FRACIONADAS
   ---------------------------------------------------------------------
   Cada período aquisitivo (ex.: 2024/2025) é uma "conta" com direito de
   30 dias (férias regulamentares). Cada lançamento em Programar Férias /
   Autorização é uma PARCELA que desconta dessa conta.

   Situação de cada parcela:
     • prevista   – só programada, ainda sem autorização (não desconta)
     • autorizada – autorização emitida, ainda não começou (desconta)
     • em gozo    – autorizada e em andamento hoje (desconta)
     • gozada     – já terminou (desconta)

   Não cria colunas novas no banco: usa os campos que a programação já
   tem (servidor, tipo, período de referência, início, fim, autorizado,
   concluído). O "retorno antecipado" apenas encurta o fim da parcela e
   devolve os dias ao saldo.
===================================================================== */
(function () {
  'use strict';

  const FS = window.FS = {};

  // Combinações de fracionamento aceitas (férias regulamentares de 30 dias)
  FS.COMBINACOES = [[30], [15, 15], [10, 10, 10], [20, 10]];

  // ---------- utilidades ----------
  const e = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const js = (t) => String(t == null ? '' : t).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const isoHoje = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const dataLocal = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const fd = (s) => { const d = dataLocal(s); return d ? d.toLocaleDateString('pt-BR') : '—'; };
  const somaDias = (s, n) => { const d = dataLocal(s); if (!d) return ''; d.setDate(d.getDate() + n); return iso(d); };
  FS.diasEntre = function (ini, fim) {
    const a = dataLocal(ini), b = dataLocal(fim);
    if (!a || !b || b < a) return 0;
    return Math.round((b - a) / 86400000) + 1;
  };
  const toast = (m, t) => { if (typeof toastMsg === 'function') toastMsg(m, t || 'info'); };
  const srvsAcessiveis = () => (typeof getServidoresAcessiveis === 'function' ? getServidoresAcessiveis() : DB.servidores());
  const ehEfetivo = (s) => (typeof feriasEhEfetivo === 'function' ? feriasEhEfetivo(s) : String((s && s.vinculo) || '').toLowerCase() !== 'contratado');

  // Normaliza a referência digitada ("2024-2025", "2024 / 2025", "24/25") para "2024/2025"
  FS.normRef = function (ref) {
    const t = String(ref || '').trim();
    if (!t) return '';
    const anos = t.match(/\d{4}/g);
    if (anos && anos.length >= 2) return anos[0] + '/' + anos[1];
    if (anos && anos.length === 1) return anos[0];
    const curtos = t.match(/\b\d{2}\b/g);
    if (curtos && curtos.length >= 2) return '20' + curtos[0] + '/20' + curtos[1];
    return t.toUpperCase();
  };
  const SEM_REF = '(sem período informado)';

  // Direito em dias por tipo (configurável em Configurações → chaves feriasDireitoAnual / feriasDireitoPremio)
  FS.direito = function (tipo) {
    const cfg = (typeof DB !== 'undefined' && DB.config) ? DB.config() : {};
    if (tipo === 'premio') { const v = parseInt(cfg.feriasDireitoPremio, 10); return v > 0 ? v : 90; }
    const v = parseInt(cfg.feriasDireitoAnual, 10); return v > 0 ? v : 30;
  };

  // Períodos aquisitivos sugeridos a partir da admissão (últimos 4 completos + o atual)
  FS.periodosDaAdmissao = function (srv) {
    const adm = dataLocal(srv && srv.admissao);
    if (!adm) return [];
    const hoje = dataLocal(isoHoje());
    const out = [];
    for (let k = 0; k < 80; k++) {
      const ini = new Date(adm.getFullYear() + k, adm.getMonth(), adm.getDate());
      if (ini > hoje) break;
      const fim = new Date(adm.getFullYear() + k + 1, adm.getMonth(), adm.getDate() - 1);
      out.push({ ref: ini.getFullYear() + '/' + (ini.getFullYear() + 1), inicio: iso(ini), fim: iso(fim), completo: fim < hoje });
    }
    return out.slice(-5).reverse();
  };

  // ---------- parcelas e saldo ----------
  function situacao(p, hoje) {
    if (!p.autorizado && !p.concluido) return 'prevista';
    if (p.fim && p.fim < hoje) return 'gozada';
    if (p.inicio && p.inicio <= hoje) return 'em gozo';
    if (p.concluido) return 'gozada';
    return 'autorizada';
  }

  FS.parcelas = function (srvId, programacoes) {
    const hoje = isoHoje();
    return (programacoes || DB.programacoes())
      .filter(p => p.srvId === srvId && p.inicio)
      .map(p => {
        const fim = p.fim || p.inicio;
        return {
          id: p.id, prog: p, tipo: p.tipo === 'premio' ? 'premio' : 'anual',
          ref: FS.normRef(p.periodo) || SEM_REF,
          inicio: p.inicio, fim: fim, dias: FS.diasEntre(p.inicio, fim),
          situacao: situacao({ ...p, fim: fim }, hoje)
        };
      })
      .sort((a, b) => a.inicio.localeCompare(b.inicio));
  };

  // Verifica se os dias das parcelas ainda cabem em alguma combinação permitida
  FS.combinacaoOk = function (lista) {
    const usados = lista.filter(n => n > 0).slice().sort((a, b) => b - a);
    if (!usados.length) return true;
    return FS.COMBINACOES.some(comb => {
      const resto = comb.slice();
      return usados.every(n => { const i = resto.indexOf(n); if (i < 0) return false; resto.splice(i, 1); return true; });
    });
  };
  // Parcelas que ainda completariam uma combinação válida, dado o que já foi usado
  FS.proximasPermitidas = function (lista) {
    const usados = lista.filter(n => n > 0);
    const op = new Set();
    FS.COMBINACOES.forEach(comb => {
      const resto = comb.slice();
      const cabe = usados.every(n => { const i = resto.indexOf(n); if (i < 0) return false; resto.splice(i, 1); return true; });
      if (cabe) resto.forEach(n => op.add(n));
    });
    return Array.from(op).sort((a, b) => a - b);
  };

  // Resumo por período aquisitivo: [{tipo, ref, direito, gozado, emGozo, aGozar, previsto, usado, saldo, parcelas, comboOk}]
  FS.resumo = function (srvId, programacoes) {
    const grupos = {};
    FS.parcelas(srvId, programacoes).forEach(pa => {
      const k = pa.tipo + '|' + pa.ref;
      const g = grupos[k] || (grupos[k] = { tipo: pa.tipo, ref: pa.ref, direito: FS.direito(pa.tipo), gozado: 0, emGozo: 0, aGozar: 0, previsto: 0, parcelas: [] });
      g.parcelas.push(pa);
      if (pa.situacao === 'gozada') g.gozado += pa.dias;
      else if (pa.situacao === 'em gozo') g.emGozo += pa.dias;
      else if (pa.situacao === 'autorizada') g.aGozar += pa.dias;
      else g.previsto += pa.dias;
    });
    return Object.values(grupos).map(g => {
      g.usado = g.gozado + g.emGozo + g.aGozar;
      g.saldo = g.direito - g.usado;
      g.saldoAposPrevisto = g.saldo - g.previsto;
      g.comboOk = g.tipo !== 'anual' || FS.combinacaoOk(g.parcelas.map(p => p.dias));
      return g;
    }).sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === 'anual' ? -1 : 1) || String(a.ref).localeCompare(String(b.ref)));
  };

  // Saldo de um período específico (para a autorização). ignorarIds: parcelas que serão substituídas.
  FS.saldoDoPeriodo = function (srvId, tipo, ref, ignorarIds) {
    const r = FS.normRef(ref) || SEM_REF;
    const ign = new Set(ignorarIds || []);
    const pars = FS.parcelas(srvId).filter(p => p.tipo === tipo && p.ref === r && !ign.has(p.id));
    const usadas = pars.filter(p => p.situacao !== 'prevista');
    const usado = usadas.reduce((a, p) => a + p.dias, 0);
    return { ref: r, direito: FS.direito(tipo), usado: usado, saldo: FS.direito(tipo) - usado, parcelas: pars, diasUsados: usadas.map(p => p.dias) };
  };

  // Texto curto para listas: "2024/2025: 15 de 30 dias a gozar"
  FS.resumoHtml = function (srvId) {
    const r = FS.resumo(srvId).filter(g => g.usado > 0 || g.previsto > 0);
    const tot = FS.saldoTotal ? [['anual', '🌴 Saldo RH'], ['premio', '🏆 Saldo prêmio RH']].map(([t, rot]) => ({ rot, v: FS.saldoTotal(srvId, t) })).filter(x => x.v && (x.v.inicial || x.v.usado)) : [];
    if (!r.length && !tot.length) return '';
    return '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' + tot.map(x =>
      '<span class="tag ' + (x.v.saldo < 0 ? 'tag-red' : x.v.saldo === 0 ? 'tag-green' : 'tag-blue') + '" style="font-size:.65rem;cursor:pointer" title="Saldo da planilha do RH menos o autorizado" onclick="FS.abrirExtrato(\'' + js(srvId) + '\')">' + x.rot + ': ' + x.v.saldo + ' dias</span>').join('') + r.map(g => {
      const cls = g.saldo < 0 ? 'tag-red' : g.saldo === 0 ? 'tag-green' : 'tag-warn';
      const txt = g.saldo < 0 ? 'excedeu ' + (-g.saldo) + ' dia(s)' : g.saldo === 0 ? 'quitado' : 'saldo ' + g.saldo + ' de ' + g.direito + ' dias';
      return '<span class="tag ' + cls + '" style="font-size:.65rem;cursor:pointer" title="Abrir extrato de férias" onclick="FS.abrirExtrato(\'' + js(srvId) + '\')">' +
        (g.tipo === 'premio' ? '🏆 ' : '🌴 ') + e(g.ref) + ': ' + txt + '</span>';
    }).join('') + '</div>';
  };

  // ---------- extrato do servidor ----------
  let _extratoSrv = null;
  let _ajustando = null;

  function garantirModal() {
    let m = document.getElementById('modal-fs-extrato');
    if (m) return m;
    m = document.createElement('div');
    m.className = 'modal-bg'; m.id = 'modal-fs-extrato';
    m.innerHTML = '<div class="modal" style="max-width:760px"><div id="fs-extrato-corpo"></div>' +
      '<div class="modal-footer"><button class="btn btn-ghost" onclick="FS.imprimirExtrato()">🖨️ Imprimir</button>' +
      '<button class="btn btn-primary" onclick="fecharModal(\'modal-fs-extrato\')">Fechar</button></div></div>';
    m.addEventListener('click', ev => { if (ev.target === m) m.classList.remove('open'); });
    document.body.appendChild(m);
    return m;
  }

  const ROTULO = {
    'gozada': '<span class="tag tag-green">✅ Gozada</span>',
    'em gozo': '<span class="tag tag-blue">🌴 Em gozo</span>',
    'autorizada': '<span class="tag tag-purple">📄 Autorizada</span>',
    'prevista': '<span class="tag">⏳ Só programada</span>'
  };

  FS.abrirExtrato = function (srvId) {
    _extratoSrv = srvId; _ajustando = null;
    garantirModal().classList.add('open');
    renderExtrato();
  };

  function renderExtrato() {
    const srv = DB.servidores().find(s => s.id === _extratoSrv);
    const corpo = document.getElementById('fs-extrato-corpo');
    if (!srv || !corpo) return;
    const res = FS.resumo(srv.id);
    const hoje = isoHoje();
    let html = '<h3>🌴 Extrato de férias — ' + e(srv.nome) + '</h3>' +
      '<p style="font-size:.8rem;color:var(--muted);margin:2px 0 14px">Mat. ' + e(srv.matricula || '-') + ' · ' + e(srv.setor || '-') + ' · ' + e(srv.cargo || '-') +
      (srv.admissao ? ' · admissão ' + fd(srv.admissao) : '') + '</p>' +
      '<div class="mx-note" style="font-size:.78rem;margin-bottom:12px">Só descontam do saldo as parcelas <strong>autorizadas</strong> (inclusive as já gozadas). As apenas programadas aparecem como previsão. ' +
      'Se o servidor voltou antes do fim lançado, use <strong>✂️ Voltou antes</strong> para devolver os dias ao saldo.</div>';
    const totais = FS.saldoTotal ? [['anual', '🌴 Férias regulamentares'], ['premio', '🏆 Férias-prêmio']].map(([t, rot]) => ({ t, rot, v: FS.saldoTotal(srv.id, t) })).filter(x => x.v) : [];
    if (totais.length) {
      html += '<div class="card" style="margin-bottom:12px;padding:14px;border-color:var(--primary)"><strong>📄 Saldo acumulado (planilha do RH de ' + fd(totais[0].v.dataBase) + ')</strong>' +
        '<div class="table-wrap" style="margin-top:8px"><table style="font-size:.8rem"><thead><tr><th></th><th class="mx-num">RH</th><th class="mx-num">Novos períodos</th><th class="mx-num">Autorizado desde ' + fd(totais[0].v.dataBase) + '</th><th class="mx-num">Saldo atual</th><th class="mx-num">Só programado</th></tr></thead><tbody>' +
        totais.map(x => '<tr><td>' + x.rot + '</td><td class="mx-num">' + x.v.meses + (x.v.meses === 1 ? ' mês' : ' meses') + ' (' + x.v.inicial + ' dias)</td>' +
          '<td class="mx-num">' + (x.v.creditos ? '+' + x.v.creditos + ' dias<div style="font-size:.7rem;color:var(--muted)">' + x.v.adquiridos.map(fd).join(', ') + '</div>' : '—') + (x.v.proximo ? '<div style="font-size:.7rem;color:var(--muted)">próximo: ' + fd(x.v.proximo) + '</div>' : '') + '</td><td class="mx-num">' + (x.v.usado ? '−' + x.v.usado + ' dias' : '—') + '</td>' +
          '<td class="mx-num" style="color:' + (x.v.saldo < 0 ? 'var(--danger)' : 'var(--success)') + '"><strong>' + x.v.saldo + ' dias</strong><div style="font-size:.7rem;color:var(--muted)">' + FS.fmtMeses(x.v.saldo) + '</div></td>' +
          '<td class="mx-num">' + (x.v.previsto ? x.v.previsto + ' dias' : '—') + '</td></tr>').join('') +
        '</tbody></table></div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">' + totais.filter(x => x.v.saldo > 0).map(x =>
          '<button class="btn btn-primary btn-sm" onclick="FS.autorizarSaldo(\'' + js(srv.id) + '\',\'' + x.t + '\',\'\',' + Math.min(x.v.saldo, x.t === 'premio' ? 90 : 30) + ')">📄 Autorizar ' + (x.t === 'premio' ? 'férias-prêmio' : 'férias regulamentares') + '</button>').join('') + '</div></div>';
    } else if (FS.baseRH && FS.baseRH()) {
      html += '<div class="mx-note warn" style="font-size:.78rem;margin-bottom:12px">Este servidor não está na planilha do RH importada, então não há saldo acumulado para abater. Abaixo, só o controle por período aquisitivo.</div>';
    }
    if (res.length) html += '<div class="section-title" style="margin:6px 0 8px">Parcelas por período aquisitivo</div>';
    if (!res.length) {
      html += '<div class="empty"><div class="icon">🌴</div><p>Nenhuma férias lançada para este servidor.</p></div>';
    }
    res.forEach(g => {
      const corSaldo = g.saldo < 0 ? 'var(--danger)' : g.saldo === 0 ? 'var(--success)' : 'var(--warning, #d97706)';
      const prox = g.tipo === 'anual' ? FS.proximasPermitidas(g.parcelas.filter(p => p.situacao !== 'prevista').map(p => p.dias)).filter(n => n <= g.saldo) : [];
      html += '<div class="card" style="margin-bottom:12px;padding:14px">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">' +
        '<strong>' + (g.tipo === 'premio' ? '🏆 Férias-prêmio' : '🌴 Férias regulamentares') + ' · Período ' + e(g.ref) + '</strong>' +
        (g.saldo > 0 && !(g.ref === SEM_REF && FS.saldoTotal && FS.saldoTotal(srv.id, g.tipo)) ? '<button class="btn btn-primary btn-sm" onclick="FS.autorizarSaldo(\'' + js(srv.id) + '\',\'' + g.tipo + '\',\'' + js(g.ref === SEM_REF ? '' : g.ref) + '\',' + g.saldo + ')">📄 Autorizar parcela do saldo</button>' : '') +
        '</div>' +
        '<div class="mx-kpis" style="margin-bottom:10px">' +
        '<div class="mx-kpi"><div class="mx-kpi-val">' + g.direito + '</div><div class="mx-kpi-lbl">Direito</div></div>' +
        '<div class="mx-kpi ok"><div class="mx-kpi-val">' + (g.gozado + g.emGozo) + '</div><div class="mx-kpi-lbl">Gozados / em gozo</div></div>' +
        '<div class="mx-kpi info"><div class="mx-kpi-val">' + g.aGozar + '</div><div class="mx-kpi-lbl">Autorizados a gozar</div></div>' +
        '<div class="mx-kpi ' + (g.saldo < 0 ? 'bad' : '') + '"><div class="mx-kpi-val" style="color:' + corSaldo + '">' + g.saldo + '</div><div class="mx-kpi-lbl">Saldo a autorizar</div></div>' +
        (g.previsto ? '<div class="mx-kpi"><div class="mx-kpi-val">' + g.previsto + '</div><div class="mx-kpi-lbl">Só programados</div></div>' : '') +
        '</div>' +
        (!g.comboOk ? '<div class="mx-note warn" style="font-size:.76rem;margin-bottom:8px">⚠️ As parcelas deste período não formam uma divisão padrão (30 · 15+15 · 10+10+10 · 20+10). Confira se está de acordo com o decreto.</div>' : '') +
        (g.saldo > 0 && prox.length ? '<div style="font-size:.76rem;color:var(--muted);margin-bottom:8px">Próxima parcela dentro do padrão: ' + prox.map(n => n + ' dias').join(' ou ') + '.</div>' : '') +
        (g.saldo < 0 ? '<div class="mx-note warn" style="font-size:.76rem;margin-bottom:8px">⚠️ Autorizado mais do que o direito. Se alguma parcela foi lançada inteira (ex.: 30 dias) e o servidor gozou menos, ajuste com ✂️.</div>' : '') +
        '<div class="table-wrap"><table style="font-size:.8rem"><thead><tr><th>#</th><th>Início</th><th>Fim</th><th class="mx-num">Dias</th><th>Situação</th><th></th></tr></thead><tbody>' +
        g.parcelas.map((p, i) => {
          const podeAjustar = p.situacao !== 'prevista' && p.dias > 1 && p.inicio <= hoje;
          let linha = '<tr><td>' + (i + 1) + 'ª</td><td>' + fd(p.inicio) + '</td><td>' + fd(p.fim) + '</td><td class="mx-num"><strong>' + p.dias + '</strong></td><td>' + ROTULO[p.situacao] + '</td><td style="white-space:nowrap">' +
            (podeAjustar ? '<button class="btn btn-ghost btn-sm" title="O servidor voltou antes do fim lançado" onclick="FS.iniciarAjuste(\'' + js(p.id) + '\')">✂️ Voltou antes</button>' : '') +
            '<button class="btn btn-ghost btn-sm" title="Definir/corrigir o período aquisitivo desta parcela" onclick="FS.definirRef(\'' + js(p.id) + '\')">🏷️ Período</button>' +
            '</td></tr>';
          if (_ajustando === p.id) {
            linha += '<tr><td colspan="6" style="background:var(--surface)"><div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;padding:6px 0">' +
              '<div class="field" style="margin:0"><label style="font-size:.7rem">Último dia que gozou de fato</label><input type="date" id="fs-ajuste-data" min="' + p.inicio + '" max="' + somaDias(p.fim, -1) + '" value="' + (hoje < p.fim && hoje >= p.inicio ? somaDias(hoje, -1) < p.inicio ? p.inicio : somaDias(hoje, -1) : somaDias(p.fim, -1)) + '" oninput="FS.previaAjuste(\'' + js(p.id) + '\')"></div>' +
              '<div id="fs-ajuste-previa" style="font-size:.78rem;color:var(--muted);flex:1;min-width:180px"></div>' +
              '<button class="btn btn-success btn-sm" onclick="FS.confirmarAjuste(\'' + js(p.id) + '\')">Confirmar</button>' +
              '<button class="btn btn-ghost btn-sm" onclick="FS.iniciarAjuste(null)">Cancelar</button></div></td></tr>';
          }
          return linha;
        }).join('') +
        '</tbody></table></div></div>';
    });
    corpo.innerHTML = html;
    if (_ajustando) FS.previaAjuste(_ajustando);
  }

  // Define/corrige o período aquisitivo de uma parcela (útil para lançamentos antigos sem referência)
  FS.definirRef = async function (progId) {
    const progs = DB.programacoes();
    const p = progs.find(x => x.id === progId); if (!p) return;
    const srv = DB.servidores().find(s => s.id === p.srvId);
    const sug = FS.periodosDaAdmissao(srv).map(x => x.ref);
    const atual = FS.normRef(p.periodo);
    const resp = prompt('Período aquisitivo desta parcela (' + fd(p.inicio) + ' a ' + fd(p.fim) + ').\n' +
      (sug.length ? 'Pela admissão: ' + sug.join(', ') + '\n' : '') + 'Ex.: 2024/2025', atual || sug[1] || sug[0] || '');
    if (resp === null) return;
    const ref = FS.normRef(resp);
    if (!ref) { toast('Período não informado.', 'error'); return; }
    if (ref === atual) return;
    p.periodo = ref;
    await DB.saveProgramacoes(progs);
    // Autorização ligada: só atualiza se todas as parcelas dela forem deste mesmo lançamento
    const aut = DB.autorizacoes().find(a => a.srvId === p.srvId && (a.periodos || []).some(per => per.inicio === p.inicio && per.fim === p.fim));
    if (aut && (aut.periodos || []).filter(per => per.inicio).length === 1 && FS.normRef(aut.periodoRef) !== ref) {
      await DB.saveAutorizacao(Object.assign({}, aut, { periodoRef: ref }));
    }
    if (DB.saveLog) DB.saveLog('Férias', 'Definiu o período aquisitivo ' + ref + ' na parcela de ' + fd(p.inicio) + ' a ' + fd(p.fim) + ' de ' + (srv ? srv.nome : ''), 'programacoes', p.id);
    toast('Parcela vinculada ao período ' + ref + '.', 'success');
    renderExtrato(); atualizarTelas();
  };

  FS.iniciarAjuste = function (progId) { _ajustando = progId; renderExtrato(); };

  FS.previaAjuste = function (progId) {
    const p = DB.programacoes().find(x => x.id === progId);
    const inp = document.getElementById('fs-ajuste-data'), box = document.getElementById('fs-ajuste-previa');
    if (!p || !inp || !box) return;
    const novo = inp.value;
    if (!novo || novo < p.inicio || novo >= p.fim) { box.innerHTML = '<span style="color:var(--danger)">Escolha um dia entre ' + fd(p.inicio) + ' e ' + fd(somaDias(p.fim, -1)) + '.</span>'; return; }
    const antes = FS.diasEntre(p.inicio, p.fim), depois = FS.diasEntre(p.inicio, novo);
    box.innerHTML = 'Fica <strong>' + depois + ' dia(s)</strong> gozado(s) (' + fd(p.inicio) + ' a ' + fd(novo) + '), retorno em ' + fd(somaDias(novo, 1)) +
      '. Voltam <strong>' + (antes - depois) + ' dia(s)</strong> ao saldo.';
  };

  FS.confirmarAjuste = async function (progId) {
    const inp = document.getElementById('fs-ajuste-data');
    const novo = inp && inp.value;
    const r = await FS.ajustarFim(progId, novo);
    if (r) { _ajustando = null; renderExtrato(); }
  };

  /** Encurta uma parcela (retorno antecipado / lançamento integral que foi parcial).
   *  Atualiza a programação e a autorização ligada (mesmas datas). */
  FS.ajustarFim = async function (progId, novoFim) {
    const progs = DB.programacoes();
    const p = progs.find(x => x.id === progId);
    if (!p) { toast('Parcela não encontrada.', 'error'); return false; }
    if (!novoFim || novoFim < p.inicio || novoFim >= p.fim) { toast('Escolha um dia entre ' + fd(p.inicio) + ' e ' + fd(somaDias(p.fim, -1)) + '.', 'error'); return false; }
    const fimAntigo = p.fim;
    const antes = FS.diasEntre(p.inicio, fimAntigo), depois = FS.diasEntre(p.inicio, novoFim);
    const nota = '[Ajuste em ' + new Date().toLocaleDateString('pt-BR') + ': lançado até ' + fd(fimAntigo) + ' (' + antes + ' dias), gozou até ' + fd(novoFim) + ' (' + depois + ' dias); ' + (antes - depois) + ' dia(s) devolvido(s) ao saldo]';
    p.fim = novoFim; p.retorno = somaDias(novoFim, 1);
    p.obs = (p.obs ? p.obs + ' ' : '') + nota;
    if (novoFim < isoHoje()) p.concluido = true;
    await DB.saveProgramacoes(progs);

    // Autorização ligada (mesmo servidor e mesmas datas): acompanha o ajuste
    const aut = DB.autorizacoes().find(a => a.srvId === p.srvId && (a.periodos || []).some(per => per.inicio === p.inicio && per.fim === fimAntigo));
    if (aut) {
      const copia = JSON.parse(JSON.stringify(aut));
      copia.periodos.forEach(per => {
        if (per.inicio === p.inicio && per.fim === fimAntigo) { per.fim = novoFim; per.dias = depois; per.retorno = somaDias(novoFim, 1); }
      });
      copia.obs = (copia.obs ? copia.obs + ' ' : '') + nota;
      await DB.saveAutorizacao(copia);
    }
    const srv = DB.servidores().find(s => s.id === p.srvId);
    if (DB.saveLog) DB.saveLog('Férias', 'Ajustou parcela de férias de ' + (srv ? srv.nome : '') + ': ' + nota, 'programacoes', p.id);
    toast('Parcela ajustada: ' + (antes - depois) + ' dia(s) voltaram ao saldo.', 'success');
    atualizarTelas();
    return true;
  };

  // Abre a autorização já preenchida com uma parcela avulsa do saldo
  FS.autorizarSaldo = function (srvId, tipo, ref, saldo) {
    const m = document.getElementById('modal-fs-extrato'); if (m) m.classList.remove('open');
    if (typeof abrirModalAutorizacao !== 'function') return;
    abrirModalAutorizacao(srvId);
    document.getElementById('aut-tipo-ferias').value = tipo === 'premio' ? 'premio' : 'regulamentar';
    document.getElementById('aut-periodo-ref').value = ref || '';
    const usados = FS.saldoDoPeriodo(srvId, tipo, ref).diasUsados;
    const prox = tipo === 'anual' ? FS.proximasPermitidas(usados).filter(n => n <= saldo) : [];
    selecionarTipoPeriodo(6, prox.length ? prox[prox.length - 1] : saldo);
    if (typeof autAtualizarSaldoBox === 'function') autAtualizarSaldoBox();
  };

  FS.imprimirExtrato = function () {
    const srv = DB.servidores().find(s => s.id === _extratoSrv); if (!srv) return;
    const res = FS.resumo(srv.id);
    const cfg = DB.config ? DB.config() : {};
    const sit = { 'gozada': 'Gozada', 'em gozo': 'Em gozo', 'autorizada': 'Autorizada', 'prevista': 'Só programada' };
    let html = '<h2 style="margin:0 0 4px">Extrato de férias</h2><p style="margin:0 0 12px">' + e(srv.nome) + ' · Mat. ' + e(srv.matricula || '-') + ' · ' + e(srv.setor || '-') +
      ' · emitido em ' + new Date().toLocaleDateString('pt-BR') + '</p>';
    if (!res.length) html += '<p>Nenhuma férias lançada.</p>';
    res.forEach(g => {
      html += '<h3 style="font-size:13px;margin:14px 0 6px">' + (g.tipo === 'premio' ? 'Férias-prêmio' : 'Férias regulamentares') + ' · Período ' + e(g.ref) + '</h3>' +
        '<p style="margin:0 0 6px">Direito: <b>' + g.direito + '</b> · Gozados/em gozo: <b>' + (g.gozado + g.emGozo) + '</b> · Autorizados a gozar: <b>' + g.aGozar + '</b> · Saldo: <b>' + g.saldo + ' dia(s)</b>' + (g.previsto ? ' · Só programados: ' + g.previsto : '') + '</p>' +
        '<table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr><th>#</th><th>Início</th><th>Fim</th><th>Dias</th><th>Situação</th></tr></thead><tbody>' +
        g.parcelas.map((p, i) => '<tr><td>' + (i + 1) + 'ª</td><td>' + fd(p.inicio) + '</td><td>' + fd(p.fim) + '</td><td>' + p.dias + '</td><td>' + sit[p.situacao] + '</td></tr>').join('') + '</tbody></table>';
    });
    const w = window.open('', '_blank');
    if (!w) { toast('Permita pop-ups para imprimir.', 'error'); return; }
    w.document.write('<html><head><meta charset="UTF-8"><title>Extrato de férias</title><style>body{font-family:Arial,sans-serif;padding:20px;color:#111;font-size:12px}th,td{border:1px solid #999;padding:4px 6px;text-align:left}th{background:#eee}</style></head><body>' +
      '<p style="font-size:11px;color:#555">' + e(cfg.nomeOrganizacao || '') + '</p>' + html +
      (typeof getAssinaturaCoordenador === 'function' ? getAssinaturaCoordenador() : '') + '</body></html>');
    w.document.close(); w.focus(); w.print();
  };

  // ---------- painel de saldos: seção de férias ----------
  FS.estado = { busca: '', setor: '', sit: null, visao: null };
  const SITS = {
    periodo: [['saldo', 'Com dias a gozar ou a autorizar'], ['aberto', 'Com saldo a autorizar'], ['excedido', 'Autorizado acima do direito'], ['fora', 'Divisão fora do padrão'], ['quitado', 'Quitados'], ['', 'Todos os períodos']],
    total: [['comsaldo', 'Com saldo de férias'], ['acumulado', 'Acumulando (2 períodos ou mais)'], ['falta', 'Férias autorizadas sem saldo'], ['reg', 'Com férias regulamentares'], ['prem', 'Com férias-prêmio'], ['neg', 'Saldo negativo'], ['zerado', 'Sem saldo'], ['semrh', 'Sem dados do RH'], ['', 'Todos os efetivos']]
  };

  function linhasPainel() {
    const progs = DB.programacoes();
    const linhas = [];
    srvsAcessiveis().filter(ehEfetivo).forEach(s => {
      FS.resumo(s.id, progs).forEach(g => linhas.push({ s: s, g: g }));
    });
    return linhas;
  }

  function garantirSecao() {
    const painel = document.getElementById('panel-saldos');
    if (!painel || document.getElementById('fs-secao')) return !!painel;
    const tit = painel.querySelector('.section-title');
    if (tit && /Folgas e Banco de Horas/.test(tit.textContent)) tit.textContent = '⚖️ Painel de Saldos — Férias, Folgas e Banco de Horas';
    const sec = document.createElement('div');
    sec.id = 'fs-secao';
    sec.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin:4px 0 10px">' +
      '<div class="section-title" style="margin:0">🌴 Saldo de férias (efetivos)</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-primary btn-sm" onclick="FS.abrirImportacaoRH()">📥 Importar saldo do RH</button><button class="btn btn-success btn-sm" onclick="FS.exportar()">📊 Exportar Excel</button></div></div>' +
      '<div id="fs-base-info" style="font-size:.78rem;color:var(--muted);margin:-4px 0 10px"></div>' +
      '<div class="mx-kpis" id="fs-kpis"></div>' +
      '<div class="mx-toolbar">' +
      '<select id="fs-visao" onchange="FS.estado.visao=this.value;FS.estado.sit=null;FS.renderPainel()"><option value="total">Saldo total (planilha do RH)</option><option value="periodo">Por período aquisitivo</option></select>' +
      '<input id="fs-busca" type="text" placeholder="Buscar servidor, matrícula ou período..." oninput="FS.estado.busca=this.value;FS.renderPainel()">' +
      '<select id="fs-setor" onchange="FS.estado.setor=this.value;FS.renderPainel()"><option value="">Todos os setores</option></select>' +
      '<select id="fs-sit" onchange="FS.estado.sit=this.value;FS.renderPainel()"></select>' +
      '</div>' +
      '<div class="table-wrap card" style="padding:0;margin-bottom:24px"><table><thead><tr id="fs-head"></tr></thead><tbody id="fs-body"></tbody></table></div>';
    const kpisFolga = document.getElementById('mx-sal-kpis');
    if (kpisFolga) kpisFolga.parentNode.insertBefore(sec, kpisFolga);
    else painel.appendChild(sec);
    const sub = document.createElement('div');
    sub.className = 'section-title'; sub.textContent = '🏖️ Folgas e banco de horas';
    if (kpisFolga) kpisFolga.parentNode.insertBefore(sub, kpisFolga);
    return true;
  }

  function filtrar(linhas) {
    const q = (FS.estado.busca || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return linhas.filter(({ s, g }) => {
      if (FS.estado.setor && (s.setor || '') !== FS.estado.setor) return false;
      if (q && !(String(s.nome) + ' ' + (s.matricula || '') + ' ' + g.ref).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q)) return false;
      switch (FS.estado.sit) {
        case 'saldo': return g.saldo > 0 || g.aGozar > 0 || g.emGozo > 0;
        case 'aberto': return g.saldo > 0;
        case 'excedido': return g.saldo < 0;
        case 'fora': return !g.comboOk;
        case 'quitado': return g.saldo === 0 && g.aGozar === 0 && g.emGozo === 0;
        default: return true;
      }
    });
  }

  function linhasTotal() {
    const progs = DB.programacoes();
    return srvsAcessiveis().filter(ehEfetivo).map(s => ({ s: s,
      reg: FS.saldoTotal ? FS.saldoTotal(s.id, 'anual', progs) : null,
      regLinha: FS.saldoNaLinhaDoTempo ? FS.saldoNaLinhaDoTempo(s.id, 'anual', progs) : null,
      prem: FS.saldoTotal ? FS.saldoTotal(s.id, 'premio', progs) : null }));
  }
  function filtrarTotal(linhas) {
    const q = (FS.estado.busca || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return linhas.filter(l => {
      if (FS.estado.setor && (l.s.setor || '') !== FS.estado.setor) return false;
      if (q && !(String(l.s.nome) + ' ' + (l.s.matricula || '')).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q)) return false;
      const r = l.reg ? l.reg.saldo : 0, p = l.prem ? l.prem.saldo : 0, tem = !!(l.reg || l.prem);
      switch (FS.estado.sit) {
        case 'acumulado': return !!(l.reg && l.reg.acumulado);
        case 'falta': return !!(l.regLinha && l.regLinha.saldo < 0);
        case 'comsaldo': return r > 0 || p > 0;
        case 'reg': return r > 0;
        case 'prem': return p > 0;
        case 'neg': return (l.regLinha && l.regLinha.saldo < 0) || p < 0;
        case 'zerado': return tem && r <= 0 && p <= 0;
        case 'semrh': return !tem;
        default: return true;
      }
    });
  }
  function celSaldo(t, linha) {
    if (!t) return '<td class="mx-num" style="color:var(--muted)">—</td><td class="mx-num" style="color:var(--muted)">—</td><td class="mx-num" style="color:var(--muted)">—</td>';
    const fd2 = (x) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(x || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
    let nota = FS.fmtMeses(t.saldo);
    if (t.saldo < 0 && linha && linha.saldo >= 0 && t.proximo) nota = '✓ coberto pelo período de ' + fd2(t.proximo);
    else if (linha && linha.saldo < 0) nota = '⚠️ faltam ' + (-linha.saldo) + ' dias em ' + fd2(linha.data);
    else if (t.acumulado) nota = FS.fmtMeses(t.saldo) + ' · acumulando';
    return '<td class="mx-num">' + t.meses + ' m' + (t.creditos ? '<div style="font-size:.66rem;color:var(--success)">+' + t.creditos + ' dias novos</div>' : '') + '</td>' +
      '<td class="mx-num">' + (t.usado ? '−' + t.usado : '—') + (t.previsto ? '<div style="font-size:.66rem;color:var(--muted)">+' + t.previsto + ' prog.</div>' : '') + '</td>' +
      '<td class="mx-num ' + (linha && linha.saldo < 0 ? 'mx-neg' : '') + '"><strong>' + t.saldo + '</strong><div style="font-size:.66rem;color:' + (linha && linha.saldo < 0 ? 'var(--danger)' : 'var(--muted)') + '">' + nota + '</div>' +
      (t.proximo && !(t.saldo < 0) ? '<div style="font-size:.62rem;color:var(--muted)">+' + (t.unidade || 30) + ' em ' + fd2(t.proximo) + '</div>' : '') + '</td>';
  }
  function renderTotal() {
    const todas = linhasTotal();
    const linhas = filtrarTotal(todas).sort((a, b) => ((b.reg ? b.reg.saldo : -1e9) + (b.prem ? b.prem.saldo : 0)) - ((a.reg ? a.reg.saldo : -1e9) + (a.prem ? a.prem.saldo : 0)) || a.s.nome.localeCompare(b.s.nome));
    const soma = (k) => todas.reduce((a, l) => a + (l[k] && l[k].saldo > 0 ? l[k].saldo : 0), 0);
    const semRh = todas.filter(l => !l.reg && !l.prem).length;
    const neg = todas.filter(l => (l.regLinha && l.regLinha.saldo < 0) || (l.prem && l.prem.saldo < 0)).length;
    const acum = todas.filter(l => l.reg && l.reg.acumulado).length;
    document.getElementById('fs-kpis').innerHTML =
      '<div class="mx-kpi info"><div class="mx-kpi-val">' + soma('reg') + '</div><div class="mx-kpi-lbl">Dias de férias regulam. em saldo</div></div>' +
      '<div class="mx-kpi info"><div class="mx-kpi-val">' + soma('prem') + '</div><div class="mx-kpi-lbl">Dias de férias-prêmio em saldo</div></div>' +
      '<div class="mx-kpi"><div class="mx-kpi-val">' + todas.filter(l => (l.reg && l.reg.saldo > 0) || (l.prem && l.prem.saldo > 0)).length + '</div><div class="mx-kpi-lbl">Servidores com saldo</div></div>' +
      '<div class="mx-kpi ' + (neg ? 'bad' : '') + '"><div class="mx-kpi-val">' + neg + '</div><div class="mx-kpi-lbl">Férias autorizadas sem saldo</div></div>' +
      '<div class="mx-kpi ' + (acum ? 'bad' : '') + '"><div class="mx-kpi-val">' + acum + '</div><div class="mx-kpi-lbl">Acumulando 2+ períodos</div></div>' +
      '<div class="mx-kpi ' + (semRh ? 'bad' : '') + '"><div class="mx-kpi-val">' + semRh + '</div><div class="mx-kpi-lbl">Efetivos sem dados do RH</div></div>';
    document.getElementById('fs-head').innerHTML = '<th>Servidor</th><th>Setor</th><th class="mx-num">Regulam. RH</th><th class="mx-num">Autorizado desde</th><th class="mx-num">Saldo regulam. (dias)</th><th class="mx-num">Prêmio RH</th><th class="mx-num">Autorizado desde</th><th class="mx-num">Saldo prêmio (dias)</th><th></th>';
    document.getElementById('fs-body').innerHTML = !linhas.length
      ? '<tr><td colspan="9" style="text-align:center;color:var(--muted);padding:24px">Nenhum servidor nesta situação.</td></tr>'
      : linhas.slice(0, 400).map(l => '<tr><td><button class="mx-link" onclick="FS.abrirExtrato(\'' + js(l.s.id) + '\')">' + e(l.s.nome) + '</button><div style="font-size:.7rem;color:var(--muted)">Mat. ' + e(l.s.matricula || '-') + '</div></td>' +
        '<td>' + e(l.s.setor || '-') + '</td>' + celSaldo(l.reg, l.regLinha) + celSaldo(l.prem, null) +
        '<td style="white-space:nowrap"><button class="btn btn-ghost btn-sm" onclick="FS.abrirExtrato(\'' + js(l.s.id) + '\')">📋 Extrato</button></td></tr>').join('');
    FS._filtradasTotal = linhas;
  }

  FS.renderPainel = function () {
    if (!garantirSecao()) return;
    const base = FS.baseRH ? FS.baseRH() : null;
    if (!FS.estado.visao) FS.estado.visao = base ? 'total' : 'periodo';
    if (FS.estado.sit === null) FS.estado.sit = FS.estado.visao === 'total' ? 'comsaldo' : 'saldo';
    const selV = document.getElementById('fs-visao'); if (selV) selV.value = FS.estado.visao;
    const selS = document.getElementById('fs-sit');
    if (selS) selS.innerHTML = SITS[FS.estado.visao].map(o => '<option value="' + o[0] + '"' + (o[0] === FS.estado.sit ? ' selected' : '') + '>' + o[1] + '</option>').join('');
    const info = document.getElementById('fs-base-info');
    if (info) info.innerHTML = base
      ? '📄 Saldo do RH: planilha de <strong>' + fd(base.dataBase) + '</strong> (' + Object.keys(base.itens).length + ' servidores). Depois dela, somam-se +30 dias a cada aniversário de admissão' +
        (FS.premioAutomatico() ? ' e +90 dias de férias-prêmio a cada 5 anos' : '') + ', e abatem as parcelas autorizadas.' +
        ' <label style="display:inline-flex;gap:5px;align-items:center;margin-left:8px;cursor:pointer"><input type="checkbox" style="width:auto" ' + (FS.premioAutomatico() ? 'checked' : '') + ' onchange="FS.definirPremioAuto(this.checked)"> somar férias-prêmio por quinquênio</label>'
      : '⚠️ Ainda não há planilha do RH importada. Use <strong>📥 Importar saldo do RH</strong> para carregar os meses acumulados de cada servidor.';
    if (FS.estado.visao === 'total') {
      const sel = document.getElementById('fs-setor');
      if (sel) {
        const setores = [...new Set(srvsAcessiveis().filter(ehEfetivo).map(s => s.setor).filter(Boolean))].sort((a, b) => a.localeCompare(b));
        sel.innerHTML = '<option value="">Todos os setores</option>' + setores.map(x => '<option value="' + e(x) + '"' + (x === FS.estado.setor ? ' selected' : '') + '>' + e(x) + '</option>').join('');
      }
      renderTotal();
      return;
    }
    document.getElementById('fs-head').innerHTML = '<th>Servidor</th><th>Setor</th><th>Período</th><th class="mx-num">Direito</th><th class="mx-num">Gozados</th><th class="mx-num">Autoriz. a gozar</th><th class="mx-num">Saldo</th><th class="mx-num">Só programados</th><th></th>';
    const todas = linhasPainel();
    const sel = document.getElementById('fs-setor');
    if (sel) {
      const setores = [...new Set(todas.map(l => l.s.setor).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      sel.innerHTML = '<option value="">Todos os setores</option>' + setores.map(x => '<option value="' + e(x) + '"' + (x === FS.estado.setor ? ' selected' : '') + '>' + e(x) + '</option>').join('');
    }
    const linhas = filtrar(todas).sort((a, b) => (b.g.saldo - a.g.saldo) || a.s.nome.localeCompare(b.s.nome));
    const abertos = todas.filter(l => l.g.saldo > 0);
    const excedidos = todas.filter(l => l.g.saldo < 0).length;
    const fora = todas.filter(l => !l.g.comboOk).length;
    document.getElementById('fs-kpis').innerHTML =
      '<div class="mx-kpi info"><div class="mx-kpi-val">' + abertos.reduce((a, l) => a + l.g.saldo, 0) + '</div><div class="mx-kpi-lbl">Dias de férias a autorizar</div></div>' +
      '<div class="mx-kpi"><div class="mx-kpi-val">' + new Set(abertos.map(l => l.s.id)).size + '</div><div class="mx-kpi-lbl">Servidores com saldo</div></div>' +
      '<div class="mx-kpi ok"><div class="mx-kpi-val">' + todas.reduce((a, l) => a + l.g.aGozar, 0) + '</div><div class="mx-kpi-lbl">Dias autorizados a gozar</div></div>' +
      '<div class="mx-kpi ' + (excedidos ? 'bad' : '') + '"><div class="mx-kpi-val">' + excedidos + '</div><div class="mx-kpi-lbl">Acima do direito</div></div>' +
      '<div class="mx-kpi ' + (fora ? 'bad' : '') + '"><div class="mx-kpi-val">' + fora + '</div><div class="mx-kpi-lbl">Divisão fora do padrão</div></div>';
    const body = document.getElementById('fs-body');
    body.innerHTML = !linhas.length
      ? '<tr><td colspan="9" style="text-align:center;color:var(--muted);padding:24px">Nenhum período nesta situação.</td></tr>'
      : linhas.slice(0, 300).map(({ s, g }) => {
        const cls = g.saldo < 0 ? 'mx-neg' : '';
        return '<tr><td><button class="mx-link" onclick="FS.abrirExtrato(\'' + js(s.id) + '\')">' + e(s.nome) + '</button><div style="font-size:.7rem;color:var(--muted)">Mat. ' + e(s.matricula || '-') + '</div></td>' +
          '<td>' + e(s.setor || '-') + '</td>' +
          '<td>' + (g.tipo === 'premio' ? '🏆 ' : '🌴 ') + e(g.ref) + (!g.comboOk ? ' <span class="tag tag-warn" style="font-size:.6rem" title="Divisão fora do padrão">⚠️</span>' : '') + '</td>' +
          '<td class="mx-num">' + g.direito + '</td><td class="mx-num">' + (g.gozado + g.emGozo) + '</td><td class="mx-num">' + (g.aGozar || '—') + '</td>' +
          '<td class="mx-num ' + cls + '"><strong>' + g.saldo + '</strong></td><td class="mx-num">' + (g.previsto || '—') + '</td>' +
          '<td style="white-space:nowrap"><button class="btn btn-ghost btn-sm" onclick="FS.abrirExtrato(\'' + js(s.id) + '\')">📋 Extrato</button></td></tr>';
      }).join('');
    FS._filtradas = linhas;
  };

  FS.exportar = function () {
    FS.renderPainel();
    if (FS.estado.visao === 'total') {
      const b = FS.baseRH();
      const cel = (t, k) => t ? t[k] : '';
      const linhasT = (FS._filtradasTotal || []).map(l => ({
        'Matrícula': l.s.matricula || '', 'Servidor': l.s.nome, 'Setor': l.s.setor || '', 'Cargo': l.s.cargo || '',
        'Regulam. RH (meses)': cel(l.reg, 'meses'), 'Novos períodos depois da planilha (dias)': cel(l.reg, 'creditos'), 'Regulam. autorizado desde a base (dias)': cel(l.reg, 'usado'), 'Saldo regulam. (dias)': cel(l.reg, 'saldo'),
        'Prêmio RH (meses)': cel(l.prem, 'meses'), 'Prêmio autorizado desde a base (dias)': cel(l.prem, 'usado'), 'Saldo prêmio (dias)': cel(l.prem, 'saldo'),
        'Data-base RH': b ? fd(b.dataBase) : ''
      }));
      const nome = 'saldo_ferias_total_' + isoHoje(), abas = [{ nome: 'Saldo de férias', linhas: linhasT }];
      if (window.MX && typeof MX.baixarExcel === 'function') MX.baixarExcel(nome, abas); else toast('Exportação indisponível neste navegador.', 'error');
      return;
    }
    const linhas = (FS._filtradas || []).map(({ s, g }) => ({
      'Matrícula': s.matricula || '', 'Servidor': s.nome, 'Setor': s.setor || '', 'Tipo': g.tipo === 'premio' ? 'Prêmio' : 'Regulamentar',
      'Período aquisitivo': g.ref, 'Direito': g.direito, 'Gozados/em gozo': g.gozado + g.emGozo, 'Autorizados a gozar': g.aGozar,
      'Saldo a autorizar': g.saldo, 'Só programados': g.previsto,
      'Parcelas': g.parcelas.map(p => fd(p.inicio) + '–' + fd(p.fim) + ' (' + p.dias + 'd, ' + p.situacao + ')').join('; ')
    }));
    if (typeof baixarExcel === 'function') baixarExcel('saldo_ferias_' + isoHoje(), [{ nome: 'Saldo de férias', linhas: linhas }]);
    else if (window.MX && typeof MX.baixarExcel === 'function') MX.baixarExcel('saldo_ferias_' + isoHoje(), [{ nome: 'Saldo de férias', linhas: linhas }]);
    else if (window.XLSX) {
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(linhas), 'Saldo de férias'); XLSX.writeFile(wb, 'saldo_ferias_' + isoHoje() + '.xlsx');
    } else toast('Exportação indisponível neste navegador.', 'error');
  };

  function atualizarTelas() {
    try { if (document.getElementById('panel-saldos')) FS.renderPainel(); } catch (err) { console.warn(err); }
    try { if (typeof renderProgramacoes === 'function') renderProgramacoes(); } catch (err) { /* tela fechada */ }
    try { if (typeof renderCalendario === 'function') renderCalendario(); } catch (err) { /* tela fechada */ }
    try { if (typeof renderAutorizacoes === 'function') renderAutorizacoes(); } catch (err) { /* tela fechada */ }
  }
  FS.atualizarTelas = atualizarTelas;

  // Pendura no Painel de Saldos (criado por melhorias.js)
  function instalar() {
    if (window.MX && typeof MX.renderSaldos === 'function' && !MX.renderSaldos.__fs) {
      const orig = MX.renderSaldos;
      const novo = function () { const r = orig.apply(this, arguments); try { FS.renderPainel(); } catch (err) { console.warn('Saldo de férias:', err); } return r; };
      novo.__fs = true;
      MX.renderSaldos = novo;
    }
    if (typeof window.showTab === 'function' && !window.showTab.__fs) {
      const origTab = window.showTab;
      const novoTab = function (tab) {
        const r = origTab.apply(this, arguments);
        if (tab === 'saldos') { try { FS.renderPainel(); } catch (err) { console.warn('Saldo de férias:', err); } }
        return r;
      };
      Object.keys(origTab).forEach(k => { novoTab[k] = origTab[k]; });
      novoTab.__fs = true;
      window.showTab = novoTab;
    }
    garantirSecao();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(instalar, 0));
  else setTimeout(instalar, 0);
  setTimeout(instalar, 1500);
})();
