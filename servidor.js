// Portal do Servidor — Atlas Saúde (APS Itacarambi)
//
// Página própria para o servidor acompanhar e pedir férias e folgas e conferir
// o banco de horas. Usa o mesmo banco e o mesmo login do Atlas Saúde:
// - login pela matrícula e senha (Supabase Auth); a senha sai do aparelho só
//   como SHA-256, que o Supabase ainda protege com bcrypt;
// - o banco (RLS) entrega a cada servidor apenas os registros dele;
// - os pedidos são gravados na tabela "solicitacoes" no mesmo formato da tela
//   Solicitações do Atlas, onde a Coordenação autoriza ou nega.
// Regras do município aplicadas aqui (e as principais também no banco):
// - férias só para servidor efetivo;
// - folga: até o saldo disponível, com 3 dias úteis de antecedência;
// - férias: 30 dias de antecedência.

const PS_SB_URL = 'https://svzsdaaidmdmyitsrjau.supabase.co';
const PS_SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN2enNkYWFpZG1kbXlpdHNyamF1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzUzMzc1NDAsImV4cCI6MjA5MDkxMzU0MH0.g2ZklKFxXzko7mGvgjuXpepACqLmGUBEUJiDoi9GC1Y';
const PS_ANTECEDENCIA_FOLGA_DIAS_UTEIS = 3;
const PS_ANTECEDENCIA_FERIAS_DIAS = 30;
const PS_MANTER_LS = 'atlas_portal_manter';

// Sessão no localStorage ("manter conectado") ou no sessionStorage (fecha ao sair do navegador).
const psStorage = {
  _alvo() { return localStorage.getItem(PS_MANTER_LS) === '0' ? sessionStorage : localStorage; },
  getItem(k) { return localStorage.getItem(k) || sessionStorage.getItem(k); },
  setItem(k, v) { const a = this._alvo(); (a === localStorage ? sessionStorage : localStorage).removeItem(k); a.setItem(k, v); },
  removeItem(k) { localStorage.removeItem(k); sessionStorage.removeItem(k); }
};

const sb = supabase.createClient(PS_SB_URL, PS_SB_KEY, {
  auth: { storage: psStorage, storageKey: 'atlas-portal-servidor', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
});

const ps = {
  srvId: null, srv: null, cfg: {},
  folgas: [], horas: [], progs: [], pedidos: [], auts: [], autsOk: true,
  diasFolga: {}, parcelas: 1, aba: 'inicio'
};

// ===================== UTILIDADES =====================
const $ = (id) => document.getElementById(id);
function esc(t) {
  return String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }
function hoje() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
function iso(d) { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 10); }
function dt(s) { return new Date(String(s).slice(0, 10) + 'T00:00:00'); }
function somaDias(s, n) { const d = dt(s); d.setDate(d.getDate() + n); return iso(d); }
function fmtData(s) { if (!s) return '–'; const p = String(s).slice(0, 10).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : esc(s); }
function fmtDataCurta(s) { const d = dt(s); return d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }); }
function fmtHoras(dec) {
  const v = Number(dec) || 0; const neg = v < 0; const m = Math.round(Math.abs(v) * 60);
  return (neg ? '-' : '') + Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0');
}
function fmtDias(n) { const v = Number(n) || 0; return (Number.isInteger(v) ? v : v.toFixed(1).replace('.', ',')); }
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

async function sha256(txt) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(txt)));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}
function validarSenha(s) {
  if (!s || s.length < 6) return 'A senha precisa ter pelo menos 6 caracteres.';
  if (/^(\d)\1+$/.test(s) || ['123456', '1234567', '12345678', '654321', 'senha123', 'admin123', '123123'].includes(s.toLowerCase())) {
    return 'Essa senha é muito fácil de adivinhar. Escolha outra.';
  }
  return '';
}

let _toastT = null;
function toast(msg, tipo, ms) {
  const el = $('toast');
  el.textContent = msg;
  el.className = 'toast' + (tipo === 'erro' ? ' erro-t' : tipo === 'ok' ? ' ok-t' : '');
  el.hidden = false;
  clearTimeout(_toastT);
  _toastT = setTimeout(() => { el.hidden = true; }, ms || 3500);
}

function psMostrar(id) {
  ['tela-carregando', 'tela-login', 'tela-primeiro', 'tela-trocar', 'tela-app'].forEach(t => { $(t).hidden = t !== id; });
  window.scrollTo(0, 0);
}
function psVerSenha(id, btn) {
  const i = $(id); i.type = i.type === 'password' ? 'text' : 'password';
  btn.textContent = i.type === 'password' ? '👁' : '🙈';
}
function psMascaraCpf(el) {
  const d = el.value.replace(/\D/g, '').slice(0, 11);
  el.value = d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
}

