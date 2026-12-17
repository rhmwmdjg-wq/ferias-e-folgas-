// Módulo Comprovantes — comprovante assinado das solicitações autorizadas.
//
// Quando a Coordenação autoriza uma solicitação (feita pelo Portal do Servidor ou aqui),
// o sistema monta um PDF de "Comprovante de Autorização", assina com o certificado A1
// (PAdES, ICP-Brasil — o mesmo da aba Assinatura Digital e dos ofícios) e guarda na
// pasta PRIVADA "comprovantes" do Supabase. O servidor baixa pelo portal; qualquer pessoa
// confere a autenticidade pelo QR Code (verificar.html), sem ver dados além do necessário.
//
// Também concentra:
// - os prazos do decreto (Configurações > chave "prazosDecreto"), ajustáveis pela gestão;
// - os alertas de cada solicitação, recalculados aqui com a data de recebimento gravada
//   pelo banco (fora do prazo, saldo devedor, fora da programação, sem período em aberto).

const COMP_BUCKET = 'comprovantes';
const COMP_TIPOS = { folga: 'FOLGA', ferias_anual: 'FÉRIAS REGULAMENTARES', ferias_premio: 'FÉRIAS-PRÊMIO' };

// ===================== PRAZOS DO DECRETO =====================
function solPrazos() {
  let p = (DB.config() || {}).prazosDecreto;
  if (typeof p === 'string') { try { p = JSON.parse(p); } catch (e) { p = null; } }
  p = p && typeof p === 'object' ? p : {};
  const n = (v, d) => (Number(v) >= 0 && v !== '' && v != null ? Number(v) : d);
  return {
    decreto: p.decreto || 'Decreto Municipal nº 016/2026',
    folgaDiasUteis: n(p.folgaDiasUteis, 3),
    feriasAnualDias: n(p.feriasAnualDias, 30),
    feriasPremioDias: n(p.feriasPremioDias, 60)
  };
}

function solAbrirPrazos() {
  const p = solPrazos();
  const old = document.getElementById('modal-sol-prazos'); if (old) old.remove();
  const bg = document.createElement('div');
  bg.className = 'modal-bg open'; bg.id = 'modal-sol-prazos';
  bg.innerHTML = `
    <div class="modal" style="max-width:520px;width:100%">
      <h3 style="margin-bottom:4px">⏰ Prazos do decreto</h3>
      <div style="font-size:.8rem;color:var(--muted);margin-bottom:14px">Usados nos alertas do Portal do Servidor, na lista de Solicitações e no comprovante. Pedido fora do prazo não é bloqueado: chega marcado para a sua decisão.</div>
      <div class="field"><label>Norma de referência</label><input id="sp-decreto" value="${esc(p.decreto)}"></div>
      <div class="form-row cols-3">
        <div class="field"><label>Folga (dias úteis)</label><input id="sp-folga" type="number" min="0" max="60" value="${p.folgaDiasUteis}"></div>
        <div class="field"><label>Férias regulamentares (dias)</label><input id="sp-anual" type="number" min="0" max="180" value="${p.feriasAnualDias}"></div>
        <div class="field"><label>Férias-prêmio (dias)</label><input id="sp-premio" type="number" min="0" max="365" value="${p.feriasPremioDias}"></div>
      </div>
      <div class="modal-footer" style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">
        <button class="btn btn-ghost" onclick="document.getElementById('modal-sol-prazos').remove()">Cancelar</button>
        <button class="btn btn-primary" onclick="solSalvarPrazos()">Salvar</button>
      </div>
    </div>`;
  bg.addEventListener('mousedown', ev => { if (ev.target === bg) bg.remove(); });
  document.body.appendChild(bg);
}

async function solSalvarPrazos() {
  const num = (id) => Math.max(0, parseInt(document.getElementById(id).value, 10) || 0);
  const novo = {
    decreto: (document.getElementById('sp-decreto').value || '').trim() || 'Decreto Municipal nº 016/2026',
    folgaDiasUteis: num('sp-folga'), feriasAnualDias: num('sp-anual'), feriasPremioDias: num('sp-premio')
  };
  const cfg = DB.config();
  cfg.prazosDecreto = novo;
  await DB.saveConfig(cfg);
  try { DB.saveLog('Configuração', 'Alterou os prazos do decreto: ' + JSON.stringify(novo)); } catch (e) { /* opcional */ }
  document.getElementById('modal-sol-prazos').remove();
  toastMsg('Prazos salvos. O portal passa a usá-los no próximo acesso.', 'success');
  if (typeof renderSolicitacoes === 'function') renderSolicitacoes();
}

// ===================== ALERTAS DA SOLICITAÇÃO =====================
function solDiasUteisEntre(de, ate) {
  // dias úteis (seg–sex) depois de "de" até "ate", inclusive
  let n = 0; const d = new Date(String(de).slice(0, 10) + 'T00:00:00'); const fim = new Date(String(ate).slice(0, 10) + 'T00:00:00');
  while (d < fim) { d.setDate(d.getDate() + 1); const w = d.getDay(); if (w !== 0 && w !== 6) n++; }
  return n;
}
function solDiasEntre(de, ate) {
  return Math.round((new Date(String(ate).slice(0, 10) + 'T00:00:00') - new Date(String(de).slice(0, 10) + 'T00:00:00')) / 86400000);
}
function solDataPedido(sol) { return String(sol.recebidoEm || sol.criadoEm || new Date().toISOString()).slice(0, 10); }

