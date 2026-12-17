// Módulo Servidores.
// Cadastro, edição, exclusão, vínculo e tabela de servidores.

function setVinculo(v) {
  document.getElementById('f-vinculo').value = v;
  const btns = document.querySelectorAll('#aba-f-vinculo .aba-item');
  btns.forEach(b => {
    b.classList.toggle('active', b.innerText.toLowerCase() === v.toLowerCase());
  });
}

function setVinculoEdit(v) {
  document.getElementById('edit-vinculo').value = v;
  const btns = document.querySelectorAll('#aba-edit-vinculo .aba-item');
  btns.forEach(b => {
    b.classList.toggle('active', b.innerText.toLowerCase() === v.toLowerCase());
  });
}

function limparFormServidor() {
  document.getElementById('f-matricula').value = '';
  document.getElementById('f-nome').value = '';
  document.getElementById('f-nascimento').value = '';
  document.getElementById('f-admissao').value = '';
  document.getElementById('f-setor').value = '';
  document.getElementById('f-cargo').value = '';
  document.getElementById('f-telefone').value = '';
  document.getElementById('f-cpf').value = '';
  document.getElementById('f-pis').value = '';
  document.getElementById('f-vinculo').value = 'efetivo';
  document.querySelectorAll('#aba-f-vinculo .aba-item').forEach(function(b) { b.classList.toggle('active', b.textContent.trim().toLowerCase() === 'efetivo'); });
  document.getElementById('f-ferias-reg').value = '0';
  document.getElementById('f-ferias-prem').value = '0';
  if (document.getElementById('f-situacao')) { document.getElementById('f-situacao').value = 'ativo'; document.getElementById('f-desligado-em').value = ''; document.getElementById('f-deslig-obs').value = ''; srvSituacaoMudou(); }
  document.getElementById('f-foto-base64').value = '';
  document.getElementById('f-foto-preview').innerHTML = '<span style="font-size:24px">📷</span><span>Adicionar foto</span>';
  delete document.getElementById('f-matricula').dataset.editId;
  const tit = document.getElementById('srv-form-titulo');
  if (tit) tit.innerHTML = '<span class="icon">➕</span> Novo Servidor';
}

// Abre/fecha o formulário de cadastro (a lista de servidores aparece primeiro).
function abrirFormServidor(focar) {
  const card = document.getElementById('card-novo-servidor');
  if (!card) return;
  card.classList.remove('mx-closed');
  card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (focar !== false) setTimeout(function() { const el = document.getElementById('f-matricula'); if (el) el.focus(); }, 250);
}
function fecharFormServidor() {
  limparFormServidor();
  const card = document.getElementById('card-novo-servidor');
  if (card) card.classList.add('mx-closed');
}
function novoServidor() {
  limparFormServidor();
  abrirFormServidor();
}