// Dias úteis (seg–sex) a partir de amanhã até a data.
function diasUteisAte(s) {
  let n = 0; const d = hoje(); const alvo = dt(s);
  while (d < alvo) { d.setDate(d.getDate() + 1); const w = d.getDay(); if (w !== 0 && w !== 6) n++; }
  return n;
}
function primeiroDiaFolgaPermitido() {
  const d = hoje(); let n = 0;
  while (n < PS_ANTECEDENCIA_FOLGA_DIAS_UTEIS) { d.setDate(d.getDate() + 1); const w = d.getDay(); if (w !== 0 && w !== 6) n++; }
  return iso(d);
}

// ===================== APARÊNCIA (sem dados pessoais) =====================
async function psAparencia() {
  try {
    const { data } = await sb.rpc('atlas_config_publica');
    (data || []).forEach(c => { if (c && c.chave) ps.cfg[c.chave] = c.valor; });
    // O valor vem como texto JSON (entre aspas): desembrulha antes de usar.
    Object.keys(ps.cfg).forEach(k => {
      const v = ps.cfg[k];
      if (typeof v === 'string' && v.charAt(0) === '"') { try { ps.cfg[k] = JSON.parse(v); } catch (e) { /* mantém */ } }
    });
  } catch (e) { /* opcional */ }
}

// ===================== LOGIN =====================
let _entrando = false;
async function psEntrar(ev) {
  ev.preventDefault();
  if (_entrando) return;
  const mat = $('login-matricula').value.trim();
  const senha = $('login-senha').value;
  if (!mat || !senha) return;
  _entrando = true;
  $('login-erro').textContent = '';
  const btn = $('btn-entrar'); btn.disabled = true; btn.textContent = 'Entrando…';
  localStorage.setItem(PS_MANTER_LS, $('login-manter').checked ? '1' : '0');
  try {
    const hash = await sha256(senha);
    const { data: contas, error } = await sb.rpc('atlas_resolver_login', { p_usuario: mat });
    if (error) throw new Error('conexao');
    let user = null; let bloqueado = false;
    for (const c of (contas || [])) {
      if (!c || !c.email || c.email.indexOf('s-') !== 0) continue; // só contas de servidor
      const r = await sb.auth.signInWithPassword({ email: c.email, password: hash });
      if (!r.error && r.data && r.data.user) { user = r.data.user; break; }
      if (r.error && (r.error.status === 429 || /rate limit/i.test(r.error.message || ''))) bloqueado = true;
    }
    if (!user) {
      $('login-erro').textContent = bloqueado
        ? 'Muitas tentativas. Aguarde alguns minutos.'
        : 'Matrícula ou senha incorretas. Se é seu primeiro acesso, toque em "Primeiro acesso".';
      return;
    }
    await psAposLogin(user);
  } catch (e) {
    $('login-erro').textContent = 'Não foi possível entrar. Verifique a internet e tente de novo.';
  } finally {
    _entrando = false; btn.disabled = false; btn.textContent = 'Entrar';
  }
}

async function psAposLogin(user) {
  const meta = (user && user.app_metadata) || {};
  if (meta.atlas_role !== 'servidor' || !meta.atlas_id) {
    await sb.auth.signOut();
    psMostrar('tela-login');
    $('login-erro').textContent = 'Este portal é para servidores. A gestão usa o Atlas Saúde.';
    return;
  }
  ps.srvId = String(meta.atlas_id);
  if (meta.trocar_senha) { psMostrar('tela-trocar'); return; }
  psMostrar('tela-app');
  await psCarregar(false);
}

async function psPrimeiroAcesso(ev) {
  ev.preventDefault();
  const erro = $('pa-erro'); erro.textContent = '';
  const mat = $('pa-matricula').value.trim();
  const cpf = $('pa-cpf').value.replace(/\D/g, '');
  const nasc = $('pa-nasc').value;
  const s1 = $('pa-senha').value; const s2 = $('pa-senha2').value;
  if (cpf.length !== 11) { erro.textContent = 'Informe o CPF completo (11 números).'; return; }
  const v = validarSenha(s1); if (v) { erro.textContent = v; return; }
  if (s1 !== s2) { erro.textContent = 'As senhas não conferem.'; return; }
  const btn = $('btn-primeiro'); btn.disabled = true; btn.textContent = 'Conferindo…';
  try {
    const hash = await sha256(s1);
    const { data: resp, error } = await sb.rpc('atlas_primeiro_acesso', { p_matricula: mat, p_cpf: cpf, p_nascimento: nasc, p_senha_hash: hash });
    if (!error && resp !== 'ok') { erro.textContent = resp || 'Não foi possível concluir.'; return; }
    if (error) {
      const naoPronto = error.code === 'PGRST202' || /atlas_primeiro_acesso/.test(error.message || '');
      erro.textContent = naoPronto ? 'O primeiro acesso ainda não foi liberado. Procure a Coordenação.' : (error.message || 'Não foi possível concluir.');
      return;
    }
    localStorage.setItem(PS_MANTER_LS, '1');
    const { data: contas } = await sb.rpc('atlas_resolver_login', { p_usuario: mat });
    for (const c of (contas || [])) {
      if (!c || !c.email || c.email.indexOf('s-') !== 0) continue;
      const r = await sb.auth.signInWithPassword({ email: c.email, password: hash });
      if (!r.error && r.data && r.data.user) { toast('Senha criada! Bem-vindo(a).', 'ok'); await psAposLogin(r.data.user); return; }
    }
    toast('Senha criada. Entre com sua matrícula e a nova senha.', 'ok', 5000);
    $('login-matricula').value = mat;
    psMostrar('tela-login');
  } catch (e) {
    erro.textContent = 'Não foi possível concluir. Verifique a internet e tente de novo.';
  } finally {
    btn.disabled = false; btn.textContent = 'Criar senha e entrar';
  }
}