// Saldo de férias do servidor no início do pedido (planilha do RH + novos períodos − autorizado)
function solSaldoFerias(sol) {
  if (sol.tipo === 'folga' || typeof FS === 'undefined' || !FS.saldoTotal) return null;
  const per = (sol.periodos && sol.periodos.length) ? sol.periodos : (sol.inicio ? [{ inicio: sol.inicio, fim: sol.fim }] : []);
  if (!per.length) return null;
  const inicio = per.map(x => x.inicio).sort()[0];
  const t = FS.saldoTotal(sol.srvId, sol.tipo === 'ferias_premio' ? 'premio' : 'anual', null, inicio);
  if (!t) return null;
  const pedido = per.reduce((a, x) => a + (Number(x.dias) || FS.diasEntre(x.inicio, x.fim)), 0);
  return { saldo: t.saldo, pedido, inicio, proximo: t.proximo };
}

// Recalcula os alertas com os dados do sistema (não depende do que o aparelho do servidor mandou).
function solAlertas(sol) {
  const p = solPrazos();
  const al = [];
  const pedidoEm = solDataPedido(sol);
  const srv = DB.servidores().find(s => s.id === sol.srvId) || {};
  if (sol.tipo === 'folga') {
    const itens = (sol.dataItems && sol.dataItems.length) ? sol.dataItems : (sol.inicio ? [{ data: sol.inicio, peso: 1 }] : []);
    const cedo = itens.filter(di => solDiasUteisEntre(pedidoEm, di.data) < p.folgaDiasUteis);
    if (cedo.length) al.push({ tipo: 'prazo', msg: `Fora do prazo do ${p.decreto}: pedido em ${fmtDate(pedidoEm)} para ${cedo.map(di => fmtDate(di.data)).join(', ')} (mínimo de ${p.folgaDiasUteis} dia(s) útil(eis)).` });
    if (sol.status === 'pendente') {
      const saldo = (typeof saldoFolgas === 'function') ? saldoFolgas(sol.srvId) : 0;
      const qtd = Number(sol.qtd) || itens.reduce((a, di) => a + (Number(di.peso) || 1), 0);
      if (saldo - qtd < 0) al.push({ tipo: 'saldo', msg: `Saldo de folgas atual: ${saldo}. Se autorizar, o servidor fica com saldo devedor de ${Math.abs(saldo - qtd)} dia(s).` });
    }
  } else {
    const prazo = sol.tipo === 'ferias_premio' ? p.feriasPremioDias : p.feriasAnualDias;
    const per = (sol.periodos && sol.periodos.length) ? sol.periodos : (sol.inicio ? [{ inicio: sol.inicio, fim: sol.fim }] : []);
    const cedo = per.filter(x => solDiasEntre(pedidoEm, x.inicio) < prazo);
    if (cedo.length) al.push({ tipo: 'prazo', msg: `Fora do prazo do ${p.decreto}: pedido em ${fmtDate(pedidoEm)} para início em ${cedo.map(x => fmtDate(x.inicio)).join(', ')} (mínimo de ${prazo} dias).` });
    const progTipo = sol.tipo === 'ferias_premio' ? 'premio' : 'anual';
    const programadas = DB.programacoes().filter(pr => pr.srvId === sol.srvId && pr.tipo === progTipo && pr.solId !== sol.id).map(pr => pr.inicio);
    const fora = per.filter(x => !programadas.includes(x.inicio));
    if (fora.length && sol.status === 'pendente') al.push({ tipo: 'programacao', msg: `Fora da programação de férias: ${fora.map(x => fmtDate(x.inicio)).join(', ')}.` });
    const sf = solSaldoFerias(sol);
    if (sf) {
      if (sol.status === 'pendente' && sf.pedido > sf.saldo) al.push({ tipo: 'saldoFerias', msg: `Pedido de ${sf.pedido} dias, mas o saldo de ${sol.tipo === 'ferias_premio' ? 'férias-prêmio' : 'férias regulamentares'} em ${fmtDate(sf.inicio)} será de ${sf.saldo} dia(s)${sf.proximo ? ` (próximo período em ${fmtDate(sf.proximo)})` : ''}.` });
    } else {
      const abertos = Number(sol.tipo === 'ferias_premio' ? srv.feriasPrem : srv.feriasReg) || 0;
      if (abertos <= 0 && sol.status === 'pendente') al.push({ tipo: 'periodo', msg: `Sem período de ${sol.tipo === 'ferias_premio' ? 'férias-prêmio' : 'férias regulamentares'} em aberto no cadastro.` });
    }
    if (String(srv.vinculo || 'efetivo').toLowerCase() !== 'efetivo') al.push({ tipo: 'vinculo', msg: 'Servidor contratado: a programação de férias do município é só para efetivos.' });
  }
  // Cobertura da unidade: o afastamento deixaria a categoria sem ninguém (ou com metade fora)?
  if (sol.status === 'pendente' && typeof COB !== 'undefined') {
    try {
      let dias = [];
      if (sol.tipo === 'folga') dias = ((sol.dataItems && sol.dataItems.length) ? sol.dataItems.map(d => d.data) : [sol.inicio]).filter(Boolean);
      else ((sol.periodos && sol.periodos.length) ? sol.periodos : [{ inicio: sol.inicio, fim: sol.fim }]).forEach(x => {
        if (!x.inicio) return; let d = x.inicio; const f = x.fim || x.inicio; let n = 0;
        while (d <= f && n++ < 120) { dias.push(d); d = addDays(d, 1); }
      });
      const pr = COB.verificarNovoAfastamento(sol.srvId, dias, 'Este pedido');
      if (pr.length) al.push({ tipo: 'cobertura', msg: COB.resumir(pr).map(g => (g.nivel === 'descoberta' ? 'sem ninguém de ' : 'metade ou mais fora em ') + g.categoria + ' na ' + g.setor + ' (' + g.faixas.join(', ') + ')').join('; ') + '.' });
    } catch (err) { console.warn('Cobertura:', err); }
  }
  // Alertas gravados no pedido (ex.: o servidor confirmou ciência) que não foram recalculados aqui
  (Array.isArray(sol.alertas) ? sol.alertas : []).forEach(a => { if (a && a.tipo && !al.some(x => x.tipo === a.tipo)) al.push(a); });
  return al;
}

