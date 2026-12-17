// Módulo Autorizações.
// Emissão, reimpressão e histórico de autorizações de férias.

let autTipoPeriodo = 0;

// Formas de parcelamento disponíveis na autorização (dias de cada período, na ordem)
const AUT_PARCELAMENTOS = {
  1: [30],
  2: [15, 15],
  3: [10, 10, 10],
  4: [20, 10],
  5: [10, 20]
  // 6: parcela avulsa — só os dias autorizados agora (quantidade informada na tela)
};

function autDiasAvulsa() {
  const v = parseInt(document.getElementById('aut-avulsa-dias')?.value, 10);
  return v > 0 ? v : 0;
}

function autDiasPorPeriodo(tipo) {
  if (tipo === 6) return [autDiasAvulsa()];
  return AUT_PARCELAMENTOS[tipo] || [30];
}

// Texto do parcelamento para o histórico, ex.: "2 períodos (20 + 10 dias)"
function autDescricaoParcelamento(dias) {
  if (dias.length === 1) return dias[0] === 30 ? 'Integral (30 dias)' : 'Parcela de ' + dias[0] + ' dias';
  const iguais = dias.every(d => d === dias[0]);
  if (iguais) return dias.length + ' períodos de ' + dias[0] + ' dias';
  return dias.length + ' períodos (' + dias.join(' + ') + ' dias)';
}

function abrirModalAutorizacao(srvId, inicio, fim, tipo, periodo) {
  autTipoPeriodo = 0;
  // Somente servidores dos setores habilitados para o gestor (admin vê todos)
  const srvs = (typeof getServidoresAcessiveis === 'function') ? getServidoresAcessiveis() : DB.servidores();
  const sel = document.getElementById('aut-servidor');
  sel.innerHTML = '<option value="">Selecione o servidor...</option>' +
    srvs.map(s => `<option value="${s.id}">${s.nome} (Mat. ${s.matricula})</option>`).join('');
  document.getElementById('aut-srv-info').style.display = 'none';
  document.getElementById('aut-tipo-ferias').value = '';
  document.getElementById('aut-periodo-ref').value = '';
  document.getElementById('aut-obs').value = '';
  document.getElementById('aut-datas-section').style.display = 'none';
  document.getElementById('aut-datas-section').innerHTML = '';
  document.getElementById('aut-terco-section').style.display = 'none';
  document.getElementById('aut-terco-mes').value = '';
  document.querySelectorAll('.periodo-option').forEach(o => o.classList.remove('selected'));
  document.getElementById('modal-autorizacao').classList.add('open');
  if (srvId) {
    sel.value = srvId;
    atualizarDadosAutorizacao();
  }
  if (inicio && fim) {
    document.getElementById('aut-tipo-ferias').value = tipo === 'premio' ? 'premio' : 'regulamentar';
    if (periodo) document.getElementById('aut-periodo-ref').value = periodo;
    toggleTercoSection();
    // Autoriza só a parcela programada, com os dias reais dela (antes ia sempre como 30 dias)
    const dias = (typeof FS !== 'undefined') ? FS.diasEntre(inicio, fim) : 30;
    selecionarTipoPeriodo(6, dias || 30);
    document.getElementById('aut-inicio-1').value = inicio;
    calcularFimPeriodo(1, dias || 30);
  }
  autAtualizarSaldoBox();
}

