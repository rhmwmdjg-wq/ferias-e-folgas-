/* =====================================================================
   TELA DA ASSINATURA DIGITAL — mostra só o que é preciso em cada momento
   ---------------------------------------------------------------------
     • certificado guardado (nuvem ou aparelho): pede só a senha
     • nenhum certificado guardado: pede o arquivo .pfx e a senha
     • certificado aberto: uma linha com o titular e a validade
   Não altera a assinatura em si. Carregar depois de assinatura-nuvem.js.
===================================================================== */
(function () {
  'use strict';
  const el = function (id) { return document.getElementById(id); };
  const mostrar = function (id, sim) { const x = el(id); if (x) x.style.display = sim ? '' : 'none'; };
  const e = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };

  let _outro = false; // a pessoa pediu para usar outro arquivo
  let _vez = 0;

  function mesmoArquivo(a, b) {
    if (!a || !b) return false;
    const x = new Uint8Array(a), y = new Uint8Array(b);
    if (x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
  }

  async function atualizar() {
    const status = el('ds-status');
    if (!status) return;
    const vez = ++_vez;
    let reg = null, temNuvem = false;
    try { reg = await dsCofreLer(); } catch (err) { reg = null; }
    try { temNuvem = !!(window.dsNuvemDisponivel && await window.dsNuvemDisponivel()); } catch (err) { temNuvem = false; }
    if (vez !== _vez) return; // chegou uma atualização mais nova
    const guardado = !!(reg && reg.bytes);

    if (_dsCert && _dsKey) {
      _outro = false;
      const ate = _dsCert.validity.notAfter;
      const dias = Math.ceil((ate - new Date()) / 86400000);
      let h = '<div class="ds-status-linha"><span>' + (dias < 0 ? '❌' : '✅') + ' <strong>' + e(dsNomeCert(_dsCert).split(':')[0]) + '</strong>' +
        ' <span class="ds-suave">· ' + (dias < 0 ? 'venceu em ' : 'válido até ') + ate.toLocaleDateString('pt-BR') + '</span></span>' +
        '<button type="button" class="ds-link" onclick="dsLimparCert()">Fechar certificado</button></div>';
      if (dias >= 0 && dias <= 30) h += '<div class="ds-aviso">⚠️ Vence em ' + dias + ' dia(s). Providencie a renovação.</div>';
      if (!dsCadeiaCompleta()) h += '<div class="ds-aviso">⚠️ Cadeia de certificados incompleta: o Adobe pode não reconhecer a assinatura. <button type="button" class="ds-link" onclick="dsCompletarCadeia()">Tentar completar</button></div>';
      const atual = window._dsPfxAtual && window._dsPfxAtual.buffer;
      if (temNuvem && atual && dias >= 0) {
        if (!reg || !reg.nuvem) h += '<div class="ds-dica"><button type="button" class="btn btn-ghost btn-sm" onclick="dsNuvemGuardar()">☁️ Guardar na nuvem</button> <span class="ds-suave">Da próxima vez, basta digitar a senha.</span></div>';
        else if (!mesmoArquivo(atual, reg.bytes)) h += '<div class="ds-dica"><button type="button" class="btn btn-ghost btn-sm" onclick="dsNuvemGuardar()">🔄 Substituir o certificado guardado por este</button></div>';
      }
      status.innerHTML = h;
      mostrar('ds-status', true);
      mostrar('ds-abrir', false);
      return;
    }

    status.innerHTML = '';
    mostrar('ds-status', false);
    mostrar('ds-abrir', true);
    const pedirArquivo = !guardado || _outro;
    mostrar('ds-campo-pfx', pedirArquivo);
    mostrar('ds-outro-cert', guardado);
    el('ds-outro-cert').textContent = _outro ? 'Voltar ao certificado guardado' : 'Usar outro certificado';
    const nome = guardado ? String(reg.nome || '').replace(/ \(guardado na nuvem da sua conta\)$/, '') : '';
    el('ds-abrir-titulo').innerHTML = pedirArquivo ? 'Escolha o seu certificado e digite a senha'
      : (reg.nuvem ? '☁️ ' : '💾 ') + '<strong>' + e(nome) + '</strong> <span class="ds-suave">· digite a senha para assinar</span>';
  }

  window.dsAlternarOutroCert = function () {
    _outro = !_outro;
    if (el('ds-pfx')) el('ds-pfx').value = '';
    return atualizar();
  };

  // Redesenha sempre que o certificado é aberto, fechado, guardado ou apagado
  ['dsMostrarInfoCert', 'dsLimparCert', 'dsCofreAtualizarUI'].forEach(function (nome) {
    const orig = window[nome];
    if (typeof orig !== 'function') return;
    window[nome] = function () {
      const r = orig.apply(this, arguments);
      if (r && typeof r.then === 'function') return r.then(function (v) { return atualizar().then(function () { return v; }); });
      atualizar();
      return r;
    };
  });

  window.dsTelaAtualizar = atualizar;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', atualizar); else atualizar();
})();