const SOL_ALERTA_ROTULO = { prazo: '⏰ Fora do prazo', saldo: '➖ Saldo devedor', saldoFerias: '🌴 Sem saldo de férias', cobertura: '🏥 Unidade descoberta', programacao: '📅 Fora da programação', periodo: '📂 Sem período em aberto', vinculo: '👤 Contratado' };
function solAlertasHtml(sol) {
  const al = solAlertas(sol);
  const sf = sol.status === 'pendente' ? solSaldoFerias(sol) : null;
  const okSaldo = sf && sf.pedido <= sf.saldo
    ? `<div style="margin:6px 0;font-size:.76rem;color:var(--success)">🌴 <strong>Com saldo</strong> — ${sf.saldo} dia(s) disponíveis em ${fmtDate(sf.inicio)}; o pedido tem ${sf.pedido}.</div>` : '';
  if (!al.length) return okSaldo;
  return `<div style="margin:6px 0;padding:8px;border-radius:6px;background:rgba(245,183,49,.12);border:1px solid rgba(245,183,49,.45);font-size:.76rem;line-height:1.45">
    ${al.map(a => `<div><strong>${SOL_ALERTA_ROTULO[a.tipo] || '⚠️'}</strong> — ${esc(a.msg)}</div>`).join('')}
    ${sol.status === 'pendente' && Array.isArray(sol.alertas) && sol.alertas.length ? '<div style="color:var(--muted);margin-top:3px">O servidor declarou ciência destes alertas no portal.</div>' : ''}
  </div>` + okSaldo;
}

// Antes de autorizar: confirma os alertas.
function solConfirmarAlertas(sol) {
  const al = solAlertas(sol);
  if (!al.length) return true;
  return confirm('⚠️ Esta solicitação tem alertas:\n\n' + al.map(a => '• ' + a.msg).join('\n') + '\n\nDeseja autorizar mesmo assim?');
}