// Caixa com o saldo do período aquisitivo escolhido (atualiza ao mudar servidor, tipo, período ou dias)
function autAtualizarSaldoBox() {
  const box = document.getElementById('aut-saldo-box');
  if (!box || typeof FS === 'undefined') return;
  const srvId = document.getElementById('aut-servidor').value;
  const tipoSel = document.getElementById('aut-tipo-ferias').value;
  const lista = document.getElementById('aut-periodo-sugestoes');
  const srv = srvId ? DB.servidores().find(s => s.id === srvId) : null;
  if (lista) {
    const sug = srv ? FS.periodosDaAdmissao(srv) : [];
    lista.innerHTML = sug.map(p => '<option value="' + p.ref + '">' + fmtDate(p.inicio) + ' a ' + fmtDate(p.fim) + (p.completo ? '' : ' (em aquisição)') + '</option>').join('');
  }
  if (!srv || !tipoSel) { box.style.display = 'none'; return; }
  const tipo = tipoSel === 'premio' ? 'premio' : 'anual';
  const ref = document.getElementById('aut-periodo-ref').value;
  const sd = FS.saldoDoPeriodo(srvId, tipo, ref);
  const novos = autTipoPeriodo ? autDiasPorPeriodo(autTipoPeriodo).filter(n => n > 0) : [];
  const somaNovos = novos.reduce((a, n) => a + n, 0);
  const restante = sd.saldo - somaNovos;
  const prox = tipo === 'anual' ? FS.proximasPermitidas(sd.diasUsados).filter(n => n <= sd.saldo) : [];
  const comboOk = tipo !== 'anual' || FS.combinacaoOk(sd.diasUsados.concat(novos));
  const cor = restante < 0 ? 'var(--danger)' : 'var(--success)';
  // Saldo no dia em que as férias começam (conta os períodos que se completam até lá)
  const iniNova = (document.getElementById('aut-inicio-1') || {}).value || '';
  const tot = FS.saldoTotal ? FS.saldoTotal(srvId, tipo, null, iniNova) : null;
  let htmlTot = '';
  if (tot) {
    const novosNaBase = autTipoPeriodo
      ? autDiasPorPeriodo(autTipoPeriodo).reduce((a, n, i) => { const ini = document.getElementById('aut-inicio-' + (i + 1))?.value; return a + (n > 0 && (!ini || ini >= tot.dataBase) ? n : 0); }, 0) : 0;
    const fica = tot.saldo - novosNaBase;
    htmlTot = '<div style="font-weight:700;margin-bottom:6px">📄 Saldo acumulado (RH de ' + fmtDate(tot.dataBase) + ')</div>' +
      '<div style="display:flex;gap:16px;flex-wrap:wrap;font-size:.8rem;margin-bottom:10px">' +
      '<span>RH: <strong>' + tot.meses + (tot.meses === 1 ? ' mês' : ' meses') + ' (' + tot.inicial + ' dias)</strong></span>' +
      (tot.creditos ? '<span>Novos períodos: <strong>+' + tot.creditos + '</strong> (' + tot.adquiridos.map(fmtDate).join(', ') + ')</span>' : '') +
      '<span>Autorizado desde então: <strong>' + tot.usado + '</strong></span>' +
      '<span>Saldo antes: <strong>' + tot.saldo + '</strong></span>' +
      (novosNaBase ? '<span>Fica restando: <strong style="color:' + (fica < 0 ? 'var(--danger)' : 'var(--success)') + '">' + fica + ' dias (' + FS.fmtMeses(fica) + ')</strong></span>' : '') +
      '</div>' + (fica < 0 ? '<div style="color:var(--danger);font-size:.78rem;margin:-4px 0 10px">⚠️ Ultrapassa o saldo, mesmo contando os períodos completados até o início das férias.' + (tot.proximo ? ' O próximo período se completa em ' + fmtDate(tot.proximo) + '.' : '') + '</div>' : '');
  } else if (FS.baseRH && FS.baseRH()) {
    htmlTot = '<div style="color:var(--warning,#d97706);font-size:.78rem;margin-bottom:8px">⚠️ Servidor fora da planilha de saldo do RH: não há saldo acumulado para conferir.</div>';
  }
  box.style.display = 'block';
  if (tot && !ref) { box.innerHTML = htmlTot + '<div style="font-size:.74rem;color:var(--muted)">Informe o período aquisitivo se quiser controlar também a divisão das parcelas por período (15+15, 10+10+10…).</div>'; return; }
  box.innerHTML = htmlTot +
    '<div style="font-weight:700;margin-bottom:6px">🌴 Saldo do período ' + esc(ref ? FS.normRef(ref) : '(não informado)') + '</div>' +
    (!ref ? '<div style="color:var(--danger);font-size:.78rem;margin-bottom:6px">Informe o período aquisitivo para o sistema controlar o saldo das parcelas.</div>' : '') +
    '<div style="display:flex;gap:16px;flex-wrap:wrap;font-size:.8rem">' +
      '<span>Direito: <strong>' + sd.direito + '</strong></span>' +
      '<span>Já autorizados: <strong>' + sd.usado + '</strong>' + (sd.diasUsados.length ? ' (' + sd.diasUsados.join(' + ') + ')' : '') + '</span>' +
      '<span>Saldo antes: <strong>' + sd.saldo + '</strong></span>' +
      (somaNovos ? '<span>Esta autorização: <strong>' + somaNovos + '</strong></span><span>Fica restando: <strong style="color:' + cor + '">' + restante + '</strong></span>' : '') +
    '</div>' +
    (prox.length && sd.saldo > 0 ? '<div style="font-size:.76rem;color:var(--muted);margin-top:6px">Parcelas que mantêm a divisão padrão: ' + prox.map(n => n + ' dias').join(' ou ') + '.</div>' : '') +
    (restante < 0 ? '<div style="color:var(--danger);font-size:.78rem;margin-top:6px">⛔ Ultrapassa o saldo do período. Reduza os dias ou confira o período aquisitivo.</div>' : '') +
    (!comboOk && restante >= 0 ? '<div style="color:var(--warning,#d97706);font-size:.78rem;margin-top:6px">⚠️ Com esta parcela a divisão sai do padrão (30 · 15+15 · 10+10+10 · 20+10).</div>' : '');
}

