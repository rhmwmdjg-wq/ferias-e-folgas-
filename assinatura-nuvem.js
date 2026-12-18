/* =====================================================================
   CERTIFICADO DIGITAL GUARDADO NA NUVEM, POR GESTOR
   ---------------------------------------------------------------------
   Cada gestor pode guardar o próprio certificado A1 (.pfx) numa pasta
   privada do Supabase (bucket "certificados"), em uma subpasta com o id
   da conta de login dele. As regras do banco (script
   seguranca/H_certificado_na_nuvem.sql) garantem que só o dono enxerga
   e baixa a própria pasta — nem o administrador acessa a de outro.

   O arquivo é guardado como veio: continua protegido pela senha do
   certificado. A senha NUNCA é gravada. Na hora de assinar, o sistema
   baixa o certificado do usuário logado e pede só a senha.

   Integração: substitui dsCofreLer() — usado pela aba Assinatura Digital,
   pelos ofícios/notificações e pelos comprovantes — para devolver
   primeiro o certificado da nuvem do usuário logado e, se não houver,
   o certificado salvo neste aparelho.
===================================================================== */
(function () {
  'use strict';
  const BUCKET = 'certificados';
  const ARQ = 'certificado.pfx', INFO = 'info.json';

  const e = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t, d) => { if (typeof toastMsg === 'function') toastMsg(m, t || 'info', d); };

  let _cache = null;          // { uid, bytes, info } ou { uid, vazio:true }
  let _buscando = null;

  async function contaAtual() {
    try {
      if (typeof supabaseClient === 'undefined') return null;
      const { data } = await supabaseClient.auth.getSession();
      const u = data && data.session && data.session.user;
      if (!u) return null;
      const papel = (u.app_metadata || {}).atlas_role;
      if (papel !== 'admin' && papel !== 'gestor') return null; // só a gestão assina
      return { uid: u.id, papel: papel };
    } catch (err) { return null; }
  }

  async function baixarTexto(caminho) {
    const { data, error } = await supabaseClient.storage.from(BUCKET).download(caminho);
    if (error || !data) return null;
    return await data.text();
  }

  /** Lê o certificado da nuvem do usuário logado (com cache por sessão). */
  async function lerNuvem(forcar) {
    const conta = await contaAtual();
    if (!conta) return null;
    if (!forcar && _cache && _cache.uid === conta.uid) return _cache.vazio ? null : _cache;
    if (_buscando && !forcar) return _buscando;
    _buscando = (async function () {
      try {
        const pasta = conta.uid + '/';
        const { data, error } = await supabaseClient.storage.from(BUCKET).download(pasta + ARQ);
        if (error || !data) { _cache = { uid: conta.uid, vazio: true }; return null; }
        const bytes = new Uint8Array(await data.arrayBuffer());
        let info = {};
        try { info = JSON.parse((await baixarTexto(pasta + INFO)) || '{}'); } catch (err) { info = {}; }
        _cache = { uid: conta.uid, bytes: bytes, info: info };
        return _cache;
      } catch (err) {
        console.warn('Certificado na nuvem:', err);
        return null;
      } finally { _buscando = null; }
    })();
    return _buscando;
  }

  // ---------- integração com o "cofre" (certificado salvo) ----------
  const cofreLocalLer = window.dsCofreLer;
  window.dsCofreLer = async function () {
    const n = await lerNuvem();
    if (n && n.bytes) {
      return { bytes: n.bytes.buffer.slice(n.bytes.byteOffset, n.bytes.byteOffset + n.bytes.byteLength),
        nome: (n.info.titular || n.info.arquivo || 'certificado') + ' (guardado na nuvem da sua conta)',
        salvoEm: n.info.enviadoEm, nuvem: true };
    }
    return typeof cofreLocalLer === 'function' ? cofreLocalLer() : null;
  };

  const cofreAtualizarUIOrig = window.dsCofreAtualizarUI;
  window.dsCofreAtualizarUI = async function () {
    await renderBox();
    const n = await lerNuvem();
    const el = document.getElementById('ds-cofre-info');
    if (n && n.bytes && el) {
      el.style.display = 'block';
      el.innerHTML = '☁️ <strong>Seu certificado está guardado na nuvem:</strong> ' + e(n.info.titular || '') +
        '. Informe apenas a <strong>senha</strong> e clique em <strong>Carregar Certificado</strong>.';
      return;
    }
    if (typeof cofreAtualizarUIOrig === 'function') return cofreAtualizarUIOrig();
  };

  // ---------- enviar / apagar ----------
  function infoDoCertCarregado(nomeArquivo) {
    const c = (typeof _dsCert !== 'undefined') ? _dsCert : null;
    const campo = (n) => { try { return c.subject.getField(n) ? c.subject.getField(n).value : ''; } catch (err) { return ''; } };
    let titular = campo('CN');
    if (titular.indexOf(':') >= 0) titular = titular.split(':')[0];
    let emissor = '';
    try { emissor = c.issuer.getField('CN') ? c.issuer.getField('CN').value : ''; } catch (err) { emissor = ''; }
    const sessao = (function () { try { return JSON.parse(sessionStorage.getItem('ferias_sessao') || '{}'); } catch (err) { return {}; } })();
    return {
      titular: titular, emissor: emissor,
      validoDe: c.validity.notBefore.toISOString(), validoAte: c.validity.notAfter.toISOString(),
      arquivo: nomeArquivo || 'certificado.pfx', enviadoEm: new Date().toISOString(),
      enviadoPor: sessao.nome || sessao.usuario || ''
    };
  }

  window.dsNuvemGuardar = async function () {
    const conta = await contaAtual();
    if (!conta) return toast('Entre no sistema como gestor para guardar o certificado.', 'error');
    const c = (typeof _dsCert !== 'undefined') ? _dsCert : null;
    const pfx = window._dsPfxAtual;
    if (!c || !pfx || !pfx.buffer) return toast('Primeiro selecione o arquivo .pfx, digite a senha e clique em "Carregar Certificado". Assim o sistema confere se a senha está certa antes de guardar.', 'warning', 8000);
    if (new Date() > c.validity.notAfter) return toast('Este certificado está vencido. Guarde o certificado novo.', 'error');
    const info = infoDoCertCarregado(pfx.nome);
    if (!confirm('Guardar o certificado de ' + info.titular + ' (válido até ' + new Date(info.validoAte).toLocaleDateString('pt-BR') + ') na nuvem, vinculado à SUA conta?\n\n' +
      'Só você vai conseguir usar. A senha não é guardada: ela será pedida a cada assinatura.')) return;
    const pasta = conta.uid + '/';
    const st = supabaseClient.storage.from(BUCKET);
    const r1 = await st.upload(pasta + ARQ, new Blob([pfx.buffer], { type: 'application/x-pkcs12' }), { upsert: true, contentType: 'application/x-pkcs12' });
    if (r1.error) return toast(erroAmigavel(r1.error), 'error', 9000);
    const r2 = await st.upload(pasta + INFO, new Blob([JSON.stringify(info)], { type: 'application/json' }), { upsert: true, contentType: 'application/json' });
    if (r2.error) console.warn('info.json:', r2.error);
    _cache = null;
    if (DB && DB.saveLog) DB.saveLog('Segurança', 'Guardou o certificado digital de ' + info.titular + ' na nuvem da própria conta', 'certificados', conta.uid);
    toast('Certificado guardado na nuvem da sua conta. Nos outros computadores, basta entrar no Atlas e digitar a senha do certificado.', 'success', 8000);
    await window.dsCofreAtualizarUI();
  };

  window.dsNuvemApagar = async function () {
    const conta = await contaAtual();
    if (!conta) return;
    if (!confirm('Apagar o seu certificado da nuvem?\n\nDepois disso, para assinar será preciso escolher o arquivo .pfx de novo (ou usar o salvo neste aparelho, se houver).')) return;
    const { error } = await supabaseClient.storage.from(BUCKET).remove([conta.uid + '/' + ARQ, conta.uid + '/' + INFO]);
    if (error) return toast(erroAmigavel(error), 'error');
    _cache = { uid: conta.uid, vazio: true };
    if (DB && DB.saveLog) DB.saveLog('Segurança', 'Apagou o próprio certificado digital da nuvem', 'certificados', conta.uid);
    toast('Certificado apagado da nuvem.', 'info');
    await window.dsCofreAtualizarUI();
  };

  function erroAmigavel(err) {
    const m = String((err && (err.message || err.error)) || err || '');
    if (/bucket not found|not found/i.test(m)) return 'A pasta "certificados" ainda não existe no banco. Rode o script seguranca/H_certificado_na_nuvem.sql no Supabase.';
    if (/row-level security|policy|unauthorized|403/i.test(m)) return 'O banco recusou (regras de acesso). Confira se o script H_certificado_na_nuvem.sql foi rodado.';
    return 'Não foi possível concluir: ' + m;
  }

  // ---------- quadro na aba Assinatura Digital ----------
  async function renderBox() {
    let box = document.getElementById('ds-nuvem-box');
    const ref = document.getElementById('ds-cofre-info');
    if (!box && ref) {
      box = document.createElement('div');
      box.id = 'ds-nuvem-box';
      box.style.cssText = 'margin-bottom:12px;border:1px solid var(--border-mid);border-radius:var(--r-sm);padding:12px;background:var(--surface);font-size:.8rem';
      ref.parentNode.insertBefore(box, ref);
    }
    if (!box) return;
    const conta = await contaAtual();
    if (!conta) { box.style.display = 'none'; return; }
    box.style.display = 'block';
    const n = await lerNuvem();
    if (n && n.bytes) {
      const ate = n.info.validoAte ? new Date(n.info.validoAte) : null;
      const dias = ate ? Math.ceil((ate - new Date()) / 86400000) : null;
      const aviso = dias == null ? '' : dias < 0
        ? '<div style="color:var(--danger);font-weight:700;margin-top:6px">❌ Venceu em ' + ate.toLocaleDateString('pt-BR') + '. Guarde o certificado renovado.</div>'
        : dias <= 30 ? '<div style="color:var(--warning);font-weight:700;margin-top:6px">⚠️ Vence em ' + dias + ' dia(s) (' + ate.toLocaleDateString('pt-BR') + '). Providencie a renovação.</div>' : '';
      box.innerHTML = '<div style="font-weight:700;margin-bottom:4px">☁️ Meu certificado na nuvem (vinculado à minha conta)</div>' +
        '<div><strong>Titular:</strong> ' + e(n.info.titular || '—') + (n.info.emissor ? ' · <span style="color:var(--muted)">' + e(n.info.emissor) + '</span>' : '') + '</div>' +
        '<div><strong>Válido até:</strong> ' + (ate ? ate.toLocaleDateString('pt-BR') : '—') + ' · <span style="color:var(--muted)">guardado em ' + (n.info.enviadoEm ? new Date(n.info.enviadoEm).toLocaleDateString('pt-BR') : '—') + '</span></div>' +
        aviso +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">' +
        '<button type="button" class="btn btn-ghost btn-sm" onclick="dsNuvemGuardar()" title="Carregue o certificado novo e clique aqui para substituir">🔄 Substituir pelo certificado carregado</button>' +
        '<button type="button" class="btn btn-danger btn-sm" onclick="dsNuvemApagar()">🗑️ Apagar da nuvem</button></div>';
    } else {
      box.innerHTML = '<div style="font-weight:700;margin-bottom:4px">☁️ Guardar meu certificado na nuvem</div>' +
        '<div style="color:var(--muted)">Assim você assina de qualquer computador digitando só a senha. Fica vinculado à <strong>sua</strong> conta: os outros gestores não veem nem usam. A senha nunca é guardada.</div>' +
        '<div style="margin-top:6px;color:var(--muted)">Como fazer: escolha o arquivo .pfx no início da tela, digite a senha, clique em <strong>Carregar Certificado</strong> e depois em <strong>Guardar na nuvem</strong>.</div>' +
        '<button type="button" class="btn btn-primary btn-sm" style="margin-top:8px" onclick="dsNuvemGuardar()">☁️ Guardar na nuvem</button>';
    }
  }
  window.dsNuvemRender = renderBox;
  window.dsNuvemDisponivel = async function () { return !!(await contaAtual()); };

  // Quando o certificado é carregado, atualiza o quadro (o botão passa a funcionar)
  const origMostrar = window.dsMostrarInfoCert;
  if (typeof origMostrar === 'function') {
    window.dsMostrarInfoCert = function () { const r = origMostrar.apply(this, arguments); renderBox(); return r; };
  }

  // Login/logout: limpa o cache (outro usuário pode entrar no mesmo navegador)
  try {
    if (typeof supabaseClient !== 'undefined') supabaseClient.auth.onAuthStateChange(function () { _cache = null; setTimeout(function () { window.dsCofreAtualizarUI(); }, 300); });
  } catch (err) { /* sem cliente */ }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { window.dsCofreAtualizarUI(); });
  else window.dsCofreAtualizarUI();
})();