// ===================== PDF DO COMPROVANTE =====================
function compToken() {
  const a = new Uint8Array(15); crypto.getRandomValues(a);
  return Array.from(a).map(b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('').slice(0, 20);
}
function compCodigo(token) { return 'COMP-' + new Date().getFullYear() + '-' + token.slice(0, 4) + '-' + token.slice(4, 8); }
function compLink(token) { return window.location.origin + '/verificar.html?c=' + token; }

async function compGerarPdf(sol, meta) {
  const L = await docPdfLib();
  const pdf = await L.PDFDocument.create();
  const F = await pdf.embedFont(L.StandardFonts.Helvetica);
  const B = await pdf.embedFont(L.StandardFonts.HelveticaBold);
  const conjunto = new Set(F.getCharacterSet());
  const T = (s) => { let o = ''; for (const ch of String(s == null ? '' : s)) { if (ch === ' ' || ch === '\t') o += ' '; else if (ch === '–' || ch === '—' || ch === '−') o += '-'; else if (conjunto.has(ch.codePointAt(0))) o += ch; } return o; };
  const hex = (h) => L.rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
  const PRETO = hex('#0f172a'), CINZA = hex('#475569'), LINHA = hex('#cbd5e1'), FUNDO = hex('#f1f5f9'), VERDE = hex('#15803d');
  const W = 595.28, H = 841.89, ML = 64, MR = 56, CW = W - ML - MR;
  const pg = pdf.addPage([W, H]);
  let y = H - 40;
  const larg = (t, f, s) => f.widthOfTextAtSize(T(t), s);
  function quebrar(txt, f, s, maxW) {
    const linhas = []; let atual = '';
    T(txt).split(/\s+/).filter(Boolean).forEach(p => {
      const teste = atual ? atual + ' ' + p : p;
      if (larg(teste, f, s) > maxW && atual) { linhas.push(atual); atual = p; } else atual = teste;
    });
    if (atual) linhas.push(atual);
    return linhas;
  }
  function texto(txt, o) {
    o = o || {};
    const f = o.f || F, s = o.s || 10, lead = o.lead || s * 1.35, x0 = o.x == null ? ML : o.x, maxW = o.maxW || CW;
    quebrar(txt, f, s, maxW).forEach(ln => {
      let cx = x0;
      if (o.centro) cx = x0 + (maxW - larg(ln, f, s)) / 2;
      pg.drawText(ln, { x: cx, y: y - s * 0.8, size: s, font: f, color: o.cor || PRETO });
      y -= lead;
    });
    if (o.depois) y -= o.depois;
  }

  // Cabeçalho oficial (mesmo dos ofícios)
  const logos = (typeof docLogos === 'function') ? docLogos() : {};
  const pngEsq = await docPdfImagemPng(logos.esq), pngDir = await docPdfImagemPng(logos.dir);
  const LOGO_W = 70, LOGO_H = 48, topo = y;
  const colX = ML + LOGO_W + 6, colW = CW - 2 * (LOGO_W + 6);
  const HDR = (typeof OFICIO_HEADER !== 'undefined') ? OFICIO_HEADER : { titulo: 'SECRETARIA MUNICIPAL DE SAÚDE - ITACARAMBI', linhas: [] };
  texto(HDR.titulo, { f: B, s: 10.5, lead: 13, x: colX, maxW: colW, centro: true, depois: 1 });
  HDR.linhas.forEach(l => texto(l, { s: 7.2, lead: 9.4, cor: CINZA, x: colX, maxW: colW, centro: true }));
  texto('Coordenação de Atenção Primária à Saúde', { s: 7.6, lead: 9.6, cor: CINZA, x: colX, maxW: colW, centro: true });
  const baseCab = Math.min(y, topo - LOGO_H) - 6;
  for (const [png, lado] of [[pngEsq, 'e'], [pngDir, 'd']]) {
    if (!png) continue;
    try {
      const im = await pdf.embedPng(png);
      const k = Math.min(LOGO_W / im.width, LOGO_H / im.height);
      const w = im.width * k, h = im.height * k, meio = (topo + baseCab + 6) / 2;
      pg.drawImage(im, { x: lado === 'e' ? ML : W - MR - w, y: meio - h / 2, width: w, height: h });
    } catch (e) { /* logo opcional */ }
  }
  pg.drawLine({ start: { x: ML, y: baseCab }, end: { x: W - MR, y: baseCab }, thickness: 1.2, color: hex('#222222') });
  y = baseCab - 22;

  const titulo = 'COMPROVANTE DE AUTORIZAÇÃO DE ' + (COMP_TIPOS[sol.tipo] || 'AFASTAMENTO');
  texto(titulo, { f: B, s: 13, lead: 17, centro: true });
  texto(meta.codigo, { s: 9, cor: CINZA, centro: true, depois: 14 });

  // Quadro do servidor
  const srv = DB.servidores().find(s => s.id === sol.srvId) || {};
  const linhasSrv = [
    ['Servidor(a)', srv.nome || sol.srvNome || ''],
    ['Matrícula', srv.matricula || ''],
    ['Cargo', srv.cargo || ''],
    ['Lotação', srv.setor || ''],
    ['Vínculo', srv.vinculo ? (srv.vinculo.charAt(0).toUpperCase() + srv.vinculo.slice(1)) : '']
  ].filter(l => l[1]);
  function quadro(tituloQ, linhas) {
    const lead = 15, h = 24 + linhas.length * lead + 6;
    pg.drawRectangle({ x: ML, y: y - h, width: CW, height: h, color: FUNDO });
    pg.drawRectangle({ x: ML, y: y - h, width: 3, height: h, color: hex('#1d4ed8') });
    pg.drawText(T(tituloQ), { x: ML + 12, y: y - 15, size: 8, font: B, color: CINZA });
    let yy = y - 30;
    linhas.forEach(([k, v]) => {
      if (k) pg.drawText(T(k + ':'), { x: ML + 12, y: yy, size: 9.5, font: B, color: PRETO });
      const vv = quebrar(v, F, 9.5, CW - 160)[0] || '';
      pg.drawText(vv, { x: ML + 148, y: yy, size: 9.5, font: F, color: PRETO });
      yy -= lead;
    });
    y -= h + 12;
  }
  quadro('DADOS DO(A) SERVIDOR(A)', linhasSrv);

  // Quadro do pedido
  const linhasPed = [['Pedido recebido em', fmtDate(solDataPedido(sol))]];
  if (sol.tipo === 'folga') {
    const itens = (sol.dataItems && sol.dataItems.length) ? sol.dataItems : [{ data: sol.inicio, peso: 1, turno: 'Integral' }];
    itens.forEach((di, i) => linhasPed.push([i === 0 ? 'Dia(s) de folga' : '', fmtDate(di.data) + ' - ' + (Number(di.peso) === 0.5 ? 'meio período (' + (di.turno || '') + ')' : 'dia inteiro')]));
    linhasPed.push(['Total', String(sol.qtd || itens.reduce((a, d) => a + (Number(d.peso) || 1), 0)).replace('.', ',') + ' dia(s)']);
    if (meta.saldoApos != null) linhasPed.push(['Saldo após autorização', String(meta.saldoApos).replace('.', ',') + ' dia(s)' + (meta.saldoApos < 0 ? ' (saldo devedor, a compensar)' : '')]);
  } else {
    const per = (sol.periodos && sol.periodos.length) ? sol.periodos : [{ inicio: sol.inicio, fim: sol.fim }];
    linhasPed.push(['Parcelamento', sol.parcelamento || 'Integral']);
    per.forEach((x, i) => {
      const ret = x.retorno || (x.fim ? addDays(x.fim, 1) : '');
      linhasPed.push([per.length > 1 ? (i + 1) + 'º período' : 'Período', fmtDate(x.inicio) + ' a ' + fmtDate(x.fim) + (ret ? ' - retorno em ' + fmtDate(ret) : '')]);
    });
  }
  const cob = (typeof parseFolgaObs === 'function') ? parseFolgaObs(sol.obs || '') : { obs: sol.obs };
  if (cob.coberturaNome) linhasPed.push(['Substituto(a)', cob.coberturaNome]);
  quadro('PEDIDO', linhasPed);

  // Decisão
  texto('DECISÃO', { f: B, s: 8, cor: CINZA, depois: 2 });
  pg.drawText(T('AUTORIZADO'), { x: ML, y: y - 12, size: 14, font: B, color: VERDE });
  y -= 22;
  texto(`Autorizado em ${fmtDate(String(meta.decididoEm).slice(0, 10))} por ${meta.decididoPor}${meta.cargo ? ', ' + meta.cargo : ''}, nos termos do ${solPrazos().decreto}.`, { s: 9.5, lead: 13, depois: 4 });
  if (sol.motivoDecisao) texto('Observação da Coordenação: ' + sol.motivoDecisao, { s: 9.5, lead: 13, depois: 4 });
  if (cob.obs) texto('Observação do(a) servidor(a): ' + cob.obs, { s: 9, lead: 12, cor: CINZA, depois: 4 });

  const al = meta.alertas || [];
  if (al.length) {
    y -= 4;
    texto('REGISTROS DO PEDIDO', { f: B, s: 8, cor: CINZA, depois: 2 });
    al.forEach(a => texto('- ' + a.msg, { s: 8.8, lead: 11.5, cor: hex('#78350f') }));
    y -= 4;
  }

  // Assinatura digital
  const SELO_W = 168, SELO_H = 56;
  y -= 18;
  const seloX = ML + (CW - SELO_W) / 2, seloY = y - SELO_H;
  const sigPlace = { page: 0, rect: [seloX, seloY, SELO_W, SELO_H] };
  y -= SELO_H + 8;
  pg.drawLine({ start: { x: ML + (CW - 230) / 2, y }, end: { x: ML + (CW + 230) / 2, y }, thickness: 0.9, color: PRETO });
  y -= 5;
  texto(meta.decididoPor, { f: B, s: 10.5, lead: 13.5, centro: true });
  if (meta.cargo) texto(meta.cargo, { s: 9, lead: 12, cor: CINZA, centro: true });
  texto('Documento assinado digitalmente (ICP-Brasil)', { s: 7.5, lead: 10, cor: CINZA, centro: true });

  // Rodapé com QR Code de conferência
  const link = compLink(meta.token);
  pg.drawLine({ start: { x: ML, y: 74 }, end: { x: W - MR, y: 74 }, thickness: 0.5, color: LINHA });
  const rod = (t, yy, f) => pg.drawText(T(t), { x: ML, y: yy, size: 7.2, font: f || F, color: hex('#64748b') });
  rod('Emitido pelo Sistema Atlas Saúde em ' + new Date().toLocaleString('pt-BR') + '. Via disponível ao servidor no Portal do Servidor.', 62);
  rod('Código de autenticidade: ' + meta.codigo + ' - confira pelo QR Code ou no endereço:', 51, B);
  rod(link, 40);
  rod('A conferência mostra os dados deste comprovante e permite comparar o arquivo (SHA-256).', 29);
  if (typeof qrcode === 'function') {
    try {
      const qr = qrcode(0, 'M'); qr.addData(link); qr.make();
      const n = qr.getModuleCount(); let path = '';
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) path += 'M' + c + ' ' + r + 'h1v1h-1z';
      const QR = 58, k = QR / (n + 2);
      pg.drawRectangle({ x: W - MR - QR, y: 16, width: QR, height: QR, color: L.rgb(1, 1, 1) });
      pg.drawSvgPath(path, { x: W - MR - QR + k, y: 16 + QR - k, scale: k, color: L.rgb(0, 0, 0), borderWidth: 0 });
    } catch (e) { /* QR opcional */ }
  }

  pdf.setTitle(T(titulo + ' - ' + meta.codigo));
  pdf.setAuthor(T(meta.decididoPor));
  pdf.setCreator('Atlas Saúde'); pdf.setProducer('Atlas Saúde');
  const bytes = await pdf.save({ useObjectStreams: false });
  return { bytes, sigPlace };
}