function atualizarDadosAutorizacao() {
  const srvId = document.getElementById('aut-servidor').value;
  const infoBox = document.getElementById('aut-srv-info');
  if (!srvId) { infoBox.style.display = 'none'; autAtualizarSaldoBox(); return; }
  const srv = DB.servidores().find(s => s.id === srvId);
  if (!srv) return;
  infoBox.style.display = 'block';
  infoBox.innerHTML = `
    <div style="display:flex;gap:20px;flex-wrap:wrap">
      <div><span style="font-size:.75rem;color:var(--muted);text-transform:uppercase;display:block">Nome</span><strong>${srv.nome}</strong></div>
      <div><span style="font-size:.75rem;color:var(--muted);text-transform:uppercase;display:block">Matrícula</span><strong>${srv.matricula}</strong></div>
      <div><span style="font-size:.75rem;color:var(--muted);text-transform:uppercase;display:block">Setor</span><strong>${srv.setor || '-'}</strong></div>
      <div><span style="font-size:.75rem;color:var(--muted);text-transform:uppercase;display:block">Cargo</span><strong>${srv.cargo || '-'}</strong></div>
    </div>
  `;
  autAtualizarSaldoBox();
}

function toggleTercoSection() {
  const tipo = document.getElementById('aut-tipo-ferias').value;
  const section = document.getElementById('aut-terco-section');
  // Só mostra se for regulamentar E se já tiver selecionado um parcelamento (autTipoPeriodo > 0)
  if (tipo === 'regulamentar' && autTipoPeriodo > 0) {
    section.style.display = 'block';
  } else {
    section.style.display = 'none';
    document.getElementById('aut-terco-mes').value = '';
  }
  autAtualizarSaldoBox();
}

function selecionarTipoPeriodo(tipo, diasAvulsa) {
  autTipoPeriodo = tipo;
  document.querySelectorAll('.periodo-option').forEach(o => o.classList.remove('selected'));
  document.getElementById('aut-per-' + tipo).classList.add('selected');

  const section = document.getElementById('aut-datas-section');
  section.style.display = 'block';
  let padrao = 0;
  if (tipo === 6) {
    padrao = diasAvulsa || (() => {
      if (typeof FS === 'undefined') return 10;
      const srvId = document.getElementById('aut-servidor').value;
      const t = document.getElementById('aut-tipo-ferias').value === 'premio' ? 'premio' : 'anual';
      const sd = srvId ? FS.saldoDoPeriodo(srvId, t, document.getElementById('aut-periodo-ref').value) : null;
      return sd && sd.saldo > 0 ? sd.saldo : 10;
    })();
  }
  const diasPorPeriodo = tipo === 6 ? [padrao] : autDiasPorPeriodo(tipo);

  let html = '<div class="periodo-dates-section">';
  html += '<div style="font-size:.85rem;font-weight:600;margin-bottom:12px;color:var(--text)">📅 Informe as datas de cada período:</div>';
  if (tipo === 6) {
    html += `
      <div class="field" style="margin-bottom:12px;max-width:220px">
        <label>Quantos dias nesta parcela? *</label>
        <input id="aut-avulsa-dias" type="number" min="1" max="90" value="${padrao}" oninput="autAvulsaDiasMudou()">
      </div>`;
  }

  diasPorPeriodo.forEach((dias, i) => {
    const num = i + 1;
    html += `
      <div class="periodo-date-group">
        <label id="aut-label-${num}">${tipo === 6 ? 'Parcela' : num + 'º Período'} — ${dias} dias corridos</label>
        <div class="form-row cols-2" style="margin:0">
          <div class="field" style="margin:0">
            <label style="font-size:.72rem;color:var(--muted)">Data de Início</label>
            <input id="aut-inicio-${num}" type="date" oninput="${tipo === 6 ? 'autAvulsaDiasMudou()' : 'calcularFimPeriodo(' + num + ', ' + dias + ')'}">
          </div>
          <div class="field" style="margin:0">
            <label style="font-size:.72rem;color:var(--muted)">Data de Término (auto)</label>
            <input id="aut-fim-${num}" type="date" readonly style="opacity:.6">
          </div>
        </div>
        <div id="aut-retorno-${num}" style="font-size:.82rem;color:var(--success);font-weight:600;margin-top:6px;display:none"></div>
      </div>
    `;
  });

  html += '</div>';
  section.innerHTML = html;

  // Atualizar visibilidade do 1/3 de férias
  toggleTercoSection();
}