// Situação do servidor: ativo, aposentado ou demitido (com data). Quem sai fica no histórico,
// mas some das listas, painéis, pendências e escalas.
function srvSituacaoMudou() {
  const v = (document.getElementById('f-situacao') || {}).value || 'ativo';
  const fora = v !== 'ativo';
  ['f-deslig-box', 'f-deslig-obs-box'].forEach(function(id) { const el = document.getElementById(id); if (el) el.style.display = fora ? '' : 'none'; });
  const d = document.getElementById('f-desligado-em');
  if (fora && d && !d.value) { const h = new Date(); d.value = h.getFullYear() + '-' + String(h.getMonth() + 1).padStart(2, '0') + '-' + String(h.getDate()).padStart(2, '0'); }
}
function srvSituacaoForm() {
  const situacao = (document.getElementById('f-situacao') || {}).value || 'ativo';
  if (situacao === 'ativo') return { situacao: 'ativo', desligadoEm: null, desligamentoObs: null };
  return { situacao: situacao, desligadoEm: (document.getElementById('f-desligado-em') || {}).value || null, desligamentoObs: ((document.getElementById('f-deslig-obs') || {}).value || '').trim() || null };
}
function srvRotuloSituacao(s) {
  if (!s || !s.situacao || s.situacao === 'ativo') return '';
  return (s.situacao === 'aposentado' ? 'Aposentado(a)' : 'Demitido(a)') + (s.desligadoEm ? ' em ' + fmtDate(s.desligadoEm) : '');
}
// Ao desligar: oferece cancelar as férias programadas depois da data e negar pedidos pendentes
async function srvAposDesligar(srv) {
  const data = srv.desligadoEm || '0000-00-00';
  const progs = DB.programacoes().filter(function(p) { return p.srvId === srv.id && (p.fim || p.inicio) >= data; });
  const sols = DB.solicitacoes ? DB.solicitacoes().filter(function(x) { return x.srvId === srv.id && x.status === 'pendente'; }) : [];
  if (!progs.length && !sols.length) return;
  const msg = srv.nome + ' foi marcado(a) como ' + srvRotuloSituacao(srv).toLowerCase() + '.\n\n' +
    (progs.length ? '• ' + progs.length + ' férias programada(s) a partir de ' + fmtDate(data) + ' serão retiradas da programação\n' : '') +
    (sols.length ? '• ' + sols.length + ' solicitação(ões) pendente(s) serão encerradas\n' : '') + '\nConfirmar?';
  if (!confirm(msg)) return;
  for (const p of progs) await DB.deleteProgramacao(p.id);
  for (const x of sols) {
    x.status = 'negado'; x.decididoEm = new Date().toISOString();
    x.motivoDecisao = 'Servidor(a) ' + srvRotuloSituacao(srv).toLowerCase();
    if (DB.saveSolicitacao) await DB.saveSolicitacao(x);
  }
  if (DB.saveLog) DB.saveLog('Cadastro', 'Desligamento de ' + srv.nome + ': retirou ' + progs.length + ' férias programada(s) e encerrou ' + sols.length + ' solicitação(ões)', 'servidores', srv.id);
}

async function salvarServidor() {
  const matricula = document.getElementById('f-matricula').value.trim();
  const nome = document.getElementById('f-nome').value.trim();
  const nascimento = document.getElementById('f-nascimento').value;
  const admissao = document.getElementById('f-admissao').value;
  const setor = document.getElementById('f-setor').value;
  const cargo = document.getElementById('f-cargo').value.trim();
  if (!matricula || !nome || !nascimento || !admissao || !setor || !cargo) {
    toastMsg('Preencha todos os campos obrigatórios (*).', 'error'); return;
  }
  const editId = document.getElementById('f-matricula').dataset.editId;
  const lista = DB.servidores();
  const sit = srvSituacaoForm();
  if (sit.situacao !== 'ativo' && !sit.desligadoEm) { toastMsg('Informe a data do desligamento.', 'error'); return; }
  const antes = editId ? (lista.find(function(s) { return s.id === editId; }) || {}) : {};
  const desligouAgora = sit.situacao !== 'ativo' && (antes.situacao || 'ativo') === 'ativo';
  if (editId) {
    const idx = lista.findIndex(function(s) { return s.id === editId; });
    if (idx >= 0) {
      // Mantém os campos que não estão no formulário (ex.: senha personalizada do servidor).
      lista[idx] = Object.assign({}, lista[idx], {
        id: editId,
        matricula: matricula,
        nome: nome,
        nascimento: nascimento,
        admissao: admissao,
        setor: setor,
        cargo: cargo,
        telefone: document.getElementById('f-telefone').value.trim(),
        cpf: document.getElementById('f-cpf').value.trim(),
        pis: document.getElementById('f-pis').value.trim(),
        vinculo: document.getElementById('f-vinculo').value,
        feriasReg: parseInt(document.getElementById('f-ferias-reg').value) || 0,
        feriasPrem: parseInt(document.getElementById('f-ferias-prem').value) || 0,
        foto: document.getElementById('f-foto-base64').value || lista[idx].foto || '',
        situacao: sit.situacao, desligadoEm: sit.desligadoEm, desligamentoObs: sit.desligamentoObs
      });
    }
  } else {
    if (lista.some(function(s) { return s.matricula === matricula; })) {
      toastMsg('Matrícula já cadastrada.', 'error'); return;
    }
    lista.push({
      id: uid(12),
      matricula: matricula,
      nome: nome,
      nascimento: nascimento,
      admissao: admissao,
      setor: setor,
      cargo: cargo,
      telefone: document.getElementById('f-telefone').value.trim(),
      cpf: document.getElementById('f-cpf').value.trim(),
      pis: document.getElementById('f-pis').value.trim(),
      vinculo: document.getElementById('f-vinculo').value,
      feriasReg: parseInt(document.getElementById('f-ferias-reg').value) || 0,
      feriasPrem: parseInt(document.getElementById('f-ferias-prem').value) || 0,
      foto: document.getElementById('f-foto-base64').value || '',
      situacao: sit.situacao, desligadoEm: sit.desligadoEm, desligamentoObs: sit.desligamentoObs
    });
  }
  await DB.saveServidores(lista);
  if (editId && desligouAgora) {
    const srv = lista.find(function(s) { return s.id === editId; });
    if (DB.saveLog) DB.saveLog('Cadastro', srv.nome + ' marcado(a) como ' + srvRotuloSituacao(srv).toLowerCase() + (srv.desligamentoObs ? ' (' + srv.desligamentoObs + ')' : ''), 'servidores', srv.id);
    await srvAposDesligar(srv);
  }
  fecharFormServidor();
  renderTabela();
  atualizarSelectsSetores();
  toastMsg(editId ? (desligouAgora ? 'Servidor marcado como ' + (sit.situacao === 'aposentado' ? 'aposentado' : 'demitido') + '. Ele sai das listas, mas o histórico fica guardado.' : 'Servidor atualizado.') : 'Servidor cadastrado.');
}