// ===================== ASSINAR E GUARDAR =====================
let _compAtual = null;
let _compOcupado = false;

async function compAbrir(solId, aposAutorizar) {
  const sol = DB.solicitacoes().find(s => s.id === solId);
  if (!sol) return toastMsg('Solicitação não encontrada.', 'warning');
  if (sol.status !== 'autorizado') return toastMsg('Só solicitações autorizadas têm comprovante.', 'warning');
  _compAtual = solId;
  let cofre = null;
  try { if (typeof dsCofreLer === 'function') cofre = await dsCofreLer(); } catch (e) { cofre = null; }
  const temCofre = !!(cofre && cofre.bytes);
  const carregado = typeof docCertCarregado === 'function' && docCertCarregado();
  const srv = DB.servidores().find(s => s.id === sol.srvId) || {};
  const old = document.getElementById('modal-comp'); if (old) old.remove();
  const bg = document.createElement('div');
  bg.className = 'modal-bg open'; bg.id = 'modal-comp';
  bg.innerHTML = `
    <div class="modal" style="max-width:560px;width:100%;max-height:92vh;overflow:auto">
      <h3 style="margin-bottom:4px">🖋️ Comprovante assinado</h3>
      <div style="font-size:.8rem;color:var(--muted);margin-bottom:12px">${aposAutorizar ? '✅ Solicitação autorizada. ' : ''}${esc(srv.nome || sol.srvNome || '')} — ${esc((COMP_TIPOS[sol.tipo] || sol.tipo).toLowerCase())}. O PDF é assinado com o seu certificado A1 e fica disponível ao servidor no portal.</div>
      <div id="comp-cert" style="border:1px solid var(--border);border-radius:var(--r-sm);padding:12px;margin-bottom:12px;background:var(--surface)">
        ${carregado
          ? `<div style="font-size:.8rem">✅ Certificado carregado: <strong>${esc(docCertNome())}</strong></div>`
          : `<div style="font-size:.76rem;color:var(--muted);margin-bottom:8px">${temCofre ? 'Certificado salvo neste aparelho: <strong>' + esc(cofre.nome || '') + '</strong>. Informe só a senha.' : 'Selecione o certificado A1 (.pfx/.p12) e informe a senha. Ele não sai deste navegador.'}</div>
             <div class="form-row cols-2">
               ${temCofre ? '' : '<div class="field"><label>Arquivo .pfx / .p12</label><input type="file" id="comp-pfx" accept=".pfx,.p12,application/x-pkcs12"></div>'}
               <div class="field"><label>Senha do certificado</label><input type="password" id="comp-senha" autocomplete="off" placeholder="••••••••" onkeydown="if(event.key==='Enter')compExecutar()"></div>
             </div>
             ${temCofre ? '' : '<label style="display:flex;align-items:center;gap:8px;margin-top:8px;font-size:.76rem;cursor:pointer"><input type="checkbox" id="comp-lembrar" style="width:auto"><span>Lembrar o certificado neste aparelho (a senha continua sendo pedida)</span></label>'}`}
      </div>
      <div id="comp-status" style="display:none;font-size:.8rem;margin-bottom:10px"></div>
      <div class="modal-footer" style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap" id="comp-botoes">
        <button class="btn btn-ghost" onclick="compFechar()">${aposAutorizar ? 'Emitir depois' : 'Fechar'}</button>
        <button class="btn btn-primary" id="comp-btn" onclick="compExecutar()">🖋️ Assinar e disponibilizar</button>
      </div>
    </div>`;
  bg.addEventListener('mousedown', ev => { if (ev.target === bg) compFechar(); });
  document.body.appendChild(bg);
  const senha = document.getElementById('comp-senha'); if (senha) setTimeout(() => senha.focus(), 50);
}