function autAvulsaDiasMudou() {
  const dias = autDiasAvulsa();
  const lbl = document.getElementById('aut-label-1');
  if (lbl) lbl.textContent = 'Parcela — ' + (dias || '?') + ' dias corridos';
  if (dias) calcularFimPeriodo(1, dias);
  autAtualizarSaldoBox();
}

function calcularFimPeriodo(num, dias) {
  const inicio = document.getElementById('aut-inicio-' + num).value;
  const fimEl = document.getElementById('aut-fim-' + num);
  const retEl = document.getElementById('aut-retorno-' + num);
  if (!inicio) { fimEl.value = ''; retEl.style.display = 'none'; return; }
  const fim = addDays(inicio, dias - 1);
  const retorno = addDays(inicio, dias);
  fimEl.value = fim;
  retEl.style.display = 'block';
  retEl.textContent = `↩️ Retorno: ${fmtDate(retorno)}`;
  autAtualizarSaldoBox();
}

async function salvarTextoAutorizacao() {
  const texto = document.getElementById('cfg-texto-autorizacao').value.trim();
  const cfg = DB.config();
  cfg.textoAutorizacao = texto;
  await DB.saveConfig(cfg);
  toastMsg('Texto da autorização salvo!');
}

async function gerarAutorizacaoFerias() {
  const srvId = document.getElementById('aut-servidor').value;
  const tipoFerias = document.getElementById('aut-tipo-ferias').value;
  const srv = DB.servidores().find(s => s.id === srvId);
  if (!srv) return toastMsg('Selecione o servidor.', 'error');
  if (!tipoFerias) return toastMsg('Selecione o tipo de férias.', 'error');
  if (!autTipoPeriodo) return toastMsg('Selecione o tipo de parcelamento.', 'error');
  if (autTipoPeriodo === 6 && !autDiasAvulsa()) return toastMsg('Informe quantos dias tem a parcela.', 'error');

  const diasPorPeriodo = autDiasPorPeriodo(autTipoPeriodo);
  const periodos = [];

  for (let i = 0; i < diasPorPeriodo.length; i++) {
    const num = i + 1;
    const inicio = document.getElementById('aut-inicio-' + num)?.value;
    const fim = document.getElementById('aut-fim-' + num)?.value;
    periodos.push({ num, dias: diasPorPeriodo[i], inicio, fim, retorno: inicio ? addDays(inicio, diasPorPeriodo[i]) : '' });
  }

  if (!periodos.some(p => p.inicio)) return toastMsg('Informe a data de início.', 'error');
  if (autTipoPeriodo === 6 && !periodos[0].inicio) return toastMsg('Informe a data de início da parcela.', 'error');

  const tercoMes = document.getElementById('aut-terco-mes').value;

  const periodoRefDigitado = document.getElementById('aut-periodo-ref').value.trim();
  const periodoRef = (typeof FS !== 'undefined' && periodoRefDigitado) ? FS.normRef(periodoRefDigitado) : periodoRefDigitado;

  // Controle de saldo do período aquisitivo (parcelas fracionadas)
  if (typeof FS !== 'undefined') {
    const tipoSaldo = tipoFerias === 'premio' ? 'premio' : 'anual';
    // Parcelas já autorizadas com as mesmas datas não contam duas vezes
    const repetidas = DB.programacoes().filter(p => p.srvId === srv.id && p.autorizado && periodos.some(per => per.inicio && per.inicio === p.inicio && per.fim === p.fim)).map(p => p.id);
    const sd = FS.saldoDoPeriodo(srv.id, tipoSaldo, periodoRef, repetidas);
    const novos = periodos.filter(p => p.inicio).map(p => p.dias);
    const soma = novos.reduce((a, n) => a + n, 0);
    const iniPrimeira = periodos.filter(p => p.inicio).map(p => p.inicio).sort()[0] || '';
    const tot = FS.saldoTotal ? FS.saldoTotal(srv.id, tipoSaldo, null, iniPrimeira) : null;
    if (tot) {
      const naBase = periodos.filter(p => p.inicio && p.inicio >= tot.dataBase).reduce((a, p) => a + p.dias, 0);
      const jaContadas = DB.programacoes().filter(p => repetidas.includes(p.id) && p.inicio >= tot.dataBase).reduce((a, p) => a + FS.diasEntre(p.inicio, p.fim), 0);
      if (naBase - jaContadas > tot.saldo && !confirm('Esta autorização tem ' + naBase + ' dia(s), mas o saldo do servidor no início das férias (' + fmtDate(iniPrimeira) + ') será de ' + tot.saldo + ' dia(s), já contando os períodos completados depois da planilha do RH.' +
          (tot.proximo ? '\n\nO próximo período aquisitivo se completa em ' + fmtDate(tot.proximo) + '.' : '') + '\n\nEmitir mesmo assim?')) return;
    }
    if (!periodoRef && !tot && !confirm('O período aquisitivo de referência não foi informado. Sem ele o sistema não consegue controlar quantos dias ainda restam.\n\nContinuar mesmo assim?')) return;
    if (periodoRef && soma > sd.saldo) {
      return toastMsg('Esta autorização tem ' + soma + ' dia(s), mas o período ' + sd.ref + ' só tem ' + sd.saldo + ' dia(s) de saldo (já autorizados: ' + sd.usado + '). Ajuste os dias ou o período.', 'error', 8000);
    }
    if (periodoRef && tipoSaldo === 'anual' && !FS.combinacaoOk(sd.diasUsados.concat(novos)) &&
        !confirm('Com esta parcela, as férias do período ' + sd.ref + ' ficam divididas em ' + sd.diasUsados.concat(novos).join(' + ') + ' dias, fora do padrão (30 · 15+15 · 10+10+10 · 20+10).\n\nEmitir mesmo assim?')) return;
  }
  const obs = document.getElementById('aut-obs').value.trim();
  const cfg = DB.config();
  const textoAutorizacao = cfg.textoAutorizacao || 'Autorizo a concessão de férias ao(à) servidor(a) abaixo identificado(a), conforme períodos a seguir descritos.';

  imprimirAutorizacaoFerias(srv, periodos, tercoMes, periodoRef, obs, textoAutorizacao, tipoFerias);

  // Salvar no histórico de autorizações
  const tipoParc = autDescricaoParcelamento(diasPorPeriodo);
  await DB.saveAutorizacao({
    id: uid(),
    srvId: srv.id,
    srvNome: srv.nome,
    srvMatricula: srv.matricula,
    srvSetor: srv.setor,
    srvCargo: srv.cargo,
    srvAdmissao: srv.admissao,
    tipoFerias,
    periodos,
    tercoMes,
    periodoRef,
    obs,
    textoAutorizacao,
    tipoParc,
    coordenador: (typeof getAssinanteAtual === 'function' ? getAssinanteAtual().nome : cfg.coordenadorAPS) || '',
    coordenadorCargo: (typeof getAssinanteAtual === 'function' ? getAssinanteAtual().cargo : '') || '',
    dataEmissao: new Date().toISOString()
  });

  // Interliga com a programação de férias: a autorização confirma, ajusta ou cria a programação
  const autorizadoPor = (typeof getAssinanteAtual === 'function' ? getAssinanteAtual().nome : cfg.coordenadorAPS) || 'Coordenador';
  const vinc = await vincularAutorizacaoProgramacoes({ srvId: srv.id, tipoFerias, periodos, periodoRef }, { autorizadoPor });

  fecharModal('modal-autorizacao');
  let saldoMsg = '';
  if (typeof FS !== 'undefined') {
    const totDepois = FS.saldoTotal ? FS.saldoTotal(srv.id, tipoFerias === 'premio' ? 'premio' : 'anual') : null;
    if (totDepois) saldoMsg = ' Saldo acumulado restante: ' + totDepois.saldo + ' dia(s) (' + FS.fmtMeses(totDepois.saldo) + ').';
    else if (periodoRef) {
      const sdDepois = FS.saldoDoPeriodo(srv.id, tipoFerias === 'premio' ? 'premio' : 'anual', periodoRef);
      saldoMsg = ' Saldo do período ' + sdDepois.ref + ': ' + sdDepois.saldo + ' dia(s).';
    }
  }
  toastMsg('Autorização salva! ' + descreverVinculoAutorizacao(vinc) + saldoMsg, 'success', 7000);
  if (typeof FS !== 'undefined') FS.atualizarTelas();
  renderDashboard();
  const panelAtivo = document.querySelector('.tab-panel.active');
  if (panelAtivo && panelAtivo.id === 'panel-autorizacoes') renderAutorizacoes();
  DB.saveLog('Documento', `Gerou Autorização de Férias para ${srv.nome} (${tipoFerias === 'premio' ? 'Prêmio' : 'Regulamentar'})`, 'servidores', srv.id);
}