function editarServidor(id) {
  const s = DB.servidores().find(function(x) { return x.id === id; });
  if (!s) return;
  document.getElementById('f-matricula').value = s.matricula;
  document.getElementById('f-nome').value = s.nome;
  document.getElementById('f-nascimento').value = s.nascimento || '';
  document.getElementById('f-admissao').value = s.admissao || '';
  document.getElementById('f-setor').value = s.setor || '';
  document.getElementById('f-cargo').value = s.cargo || '';
  document.getElementById('f-telefone').value = s.telefone || '';
  document.getElementById('f-cpf').value = s.cpf || '';
  document.getElementById('f-pis').value = s.pis || '';
  setVinculo(s.vinculo || 'efetivo');
  document.getElementById('f-ferias-reg').value = s.feriasReg || 0;
  document.getElementById('f-ferias-prem').value = s.feriasPrem || 0;
  if (document.getElementById('f-situacao')) {
    document.getElementById('f-situacao').value = s.situacao || 'ativo';
    document.getElementById('f-desligado-em').value = s.desligadoEm || '';
    document.getElementById('f-deslig-obs').value = s.desligamentoObs || '';
    srvSituacaoMudou();
  }
  if (s.foto) {
    document.getElementById('f-foto-base64').value = s.foto;
    document.getElementById('f-foto-preview').innerHTML = '<img src="' + s.foto + '" style="width:100%;height:100%;object-fit:cover;border-radius:50%">';
  }
  document.getElementById('f-matricula').dataset.editId = id;
  const tit = document.getElementById('srv-form-titulo');
  if (tit) tit.innerHTML = '<span class="icon">✏️</span> Editar Servidor — ' + esc(s.nome);
  abrirFormServidor(false);
}

async function deletarServidor(id) {
  if (!confirm('Excluir este servidor permanentemente?')) return;
  let lista = DB.servidores().filter(function(s) { return s.id !== id; });
  await DB.saveServidores(lista);
  await DB.deleteServidor(id);
  renderTabela();
  atualizarSelectsSetores();
  toastMsg('Servidor excluído.');
}

