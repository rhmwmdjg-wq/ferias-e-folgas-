/* =====================================================================
   "NÃO VAI GOZAR" — resolver férias programadas que não vão acontecer
   ---------------------------------------------------------------------
   Ex.: servidora em licença-maternidade com férias programadas. Na Central
   de Pendências (e em Programar Férias), o botão 🚫 abre esta janela:
     • Remarcar: muda as datas (mantém os dias e o período aquisitivo);
     • Cancelar: retira a programação. Se não tinha autorização, nada saiu
       do saldo; se tinha, os dias voltam ao saldo de férias.
   O motivo fica registrado no histórico (logs) e, ao remarcar, na
   observação da programação.
===================================================================== */
(function () {
  'use strict';
  const FNG = window.FNG = {};
  const e = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dataDe = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const fd = (s) => { const d = dataDe(s); return d ? d.toLocaleDateString('pt-BR') : '—'; };
  const somar = (s, n) => { const d = dataDe(s); d.setDate(d.getDate() + n); return iso(d); };
  const dias = (a, b) => Math.round((dataDe(b) - dataDe(a)) / 86400000) + 1;
  const toast = (m, t, d) => { if (typeof toastMsg === 'function') toastMsg(m, t || 'info', d); };
  const MOTIVOS = ['Licença-maternidade', 'Licença para tratamento de saúde', 'Licença sem vencimento / afastamento', 'Pediu para remarcar', 'Desistiu das férias neste período', 'Outro'];
  let _id = null;

  FNG.abrir = function (progId) {
    const p = DB.programacoes().find(x => x.id === progId);
    if (!p) return toast('Programação não encontrada.', 'error');
    const s = DB.servidores().find(x => x.id === p.srvId) || {};
    _id = progId;
    const fim = p.fim || p.inicio, n = dias(p.inicio, fim);
    const old = document.getElementById('modal-fng'); if (old) old.remove();
    const bg = document.createElement('div');
    bg.className = 'modal-bg open'; bg.id = 'modal-fng';
    bg.innerHTML = `
      <div class="modal" style="max-width:540px">
        <h3 style="margin-bottom:4px">🚫 Férias que não vão acontecer</h3>
        <div style="font-size:.82rem;color:var(--muted);margin-bottom:12px"><strong>${e(s.nome || '')}</strong> · férias ${p.tipo === 'premio' ? 'prêmio' : 'anuais'} de ${fd(p.inicio)} a ${fd(fim)} (${n} dias)
          ${p.autorizado ? ' · <span class="tag tag-green" style="font-size:.65rem">autorização emitida</span>' : ' · <span class="tag" style="font-size:.65rem">só programada</span>'}</div>
        <div class="field"><label>Motivo *</label>
          <select id="fng-motivo">${MOTIVOS.map(m => '<option>' + m + '</option>').join('')}</select></div>
        <div class="field"><label>Observação <small>(opcional — ex.: licença até 15/04/2027)</small></label>
          <input id="fng-obs" type="text" maxlength="200"></div>
        <div class="field"><label>O que fazer com estas férias?</label>
          <div style="display:flex;flex-direction:column;gap:6px;font-size:.84rem">
            <label style="display:flex;gap:8px;align-items:flex-start;cursor:pointer"><input type="radio" name="fng-acao" value="remarcar" checked style="width:auto;margin-top:3px" onchange="FNG.trocar()"><span><strong>Remarcar</strong> para outra data (mantém os ${n} dias e o período)</span></label>
            <label style="display:flex;gap:8px;align-items:flex-start;cursor:pointer"><input type="radio" name="fng-acao" value="cancelar" style="width:auto;margin-top:3px" onchange="FNG.trocar()"><span><strong>Cancelar</strong> esta programação ${p.autorizado ? '(os dias voltam ao saldo de férias)' : '(não mexe no saldo: ela não estava autorizada)'} — dá para programar de novo depois</span></label>
          </div></div>
        <div class="field" id="fng-nova-box"><label>Nova data de início</label>
          <input type="date" id="fng-nova" min="${iso(new Date())}" oninput="FNG.previa()">
          <div id="fng-previa" style="font-size:.78rem;color:var(--muted);margin-top:4px">Pode deixar em branco e remarcar depois em Programar Férias — nesse caso escolha "Cancelar".</div></div>
        <div class="modal-footer">
          <button class="btn btn-ghost" onclick="document.getElementById('modal-fng').remove()">Voltar</button>
          <button class="btn btn-primary" onclick="FNG.confirmar()">Confirmar</button>
        </div>
      </div>`;
    bg.addEventListener('mousedown', ev => { if (ev.target === bg) bg.remove(); });
    document.body.appendChild(bg);
    const mot = document.getElementById('fng-motivo');
    // Licença longa: o mais comum é cancelar e programar de novo quando ela voltar
    mot.addEventListener('change', () => {
      if (/Licença/.test(mot.value)) { document.querySelector('input[name="fng-acao"][value="cancelar"]').checked = true; FNG.trocar(); }
    });
    mot.dispatchEvent(new Event('change'));
  };

  FNG.trocar = function () {
    const rem = document.querySelector('input[name="fng-acao"]:checked').value === 'remarcar';
    document.getElementById('fng-nova-box').style.display = rem ? '' : 'none';
  };
  FNG.previa = function () {
    const p = DB.programacoes().find(x => x.id === _id); if (!p) return;
    const v = document.getElementById('fng-nova').value; const box = document.getElementById('fng-previa');
    if (!v) { box.textContent = ''; return; }
    const n = dias(p.inicio, p.fim || p.inicio);
    box.innerHTML = 'Novo período: <strong>' + fd(v) + ' a ' + fd(somar(v, n - 1)) + '</strong> · retorno em ' + fd(somar(v, n));
  };

  FNG.confirmar = async function () {
    const lista = DB.programacoes();
    const p = lista.find(x => x.id === _id); if (!p) return;
    const s = DB.servidores().find(x => x.id === p.srvId) || {};
    const motivo = document.getElementById('fng-motivo').value;
    const obs = document.getElementById('fng-obs').value.trim();
    const acao = document.querySelector('input[name="fng-acao"]:checked').value;
    const motivoTxt = motivo + (obs ? ' — ' + obs : '');
    const antes = fd(p.inicio) + ' a ' + fd(p.fim || p.inicio);
    if (acao === 'remarcar') {
      const nova = document.getElementById('fng-nova').value;
      if (!nova) return toast('Escolha a nova data de início (ou marque "Cancelar").', 'warning');
      const n = dias(p.inicio, p.fim || p.inicio);
      if (typeof COB !== 'undefined') {
        const ds = []; for (let i = 0; i < n; i++) ds.push(somar(nova, i));
        if (!COB.confirmar(p.srvId, ds, 'Férias remarcadas')) return;
      }
      const eraAutorizada = !!p.autorizado;
      p.inicio = nova; p.fim = somar(nova, n - 1); p.retorno = somar(nova, n);
      p.concluido = false;
      if (eraAutorizada) { p.autorizado = false; p.autorizadoEm = null; p.autorizadoPor = null; } // a autorização antiga era para outras datas
      p.obs = (p.obs ? p.obs + ' ' : '') + '[Remarcada em ' + new Date().toLocaleDateString('pt-BR') + ': era ' + antes + ' — ' + motivoTxt + ']';
      await DB.saveProgramacoes(lista);
      if (DB.saveLog) DB.saveLog('Férias', 'Remarcou as férias de ' + s.nome + ' (' + antes + ' → ' + fd(p.inicio) + ' a ' + fd(p.fim) + '). Motivo: ' + motivoTxt, 'programacoes', p.id);
      toast('Férias de ' + (s.nome || '').split(' ')[0] + ' remarcadas para ' + fd(p.inicio) + ' a ' + fd(p.fim) + '.' + (eraAutorizada ? ' Emita nova autorização para as novas datas.' : ''), 'success', 7000);
    } else {
      if (!confirm('Cancelar a programação de férias de ' + s.nome + ' (' + antes + ')?\n\nMotivo: ' + motivoTxt + (p.autorizado ? '\n\nEla tinha autorização emitida: os dias voltam ao saldo de férias.' : ''))) return;
      await DB.deleteProgramacao(p.id);
      if (DB.saveLog) DB.saveLog('Férias', 'Cancelou as férias programadas de ' + s.nome + ' (' + antes + (p.autorizado ? ', autorizadas' : '') + '). Motivo: ' + motivoTxt, 'programacoes', p.id);
      toast('Programação cancelada. ' + (p.autorizado ? 'Os dias voltaram ao saldo de férias. ' : '') + 'Quando a servidora puder gozar, programe de novo em Programar Férias.', 'success', 7000);
    }
    const m = document.getElementById('modal-fng'); if (m) m.remove();
    try { if (window.MX && MX.renderPendencias) MX.renderPendencias(); } catch (err) { /* */ }
    try { if (typeof renderProgramacoes === 'function') renderProgramacoes(); } catch (err) { /* */ }
    try { if (typeof renderDashboard === 'function') renderDashboard(); } catch (err) { /* */ }
    try { if (typeof atualizarBadge === 'function') atualizarBadge(); } catch (err) { /* */ }
    try { if (window.FS && FS.atualizarTelas) FS.atualizarTelas(); } catch (err) { /* */ }
  };
})();