function compFechar() {
  if (_compOcupado) return;
  const m = document.getElementById('modal-comp'); if (m) m.remove();
  _compAtual = null;
}
function compStatus(html, cor) {
  const st = document.getElementById('comp-status'); if (!st) return;
  st.style.display = html ? 'block' : 'none'; st.style.color = cor || 'var(--text)'; st.innerHTML = html || '';
}

async function compAbrirCertificado() {
  if (typeof docCertCarregado === 'function' && docCertCarregado()) return;
  const senha = (document.getElementById('comp-senha') || {}).value || '';
  const arqEl = document.getElementById('comp-pfx');
  const arq = arqEl && arqEl.files[0];
  let buffer = null, nome = '';
  if (arq) { buffer = await arq.arrayBuffer(); nome = arq.name; }
  else { const reg = await dsCofreLer(); if (reg && reg.bytes) { buffer = reg.bytes; nome = reg.nome; } }
  if (!buffer) throw new Error('Selecione o arquivo do certificado (.pfx).');
  if (!senha) throw new Error('Informe a senha do certificado.');
  await dsAbrirCertificado(buffer, senha);
  const lembrar = document.getElementById('comp-lembrar');
  if (arq && lembrar && lembrar.checked) { try { await dsCofreSalvar(buffer, nome); } catch (e) { console.warn('Cofre:', e); } }
  const campo = document.getElementById('comp-senha'); if (campo) campo.value = '';
}

// Gera, assina e guarda o comprovante de UMA solicitação (o certificado já deve estar aberto).
// Usado pelo botão individual e pela assinatura em lote.
async function compEmitir(sol, passo) {
    const assinante = (typeof getAssinanteAtual === 'function') ? getAssinanteAtual() : {};
    const token = (sol.comprovante && sol.comprovante.token) || compToken();
    const meta = {
      token, codigo: (sol.comprovante && sol.comprovante.codigo) || compCodigo(token),
      decididoEm: sol.decididoEm || new Date().toISOString(),
      decididoPor: sol.decididoPor || assinante.nome || docCertNome(),
      cargo: assinante.cargo || '',
      alertas: solAlertas(sol),
      saldoApos: sol.tipo === 'folga' && typeof saldoFolgas === 'function' ? saldoFolgas(sol.srvId) : null
    };
    if (passo) passo('Gerando o PDF...');
    const gerado = await compGerarPdf(sol, meta);
    if (passo) passo('Assinando digitalmente...');
    const assinado = await dsAssinarPdfBytes(gerado.bytes, gerado.sigPlace, { motivo: 'Autorização de ' + (COMP_TIPOS[sol.tipo] || 'afastamento').toLowerCase() + ' - ' + meta.codigo });

    if (passo) passo('Guardando na pasta do servidor...');
    const path = `${sol.srvId}/${sol.id}.pdf`;
    const { error: upErr } = await supabaseClient.storage.from(COMP_BUCKET)
      .upload(path, new Blob([assinado], { type: 'application/pdf' }), { upsert: true, contentType: 'application/pdf' });
    if (upErr) throw new Error('Não foi possível guardar o PDF (' + (upErr.message || upErr) + '). Confira se a Parte F do banco foi aplicada.');

    sol.comprovante = {
      path, token, codigo: meta.codigo,
      sha256: await docSha256Hex(assinado),
      assinadoPor: docCertNome(), assinadoEm: new Date().toISOString(), tamanho: assinado.length
    };
    if (!sol.decididoPor) sol.decididoPor = meta.decididoPor;
    if (!sol.decididoEm) sol.decididoEm = meta.decididoEm;
    await DB.saveSolicitacao(sol);
    try { DB.saveLog('Comprovante', `Emitiu comprovante assinado ${meta.codigo} (solicitação ${sol.id})`, 'solicitacoes', sol.id); } catch (e) { /* opcional */ }

    return { assinado, meta };
}

async function compExecutar() {
  if (_compOcupado || !_compAtual) return;
  const lista = DB.solicitacoes();
  const sol = lista.find(s => s.id === _compAtual);
  if (!sol) return;
  _compOcupado = true;
  const btns = Array.from(document.querySelectorAll('#modal-comp button')); btns.forEach(b => { b.disabled = true; });
  try {
    compStatus('⏳ Abrindo o certificado...');
    await compAbrirCertificado();
    if (new Date() > _dsCert.validity.notAfter) throw new Error('O certificado digital está expirado. Renove-o para assinar.');

    const r = await compEmitir(sol, (t) => compStatus('⏳ ' + t));
    const assinado = r.assinado, meta = r.meta;
    _compBytes = assinado;
    const srv = DB.servidores().find(s => s.id === sol.srvId) || {};
    compStatus(`✅ Comprovante <strong>${esc(meta.codigo)}</strong> assinado por <strong>${esc(docCertNome())}</strong> e disponível no portal do servidor.`, 'var(--success)');
    document.getElementById('comp-cert').innerHTML = `<div style="font-size:.8rem">✅ Certificado carregado: <strong>${esc(docCertNome())}</strong></div>`;
    document.getElementById('comp-botoes').innerHTML = `
      <button class="btn btn-ghost" onclick="compFechar()">Fechar</button>
      <button class="btn btn-ghost" onclick="docBaixarBytes(_compBytes, 'Comprovante_${esc(meta.codigo)}_assinado.pdf')">⬇️ Baixar PDF</button>
      <button class="btn btn-primary" onclick="compAvisarWhats('${esc(sol.id)}')">💬 Avisar ${esc((srv.nome || '').split(' ')[0] || 'o servidor')} pelo WhatsApp</button>`;
    if (typeof renderSolicitacoes === 'function') renderSolicitacoes();
  } catch (err) {
    console.error(err);
    const senhaErrada = /mac|password|invalid|pkcs#?12/i.test(String(err && err.message));
    compStatus('❌ ' + esc(senhaErrada ? 'Senha do certificado incorreta (ou arquivo inválido).' : (err.message || String(err))), 'var(--danger)');
  } finally {
    _compOcupado = false;
    Array.from(document.querySelectorAll('#modal-comp button')).forEach(b => { b.disabled = false; });
  }
}
let _compBytes = null;

