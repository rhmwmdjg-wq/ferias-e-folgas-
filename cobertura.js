/* =====================================================================
   COBERTURA DAS UNIDADES (alerta de unidade descoberta)
   ---------------------------------------------------------------------
   Junta férias (autorizadas e programadas) e folgas por dia, unidade
   (setor) e categoria profissional. Em dias úteis:
     • DESCOBERTA – nenhum profissional da categoria presente na unidade;
     • ATENÇÃO    – metade ou mais da categoria ausente (categorias com 2+).
   Aparece no Mapa de Ausências e é conferido antes de autorizar férias,
   registrar folga e aprovar solicitações.
===================================================================== */
(function () {
  'use strict';
  const COB = window.COB = {};
  const e = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (t) => String(t || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  const isoDe = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const dataDe = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  const fd = (s) => { const d = dataDe(s); return d ? d.toLocaleDateString('pt-BR') : ''; };
  const somar = (s, n) => { const d = dataDe(s); d.setDate(d.getDate() + n); return isoDe(d); };

  // Categoria profissional a partir do cargo (os cadastros têm grafias variadas)
  COB.categoria = function (cargo) {
    const c = norm(cargo);
    if (!c) return 'Sem cargo';
    if (/MEDIC/.test(c)) return 'Médico(a)';
    if (/ENFERMEIR/.test(c)) return 'Enfermeiro(a)';
    if (/TECNICO DE ENFERMAGEM|AUXILIAR DE ENFERMAGEM|TEC\.? ENF/.test(c)) return 'Técnico/aux. de enfermagem';
    if (/AGENTE COMUNIT/.test(c)) return 'Agente comunitário de saúde';
    if (/ENDEMIAS/.test(c)) return 'Agente de endemias';
    if (/VIGIA/.test(c)) return 'Vigia';
    if (/SERVICOS PUBLICO|^ASP$/.test(c)) return 'Agente de serviços públicos';
    if (/MOTORISTA/.test(c)) return 'Motorista';
    if (/RECEP/.test(c)) return 'Recepção';
    if (/ADMINISTRATIV/.test(c)) return 'Administrativo';
    return cargo ? cargo.trim().charAt(0).toUpperCase() + cargo.trim().slice(1).toLowerCase() : 'Sem cargo';
  };
  // Categorias que mais pesam no atendimento (aparecem primeiro)
  COB.CRITICAS = ['Médico(a)', 'Enfermeiro(a)', 'Técnico/aux. de enfermagem'];

  function servidores() { return (typeof getServidoresAcessiveis === 'function' ? getServidoresAcessiveis() : DB.servidores()); }

  // Mapa diaISO -> Set(srvId) de ausentes, no intervalo [ini, fim]
  COB.ausenciasNoIntervalo = function (ini, fim, extras) {
    const mapa = {};
    const add = (d, id, tipo) => { if (d < ini || d > fim) return; (mapa[d] || (mapa[d] = new Map())).set(id, tipo); };
    const progs = DB.programacoes();
    progs.forEach(p => {
      if (!p.inicio) return;
      const f = p.retorno ? somar(p.retorno, -1) : (p.fim || p.inicio);
      if (f < ini || p.inicio > fim) return;
      let d = p.inicio < ini ? ini : p.inicio;
      const ate = f > fim ? fim : f;
      while (d <= ate) { add(d, p.srvId, p.autorizado ? 'Férias' : 'Férias (prevista)'); d = somar(d, 1); }
    });
    (DB.folgas ? DB.folgas() : []).forEach(fo => {
      if (fo.tipo !== 'debito') return;
      const datas = Array.isArray(fo.dataItems) && fo.dataItems.length ? fo.dataItems.map(x => x.data) : String(fo.data || '').split(',').map(x => x.trim());
      datas.filter(Boolean).forEach(d => add(d, fo.srvId, 'Folga'));
    });
    (extras || []).forEach(x => (x.dias || []).forEach(d => add(d, x.srvId, x.tipo || 'Novo afastamento')));
    return mapa;
  };

  // Equipes: setor -> categoria -> [servidores]
  function equipes() {
    const eq = {};
    servidores().forEach(s => {
      if (!s.setor) return;
      const cat = COB.categoria(s.cargo);
      ((eq[s.setor] || (eq[s.setor] = {}))[cat] || (eq[s.setor][cat] = [])).push(s);
    });
    return eq;
  }

  /** Analisa a cobertura. opts: { setor, soCriticas, extras:[{srvId,dias:[],tipo}], incluirFds } */
  COB.analisar = function (ini, fim, opts) {
    opts = opts || {};
    const aus = COB.ausenciasNoIntervalo(ini, fim, opts.extras);
    const eq = equipes();
    const out = [];
    let d = ini;
    while (d <= fim) {
      const dia = dataDe(d).getDay();
      if (opts.incluirFds || (dia !== 0 && dia !== 6)) {
        const ausDia = aus[d];
        if (ausDia) {
          Object.keys(eq).forEach(setor => {
            if (opts.setor && setor !== opts.setor) return;
            Object.keys(eq[setor]).forEach(cat => {
              if (opts.soCriticas && COB.CRITICAS.indexOf(cat) < 0) return;
              const lista = eq[setor][cat];
              const fora = lista.filter(s => ausDia.has(s.id));
              if (!fora.length) return;
              const total = lista.length, presentes = total - fora.length;
              // Cargo de uma pessoa só (ex.: nutricionista): ausência dela é esperada; só avisa nas categorias críticas
              if (total === 1 && COB.CRITICAS.indexOf(cat) < 0) return;
              let nivel = null;
              if (presentes === 0) nivel = 'descoberta';
              else if (total >= 2 && fora.length * 2 >= total) nivel = 'atencao';
              if (!nivel) return;
              out.push({ dia: d, setor, categoria: cat, total, presentes, nivel,
                ausentes: fora.map(s => ({ id: s.id, nome: s.nome, tipo: ausDia.get(s.id) })) });
            });
          });
        }
      }
      d = somar(d, 1);
    }
    return out;
  };

  /** Problemas que um NOVO afastamento causaria (ou agravaria) — para avisar antes de autorizar. */
  COB.verificarNovoAfastamento = function (srvId, dias, tipo) {
    const srv = DB.servidores().find(s => s.id === srvId);
    if (!srv || !dias || !dias.length) return [];
    const ordenados = dias.slice().sort();
    const ini = ordenados[0], fim = ordenados[ordenados.length - 1];
    const cat = COB.categoria(srv.cargo);
    const com = COB.analisar(ini, fim, { setor: srv.setor, extras: [{ srvId, dias: ordenados, tipo: tipo || 'Novo afastamento' }] })
      .filter(x => x.categoria === cat && x.ausentes.some(a => a.id === srvId));
    return com;
  };

  // Agrupa dias seguidos com o mesmo problema: "06/01 a 10/01"
  COB.resumir = function (lista) {
    const grupos = {};
    lista.forEach(x => {
      const k = x.setor + '|' + x.categoria + '|' + x.nivel;
      (grupos[k] || (grupos[k] = { setor: x.setor, categoria: x.categoria, nivel: x.nivel, total: x.total, dias: [], nomes: new Set() })).dias.push(x.dia);
      x.ausentes.forEach(a => grupos[k].nomes.add(a.nome));
    });
    return Object.values(grupos).map(g => {
      g.dias.sort();
      const faixas = []; let a = g.dias[0], b = g.dias[0];
      for (let i = 1; i < g.dias.length; i++) {
        const prox = g.dias[i];
        // considera seguido se só há fim de semana no meio
        let pulo = somar(b, 1); while (pulo < prox && [0, 6].indexOf(dataDe(pulo).getDay()) >= 0) pulo = somar(pulo, 1);
        if (pulo === prox) b = prox; else { faixas.push([a, b]); a = b = prox; }
      }
      faixas.push([a, b]);
      g.faixas = faixas.map(f => f[0] === f[1] ? fd(f[0]) : fd(f[0]) + ' a ' + fd(f[1]));
      g.nomes = Array.from(g.nomes);
      return g;
    }).sort((x, y) => (x.nivel === y.nivel ? 0 : x.nivel === 'descoberta' ? -1 : 1) ||
      ((COB.CRITICAS.indexOf(x.categoria) < 0 ? 9 : COB.CRITICAS.indexOf(x.categoria)) - (COB.CRITICAS.indexOf(y.categoria) < 0 ? 9 : COB.CRITICAS.indexOf(y.categoria))) ||
      x.setor.localeCompare(y.setor));
  };

  COB.textoAviso = function (problemas) {
    return COB.resumir(problemas).map(g =>
      (g.nivel === 'descoberta' ? '⛔ SEM NINGUÉM' : '⚠️ Metade ou mais fora') + ' — ' + g.setor + ' · ' + g.categoria + ' (' + g.total + ' no total): ' + g.faixas.join(', ') +
      '\n     Ausentes: ' + g.nomes.join(', ')).join('\n');
  };

  /** Confirmação padrão antes de criar um afastamento. Devolve true para seguir. */
  COB.confirmar = function (srvId, dias, tipo) {
    try {
      const p = COB.verificarNovoAfastamento(srvId, dias, tipo);
      if (!p.length) return true;
      return confirm('Atenção à cobertura da unidade:\n\n' + COB.textoAviso(p) + '\n\nDeseja continuar mesmo assim?');
    } catch (err) { console.warn('Cobertura:', err); return true; }
  };

  // ---------- quadro no Mapa de Ausências ----------
  function garantirQuadro() {
    let box = document.getElementById('cob-quadro');
    if (box) return box;
    const grid = document.getElementById('ma-grid-container');
    if (!grid) return null;
    box = document.createElement('div');
    box.id = 'cob-quadro'; box.className = 'card';
    box.style.cssText = 'margin-bottom:14px;padding:14px';
    const alvo = grid.closest('.card') || grid;
    alvo.parentNode.insertBefore(box, alvo);
    return box;
  }

  COB.renderQuadro = function () {
    const box = garantirQuadro(); if (!box) return;
    const ano = typeof maAno !== 'undefined' ? maAno : new Date().getFullYear();
    const mes = typeof maMes !== 'undefined' ? maMes : new Date().getMonth();
    const ini = isoDe(new Date(ano, mes, 1)), fim = isoDe(new Date(ano, mes + 1, 0));
    const setor = (document.getElementById('ma-filtro-setor') || {}).value || '';
    const soCrit = !!(document.getElementById('cob-so-criticas') || {}).checked;
    const grupos = COB.resumir(COB.analisar(ini, fim, { setor, soCriticas: soCrit }));
    const nDesc = grupos.filter(g => g.nivel === 'descoberta').length;
    const titulo = (typeof MESES_PT !== 'undefined' ? MESES_PT[mes] : (mes + 1)) + '/' + ano;
    box.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px">' +
      '<strong>🏥 Cobertura das unidades — ' + e(titulo) + '</strong>' +
      '<label style="font-size:.76rem;display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" id="cob-so-criticas" style="width:auto" ' + (soCrit ? 'checked' : '') + ' onchange="COB.renderQuadro()"> Só médicos, enfermeiros e técnicos</label></div>' +
      (!grupos.length
        ? '<div style="font-size:.8rem;color:var(--success)">✅ Nenhuma unidade descoberta neste mês (dias úteis, férias e folgas lançadas).</div>'
        : '<div style="font-size:.76rem;color:var(--muted);margin-bottom:8px">Dias úteis. <span class="tag tag-red" style="font-size:.65rem">SEM NINGUÉM</span> = toda a categoria fora · <span class="tag tag-warn" style="font-size:.65rem">METADE+</span> = metade ou mais fora. ' + nDesc + ' situação(ões) sem ninguém.</div>' +
          '<div class="table-wrap"><table style="font-size:.78rem"><thead><tr><th>Unidade</th><th>Categoria</th><th>Dias</th><th>Quem está fora</th></tr></thead><tbody>' +
          grupos.map(g => '<tr><td>' + e(g.setor) + '</td><td>' + e(g.categoria) + ' <span style="color:var(--muted)">(' + g.total + ')</span> ' +
            (g.nivel === 'descoberta' ? '<span class="tag tag-red" style="font-size:.6rem">SEM NINGUÉM</span>' : '<span class="tag tag-warn" style="font-size:.6rem">METADE+</span>') + '</td>' +
            '<td>' + e(g.faixas.join(', ')) + '</td><td>' + e(g.nomes.join(', ')) + '</td></tr>').join('') +
          '</tbody></table></div>');
  };

  // ---------- ganchos ----------
  function instalar() {
    if (typeof window.renderMapaAusencias === 'function' && !window.renderMapaAusencias.__cob) {
      const orig = window.renderMapaAusencias;
      window.renderMapaAusencias = function () { const r = orig.apply(this, arguments); try { COB.renderQuadro(); } catch (err) { console.warn('Cobertura:', err); } return r; };
      window.renderMapaAusencias.__cob = true;
    }
    // Autorização de férias: confere antes de emitir
    if (typeof window.gerarAutorizacaoFerias === 'function' && !window.gerarAutorizacaoFerias.__cob) {
      const orig = window.gerarAutorizacaoFerias;
      window.gerarAutorizacaoFerias = async function () {
        try {
          const srvId = document.getElementById('aut-servidor').value;
          const dias = [];
          for (let i = 1; i <= 5; i++) {
            const ini = (document.getElementById('aut-inicio-' + i) || {}).value, fim = (document.getElementById('aut-fim-' + i) || {}).value;
            if (ini && fim) { let d = ini; while (d <= fim) { dias.push(d); d = somar(d, 1); } }
          }
          // parcelas já autorizadas nessas datas não contam de novo
          if (srvId && dias.length && !COB.confirmar(srvId, dias, 'Férias (esta autorização)')) return;
        } catch (err) { console.warn('Cobertura:', err); }
        return orig.apply(this, arguments);
      };
      window.gerarAutorizacaoFerias.__cob = true;
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', instalar); else instalar();
  setTimeout(instalar, 1500);
})();