function renderAutorizacoes() {
  const lista = DB.autorizacoes();
  const container = document.getElementById('lista-autorizacoes');
  if (!container) return;

  if (!lista.length) {
    container.innerHTML = '<div class="empty" style="padding:40px 10px"><div class="icon">📜</div><p>Nenhuma autorização emitida ainda.</p><p style="font-size:.8rem;color:var(--muted)">As autorizações aparecerão aqui após serem emitidas.</p></div>';
    return;
  }

  container.innerHTML = lista.sort((a, b) => new Date(b.dataEmissao) - new Date(a.dataEmissao)).map(aut => {
    const dataEmissao = new Date(aut.dataEmissao);
    const ferLabel = aut.tipoFerias === 'premio' ? 'Prêmio' : 'Regulamentar';
    return `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;padding:14px 16px;border-radius:10px;background:var(--surface);margin-bottom:8px;border:1px solid var(--border-low)">
        <div style="flex:1;min-width:200px">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
            <span style="font-weight:700">${esc(aut.srvNome)}</span>
            <span class="tag tag-blue">Mat. ${esc(aut.srvMatricula)}</span>
            <span class="tag ${aut.tipoFerias === 'premio' ? 'tag-purple' : 'tag-green'}">${ferLabel}</span>
          </div>
          <div style="font-size:.82rem;color:var(--muted)">
            📅 ${dataEmissao.toLocaleDateString('pt-BR')} às ${dataEmissao.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
            · ${esc(aut.srvSetor || '-')}
            · ${aut.tipoParc}
            ${aut.periodoRef ? `· Ref: ${esc(aut.periodoRef)}` : ''}
          </div>
          ${(() => {
            const pers = (aut.periodos || []).filter(autPeriodoValido);
            if (!pers.length) return '';
            const naProg = programacoesDaAutorizacao(aut).length;
            const datas = pers.map(p => fmtDate(p.inicio) + ' a ' + fmtDate(p.fim)).join(' · ');
            const tag = naProg >= pers.length
              ? '<span class="tag tag-green" style="font-size:.65rem">🔗 Na programação de férias</span>'
              : '<span class="tag tag-warn" style="font-size:.65rem">⚠️ Fora da programação — use Sincronizar</span>';
            return `<div style="font-size:.78rem;margin-top:4px">🌴 ${datas} ${tag}</div>`;
          })()}
        </div>
        <div style="display:flex;gap:6px">
          <button class="btn btn-primary btn-sm" onclick="reimprimirAutorizacao('${aut.id}')">🖨️ Reimprimir</button>
          <button class="btn btn-danger btn-sm" onclick="excluirAutorizacao('${aut.id}')">🗑️</button>
        </div>
      </div>`;
  }).join('');
}

