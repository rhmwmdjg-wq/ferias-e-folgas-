/* =====================================================================
   BACKUPS AUTOMÁTICOS (semanais) — tela em "Backup e Exportação"
   ---------------------------------------------------------------------
   Todo domingo às 3h o banco gera sozinho uma cópia de todas as tabelas
   (função atlas-backup + agendamento pg_cron) e guarda na pasta privada
   "backups" do Supabase (os 12 mais recentes). Só o administrador vê.
   Aqui: lista dos backups, baixar (já no formato que o botão "Restaurar"
   entende) e gerar um backup na hora.
===================================================================== */
(function () {
  'use strict';
  const BUCKET = 'backups';
  // nome da tabela no banco -> nome usado pelo sistema (restauração)
  const MAPA = { banco_horas: 'bancoHoras', ponto_mensal: 'pontoMensal', ponto_folhas: 'pontoFolhas', ponto_historico: 'pontoHistorico',
    protocolos_entrega: 'protocolos', itens_protocolo: 'itensProtocolo' };
  const e = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t, d) => { if (typeof toastMsg === 'function') toastMsg(m, t || 'info', d); };
  const ehAdmin = () => { try { return (JSON.parse(sessionStorage.getItem('ferias_sessao') || '{}').role) === 'admin'; } catch (err) { return false; } };

  function garantirCaixa() {
    let box = document.getElementById('bk-nuvem');
    if (box) return box;
    const painel = document.getElementById('panel-backup'); if (!painel) return null;
    box = document.createElement('div');
    box.id = 'bk-nuvem'; box.className = 'card'; box.style.marginBottom = '16px';
    const ref = painel.querySelector('.mx-note');
    if (ref) ref.insertAdjacentElement('afterend', box); else painel.appendChild(box);
    return box;
  }

  async function render() {
    const box = garantirCaixa(); if (!box) return;
    if (!ehAdmin()) { box.style.display = 'none'; return; }
    box.style.display = '';
    box.innerHTML = '<h3><span class="icon">☁️</span> Backups automáticos (semanais)</h3><p style="font-size:.8rem;color:var(--muted)">Carregando…</p>';
    const { data, error } = await supabaseClient.storage.from(BUCKET).list('', { limit: 100, sortBy: { column: 'name', order: 'desc' } });
    const lista = (data || []).filter(f => /\.json\.gz$/.test(f.name));
    box.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px"><h3 style="margin:0"><span class="icon">☁️</span> Backups automáticos (semanais)</h3>' +
      '<button class="btn btn-primary btn-sm" id="bk-agora" onclick="BKN.gerar()">⚡ Gerar backup agora</button></div>' +
      '<p style="font-size:.8rem;color:var(--text-mid);line-height:1.5;margin:8px 0">Todo <strong>domingo às 3h</strong> o próprio banco gera uma cópia de todas as tabelas e guarda numa pasta privada (só o administrador acessa). Ficam os <strong>12 mais recentes</strong> (cerca de 3 meses). Senhas não entram no arquivo.</p>' +
      (error ? '<div class="mx-note warn">Não foi possível listar: ' + e(error.message) + '</div>' :
        !lista.length ? '<div style="font-size:.8rem;color:var(--muted)">Nenhum backup ainda.</div>' :
        '<div class="table-wrap"><table style="font-size:.8rem"><thead><tr><th>Data</th><th class="mx-num">Tamanho</th><th></th></tr></thead><tbody>' +
        lista.map(f => {
          const m = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})h(\d{2})/.exec(f.name);
          const quando = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : f.name;
          const kb = f.metadata && f.metadata.size ? Math.round(f.metadata.size / 1024) + ' KB' : '';
          return '<tr><td>' + e(quando) + '</td><td class="mx-num">' + kb + '</td><td style="white-space:nowrap"><button class="btn btn-ghost btn-sm" onclick="BKN.baixar(\'' + e(f.name) + '\')">⬇️ Baixar (.json)</button></td></tr>';
        }).join('') + '</tbody></table></div>' +
        '<div style="font-size:.74rem;color:var(--muted);margin-top:6px">O arquivo baixado pode ser usado em <strong>Restaurar backup</strong>, logo abaixo.</div>');
  }

  async function baixar(nome) {
    const { data, error } = await supabaseClient.storage.from(BUCKET).download(nome);
    if (error || !data) return toast('Não foi possível baixar: ' + ((error && error.message) || ''), 'error');
    let texto;
    try { texto = await new Response(data.stream().pipeThrough(new DecompressionStream('gzip'))).text(); }
    catch (err) { return toast('Este navegador não conseguiu abrir o arquivo compactado.', 'error'); }
    const bk = JSON.parse(texto);
    // nomes de tabela no formato que a restauração do sistema usa
    const tabelas = {};
    Object.keys(bk.tabelas || {}).forEach(t => { tabelas[MAPA[t] || t] = bk.tabelas[t]; });
    const saida = Object.assign({}, bk, { tabelas: tabelas });
    const blob = new Blob([JSON.stringify(saida, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'atlas_backup_' + nome.replace('.json.gz', '') + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  async function gerar() {
    const btn = document.getElementById('bk-agora'); if (btn) { btn.disabled = true; btn.textContent = '⏳ Gerando…'; }
    try {
      const { data, error } = await supabaseClient.functions.invoke('atlas-backup', { body: {} });
      if (error || !data || !data.ok) throw new Error((data && data.erro) || (error && error.message) || 'falha');
      toast('Backup gerado: ' + data.arquivo + ' (' + data.tamanhoKB + ' KB).', 'success', 6000);
      if (DB.saveLog) DB.saveLog('Backup', 'Gerou backup na nuvem manualmente (' + data.arquivo + ')', 'backups', data.arquivo);
    } catch (err) { toast('Não foi possível gerar o backup: ' + (err.message || err), 'error', 8000); }
    finally { if (btn) { btn.disabled = false; btn.textContent = '⚡ Gerar backup agora'; } render(); }
  }

  window.BKN = { render: render, baixar: baixar, gerar: gerar };

  function instalar() {
    if (typeof window.showTab === 'function' && !window.showTab.__bkn) {
      const orig = window.showTab;
      const novo = function (tab) { const r = orig.apply(this, arguments); if (tab === 'backup') render(); return r; };
      Object.keys(orig).forEach(k => { novo[k] = orig[k]; });
      novo.__bkn = true; window.showTab = novo;
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', instalar); else instalar();
})();