function renderTabela() {
  const busca = (document.getElementById('busca-servidor')?.value || '').toLowerCase();
  const filtroSetor = document.getElementById('filtro-setor')?.value || '';
  const verDesligados = !!(document.getElementById('srv-ver-desligados') || {}).checked;
  window.__atlasIncluirDesligados = verDesligados;
  let servidores;
  try { servidores = getServidoresAcessiveis(); } finally { window.__atlasIncluirDesligados = false; }
  if (verDesligados) servidores = servidores.filter(function(s) { return s.situacao && s.situacao !== 'ativo'; });
  const sel = document.getElementById('filtro-setor');
  if (sel) {
    const cur = sel.value;
    const setores = [...new Set(DB.servidores().map(function(s) { return s.setor; }).filter(Boolean))];
    sel.innerHTML = '<option value="">Todos os Setores</option>' + setores.map(function(s) { return '<option value="' + s + '" ' + (s===cur?'selected':'') + '>' + s + '</option>'; }).join('');
  }
  const filtrados = servidores.filter(function(s) {
    if (filtroSetor && s.setor !== filtroSetor) return false;
    if (!busca) return true;
    return (s.nome || '').toLowerCase().includes(busca) || (s.matricula || '').includes(busca) || (s.setor || '').toLowerCase().includes(busca);
  });
  const tbody = document.getElementById('tbody-servidores');
  if (!tbody) return;
  if (!filtrados.length) {
    tbody.innerHTML = '<tr><td colspan="10" style="text-align:center;color:var(--muted);padding:40px">Nenhum servidor encontrado.</td></tr>';
    const contVazio = document.getElementById('srv-contagem');
    if (contVazio) contVazio.textContent = '0 servidor(es)';
    const pagEl = document.getElementById('paginacao-servidores');
    if (pagEl) pagEl.innerHTML = '';
    return;
  }
  const totalPages = Math.ceil(filtrados.length / rowsPerPage);
  if (currentPage > totalPages) currentPage = totalPages || 1;
  const inicio = (currentPage - 1) * rowsPerPage;
  const paginados = filtrados.slice(inicio, inicio + rowsPerPage);
  renderPaginacao('paginacao-servidores', totalPages, 'renderTabela');
  const contEl = document.getElementById('srv-contagem');
  if (contEl) contEl.textContent = filtrados.length + ' servidor(es)' + (filtrados.length !== servidores.length ? ' de ' + servidores.length : '') + ' — clique no nome para abrir a ficha completa';
  tbody.innerHTML = paginados.map(function(s) {
    const fotoHtml = getAvatarHtml(s.foto, s.nome, 40, '', '');
    return '<tr><td>' + fotoHtml + '</td><td>' + esc(s.matricula) + '</td><td><strong class="mx-srv-name" onclick="abrirFicha360(\'' + s.id + '\')" title="Abrir ficha completa">' + esc(s.nome) + '</strong>' + (srvRotuloSituacao(s) ? '<div><span class="tag" style="font-size:.62rem;background:rgba(148,163,184,.18)">' + esc(srvRotuloSituacao(s)) + '</span></div>' : '') + '</td><td>' + fmtDate(s.nascimento) + '</td><td>' + fmtDate(s.admissao) + '</td><td>' + esc(s.setor || '-') + '</td><td>' + esc(s.cargo || '-') + '</td><td>' + (s.feriasReg || 0) + '</td><td>' + (s.feriasPrem || 0) + '</td><td style="white-space:nowrap"><button class="btn btn-ghost btn-sm" onclick="abrirFicha360(\'' + s.id + '\')" title="Ficha 360°">👁️</button> <button class="btn btn-ghost btn-sm" onclick="editarServidor(\'' + s.id + '\')" title="Editar">✏️</button> <button class="btn btn-ghost btn-sm" onclick="abrirModalDefinirSenha(\'' + s.id + '\')" title="Definir senha de acesso">🔑</button> <button class="btn btn-danger btn-sm" onclick="deletarServidor(\'' + s.id + '\')">🗑️</button></td></tr>';
  }).join('');
}