function reimprimirAutorizacao(id) {
  const aut = DB.autorizacoes().find(a => a.id === id);
  if (!aut) return toastMsg('Autorização não encontrada.', 'error');

  const srv = {
    id: aut.srvId,
    nome: aut.srvNome,
    matricula: aut.srvMatricula,
    setor: aut.srvSetor,
    cargo: aut.srvCargo,
    admissao: aut.srvAdmissao
  };

  imprimirAutorizacaoFerias(srv, aut.periodos, aut.tercoMes, aut.periodoRef, aut.obs, aut.textoAutorizacao, aut.tipoFerias);
}

async function excluirAutorizacao(id) {
  const aut = DB.autorizacoes().find(a => a.id === id);
  if (!aut) return;
  const ligadas = programacoesDaAutorizacao(aut);
  const aviso = ligadas.length
    ? '\n\n' + ligadas.length + ' período(s) de férias ligado(s) a ela voltam a ficar como "apenas programados" (sem autorização). Eles continuam no calendário; para tirar, exclua em Programar Férias.'
    : '';
  if (!confirm('Tem certeza que deseja excluir esta autorização do histórico?' + aviso)) return;
  if (ligadas.length) {
    const programacoes = DB.programacoes();
    const idsLigadas = new Set(ligadas.map(p => p.id));
    programacoes.forEach(p => {
      if (idsLigadas.has(p.id)) { p.autorizado = false; p.autorizadoEm = null; p.autorizadoPor = null; }
    });
    await DB.saveProgramacoes(programacoes);
  }
  await DB.deleteAutorizacao(id);
  renderAutorizacoes();
  if (typeof renderDashboard === 'function') renderDashboard();
  toastMsg('Autorização removida do histórico.' + (ligadas.length ? ' As férias ligadas voltaram a ficar sem autorização.' : ''));
  DB.saveLog('Exclusão', `Excluiu Autorização de Férias de ${aut.srvNome}`, 'autorizacoes', id);
}

