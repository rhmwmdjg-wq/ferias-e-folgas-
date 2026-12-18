/* Liga o Atlas Saúde ao Android: impressão, downloads e janelas de relatório. */
(function () {
  if (window.__atlasPonte || !window.AtlasApp) return;
  window.__atlasPonte = true;

  // Impressão: da própria tela e das janelas de relatório
  window.print = function () { AtlasApp.imprimir(false); };
  var abrir = window.open;
  window.open = function (url) {
    var w = abrir.apply(window, arguments);
    if (w && (!url || url === 'about:blank')) {
      try { w.print = function () { AtlasApp.imprimir(true); }; } catch (e) { /* outra origem */ }
    }
    return w;
  };

  // Downloads gerados na própria página (blob: e data:)
  function salvar(url, nome) {
    return fetch(url).then(function (r) { return r.blob(); }).then(function (b) {
      return new Promise(function (ok, erro) {
        var f = new FileReader();
        f.onload = function () {
          var t = String(f.result);
          AtlasApp.salvar(nome || '', b.type || '', t.slice(t.indexOf(',') + 1));
          ok();
        };
        f.onerror = function () { erro(f.error); };
        f.readAsDataURL(b);
      });
    }).catch(function (e) { AtlasApp.falhou(String(e && e.message || e)); });
  }
  window.__atlasSalvar = salvar;
  function ehLocal(a) { return a && a.hasAttribute('download') && /^(blob|data):/i.test(a.href); }
  var clicar = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (ehLocal(this)) { salvar(this.href, this.download); return; }
    return clicar.apply(this, arguments);
  };
  document.addEventListener('click', function (ev) {
    var a = ev.target && ev.target.closest ? ev.target.closest('a[download]') : null;
    if (ehLocal(a)) { ev.preventDefault(); salvar(a.href, a.download); }
  }, true);

  // Botão voltar: fecha o que estiver aberto; depois volta ao painel; por fim sai do app
  window.__atlasVoltar = function () {
    var m = document.querySelectorAll('.modal-bg.open');
    if (m.length) { m[m.length - 1].classList.remove('open'); return 'ok'; }
    var s = document.getElementById('main-sidebar');
    if (s && s.classList.contains('open') && typeof closeSidebar === 'function') { closeSidebar(); return 'ok'; }
    var login = document.getElementById('login-screen');
    var painel = document.getElementById('panel-alertas');
    if (login && getComputedStyle(login).display === 'none' && painel && !painel.classList.contains('active') && typeof showTab === 'function') {
      showTab('alertas'); return 'ok';
    }
    return 'sair';
  };

  // Cartão do login legível no tema claro
  function contraste() {
    if (document.getElementById('atlas-app-css') || !document.head) return;
    var s = document.createElement('style'); s.id = 'atlas-app-css';
    s.textContent = '#login-screen .login-card{background:var(--surface,#fff)!important}';
    document.head.appendChild(s);
  }
  contraste();
  document.addEventListener('DOMContentLoaded', contraste);

  // Este aplicativo é o da coordenação: esconde o convite ao Portal do Servidor no login
  function coordenacao() {
    var l = document.querySelector('#login-screen a[href="servidor.html"]');
    if (l && l.parentElement && l.parentElement.parentElement) l.parentElement.parentElement.style.display = 'none';
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', coordenacao); else coordenacao();
})();