function psAbrirTrocaSenha() { $('ms-senha').value = ''; $('ms-senha2').value = ''; $('ms-erro').textContent = ''; $('modal-senha').hidden = false; }

async function psTrocarSenha(ev, obrigatoria) {
  ev.preventDefault();
  const [a, b, er] = obrigatoria ? ['ts-senha', 'ts-senha2', 'ts-erro'] : ['ms-senha', 'ms-senha2', 'ms-erro'];
  const s1 = $(a).value; const s2 = $(b).value; $(er).textContent = '';
  const v = validarSenha(s1); if (v) { $(er).textContent = v; return; }
  if (s1 !== s2) { $(er).textContent = 'As senhas não conferem.'; return; }
  const { error } = await sb.rpc('atlas_trocar_minha_senha', { p_senha_hash: await sha256(s1) });
  if (error) { $(er).textContent = 'Não foi possível trocar a senha agora. Tente de novo.'; return; }
  try { await sb.auth.refreshSession(); } catch (e) { /* ok */ }
  toast('Senha alterada.', 'ok');
  if (obrigatoria) { psMostrar('tela-app'); await psCarregar(false); }
  else $('modal-senha').hidden = true;
}

async function psSair() {
  try { await sb.auth.signOut(); } catch (e) { /* ignora */ }
  psStorage.removeItem('atlas-portal-servidor');
  ps.srvId = null; ps.srv = null;
  $('menu').hidden = true;
  $('login-senha').value = '';
  psMostrar('tela-login');
}

// ===================== DADOS =====================
async function psCarregar(avisar) {
  const id = ps.srvId;
  const [s, f, h, p, q, a] = await Promise.all([
    sb.from('servidores').select('id,matricula,nome,nascimento,admissao,setor,cargo,telefone,vinculo,feriasReg,feriasPrem,foto').eq('id', id).maybeSingle(),
    sb.from('folgas').select('*').eq('srvId', id),
    sb.from('banco_horas').select('*').eq('srvId', id),
    sb.from('programacoes').select('*').eq('srvId', id),
    sb.from('solicitacoes').select('*').eq('srvId', id),
    sb.from('autorizacoes').select('id,tipoFerias,periodos,tipoParc,dataEmissao,textoAutorizacao,coordenador,coordenadorCargo,srvNome,srvMatricula,srvCargo,srvSetor,srvAdmissao,obs').eq('srvId', id)
  ]);
  if (s.error && /JWT|jwt|401/.test(s.error.message || '')) { await psSair(); return; }
  if (!s.data) {
    toast('Seu cadastro não foi encontrado. Procure a Coordenação.', 'erro', 6000);
    await psSair();
    return;
  }
  ps.srv = s.data;
  ps.folgas = f.data || [];
  ps.horas = h.data || [];
  ps.progs = p.data || [];
  ps.pedidos = q.data || [];
  ps.autsOk = !a.error;
  ps.auts = a.data || [];
  psRenderTudo();
  if (avisar) toast('Dados atualizados.', 'ok');
}

function ehEfetivo() { return String((ps.srv && ps.srv.vinculo) || 'efetivo').toLowerCase() === 'efetivo'; }
function saldoFolgas() { return ps.folgas.reduce((a, f) => a + (f.tipo === 'credito' ? (Number(f.qtd) || 0) : -(Number(f.qtd) || 0)), 0); }
function folgasPendentes() { return ps.pedidos.filter(p => p.status === 'pendente' && p.tipo === 'folga').reduce((a, p) => a + (Number(p.qtd) || 0), 0); }
function totaisHoras() {
  let g = 0, p = 0;
  ps.horas.forEach(r => { g += Number(r.horasGeradas) || 0; p += Number(r.horasPagas) || 0; });
  return { g, p, s: g - p };
}
function progFim(pr) { return pr.fim || pr.retorno || pr.inicio; }