// ===================== VÍNCULO AUTORIZAÇÃO ↔ PROGRAMAÇÃO DE FÉRIAS =====================
// A autorização é o que confirma as férias; a programação é a previsão.
// O vínculo é feito pelo servidor + datas (início e término), sem campos novos no banco:
//  1. se já existe programação com as mesmas datas, ela é marcada como autorizada;
//  2. se existe programação NÃO autorizada que cruza o período, ela é ajustada para as
//     datas autorizadas (as datas previstas ficam anotadas na observação);
//  3. se não existe nenhuma, a programação é criada já autorizada.

function autPeriodoValido(per) {
  return !!(per && per.inicio && per.fim && /^\d{4}-\d{2}-\d{2}/.test(per.inicio) && /^\d{4}-\d{2}-\d{2}/.test(per.fim));
}

// Programações ligadas a uma autorização (mesmo servidor e mesmas datas)
function programacoesDaAutorizacao(aut) {
  const periodos = (aut.periodos || []).filter(autPeriodoValido);
  return DB.programacoes().filter(p => p.srvId === aut.srvId && p.autorizado &&
    periodos.some(per => p.inicio === per.inicio && p.fim === per.fim));
}

/**
 * Liga os períodos de uma autorização à programação de férias.
 * @param aut   { srvId, tipoFerias, periodos:[{inicio,fim}], periodoRef }
 * @param opts  { autorizadoPor, quando (ISO) }
 * @return { confirmadas, ajustadas, criadas }
 */
async function vincularAutorizacaoProgramacoes(aut, opts) {
  opts = opts || {};
  const programacoes = DB.programacoes();
  const res = autAplicarVinculo(programacoes, aut, opts);
  if (res.confirmadas + res.ajustadas + res.criadas + (res.refs || 0) > 0) await DB.saveProgramacoes(programacoes);
  return res;
}