async function compBaixar(solId) {
  const sol = DB.solicitacoes().find(s => s.id === solId);
  const c = sol && sol.comprovante;
  if (!c || !c.path) return toastMsg('Comprovante ainda não emitido.', 'warning');
  const { data, error } = await supabaseClient.storage.from(COMP_BUCKET).download(c.path);
  if (error || !data) return toastMsg('Não foi possível baixar o comprovante.', 'error');
  docBaixarBytes(new Uint8Array(await data.arrayBuffer()), 'Comprovante_' + (c.codigo || sol.id) + '_assinado.pdf');
}

// Aviso ao servidor pelo WhatsApp (autorização ou negativa)
function compAvisarWhats(solId) {
  const sol = DB.solicitacoes().find(s => s.id === solId);
  if (!sol) return;
  const srv = DB.servidores().find(s => s.id === sol.srvId) || {};
  const tipo = (COMP_TIPOS[sol.tipo] || 'solicitação').toLowerCase();
  const portal = window.location.origin + '/servidor.html';
  const per = sol.tipo === 'folga'
    ? ((sol.dataItems || []).map(d => fmtDate(d.data)).join(', ') || fmtDate(sol.inicio))
    : ((sol.periodos || []).map(p => fmtDate(p.inicio) + ' a ' + fmtDate(p.fim)).join('; ') || (fmtDate(sol.inicio) + ' a ' + fmtDate(sol.fim)));
  const msg = sol.status === 'autorizado'
    ? `Olá, ${srv.nome || sol.srvNome}!\n\nSeu pedido de *${tipo}* (${per}) foi *AUTORIZADO* pela Coordenação da APS.` +
      (sol.comprovante ? `\n\nO comprovante assinado digitalmente (${sol.comprovante.codigo}) já está no Portal do Servidor:\n${portal}` : '') +
      (sol.motivoDecisao ? `\n\nObservação: ${sol.motivoDecisao}` : '') + `\n\nAtenciosamente,\nCoordenação da APS`
    : `Olá, ${srv.nome || sol.srvNome}!\n\nSeu pedido de *${tipo}* (${per}) *não foi autorizado* pela Coordenação da APS.` +
      (sol.motivoDecisao ? `\n\nMotivo: ${sol.motivoDecisao}` : '') + `\n\nVocê pode acompanhar pelo Portal do Servidor:\n${portal}\n\nAtenciosamente,\nCoordenação da APS`;
  let tel = String(srv.telefone || '').replace(/\D/g, '');
  if (tel && tel.length <= 11) tel = '55' + tel;
  window.open('https://wa.me/' + tel + '?text=' + encodeURIComponent(msg), '_blank', 'noopener');
}

// ===================== ASSINATURA EM LOTE =====================
// Assina de uma vez os comprovantes de todas as solicitações autorizadas que ainda não têm
// comprovante, digitando a senha do certificado uma vez só.
function compPendentesLote() {
  const visiveis = new Set((typeof getServidoresAcessiveis === 'function' ? getServidoresAcessiveis() : DB.servidores()).map(s => s.id));
  return DB.solicitacoes().filter(s => s.status === 'autorizado' && !(s.comprovante && s.comprovante.path) && visiveis.has(s.srvId))
    .sort((a, b) => String(a.decididoEm || a.criadoEm || '').localeCompare(String(b.decididoEm || b.criadoEm || '')));
}