// ===================== RENDER =====================
function psRenderTudo() {
  const s = ps.srv;
  const primeiro = String(s.nome || '').split(' ')[0];
  const nomeCap = primeiro.charAt(0) + primeiro.slice(1).toLowerCase();
  $('topo-nome').textContent = s.nome || '';
  $('topo-sub').textContent = `Mat. ${s.matricula || '–'} · ${s.cargo || ''}`;
  const av = $('avatar');
  if (s.foto && /^https:/.test(s.foto)) { av.style.backgroundImage = `url("${s.foto.replace(/"/g, '')}")`; av.textContent = ''; }
  else { av.style.backgroundImage = ''; av.textContent = (primeiro.charAt(0) || '?'); }
  const h = new Date().getHours();
  $('ola').textContent = `${h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'}, ${nomeCap}!`;

  $('menu-cadastro').innerHTML = `
    <div><span>Nome:</span> ${esc(s.nome)}</div>
    <div><span>Matrícula:</span> ${esc(s.matricula)}</div>
    <div><span>Cargo:</span> ${esc(s.cargo || '–')}</div>
    <div><span>Lotação:</span> ${esc(s.setor || '–')}</div>
    <div><span>Vínculo:</span> ${esc(s.vinculo || 'efetivo')}</div>
    <div><span>Admissão:</span> ${fmtData(s.admissao)}</div>
    <div><span>Telefone:</span> ${esc(s.telefone || '–')}</div>`;

  psRenderInicio();
  psRenderPedir();
  psRenderHoras();
  psRenderFerias();
  psRenderPedidos();
}

function psRenderInicio() {
  const saldo = saldoFolgas();
  const elF = $('c-folgas'); elF.textContent = fmtDias(saldo); elF.className = saldo < 0 ? 'negativo' : '';
  const t = totaisHoras();
  const elH = $('c-horas'); elH.textContent = fmtHoras(t.s); elH.className = t.s < 0 ? 'negativo' : '';
  $('c-horas-mini').textContent = `${fmtHoras(t.p)} já pagas`;

  const hj = iso(hoje());
  const futuras = ps.progs.filter(p => p.inicio && progFim(p) >= hj).sort((a, b) => a.inicio.localeCompare(b.inicio));
  const prox = futuras[0];
  if (prox) {
    const emCurso = prox.inicio <= hj;
    $('c-ferias').textContent = `${emCurso ? 'Em férias até' : 'De'} ${emCurso ? fmtData(progFim(prox)) : fmtData(prox.inicio) + ' a ' + fmtData(progFim(prox))}`;
    $('c-ferias-mini').innerHTML = prox.autorizado ? '<span class="tag tag-ok">AUTORIZADAS</span>' : '<span class="tag tag-info">PREVISTAS NA PROGRAMAÇÃO</span>';
  } else {
    $('c-ferias').textContent = 'Nenhuma férias marcada';
    $('c-ferias-mini').textContent = ehEfetivo() ? 'Toque para ver o histórico' : '';
  }
  const pend = ps.pedidos.filter(p => p.status === 'pendente').length;
  $('c-pendentes').textContent = pend;
  const bd = $('badge-pedidos'); bd.hidden = !pend; bd.textContent = pend;
  $('btn-rapido-ferias').hidden = !ehEfetivo();

  // Últimas movimentações (folgas + horas + pedidos respondidos)
  const mov = [];
  ps.folgas.forEach(f => mov.push({ quando: f.criadoEm || '', html: itemFolga(f) }));
  ps.horas.forEach(r => mov.push({ quando: r.criadoEm || '', html: itemHora(r) }));
  ps.pedidos.filter(p => p.status !== 'pendente').forEach(p => mov.push({ quando: p.criadoEm || '', html: itemPedido(p, false) }));
  mov.sort((a, b) => String(b.quando).localeCompare(String(a.quando)));
  $('lista-movimentos').innerHTML = mov.length ? mov.slice(0, 6).map(m => m.html).join('') : '<div class="vazio">Nenhuma movimentação ainda.</div>';
}

function itemFolga(f) {
  const cred = f.tipo === 'credito';
  const dias = (f.dataItems && f.dataItems.length)
    ? f.dataItems.map(d => fmtData(d.data) + (Number(d.peso) === 0.5 ? ` (${esc(d.turno || 'meio')})` : '')).join(', ')
    : esc(f.data || '');
  const motivo = f.motivo || f.obs || '';
  return `<div class="item"><div class="item-topo">
      <div><div class="item-titulo">${cred ? '➕ Folga ganha' : '🏖️ Folga usada'}</div>
      <div class="item-sub">${cred ? esc(motivo || 'Crédito de folga') : dias}</div>
      ${!cred && motivo ? `<div class="item-sub">${esc(String(motivo).replace(/^\[Cobertura:[^\]]*\]\s*/, ''))}</div>` : ''}</div>
      <div class="valor ${cred ? 'positivo' : 'negativo'}">${cred ? '+' : '−'}${fmtDias(f.qtd)} dia(s)</div>
    </div></div>`;
}

function itemHora(r) {
  const g = Number(r.horasGeradas) || 0; const p = Number(r.horasPagas) || 0;
  const mes = (MESES[r.mes] || '?') + '/' + (r.ano || '');
  return `<div class="item"><div class="item-topo">
      <div><div class="item-titulo">⏱️ Horas extras · ${esc(mes)}</div>
      <div class="item-sub">Geradas ${fmtHoras(g)} · Pagas ${fmtHoras(p)}${r.tipoLancamento === 'ajuste' ? ' · ajuste' : ''}</div>
      ${r.obs ? `<div class="item-sub">${esc(r.obs)}</div>` : ''}</div>
      <div class="valor ${g - p < 0 ? 'negativo' : 'positivo'}">${g - p >= 0 ? '+' : ''}${fmtHoras(g - p)}</div>
    </div></div>`;
}

