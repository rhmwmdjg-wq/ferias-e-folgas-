/* =====================================================================
   VERSÃO DO SISTEMA E LISTA DE NOVIDADES
   ---------------------------------------------------------------------
   A cada atualização publicada:
     1. Suba ATLAS_VERSAO (ex.: 2.4.0 -> 2.4.1 para correção pequena,
        2.4.0 -> 2.5.0 para função nova).
     2. Acrescente a entrada correspondente NO TOPO de ATLAS_NOVIDADES.
   O número aparece no menu do usuário, e quem entrar no sistema vê
   uma janela com o que mudou desde a última versão que viu.
   Este arquivo também é lido pelo sw.js (sem DOM), então só declara dados.
===================================================================== */
var ATLAS_VERSAO = '2.4.1';

var ATLAS_NOVIDADES = [
  {
    versao: '2.4.1',
    data: '02/12/2026',
    itens: [
      'No Gerador de Ofícios, as listas de destinatários, emissores e e-mails cadastrados agora ficam recolhidas: a tela não estica mais.',
      'Cada lista mostra quantos itens tem e abre com um clique, com campo para filtrar pelo nome.'
    ]
  },
  {
    versao: '2.4.0',
    data: '01/12/2026',
    itens: [
      'Login novo: cada pessoa entra com a própria senha, e o banco de dados só abre para quem está logado.',
      'Cada gestor vê só os setores e módulos liberados para ele, também direto no banco.',
      'Menu do usuário reúne sincronização, tema, troca de senha e saída.',
      'Favoritos e busca rápida com Ctrl+K.',
      'Campo de servidor com busca e resolução de pendências em lote.',
      'Número da versão e esta janela de novidades a cada atualização.'
    ]
  },
  {
    versao: '2.3.1',
    data: '30/11/2026',
    itens: [
      'Ouvidoria: o botão do WhatsApp não mostra mais o aviso de janela bloqueada.',
      'Remoção de um arquivo de teste antigo que acessava os dados reais.'
    ]
  },
  {
    versao: '2.3.0',
    data: '26/11/2026',
    itens: [
      'Módulo de Ouvidoria anônima (sugestões, reclamações e denúncias), com compartilhamento pelo WhatsApp.',
      'Ofícios: envio pelo WhatsApp e fim do e-mail em duplicidade.'
    ]
  },
  {
    versao: '2.2.0',
    data: '03/11/2026',
    itens: [
      'Correções em folgas e banco de horas.'
    ]
  }
];
