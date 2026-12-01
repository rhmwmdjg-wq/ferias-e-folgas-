/* =====================================================================
   JANELA DE NOVIDADES
   Mostra, depois do login, o que mudou desde a última versão vista
   neste aparelho. Também pode ser aberta pelo menu do usuário.
===================================================================== */
(function () {
  var CHAVE = 'atlas_versao_vista';

  function esc(t) {
    return String(t).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Compara "2.4.0" com "2.3.1": positivo se a > b.
  function comparar(a, b) {
    var pa = String(a || '0').split('.'), pb = String(b || '0').split('.');
    for (var i = 0; i < 3; i++) {
      var d = (parseInt(pa[i], 10) || 0) - (parseInt(pb[i], 10) || 0);
      if (d) return d;
    }
    return 0;
  }

  function lerVista() {
    try { return localStorage.getItem(CHAVE); } catch (e) { return null; }
  }
  function gravarVista() {
    try { localStorage.setItem(CHAVE, ATLAS_VERSAO); } catch (e) { /* sem armazenamento */ }
  }

  function garantirModal() {
    var m = document.getElementById('modal-novidades');
    if (m) return m;
    m = document.createElement('div');
    m.className = 'modal-bg';
    m.id = 'modal-novidades';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.setAttribute('aria-labelledby', 'novidades-titulo');
    m.innerHTML =
      '<div class="modal" style="max-width:520px">' +
        '<h3 id="novidades-titulo">🎉 Novidades</h3>' +
        '<div id="novidades-corpo" style="max-height:60vh;overflow:auto"></div>' +
        '<div class="modal-footer">' +
          '<button type="button" class="btn btn-primary" id="novidades-ok">Entendi</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(m);
    m.addEventListener('click', function (e) { if (e.target === m) fechar(); });
    m.querySelector('#novidades-ok').addEventListener('click', fechar);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && m.classList.contains('open')) fechar();
    });
    return m;
  }

  function fechar() {
    var m = document.getElementById('modal-novidades');
    if (m) m.classList.remove('open');
    gravarVista();
  }

  function abrir(entradas, titulo) {
    if (!entradas || !entradas.length) return;
    var m = garantirModal();
    m.querySelector('#novidades-titulo').textContent = titulo;
    m.querySelector('#novidades-corpo').innerHTML = entradas.map(function (n) {
      return '<div style="margin-bottom:14px">' +
        '<div style="font-weight:700;margin-bottom:4px">v' + esc(n.versao) +
          ' <span style="font-weight:400;opacity:.7;font-size:.85em">' + esc(n.data || '') + '</span></div>' +
        '<ul style="margin:0;padding-left:20px;line-height:1.5">' +
          (n.itens || []).map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('') +
        '</ul></div>';
    }).join('');
    m.classList.add('open');
    var ok = m.querySelector('#novidades-ok');
    if (ok) setTimeout(function () { ok.focus(); }, 50);
  }

  function lista() {
    return (typeof ATLAS_NOVIDADES !== 'undefined' && ATLAS_NOVIDADES) || [];
  }

  var Novidades = {
    // Chamada depois do login: abre só se houver versão nova desde a última vista.
    verificar: function () {
      if (typeof ATLAS_VERSAO === 'undefined') return;
      var vista = lerVista();
      if (vista && comparar(ATLAS_VERSAO, vista) <= 0) return;
      // Primeira vez neste aparelho: mostra só a versão atual.
      var novas = vista
        ? lista().filter(function (n) { return comparar(n.versao, vista) > 0; })
        : lista().slice(0, 1);
      if (!novas.length) { gravarVista(); return; }
      abrir(novas, '🎉 Novidades da versão ' + ATLAS_VERSAO);
    },
    // Menu do usuário: mostra o histórico completo.
    mostrarTudo: function () {
      abrir(lista(), '🎉 Novidades do sistema');
    }
  };
  window.Novidades = Novidades;

  function preencherVersao() {
    if (typeof ATLAS_VERSAO === 'undefined') return;
    var els = document.querySelectorAll('[data-atlas-versao]');
    for (var i = 0; i < els.length; i++) els[i].textContent = 'v' + ATLAS_VERSAO;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', preencherVersao);
  else preencherVersao();
})();