// Núcleo do vínculo: altera a lista recebida e devolve o que mudou (não grava nada)
function autAplicarVinculo(programacoes, aut, opts) {
  opts = opts || {};
  const res = { confirmadas: 0, ajustadas: 0, criadas: 0 };
  const periodos = (aut.periodos || []).filter(autPeriodoValido);
  if (!periodos.length || !DB.servidores().some(s => s.id === aut.srvId)) return res;

  const quando = opts.quando || new Date().toISOString();
  const por = opts.autorizadoPor || 'Coordenador';
  const tipoProg = aut.tipoFerias === 'premio' ? 'premio' : 'anual';
  const hojeIso = new Date().toISOString().slice(0, 10);
  const usadas = new Set();

  periodos.forEach((per, i) => {
    const doSrv = programacoes.filter(p => p.srvId === aut.srvId && !usadas.has(p.id));

    // 1) mesma data: só confirma
    const igual = doSrv.find(p => p.inicio === per.inicio && p.fim === per.fim);
    if (igual) {
      usadas.add(igual.id);
      if (aut.periodoRef && igual.periodo !== aut.periodoRef) { igual.periodo = aut.periodoRef; res.refs = (res.refs || 0) + 1; }
      if (!igual.autorizado) {
        igual.autorizado = true; igual.autorizadoEm = quando; igual.autorizadoPor = por;
        res.confirmadas++;
      }
      return;
    }

    // 2) programação prevista que cruza o período: ajusta para as datas autorizadas
    const cruza = doSrv.find(p => !p.autorizado && !p.concluido && p.inicio && p.fim && p.inicio <= per.fim && p.fim >= per.inicio);
    if (cruza) {
      usadas.add(cruza.id);
      const nota = '[Previsto: ' + fmtDate(cruza.inicio) + ' a ' + fmtDate(cruza.fim) + '; ajustado pela autorização]';
      cruza.obs = (cruza.obs ? cruza.obs + ' ' : '') + nota;
      cruza.inicio = per.inicio; cruza.fim = per.fim; cruza.retorno = addDays(per.fim, 1);
      if (aut.periodoRef) cruza.periodo = aut.periodoRef;
      cruza.autorizado = true; cruza.autorizadoEm = quando; cruza.autorizadoPor = por;
      res.ajustadas++;
      return;
    }

    // 3) nenhuma programação: cria já autorizada
    const nova = {
      id: uid(12),
      srvId: aut.srvId,
      tipo: tipoProg,
      periodo: aut.periodoRef || '',
      inicio: per.inicio,
      fim: per.fim,
      retorno: addDays(per.fim, 1),
      obs: '[Criada pela autorização de férias]',
      concluido: per.fim < hojeIso,
      parcelamento: periodos.length,
      parcela: i + 1,
      autorizado: true,
      autorizadoEm: quando,
      autorizadoPor: por,
      criadoEm: new Date().toISOString()
    };
    programacoes.push(nova);
    usadas.add(nova.id);
    res.criadas++;
  });

  return res;
}

function descreverVinculoAutorizacao(v) {
  const partes = [];
  if (v.confirmadas) partes.push(v.confirmadas + ' período(s) da programação confirmado(s)');
  if (v.ajustadas) partes.push(v.ajustadas + ' período(s) da programação ajustado(s) para as datas autorizadas');
  if (v.criadas) partes.push(v.criadas + ' período(s) incluído(s) na programação de férias');
  return partes.length ? 'Programação de férias atualizada: ' + partes.join('; ') + '.' : 'A programação de férias já estava de acordo.';
}

// Aplica o vínculo às autorizações antigas (emitidas antes de as telas serem interligadas)
async function sincronizarAutorizacoesComProgramacao() {
  const lista = DB.autorizacoes().slice().sort((a, b) => new Date(a.dataEmissao) - new Date(b.dataEmissao));
  if (!lista.length) return toastMsg('Nenhuma autorização emitida ainda.', 'info');

  const aplicar = (programacoes) => {
    const total = { confirmadas: 0, ajustadas: 0, criadas: 0 };
    lista.forEach(aut => {
      const r = autAplicarVinculo(programacoes, aut, { autorizadoPor: aut.coordenador || 'Coordenador', quando: aut.dataEmissao });
      total.confirmadas += r.confirmadas; total.ajustadas += r.ajustadas; total.criadas += r.criadas;
    });
    return total;
  };

  // Primeiro simula em uma cópia, para mostrar o que vai mudar
  const previa = aplicar(DB.programacoes().map(p => ({ ...p })));
  if (previa.confirmadas + previa.ajustadas + previa.criadas === 0) {
    return toastMsg('Tudo certo: todas as autorizações já estão refletidas na programação de férias.', 'success');
  }
  const msg = 'Sincronizar as ' + lista.length + ' autorizações do histórico com a programação de férias?\n\n' +
    '• ' + previa.confirmadas + ' período(s) já programado(s) serão marcados como autorizados\n' +
    '• ' + previa.ajustadas + ' período(s) programado(s) terão as datas ajustadas para as autorizadas\n' +
    '• ' + previa.criadas + ' período(s) autorizado(s) sem programação serão incluídos (os já encerrados entram como concluídos)';
  if (!confirm(msg)) return;

  const programacoes = DB.programacoes();
  const feito = aplicar(programacoes);
  await DB.saveProgramacoes(programacoes);
  DB.saveLog('Sincronização', 'Sincronizou autorizações com a programação de férias: ' + feito.confirmadas + ' confirmadas, ' + feito.ajustadas + ' ajustadas, ' + feito.criadas + ' incluídas', 'programacoes', '');
  if (typeof renderDashboard === 'function') renderDashboard();
  renderAutorizacoes();
  toastMsg('Sincronizado! ' + descreverVinculoAutorizacao(feito), 'success');
}