const TIPOS_PEDIDO = { folga: '🏖️ Folga', ferias_anual: '🌴 Férias anuais', ferias_premio: '🏆 Férias-prêmio' };
function itemPedido(p, comAcoes) {
  const st = p.status === 'pendente' ? '<span class="tag tag-aviso">AGUARDANDO</span>'
    : p.status === 'autorizado' ? '<span class="tag tag-ok">APROVADO</span>' : '<span class="tag tag-nao">NEGADO</span>';
  let det = '';
  if (p.tipo === 'folga') {
    const itens = p.dataItems || p.dataitems || [];
    det = itens.length ? itens.map(d => fmtData(d.data) + (Number(d.peso) === 0.5 ? ` (${esc(d.turno)})` : '')).join(', ') : fmtData(p.inicio);
    det += ` · ${fmtDias(p.qtd)} dia(s)`;
  } else {
    const per = p.periodos || [];
    det = per.length ? per.map(x => `${fmtData(x.inicio)} a ${fmtData(x.fim)}`).join(' · ') : `${fmtData(p.inicio)} a ${fmtData(p.fim)}`;
    if (p.parcelamento) det += ` (${esc(p.parcelamento)})`;
  }
  const obs = String(p.obs || '').replace(/^\[Cobertura:[^\]]*\]\s*/, '');
  return `<div class="item"><div class="item-topo">
      <div><div class="item-titulo">${TIPOS_PEDIDO[p.tipo] || esc(p.tipo)}</div>
      <div class="item-sub">${det}</div>
      ${obs ? `<div class="item-sub">“${esc(obs)}”</div>` : ''}
      <div class="item-sub">Pedido em ${fmtData(p.criadoEm)}</div></div>
      ${st}</div>
      ${comAcoes && p.status === 'pendente' ? `<div class="item-acoes"><button class="btn btn-perigo" onclick="psCancelarPedido('${esc(p.id)}')">Cancelar pedido</button></div>` : ''}
    </div>`;
}

