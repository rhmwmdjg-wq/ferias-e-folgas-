/* =====================================================================
   SELO VISÍVEL DA ASSINATURA DIGITAL
   ---------------------------------------------------------------------
   Substitui o selo antigo (caixa verde) por estilos mais modernos.
   O selo é só a APARÊNCIA: a validade jurídica vem da assinatura
   criptográfica (PAdES/ICP-Brasil), que não muda.

   Estilos (escolha salva neste navegador):
     • moderno     – cartão claro de cantos arredondados, brasão, nome
                     em letra cursiva, dados abaixo (padrão)
     • minimalista – sem moldura, fundo transparente
     • classico    – o selo antigo, no padrão ICP-Brasil em caixa verde

   Proporção mantida em 3:1, igual ao selo antigo, para caber nas
   posições já usadas por ofícios, notificações e comprovantes.
   Fonte cursiva: Great Vibes (SIL Open Font License, em /fontes).
===================================================================== */
(function () {
  'use strict';

  const CHAVE_ESTILO = 'atlas_selo_estilo';
  const ESTILOS = { moderno: 'Moderno', minimalista: 'Minimalista (sem moldura)', classico: 'Clássico ICP-Brasil' };

  const seloClassico = window.dsGerarImagemAssinaturaAparencia; // o selo antigo continua disponível

  function estiloAtual() {
    try { const v = localStorage.getItem(CHAVE_ESTILO); return ESTILOS[v] ? v : 'moderno'; } catch (e) { return 'moderno'; }
  }

  // ---------- recursos (fonte cursiva e brasão), carregados uma vez ----------
  let _fonte = null, _brasao = null;
  function carregarFonte() {
    if (_fonte) return _fonte;
    _fonte = (async function () {
      try {
        if (!window.FontFace || !document.fonts) return false;
        const f = new FontFace('AtlasCursiva', 'url(fontes/great-vibes-latin-400-normal.woff2) format("woff2")');
        await f.load();
        document.fonts.add(f);
        return true;
      } catch (e) { console.warn('Fonte do selo:', e); return false; }
    })();
    return _fonte;
  }
  function carregarBrasao() {
    if (_brasao) return _brasao;
    _brasao = new Promise(function (resolve) {
      const img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = 'brasao-itacarambi.png';
    });
    return _brasao;
  }

  // ---------- dados do assinante ----------
  function dadosTitular() {
    const cert = (typeof _dsCert !== 'undefined') ? _dsCert : null; // 'let' global: não fica em window
    const cn = cert && cert.subject.getField('CN') ? cert.subject.getField('CN').value : '';
    let nome = cn, doc = '';
    if (cn.indexOf(':') >= 0) { const p = cn.split(':'); nome = p[0]; doc = p.slice(1).join(':').replace(/\D/g, ''); }
    nome = String(nome || '').trim();
    // CPF mascarado (LGPD): ***.456.789-**
    let docTxt = '';
    if (doc.length === 11) docTxt = 'CPF ***.' + doc.slice(3, 6) + '.' + doc.slice(6, 9) + '-**';
    else if (doc.length === 14) docTxt = 'CNPJ ' + doc.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
    // Cargo: só quando quem está logado é o próprio titular do certificado
    let cargo = '';
    try {
      const a = typeof getAssinanteAtual === 'function' ? getAssinanteAtual() : null;
      const norm = function (t) { return String(t || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(); };
      if (a && a.cargo && norm(a.nome).split(' ')[0] === norm(nome).split(' ')[0]) cargo = cargoSemNivel(a.cargo);
    } catch (e) { /* sem cargo */ }
    return { nome: nome || 'Titular do certificado', docTxt, cargo };
  }

  // Nome "de assinatura" (rubrica): os dois primeiros nomes, sem preposições — ex.: "Ruan Pablo".
  // Pode ser trocado na aba Assinatura Digital (fica salvo neste navegador, por certificado).
  function nomeCurto(nome) {
    try {
      const salvo = localStorage.getItem('atlas_selo_rubrica:' + String(nome).toUpperCase());
      if (salvo && salvo.trim()) return salvo.trim();
    } catch (e) { /* sem armazenamento */ }
    const p = String(nome).split(/\s+/).filter(Boolean).filter(function (x) { return !/^(da|de|do|das|dos|e)$/i.test(x); });
    return p.slice(0, 2).map(cap).join(' ');
  }
  // Tira o nível do cargo no selo: "Coordenador IV da ..." -> "Coordenador da ..."
  function cargoSemNivel(c) {
    return String(c || '').replace(/^(\S+)\s+(?:I{1,3}|IV|V|VI{1,3}|IX|X|\d{1,2})(?=\s|$)/i, '$1').replace(/\s{2,}/g, ' ').trim();
  }
  function cap(t) { t = String(t).toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); }

  // Ajusta a fonte para o texto caber na largura
  function caber(ctx, texto, fonteFn, tamanho, largura, minimo) {
    let t = tamanho;
    ctx.font = fonteFn(t);
    while (ctx.measureText(texto).width > largura && t > (minimo || 10)) { t -= 1; ctx.font = fonteFn(t); }
    return t;
  }

  function cartao(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  // Selo de verificação (círculo com ✓) desenhado à mão, sem depender de fonte
  function selinho(ctx, cx, cy, r, cor) {
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = cor; ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = r * 0.28; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(cx - r * 0.45, cy + r * 0.02); ctx.lineTo(cx - r * 0.1, cy + r * 0.36); ctx.lineTo(cx + r * 0.48, cy - r * 0.32); ctx.stroke();
    ctx.restore();
  }

  async function desenhar(estilo) {
    const [temFonte, brasao] = await Promise.all([carregarFonte(), carregarBrasao()]);
    const W = 1200, H = 400;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    const d = dadosTitular();
    const agora = new Date();
    const dataTxt = agora.toLocaleDateString('pt-BR') + ' às ' + agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const verde = '#0f766e', tinta = '#1e293b', cinza = '#64748b', linha = '#cbd5e1';
    const sans = function (peso) { return function (t) { return peso + ' ' + t + 'px "Segoe UI", Inter, Roboto, Helvetica, Arial, sans-serif'; }; };
    const cursiva = function (t) { return temFonte ? t + 'px AtlasCursiva' : 'italic 600 ' + Math.round(t * 0.72) + 'px Georgia, "Times New Roman", serif'; };

    if (estilo === 'moderno') {
      ctx.save();
      ctx.shadowColor = 'rgba(15, 23, 42, 0.10)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 4;
      cartao(ctx, 14, 14, W - 28, H - 28, 34);
      ctx.fillStyle = '#ffffff'; ctx.fill();
      ctx.restore();
      cartao(ctx, 14, 14, W - 28, H - 28, 34);
      ctx.lineWidth = 2; ctx.strokeStyle = '#e2e8f0'; ctx.stroke();
      // faixa de destaque à esquerda
      ctx.save(); cartao(ctx, 14, 14, W - 28, H - 28, 34); ctx.clip();
      const g = ctx.createLinearGradient(0, 14, 0, H - 14); g.addColorStop(0, '#14b8a6'); g.addColorStop(1, '#0f766e');
      ctx.fillStyle = g; ctx.fillRect(14, 14, 12, H - 28);
      ctx.restore();
    }

    // Emblema: brasão num círculo com anel fino (ou o selo de verificação, sem brasão)
    const ex = 190, ey = H / 2, er = 118;
    if (brasao) {
      ctx.save();
      ctx.beginPath(); ctx.arc(ex, ey, er, 0, Math.PI * 2);
      ctx.fillStyle = estilo === 'minimalista' ? 'rgba(255,255,255,0)' : '#f8fafc'; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(15,118,110,0.35)'; ctx.stroke();
      const fit = Math.min((er * 1.55) / brasao.width, (er * 1.55) / brasao.height);
      const bw = brasao.width * fit, bh = brasao.height * fit;
      ctx.drawImage(brasao, ex - bw / 2, ey - bh / 2, bw, bh);
      ctx.restore();
      selinho(ctx, ex + er * 0.72, ey + er * 0.72, 30, verde);
    } else {
      selinho(ctx, ex, ey, 80, verde);
    }

    // Divisória
    const dx = 345;
    const gl = ctx.createLinearGradient(0, 70, 0, H - 70); gl.addColorStop(0, 'rgba(15,118,110,0)'); gl.addColorStop(0.5, 'rgba(15,118,110,0.55)'); gl.addColorStop(1, 'rgba(15,118,110,0)');
    ctx.fillStyle = gl; ctx.fillRect(dx, 60, 3, H - 120);

    // Textos
    const tx = 385, largura = W - tx - 60;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = verde; ctx.font = sans('700')(23);
    const rotulo = 'ASSINADO DIGITALMENTE';
    let cx = tx; for (const ch of rotulo) { ctx.fillText(ch, cx, 92); cx += ctx.measureText(ch).width + 3.2; }

    // Selo "ICP-Brasil" em destaque, no canto superior direito
    ctx.font = sans('800')(46);
    const icp = 'ICP-Brasil', pw = ctx.measureText(icp).width + 108, ph = 76;
    const px = W - 46 - pw, py = 34;
    cartao(ctx, px, py, pw, ph, ph / 2);
    ctx.fillStyle = '#ecfdf5'; ctx.fill();
    ctx.lineWidth = 3.5; ctx.strokeStyle = verde; ctx.stroke();
    selinho(ctx, px + 40, py + ph / 2, 22, verde);
    ctx.fillStyle = verde; ctx.textBaseline = 'middle';
    ctx.fillText(icp, px + 74, py + ph / 2 + 2);
    ctx.textBaseline = 'alphabetic';

    ctx.fillStyle = tinta;
    caber(ctx, nomeCurto(d.nome), cursiva, 92, largura, 40);
    ctx.fillText(nomeCurto(d.nome), tx - 4, 190);

    ctx.fillStyle = linha; ctx.fillRect(tx, 214, largura, 2);

    ctx.fillStyle = '#0f172a';
    caber(ctx, d.nome.toUpperCase(), sans('600'), 27, largura, 16);
    ctx.fillText(d.nome.toUpperCase(), tx, 258);

    let y = 296;
    if (d.cargo) {
      ctx.fillStyle = '#475569'; caber(ctx, d.cargo, sans('500'), 23, largura, 14);
      ctx.fillText(d.cargo, tx, y); y += 38;
    }
    const rodape = [dataTxt, d.docTxt].filter(Boolean).join('   ·   ');
    ctx.fillStyle = cinza; caber(ctx, rodape, sans('400'), 20, largura, 13);
    ctx.fillText(rodape, tx, d.cargo ? y : 300);
    if (!d.cargo) {
      ctx.fillStyle = '#94a3b8'; caber(ctx, 'Conferência: validar.iti.gov.br', sans('400'), 18, largura, 12);
      ctx.fillText('Conferência: validar.iti.gov.br', tx, 336);
    }

    return await new Promise(function (resolve) {
      cv.toBlob(function (b) { b.arrayBuffer().then(function (ab) { resolve(new Uint8Array(ab)); }); }, 'image/png');
    });
  }

  // Substitui o gerador global usado por todos os módulos (aba, ofícios, notificações, comprovantes)
  window.dsGerarImagemAssinaturaAparencia = async function () {
    const est = estiloAtual();
    if (est === 'classico' && typeof seloClassico === 'function') return seloClassico();
    return desenhar(est);
  };

  // ---------- escolha do estilo na aba Assinatura Digital ----------
  async function atualizarPrevia() {
    const box = document.getElementById('ds-selo-previa');
    if (!box) return;
    if (typeof _dsCert === 'undefined' || !_dsCert) {
      box.innerHTML = '<div style="font-size:.76rem;color:var(--muted)">Carregue o certificado para ver o selo com o seu nome.</div>';
      return;
    }
    const rub = document.getElementById('ds-selo-rubrica');
    if (rub && document.activeElement !== rub) rub.value = nomeCurto(dadosTitular().nome);
    try {
      const bytes = await window.dsGerarImagemAssinaturaAparencia();
      const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
      box.innerHTML = '<img src="' + url + '" alt="Prévia do selo" style="max-width:420px;width:100%;border-radius:10px;background:#fff;padding:6px">';
    } catch (e) { box.innerHTML = ''; }
  }

  function montarEscolha() {
    const card = document.getElementById('ds-cert-info');
    if (!card || document.getElementById('ds-selo-estilo')) return;
    const div = document.createElement('div');
    div.style.cssText = 'margin-top:14px;border-top:1px dashed var(--border);padding-top:12px';
    div.innerHTML = '<div class="field" style="max-width:320px;margin-bottom:8px"><label>Aparência do selo da assinatura</label>' +
      '<select id="ds-selo-estilo">' + Object.keys(ESTILOS).map(function (k) { return '<option value="' + k + '">' + ESTILOS[k] + '</option>'; }).join('') + '</select></div>' +
      '<div style="font-size:.72rem;color:var(--muted);margin-bottom:8px">Vale para todos os documentos assinados neste navegador. Se você escolher uma imagem própria em "Imagem da assinatura (PNG)", ela substitui o selo.</div>' +
      '<div class="field" style="max-width:320px;margin-bottom:8px"><label>Nome na assinatura cursiva</label>' +
      '<input id="ds-selo-rubrica" type="text" maxlength="40" placeholder="Ex.: Ruan Pablo"></div>' +
      '<div id="ds-selo-previa"></div>';
    card.parentNode.insertBefore(div, card.nextSibling);
    const sel = document.getElementById('ds-selo-estilo');
    sel.value = estiloAtual();
    const rub = document.getElementById('ds-selo-rubrica');
    rub.addEventListener('change', function () {
      const d = dadosTitular();
      try {
        const k = 'atlas_selo_rubrica:' + d.nome.toUpperCase();
        if (rub.value.trim()) localStorage.setItem(k, rub.value.trim()); else localStorage.removeItem(k);
      } catch (e) { /* sem armazenamento */ }
      atualizarPrevia();
    });
    sel.addEventListener('change', function () {
      try { localStorage.setItem(CHAVE_ESTILO, sel.value); } catch (e) { /* sem armazenamento */ }
      atualizarPrevia();
    });
    atualizarPrevia();
  }

  // Atualiza a prévia sempre que um certificado é carregado
  const origMostrar = window.dsMostrarInfoCert;
  if (typeof origMostrar === 'function') {
    window.dsMostrarInfoCert = function () { const r = origMostrar.apply(this, arguments); try { atualizarPrevia(); } catch (e) { /* aba fechada */ } return r; };
  }

  window.AtlasSelo = { atualizarPrevia: atualizarPrevia, estilos: ESTILOS };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montarEscolha); else montarEscolha();
})();
