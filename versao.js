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
var ATLAS_VERSAO = '2.18.0';

var ATLAS_NOVIDADES = [
  {
    versao: '2.18.0',
    data: '22/12/2026',
    itens: ['Ponto Eletrônico: o assistente da coordenação pode atualizar as batidas e ler o relatório do dia (atrasos, sem batida, retorno do almoço e batidas incompletas), já descontando férias, folgas e afastamentos.']
  },
  {
    versao: '2.17.0',
    data: '22/12/2026',
    itens: ['Ponto Eletrônico (só para o administrador): tela preparada para consultar as batidas do Secullum, só leitura. Nasce desligada e só funciona depois de registrada a autorização.']
  },
  {
    versao: '2.16.0',
    data: '17/12/2026',
    itens: ['Assinatura Digital mais simples: com o certificado guardado, é só digitar a senha, escolher o PDF e clicar em "Assinar PDF". Selo, certificado na nuvem e opções técnicas ficam recolhidos em "Configurações do certificado e do selo".']
  },
  {
    versao: '2.15.1',
    data: '17/12/2026',
    itens: ['Atlas IA: férias que começam num período não se misturam mais com as que já estavam em andamento, e "últimos 6 meses" conta exatamente 6 meses.']
  },
  {
    versao: '2.15.0',
    data: '17/12/2026',
    itens: [
      'Atlas IA 2.0: a Central de IA agora tem uma conversa ligada aos dados do sistema. Pergunte sobre férias, folgas, horas, cobertura e solicitações, e ela responde com tabelas e gráficos.',
      'Botão "Atlas IA" em todas as telas, histórico de conversas individual e exportação em PDF ou planilha.',
      'Simulação de férias pela conversa: saldo na data, colegas fora e cobertura da unidade, sem gravar nada.',
      'Cada gestor só consulta os setores liberados para ele, e os nomes do cadastro viram códigos antes de ir para a IA.'
    ]
  },
  {
    versao: '2.14.0',
    data: '17/12/2026',
    itens: [
      'Cadastro do servidor: novo campo Situação (Ativo, Aposentado ou Demitido/exonerado), com a data e uma observação.',
      'Quem é aposentado ou demitido sai das listas, painéis, pendências, escalas, cobertura e avisos, mas o histórico fica guardado. Em Servidores, marque "Ver aposentados e demitidos" para consultá-los.',
      'Ao marcar o desligamento, o sistema oferece retirar as férias programadas a partir da data e encerrar os pedidos pendentes. O servidor desligado não entra mais no Portal do Servidor.'
    ]
  },
  {
    versao: '2.13.1',
    data: '17/12/2026',
    itens: ['Pendências e Programar Férias: botão 🚫 "Não vai gozar" para férias que não vão acontecer (licença-maternidade, licença de saúde, afastamento...). Dá para remarcar para outra data ou cancelar, com o motivo registrado.']
  },
  {
    versao: '2.13.0',
    data: '17/12/2026',
    itens: [
      'Relatório Mensal (menu Relatórios): férias, folgas, horas extras, atestados enviados ao RH, solicitações, cobertura das unidades e saldos de férias do mês, pronto para imprimir/PDF.',
      'Avisos de Férias (menu Férias e Folgas): quem começa férias nos próximos dias e quem volta amanhã, com a mensagem pronta para o WhatsApp do servidor.',
      'Backup automático toda semana (domingo, 3h) numa pasta privada; em Backup e Exportação dá para baixar ou gerar na hora.',
      'Logs de auditoria passam a ser gravados na nuvem (antes ficavam só no navegador).',
      'Importação do RH: botão para cadastrar no Atlas quem está na planilha e falta no sistema.',
      'Solicitações: "Assinar comprovantes pendentes" assina vários comprovantes de uma vez, com uma senha só.'
    ]
  },
  {
    versao: '2.12.0',
    data: '17/12/2026',
    itens: [
      'Cobertura das unidades: o Mapa de Ausências mostra, por unidade e categoria (médicos, enfermeiros, técnicos, ACS...), os dias úteis em que ninguém da categoria fica na unidade ou metade ou mais está fora.',
      'O mesmo alerta aparece antes de autorizar férias, de lançar folga e nas Solicitações ("🏥 Unidade descoberta").',
      'Férias-prêmio somam sozinhas: +90 dias a cada 5 anos de admissão depois da planilha do RH (dá para desligar no Painel de Saldos). Vale também no Portal do Servidor.'
    ]
  },
  {
    versao: '2.11.0',
    data: '17/12/2026',
    itens: [
      'Portal do Servidor: cada servidor vê o próprio saldo de férias regulamentares e de férias-prêmio, em dias, e quando completa o próximo período.',
      'No pedido de férias pelo portal, aparece o saldo na data de início e se o pedido tem saldo ou não.',
      'Em Solicitações, cada pedido de férias chega marcado "Com saldo" ou com o alerta "Sem saldo de férias".',
      'Segurança: a planilha de saldo do RH fica visível só para a gestão; o servidor recebe apenas o próprio saldo.'
    ]
  },
  {
    versao: '2.10.0',
    data: '17/12/2026',
    itens: [
      'Saldo de férias regulamentares cresce sozinho: a cada aniversário de admissão depois da data da planilha do RH, o servidor ganha +30 dias (novo período aquisitivo). O painel mostra quando vem o próximo.',
      'Na autorização, o saldo é conferido no dia em que as férias começam, contando os períodos que se completam até lá.',
      'Novos filtros no Painel de Saldos: "Acumulando (2 períodos ou mais)" e "Férias autorizadas sem saldo".'
    ]
  },
  {
    versao: '2.9.2',
    data: '17/12/2026',
    itens: ['Selo da assinatura: "ICP-Brasil" agora aparece em destaque, num selo verde grande no canto superior direito.']
  },
  {
    versao: '2.9.1',
    data: '17/12/2026',
    itens: ['Selo da assinatura: o nome cursivo agora usa os dois primeiros nomes (ex.: "Ruan Pablo") e pode ser trocado em Assinatura Digital; o cargo aparece sem o nível (sem "IV").']
  },
  {
    versao: '2.9.0',
    data: '17/12/2026',
    itens: [
      'Novo selo da assinatura digital: cartão moderno com o brasão, o nome em letra cursiva, cargo, data e CPF mascarado. Em Assinatura Digital dá para escolher o estilo (Moderno, Minimalista ou o Clássico ICP-Brasil).',
      'Certificado digital na nuvem, por gestor: carregue o seu .pfx uma vez e clique em "Guardar na nuvem". Ele fica vinculado à sua conta (os outros gestores não veem nem usam) e, em qualquer computador, basta digitar a senha.',
      'Atalho "Meu certificado digital" no menu do usuário. O sistema avisa quando o certificado guardado estiver perto de vencer.'
    ]
  },
  {
    versao: '2.8.2',
    data: '17/12/2026',
    itens: ['Reabrir um mês de ponto fechado agora é só para o administrador (a senha fixa que ficava no código foi removida).']
  },
  {
    versao: '2.8.1',
    data: '17/12/2026',
    itens: ['Autorização acima do saldo do RH agora pede confirmação em vez de bloquear (para quem completou novo período depois da data da planilha).']
  },
  {
    versao: '2.8.0',
    data: '17/12/2026',
    itens: [
      'Saldo acumulado do RH: em Painel de Saldos → 📥 Importar saldo do RH, carregue a planilha do RH (meses de férias regulamentares e de férias-prêmio por servidor). Contratados são ignorados.',
      'A partir da data-base da planilha, cada parcela autorizada abate do saldo do servidor (meses × 30 dias). O painel mostra o saldo atual de cada um, em dias e meses.',
      'Na autorização aparece o saldo acumulado do servidor, e o sistema bloqueia uma autorização maior que esse saldo. O extrato mostra o saldo do RH, o que já foi autorizado e o que resta.',
      'Quando o RH mandar uma planilha nova, é só importar de novo com a nova data-base.'
    ]
  },
  {
    versao: '2.7.0',
    data: '17/12/2026',
    itens: [
      'Saldo de férias fracionadas: cada período aquisitivo (ex.: 2025/2026) tem 30 dias de direito, e cada parcela autorizada desconta do saldo. Veja tudo no Painel de Saldos, na nova seção "Saldo de férias".',
      'Extrato de férias por servidor (📋 Extrato): parcelas gozadas, em gozo, autorizadas e só programadas, com o saldo que falta autorizar. Pode ser impresso.',
      'Na autorização, nova opção "Só esta parcela": lance apenas os dias autorizados agora (ex.: 10 dias); o resto fica no saldo. O sistema mostra o saldo do período, bloqueia parcela maior que o saldo e avisa se a divisão sair do padrão (30 · 15+15 · 10+10+10 · 20+10).',
      'Botão ✂️ "Voltou antes": se o servidor gozou menos do que foi lançado (ex.: lançado 1 a 30, gozou só 10), ajuste o último dia e os dias voltam ao saldo. A autorização ligada é corrigida junto.',
      'Autorizar a partir da programação agora usa os dias reais da parcela (antes ia sempre como 30 dias). Cada parcela programada tem o próprio botão Autorizar.',
      'Programação de férias ganhou a divisão 20 + 10 dias.'
    ]
  },
  {
    versao: '2.6.0',
    data: '16/12/2026',
    itens: [
      'Ao autorizar uma solicitação, o sistema emite um comprovante em PDF assinado digitalmente (certificado A1, ICP-Brasil), com QR Code de conferência. O servidor baixa no Portal do Servidor.',
      'Folga pode ser pedida sem saldo: se autorizada, o servidor fica com saldo devedor, mostrado no portal e no comprovante.',
      'Férias podem ser pedidas fora da programação; o pedido chega marcado para a sua decisão. Pedido igual à programação atualiza a própria programação, sem duplicar.',
      'Alertas pelos prazos do decreto em cada solicitação (recalculados com a data em que o banco recebeu o pedido). Ajuste os prazos no botão ⏰ Prazos do decreto.',
      'Negativa pede o motivo, que o servidor vê no portal; aviso ao servidor pelo WhatsApp.',
      'Página pública de conferência do comprovante (verificar.html), que também compara o arquivo PDF.'
    ]
  },
  {
    versao: '2.5.0',
    data: '16/12/2026',
    itens: [
      'Novo Portal do Servidor (servidor.html): cada servidor vê o próprio saldo de folgas, o banco de horas mês a mês, as férias programadas e as autorizações.',
      'Pelo portal, o servidor pede folga (com 3 dias úteis de antecedência, até o saldo) e férias (só efetivos, com 30 dias de antecedência). Os pedidos chegam aqui em Solicitações.',
      'Primeiro acesso no próprio portal: o servidor confirma matrícula, CPF e data de nascimento e cria a senha.',
      'Em Solicitações, botões para copiar o link do portal ou enviá-lo pelo WhatsApp.',
      'Férias autorizadas a partir de pedido passam a gravar a data de retorno correta.'
    ]
  },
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