function psRenderHoras() {
  const t = totaisHoras();
  $('h-geradas').textContent = fmtHoras(t.g);
  $('h-pagas').textContent = fmtHoras(t.p);
  const el = $('h-saldo'); el.textContent = fmtHoras(t.s); el.className = t.s < 0 ? 'negativo' : '';
  const hs = ps.horas.slice().sort((a, b) => (b.ano - a.ano) || (b.mes - a.mes) || String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')));
  $('lista-horas').innerHTML = hs.length ? hs.map(itemHora).join('') : '<div class="vazio">Nenhum lançamento de horas extras.</div>';
  const fs = ps.folgas.slice().sort((a, b) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')));
  $('lista-folgas').innerHTML = fs.length ? fs.map(itemFolga).join('') : '<div class="vazio">Nenhum lançamento de folga.</div>';
}

function psRenderFerias() {
  const s = ps.srv;
  const res = $('ferias-resumo');
  if (!ehEfetivo()) {
    res.innerHTML = 'A programação de férias do município é feita para servidores <b>efetivos</b>. Seu vínculo é <b>contratado</b>: em caso de dúvida, fale com a Coordenação.';
  } else {
    const reg = Number(s.feriasReg) || 0; const prem = Number(s.feriasPrem) || 0;
    res.innerHTML = `Admissão: <b>${fmtData(s.admissao)}</b><br>
      Períodos de férias regulamentares em aberto: <b>${reg}</b><br>
      Períodos de férias-prêmio em aberto: <b>${prem}</b>`;
  }
  const hj = iso(hoje());
  const pr = ps.progs.slice().sort((a, b) => String(b.inicio || '').localeCompare(String(a.inicio || '')));
  $('lista-ferias').innerHTML = pr.length ? pr.map(p => {
    const passou = progFim(p) < hj;
    const tag = p.autorizado ? '<span class="tag tag-ok">AUTORIZADA</span>' : passou ? '<span class="tag tag-info">CONCLUÍDA</span>' : '<span class="tag tag-info">PREVISTA</span>';
    return `<div class="item"><div class="item-topo"><div>
      <div class="item-titulo">${p.tipo === 'premio' ? '🏆 Férias-prêmio' : '🌴 Férias regulamentares'}</div>
      <div class="item-sub">${fmtData(p.inicio)} a ${fmtData(progFim(p))}${p.retorno ? ` · retorno ${fmtData(p.retorno)}` : ''}</div></div>${tag}</div></div>`;
  }).join('') : '<div class="vazio">Nenhuma férias programada.</div>';

  const la = $('lista-autorizacoes');
  if (!ps.autsOk) { la.innerHTML = '<div class="vazio">As autorizações ficam disponíveis aqui em breve.</div>'; return; }
  const au = ps.auts.slice().sort((a, b) => String(b.dataEmissao || '').localeCompare(String(a.dataEmissao || '')));
  la.innerHTML = au.length ? au.map(a => {
    const per = Array.isArray(a.periodos) ? a.periodos : [];
    return `<div class="item"><div class="item-topo"><div>
      <div class="item-titulo">📄 Autorização de férias ${a.tipoFerias === 'premio' ? '(prêmio)' : '(regulamentares)'}</div>
      <div class="item-sub">${per.map(x => `${fmtData(x.inicio)} a ${fmtData(x.fim)}${x.retorno ? ' · retorno ' + fmtData(x.retorno) : ''}`).join('<br>') || esc(a.tipoParc || '')}</div>
      <div class="item-sub">Emitida em ${fmtData(a.dataEmissao)}</div></div></div>
      <div class="item-acoes"><button class="btn" onclick="psImprimirAutorizacao('${esc(a.id)}')">🖨️ Ver / imprimir</button></div></div>`;
  }).join('') : '<div class="vazio">Nenhuma autorização emitida ainda.</div>';
}

function psRenderPedidos() {
  const lista = ps.pedidos.slice().sort((a, b) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')));
  $('lista-pedidos').innerHTML = lista.length ? lista.map(p => itemPedido(p, true)).join('') : '<div class="vazio">Você ainda não fez nenhum pedido.<br><br><button class="btn btn-primario" onclick="psAba(\'pedir\')">Fazer um pedido</button></div>';
}

// ===================== NAVEGAÇÃO =====================
function psAba(nome) {
  ps.aba = nome;
  ['inicio', 'pedir', 'pedidos', 'horas', 'ferias'].forEach(a => {
    $('painel-' + a).hidden = a !== nome;
    $('nav-' + a).classList.toggle('ativo', a === nome);
  });
  window.scrollTo(0, 0);
}
function psAbrirMenu() { $('menu').hidden = false; }
function psFecharMenu() { $('menu').hidden = true; }

// ===================== PEDIR FOLGA =====================
function psRenderPedir() {
  const saldo = saldoFolgas(); const pend = folgasPendentes();
  $('pf-saldo').textContent = `${fmtDias(saldo)} dia(s)` + (pend ? ` · ${fmtDias(pend)} já pedido(s) aguardando` : '');
  const min = primeiroDiaFolgaPermitido();
  $('pf-data').min = min;
  $('pf-regra').textContent = `Pedidos com pelo menos ${PS_ANTECEDENCIA_FOLGA_DIAS_UTEIS} dias úteis de antecedência (a partir de ${fmtData(min)}).`;
  psRenderDiasFolga();

  const efetivo = ehEfetivo();
  $('pfe-bloqueio').hidden = efetivo;
  $('pfe-campos').hidden = !efetivo;
  if (!efetivo) $('pfe-bloqueio').textContent = 'Pelo portal, o pedido de férias é só para servidores efetivos (regra do município). Fale com a Coordenação.';
  $('pfe-regra').textContent = `Pedidos com pelo menos ${PS_ANTECEDENCIA_FERIAS_DIAS} dias de antecedência (a partir de ${fmtData(somaDias(iso(hoje()), PS_ANTECEDENCIA_FERIAS_DIAS))}).`;
  if (!$('pfe-periodos').innerHTML) psParcelas(ps.parcelas);
}

function psTipoPedido(t) {
  $('seg-folga').classList.toggle('ativo', t === 'folga');
  $('seg-ferias').classList.toggle('ativo', t === 'ferias');
  $('form-folga').hidden = t !== 'folga';
  $('form-ferias').hidden = t !== 'ferias';
}

function psAddDiaFolga() {
  const v = $('pf-data').value;
  if (!v) return toast('Escolha a data primeiro.', 'erro');
  if (v < primeiroDiaFolgaPermitido()) return toast(`A folga precisa de ${PS_ANTECEDENCIA_FOLGA_DIAS_UTEIS} dias úteis de antecedência.`, 'erro');
  const w = dt(v).getDay();
  if (w === 0 || w === 6) return toast('Esse dia é fim de semana.', 'erro');
  if (ps.diasFolga[v]) return toast('Esse dia já está na lista.', 'erro');
  ps.diasFolga[v] = { peso: 1, turno: 'Integral' };
  $('pf-data').value = '';
  psRenderDiasFolga();
}
function psTurno(d, peso, turno) { ps.diasFolga[d] = { peso, turno }; psRenderDiasFolga(); }
function psRemoverDia(d) { delete ps.diasFolga[d]; psRenderDiasFolga(); }

function psRenderDiasFolga() {
  const ent = Object.entries(ps.diasFolga).sort((a, b) => a[0].localeCompare(b[0]));
  let total = 0;
  $('pf-dias').innerHTML = ent.map(([d, o]) => {
    total += o.peso;
    return `<div class="dia"><b>${fmtDataCurta(d)}</b><div class="turnos">
      <button type="button" class="${o.peso === 1 ? 'ativo' : ''}" onclick="psTurno('${d}',1,'Integral')">Dia todo</button>
      <button type="button" class="${o.peso === 0.5 && o.turno === 'Manhã' ? 'ativo' : ''}" onclick="psTurno('${d}',0.5,'Manhã')">Manhã</button>
      <button type="button" class="${o.peso === 0.5 && o.turno === 'Tarde' ? 'ativo' : ''}" onclick="psTurno('${d}',0.5,'Tarde')">Tarde</button>
      <button type="button" class="remover" onclick="psRemoverDia('${d}')" aria-label="Remover">✕</button></div></div>`;
  }).join('');
  $('pf-total').textContent = fmtDias(total);
  const disponivel = saldoFolgas() - folgasPendentes();
  const av = $('pf-aviso');
  if (total > 0 && total > disponivel) {
    av.hidden = false;
    av.textContent = `Seu saldo disponível é de ${fmtDias(Math.max(0, disponivel))} dia(s). Reduza os dias ou converse com a Coordenação.`;
  } else av.hidden = true;
  $('btn-enviar-folga').disabled = !total || total > disponivel;
}

async function psEnviarFolga(ev) {
  ev.preventDefault();
  const ent = Object.entries(ps.diasFolga).sort((a, b) => a[0].localeCompare(b[0]));
  if (!ent.length) return toast('Adicione ao menos um dia.', 'erro');
  const itens = ent.map(([data, o]) => ({ data, peso: o.peso, turno: o.peso === 0.5 ? o.turno : 'Integral' }));
  const qtd = itens.reduce((a, d) => a + d.peso, 0);
  if (qtd > saldoFolgas() - folgasPendentes()) return toast('Pedido maior que o saldo disponível.', 'erro');
  const dados = {
    id: uid(), srvId: ps.srvId, srvNome: ps.srv.nome, tipo: 'folga',
    obs: $('pf-obs').value.trim(), status: 'pendente', criadoEm: new Date().toISOString(),
    dataItems: itens, qtd, inicio: itens[0].data, fim: itens[itens.length - 1].data
  };
  await psGravarPedido(dados, 'btn-enviar-folga', () => { ps.diasFolga = {}; $('pf-obs').value = ''; });
}

// ===================== PEDIR FÉRIAS =====================
function psParcelas(n) {
  ps.parcelas = n;
  document.querySelectorAll('#pfe-parc button').forEach(b => b.classList.toggle('ativo', Number(b.dataset.n) === n));
  const dias = n === 1 ? 30 : n === 2 ? 15 : 10;
  const min = somaDias(iso(hoje()), PS_ANTECEDENCIA_FERIAS_DIAS);
  let html = '';
  for (let i = 1; i <= n; i++) {
    html += `<div class="periodo"><label for="pfe-ini-${i}">${n > 1 ? i + 'º período' : 'Início'} (${dias} dias)</label>
      <input type="date" id="pfe-ini-${i}" min="${min}" onchange="psInfoPeriodo(${i}, ${dias})">
      <div class="retorno" id="pfe-ret-${i}"></div></div>`;
  }
  $('pfe-periodos').innerHTML = html;
}
function psInfoPeriodo(i, dias) {
  const v = $('pfe-ini-' + i).value;
  $('pfe-ret-' + i).textContent = v ? `Último dia: ${fmtData(somaDias(v, dias - 1))} · Retorno: ${fmtData(somaDias(v, dias))}` : '';
}

async function psEnviarFerias(ev) {
  ev.preventDefault();
  if (!ehEfetivo()) return toast('Pedido de férias é só para efetivos.', 'erro');
  const n = ps.parcelas; const dias = n === 1 ? 30 : n === 2 ? 15 : 10;
  const min = somaDias(iso(hoje()), PS_ANTECEDENCIA_FERIAS_DIAS);
  const periodos = [];
  for (let i = 1; i <= n; i++) {
    const v = $('pfe-ini-' + i).value;
    if (!v) return toast(`Informe o início do ${n > 1 ? i + 'º período' : 'período'}.`, 'erro');
    if (v < min) return toast(`As férias precisam de ${PS_ANTECEDENCIA_FERIAS_DIAS} dias de antecedência.`, 'erro');
    periodos.push({ num: i, dias, inicio: v, fim: somaDias(v, dias - 1), retorno: somaDias(v, dias) });
  }
  periodos.sort((a, b) => a.inicio.localeCompare(b.inicio));
  for (let i = 1; i < periodos.length; i++) {
    if (periodos[i].inicio <= periodos[i - 1].fim) return toast('Os períodos não podem se sobrepor.', 'erro');
  }
  const dados = {
    id: uid(), srvId: ps.srvId, srvNome: ps.srv.nome, tipo: $('pfe-tipo').value,
    obs: $('pfe-obs').value.trim(), status: 'pendente', criadoEm: new Date().toISOString(),
    periodos, inicio: periodos[0].inicio, fim: periodos[periodos.length - 1].fim,
    parcelamento: n === 1 ? 'Integral' : n === 2 ? '15/15' : '10/10/10'
  };
  await psGravarPedido(dados, 'btn-enviar-ferias', () => { $('pfe-obs').value = ''; $('pfe-periodos').innerHTML = ''; psParcelas(ps.parcelas); });
}

async function psGravarPedido(dados, btnId, limpar) {
  const btn = $(btnId); btn.disabled = true; const txt = btn.textContent; btn.textContent = 'Enviando…';
  try {
    const { error } = await sb.from('solicitacoes').insert(dados);
    if (error) throw error;
    ps.pedidos.push(dados);
    limpar();
    psRenderTudo();
    toast('Pedido enviado! A Coordenação vai analisar.', 'ok', 4500);
    psAba('pedidos');
  } catch (e) {
    const rls = /row-level security|policy|permission/i.test((e && e.message) || '');
    toast(rls ? 'O banco recusou o pedido. Confira as regras ou fale com a Coordenação.' : 'Não foi possível enviar. Verifique a internet.', 'erro', 5000);
  } finally {
    btn.textContent = txt; btn.disabled = false;
    if (btnId === 'btn-enviar-folga') psRenderDiasFolga();
  }
}

async function psCancelarPedido(id) {
  if (!confirm('Cancelar este pedido?')) return;
  const { error } = await sb.from('solicitacoes').delete().eq('id', id).eq('status', 'pendente');
  if (error) return toast('Não foi possível cancelar. Talvez já tenha sido respondido.', 'erro');
  ps.pedidos = ps.pedidos.filter(p => p.id !== id);
  psRenderTudo();
  toast('Pedido cancelado.', 'ok');
}

// ===================== AUTORIZAÇÃO (impressão) =====================
function psImprimirAutorizacao(id) {
  const a = ps.auts.find(x => x.id === id);
  if (!a) return;
  let box = $('impressao');
  if (!box) { box = document.createElement('div'); box.id = 'impressao'; document.body.appendChild(box); }
  const per = Array.isArray(a.periodos) ? a.periodos : [];
  const cab = ps.cfg.img_print && /^(https:|data:image\/)/.test(ps.cfg.img_print) ? ps.cfg.img_print : '';
  const esq = ps.cfg.img_esq && /^(https:|data:image\/)/.test(ps.cfg.img_esq) ? `<img src="${esc(ps.cfg.img_esq)}" style="height:70px">` : '';
  const dir = ps.cfg.img_dir && /^(https:|data:image\/)/.test(ps.cfg.img_dir) ? `<img src="${esc(ps.cfg.img_dir)}" style="height:70px">` : '';
  box.innerHTML = `
    ${cab ? `<div style="text-align:center"><img src="${esc(cab)}" style="max-width:100%;max-height:110px"></div>` : `<div style="display:flex;justify-content:space-between;align-items:center">${esq}<div></div>${dir}</div>`}
    <h2>AUTORIZAÇÃO DE FÉRIAS</h2>
    <div style="white-space:pre-wrap">${esc(a.textoAutorizacao || '')}</div>
    <p><b>Servidor(a):</b> ${esc(a.srvNome || ps.srv.nome)} &nbsp; <b>Matrícula:</b> ${esc(a.srvMatricula || ps.srv.matricula)}<br>
    <b>Cargo:</b> ${esc(a.srvCargo || ps.srv.cargo || '')} &nbsp; <b>Lotação:</b> ${esc(a.srvSetor || ps.srv.setor || '')}<br>
    <b>Parcelamento:</b> ${esc(a.tipoParc || '')}</p>
    ${per.map((x, i) => `<p>${per.length > 1 ? (i + 1) + 'º período: ' : 'Período: '}${fmtData(x.inicio)} a ${fmtData(x.fim)}${x.retorno ? ' — retorno em ' + fmtData(x.retorno) : ''}</p>`).join('')}
    ${a.obs ? `<p><b>Obs.:</b> ${esc(a.obs)}</p>` : ''}
    <p>Itacarambi, ${fmtData(a.dataEmissao)}.</p>
    <div class="assin">_______________________________________<br>${esc(a.coordenador || '')}<br>${esc(a.coordenadorCargo || '')}</div>
    <p style="font-size:9pt;color:#555;margin-top:30px">Via do servidor emitida pelo Portal do Servidor em ${new Date().toLocaleString('pt-BR')}.</p>`;
  setTimeout(() => window.print(), 50);
}

// ===================== INSTALAR (PWA) =====================
let _instalar = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); _instalar = e; $('btn-instalar').hidden = false; });
async function psInstalar() { if (!_instalar) return; _instalar.prompt(); await _instalar.userChoice; _instalar = null; $('btn-instalar').hidden = true; }

// ===================== INÍCIO =====================
(async function iniciar() {
  psAparencia();
  if (localStorage.getItem(PS_MANTER_LS) === '0') $('login-manter').checked = false;
  try {
    const { data } = await sb.auth.getSession();
    if (data && data.session && data.session.user) { await psAposLogin(data.session.user); return; }
  } catch (e) { /* segue para o login */ }
  psMostrar('tela-login');
})();

sb.auth.onAuthStateChange((evento) => {
  if (evento === 'SIGNED_OUT' && !$('tela-app').hidden) psMostrar('tela-login');
});