async function compLoteAbrir() {
  const lista = compPendentesLote();
  if (!lista.length) return toastMsg('Nenhum comprovante pendente de assinatura.', 'info');
  let cofre = null;
  try { if (typeof dsCofreLer === 'function') cofre = await dsCofreLer(); } catch (e) { cofre = null; }
  const temCofre = !!(cofre && cofre.bytes);
  const carregado = typeof docCertCarregado === 'function' && docCertCarregado();
  const old = document.getElementById('modal-comp'); if (old) old.remove();
  const bg = document.createElement('div');
  bg.className = 'modal-bg open'; bg.id = 'modal-comp';
  bg.innerHTML = `
    <div class="modal" style="max-width:620px;width:100%;max-height:92vh;overflow:auto">
      <h3 style="margin-bottom:4px">🖋️ Assinar comprovantes em lote</h3>
      <div style="font-size:.8rem;color:var(--muted);margin-bottom:10px">${lista.length} solicitação(ões) autorizada(s) sem comprovante. A senha do certificado é pedida uma vez só; cada PDF é assinado e fica no Portal do Servidor.</div>
      <div style="max-height:200px;overflow:auto;border:1px solid var(--border);border-radius:var(--r-sm);margin-bottom:12px">
        ${lista.map(s => {
          const srv = DB.servidores().find(x => x.id === s.srvId) || {};
          return `<label style="display:flex;gap:8px;align-items:center;padding:6px 10px;border-bottom:1px solid var(--border);font-size:.8rem;cursor:pointer">
            <input type="checkbox" class="comp-lote-item" value="${esc(s.id)}" checked style="width:auto">
            <span style="flex:1"><strong>${esc(srv.nome || s.srvNome || '')}</strong> — ${esc((COMP_TIPOS[s.tipo] || s.tipo).toLowerCase())}</span>
            <span id="comp-lote-st-${esc(s.id)}" style="font-size:.74rem;color:var(--muted)"></span></label>`;
        }).join('')}
      </div>
      <div id="comp-cert" style="border:1px solid var(--border);border-radius:var(--r-sm);padding:12px;margin-bottom:12px;background:var(--surface)">
        ${carregado
          ? `<div style="font-size:.8rem">✅ Certificado carregado: <strong>${esc(docCertNome())}</strong></div>`
          : `<div style="font-size:.76rem;color:var(--muted);margin-bottom:8px">${temCofre ? 'Certificado salvo: <strong>' + esc(cofre.nome || '') + '</strong>. Informe só a senha.' : 'Selecione o certificado A1 (.pfx/.p12) e informe a senha.'}</div>
             <div class="form-row cols-2">
               ${temCofre ? '' : '<div class="field"><label>Arquivo .pfx / .p12</label><input type="file" id="comp-pfx" accept=".pfx,.p12,application/x-pkcs12"></div>'}
               <div class="field"><label>Senha do certificado</label><input type="password" id="comp-senha" autocomplete="off" placeholder="••••••••" onkeydown="if(event.key==='Enter')compLoteExecutar()"></div>
             </div>`}
      </div>
      <div id="comp-status" style="display:none;font-size:.8rem;margin-bottom:10px"></div>
      <div class="modal-footer" style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap" id="comp-botoes">
        <button class="btn btn-ghost" onclick="compFechar()">Fechar</button>
        <button class="btn btn-primary" id="comp-btn" onclick="compLoteExecutar()">🖋️ Assinar selecionados</button>
      </div>
    </div>`;
  bg.addEventListener('mousedown', ev => { if (ev.target === bg) compFechar(); });
  document.body.appendChild(bg);
  _compAtual = 'lote';
  const senha = document.getElementById('comp-senha'); if (senha) setTimeout(() => senha.focus(), 50);
}

async function compLoteExecutar() {
  if (_compOcupado) return;
  const ids = Array.from(document.querySelectorAll('.comp-lote-item:checked')).map(c => c.value);
  if (!ids.length) return compStatus('Marque ao menos uma solicitação.', 'var(--warning)');
  _compOcupado = true;
  const btns = Array.from(document.querySelectorAll('#modal-comp button')); btns.forEach(b => { b.disabled = true; });
  let ok = 0, falhas = 0;
  try {
    compStatus('⏳ Abrindo o certificado...');
    await compAbrirCertificado();
    if (new Date() > _dsCert.validity.notAfter) throw new Error('O certificado digital está expirado. Renove-o para assinar.');
    document.getElementById('comp-cert').innerHTML = `<div style="font-size:.8rem">✅ Certificado carregado: <strong>${esc(docCertNome())}</strong></div>`;
    for (let i = 0; i < ids.length; i++) {
      const sol = DB.solicitacoes().find(s => s.id === ids[i]);
      const st = document.getElementById('comp-lote-st-' + ids[i]);
      if (!sol) continue;
      try {
        compStatus(`⏳ ${i + 1} de ${ids.length}...`);
        await compEmitir(sol, (t) => { if (st) st.textContent = t; });
        ok++; if (st) { st.textContent = '✅ assinado'; st.style.color = 'var(--success)'; }
      } catch (e) {
        falhas++; if (st) { st.textContent = '❌ ' + (e.message || e); st.style.color = 'var(--danger)'; }
      }
    }
    compStatus(`✅ ${ok} comprovante(s) assinado(s)${falhas ? ` · ❌ ${falhas} com erro` : ''}. Eles já estão no Portal do Servidor.`, falhas ? 'var(--warning)' : 'var(--success)');
    try { DB.saveLog('Comprovante', `Assinou ${ok} comprovante(s) em lote`, 'solicitacoes', ''); } catch (e) { /* opcional */ }
  } catch (err) {
    const senhaErrada = /mac|password|invalid|pkcs#?12/i.test(String(err && err.message));
    compStatus('❌ ' + esc(senhaErrada ? 'Senha do certificado incorreta (ou arquivo inválido).' : (err.message || String(err))), 'var(--danger)');
  } finally {
    _compOcupado = false;
    Array.from(document.querySelectorAll('#modal-comp button')).forEach(b => { b.disabled = false; });
    if (typeof renderSolicitacoes === 'function') renderSolicitacoes();
    compLoteBotao();
  }
}

// Botão no topo de Solicitações, com a quantidade pendente
function compLoteBotao() {
  const barra = document.getElementById('sol-portal-link'); if (!barra) return;
  let b = document.getElementById('btn-comp-lote');
  const n = compPendentesLote().length;
  if (!b) {
    b = document.createElement('button');
    b.id = 'btn-comp-lote'; b.className = 'btn btn-primary btn-sm';
    b.onclick = compLoteAbrir;
    barra.insertBefore(b, barra.firstChild);
  }
  b.style.display = n ? '' : 'none';
  b.textContent = '🖋️ Assinar comprovantes pendentes (' + n + ')';
}
(function () {
  const instalar = function () {
    if (typeof window.renderSolicitacoes === 'function' && !window.renderSolicitacoes.__lote) {
      const orig = window.renderSolicitacoes;
      window.renderSolicitacoes = function () { const r = orig.apply(this, arguments); try { compLoteBotao(); } catch (e) { /* tela fechada */ } return r; };
      window.renderSolicitacoes.__lote = true;
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', instalar); else setTimeout(instalar, 0);
})();
