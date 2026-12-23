/* =====================================================================
   PONTO ELETRÔNICO (SECULLUM RH) — consulta, só leitura
   ---------------------------------------------------------------------
   Tela do administrador: registra a autorização, liga a integração, testa
   a conexão, copia as batidas do período e mostra o ponto do servidor.
   Quem fala com o Secullum é a função atlas-secullum, no Supabase; a senha
   nunca passa pelo navegador. Nada é alterado no Secullum.
===================================================================== */
(function () {
  'use strict';
  const SEC = window.SEC = {};
  const e = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t) => { if (typeof toastMsg === 'function') toastMsg(m, t || 'info'); };
  const ehAdmin = () => { try { return JSON.parse(sessionStorage.getItem('ferias_sessao') || '{}').role === 'admin'; } catch (err) { return false; } };
  const br = (s) => String(s || '').slice(0, 10).split('-').reverse().join('/');
  const ORIGENS = { 1: 'Relógio', 2: 'Manual', 3: 'Pré-assinalada', 4: 'Check-in', 5: 'Web', 6: 'App', 7: 'App (offline)', 8: 'Integração' };
  let est = null, ocupado = false, vez = 0;

  // ---------- contas (testadas em testes/secullum.test.js) ----------
  const min = (h) => +h.slice(0, 2) * 60 + +h.slice(3, 5);
  SEC.fmtMin = (m) => Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0');
  /** Agrupa por dia e soma os pares entrada/saída. Número ímpar de batidas = dia incompleto. */
  SEC.porDia = function (batidas) {
    const dias = {};
    batidas.forEach(b => { if (b.tipo !== 3) (dias[b.data] = dias[b.data] || []).push(b); });
    return Object.keys(dias).sort().map(d => {
      const l = dias[d].sort((a, b) => min(a.hora) - min(b.hora));
      const incompleto = l.length % 2 === 1; let m = 0;
      if (!incompleto) for (let i = 0; i < l.length; i += 2) m += min(l[i + 1].hora) - min(l[i].hora);
      return { data: d, batidas: l, minutos: m, incompleto: incompleto };
    });
  };
  SEC.limitesMes = function (mes) {
    const p = mes.split('-'); return { inicio: mes + '-01', fim: mes + '-' + String(new Date(+p[0], +p[1], 0).getDate()).padStart(2, '0') };
  };

  async function chamar(corpo) {
    const { data, error } = await supabaseClient.functions.invoke('atlas-secullum', { body: corpo });
    if (!error) return data;
    let msg = 'Não foi possível falar com a integração.';
    try { const j = await error.context.json(); if (j && j.erro) msg = j.erro; } catch (err) { /* sem detalhe */ }
    throw new Error(msg);
  }
  const servidores = () => DB.servidores().filter(s => typeof servidorAtivo !== 'function' || servidorAtivo(s)).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  const temCpf = (s) => String(s.cpf || '').replace(/\D/g, '').length === 11;

  function painel() {
    if (!ehAdmin()) { const t = document.getElementById('tab-secullum'); if (t) t.style.display = 'none'; return null; }
    let t = document.getElementById('tab-secullum');
    if (!t) {
      const ref = document.getElementById('tab-sistemas'); if (!ref) return null;
      t = document.createElement('button'); t.className = 'tab-btn'; t.id = 'tab-secullum';
      t.setAttribute('onclick', "showTab('secullum')");
      t.innerHTML = '<i class="fa-solid fa-fingerprint"></i><span class="tab-label">Ponto Eletrônico</span>';
      ref.insertAdjacentElement('beforebegin', t);
    }
    t.style.display = '';
    let p = document.getElementById('panel-secullum');
    if (!p) {
      const ref = document.querySelector('.tab-panel'); if (!ref) return null;
      p = document.createElement('div'); p.className = 'tab-panel'; p.id = 'panel-secullum'; p.style.color = 'var(--text)'; ref.parentNode.appendChild(p);
    }
    return p;
  }

  SEC.render = async function () {
    const p = painel(); if (!p) return;
    if (!est) p.innerHTML = '<div class="section-title">🕒 Ponto Eletrônico (Secullum)</div><p>Carregando…</p>';
    const [cfg, sync, vinc, st] = await Promise.all([
      supabaseClient.from('secullum_config').select('*').eq('id', 1).maybeSingle(),
      supabaseClient.from('secullum_sync').select('*').order('criadoEm', { ascending: false }).limit(5),
      supabaseClient.from('secullum_vinculos').select('*'),
      chamar({ acao: 'status' }).catch(() => ({ acesso: null }))
    ]);
    if (cfg.error || !cfg.data) { p.innerHTML = '<div class="mx-note warn">Não foi possível abrir a configuração do ponto.</div>'; return; }
    est = { cfg: cfg.data, sync: sync.data || [], vinc: vinc.data || [], acesso: st.acesso };
    const c = est.cfg, lista = servidores(), semCpf = lista.filter(s => !temCpf(s));
    const passo = (ok, t) => '<li style="margin:4px 0">' + (ok ? '✅' : '⬜') + ' ' + t + '</li>';
    const mes = (document.getElementById('sec-mes') || {}).value || new Date().toLocaleDateString('en-CA').slice(0, 7);
    const sel = (document.getElementById('sec-srv') || {}).value || '';
    const op = (marcado, filtro) => '<option value="">Selecione…</option>' + lista.filter(filtro).map(s => '<option value="' + e(s.id) + '"' + (marcado === String(s.id) ? ' selected' : '') + '>' + e(s.nome) + '</option>').join('');
    p.innerHTML = '<div class="section-title">🕒 Ponto Eletrônico (Secullum)</div>' +
      '<div class="mx-note" style="font-size:.8rem;margin-bottom:12px">Consulta das batidas do Secullum. <strong>Só leitura:</strong> nada é alterado lá. O motivo dos afastamentos não é copiado.</div>' +
      '<div class="card" style="margin-bottom:14px"><h3>Situação</h3><ul style="list-style:none;padding:0;font-size:.85rem">' +
        passo(c.ativo, 'Autorização registrada e integração ligada') +
        passo(est.acesso === true, 'Usuário e senha da integração cadastrados no Supabase' + (est.acesso === null ? ' (não foi possível conferir)' : '')) +
        passo(est.sync.some(x => x.acao === 'testar' && x.ok), 'Conexão testada') +
        passo(est.sync.some(x => x.acao === 'sincronizar' && x.ok), 'Primeira cópia de batidas') + '</ul>' +
        (semCpf.length ? '<details style="font-size:.8rem"><summary>⚠️ ' + semCpf.length + ' servidor(es) sem CPF no Atlas podem não ser encontrados</summary>' + semCpf.map(s => e(s.nome)).join('<br>') + '</details>' : '') + '</div>' +
      '<div class="card" style="margin-bottom:14px"><h3>Autorização</h3><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px">' +
        '<div class="field"><label>Autorizado por</label><input id="sec-aut" maxlength="120" value="' + e(c.autorizadoPor) + '" placeholder="Nome e cargo"></div>' +
        '<div class="field"><label>Documento</label><input id="sec-doc" maxlength="120" value="' + e(c.documento) + '" placeholder="Ofício nº / data"></div>' +
        '<div class="field"><label>Alcance</label><select id="sec-modo"><option value="teste"' + (c.modo === 'teste' ? ' selected' : '') + '>Teste (até 3 servidores)</option><option value="completo"' + (c.modo === 'completo' ? ' selected' : '') + '>Todos os servidores do Atlas</option></select></div>' +
        [0, 1, 2].map(i => '<div class="field"><label>Servidor de teste ' + (i + 1) + '</label><select class="sec-teste">' + op(String(c.servidoresTeste[i] || ''), temCpf) + '</select></div>').join('') + '</div>' +
        '<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-primary btn-sm" onclick="SEC.salvar(' + c.ativo + ')">💾 Salvar</button>' +
        (c.ativo ? '<button class="btn btn-ghost btn-sm" onclick="SEC.salvar(false)">Desligar integração</button>' : '<button class="btn btn-success btn-sm" onclick="SEC.salvar(true)">Ligar integração</button>') + '</div></div>' +
      '<div class="card" style="margin-bottom:14px"><h3>Batidas</h3><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">' +
        '<div class="field"><label>Mês</label><input type="month" id="sec-mes" value="' + e(mes) + '" onchange="SEC.ver()"></div>' +
        '<div class="field" style="flex:1;min-width:200px"><label>Servidor</label><select id="sec-srv" onchange="SEC.ver()">' + op(sel, () => true) + '</select></div>' +
        '<button class="btn btn-ghost btn-sm" onclick="SEC.acao(\'testar\')">🔌 Testar conexão</button>' +
        '<button class="btn btn-primary btn-sm" onclick="SEC.acao(\'sincronizar\')">🔄 Buscar batidas do mês</button></div><div id="sec-ver" style="margin-top:12px"></div></div>' +
      '<div class="card"><h3>Últimas consultas</h3>' + (est.sync.length ? '<div class="table-wrap"><table style="font-size:.8rem"><tbody>' + est.sync.map(x => '<tr><td>' + e(new Date(x.criadoEm).toLocaleString('pt-BR')) + '</td><td>' + (x.acao === 'testar' ? 'Teste de conexão' : 'Batidas de ' + br(x.inicio) + ' a ' + br(x.fim)) + '</td><td>' +
        (x.ok ? '✅ ' + (x.resumo.batidas != null ? x.resumo.batidas + ' batidas, ' + x.resumo.encontrados + ' de ' + x.resumo.servidoresAtlas + ' servidores encontrados' : 'Conectou') : '❌ ' + e(x.erro)) + '</td></tr>').join('') + '</tbody></table></div>' : '<p style="font-size:.8rem;color:var(--muted)">Nenhuma consulta ainda.</p>') + '</div>';
    SEC.ver();
  };

  SEC.salvar = async function (ligar) {
    const v = (id) => document.getElementById(id).value.trim();
    const testes = Array.from(new Set(Array.from(document.querySelectorAll('.sec-teste')).map(x => x.value).filter(Boolean)));
    const novo = { ativo: ligar, autorizadoPor: v('sec-aut'), documento: v('sec-doc'), modo: v('sec-modo'), servidoresTeste: testes, atualizadoEm: new Date().toISOString() };
    if (ligar && (novo.autorizadoPor.length < 3 || novo.documento.length < 3)) return toast('Informe quem autorizou e o documento da autorização.', 'warning');
    if (ligar && novo.modo === 'completo' && est.cfg.modo !== 'completo' && !confirm('Copiar as batidas de TODOS os servidores do Atlas? Confirme que a autorização cobre isso.')) return;
    const { data, error } = await supabaseClient.from('secullum_config').update(novo).eq('id', 1).select('id');
    if (error || !data || !data.length) return toast('Não foi possível salvar.', 'error');
    toast(ligar ? 'Integração ligada.' : 'Salvo. A integração está desligada.', 'success');
    SEC.render();
  };

  SEC.acao = async function (acao) {
    if (ocupado) return; ocupado = true;
    toast(acao === 'testar' ? 'Testando a conexão…' : 'Buscando as batidas…', 'info');
    try {
      const mes = document.getElementById('sec-mes').value;
      if (acao === 'sincronizar' && !mes) throw new Error('Escolha o mês.');
      const r = await chamar(Object.assign({ acao: acao }, acao === 'sincronizar' ? SEC.limitesMes(mes) : {}));
      toast(acao === 'testar' ? 'Conexão funcionando.' : r.resumo.batidas + ' batidas copiadas.', 'success');
    } catch (err) { toast(err.message, 'error'); }
    ocupado = false; SEC.render();
  };

  SEC.ver = async function () {
    const box = document.getElementById('sec-ver'); if (!box) return;
    const id = document.getElementById('sec-srv').value, mes = document.getElementById('sec-mes').value, n = ++vez;
    if (!id || !mes) { box.innerHTML = '<p style="font-size:.8rem;color:var(--muted)">Escolha o mês e o servidor para ver o ponto.</p>'; return; }
    const l = SEC.limitesMes(mes);
    const [b, a] = await Promise.all([
      supabaseClient.from('secullum_batidas').select('*').eq('srvId', id).gte('data', l.inicio).lte('data', l.fim),
      supabaseClient.from('secullum_afastamentos').select('*').eq('srvId', id).lte('inicio', l.fim).gte('fim', l.inicio)
    ]);
    if (n !== vez) return;
    if (b.error || a.error) { box.innerHTML = '<div class="mx-note warn">Não foi possível ler as batidas.</div>'; return; }
    const dias = SEC.porDia(b.data), v = est.vinc.find(x => x.srvId === id);
    const afast = a.data.map(x => '<div class="mx-note" style="font-size:.8rem">Afastamento de ' + br(x.inicio) + ' a ' + br(x.fim) + (x.justificativa ? ' (' + e(x.justificativa) + ')' : '') + '</div>').join('');
    if (!dias.length) { box.innerHTML = afast + '<p style="font-size:.8rem">Nenhuma batida copiada neste mês.' + (v ? '' : ' Este servidor ainda não foi encontrado no Secullum.') + '</p>'; return; }
    const total = dias.reduce((s, d) => s + d.minutos, 0), inc = dias.filter(d => d.incompleto).length;
    box.innerHTML = afast + '<p style="font-size:.85rem"><strong>' + dias.length + '</strong> dias com batida · <strong>' + SEC.fmtMin(total) + '</strong> somadas' + (inc ? ' · <strong>' + inc + '</strong> dia(s) incompleto(s), fora da soma' : '') + '</p>' +
      '<div class="table-wrap"><table style="font-size:.8rem"><thead><tr><th>Dia</th><th>Batidas</th><th>Horas</th></tr></thead><tbody>' + dias.map(d => '<tr><td>' + br(d.data) + '</td><td>' + d.batidas.map(x => '<span title="' + e(ORIGENS[x.origem] || 'Origem não informada') + '">' + e(x.hora) + (x.origem === 2 ? ' ✏️' : '') + '</span>').join(' · ') + '</td><td>' + (d.incompleto ? '⚠️ incompleto' : SEC.fmtMin(d.minutos)) + '</td></tr>').join('') + '</tbody></table></div>' +
      '<p style="font-size:.74rem;color:var(--muted)">Soma simples de entrada e saída, só para conferência: não considera horário contratado, tolerância, abonos nem plantão que passa da meia-noite. O cálculo oficial é o do Secullum. ✏️ = incluída manualmente.</p>';
  };

  function instalar() {
    painel();
    if (typeof window.showTab === 'function' && !window.showTab.__secullum) {
      const orig = window.showTab;
      const novo = function (tab) { painel(); const r = orig.apply(this, arguments); if (tab === 'secullum') SEC.render(); return r; };
      Object.keys(orig).forEach(k => { novo[k] = orig[k]; });
      novo.__secullum = true; window.showTab = novo;
    }
    setInterval(function () { if (!!document.getElementById('tab-secullum') !== ehAdmin()) painel(); }, 3000);
  }
  if (typeof document !== 'undefined') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', instalar); else instalar(); }
})();
