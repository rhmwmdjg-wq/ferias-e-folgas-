# Segurança do Atlas Saúde — roteiro

O login passa a ser feito pelo **Supabase Auth** e o banco passa a conferir o
perfil (admin, gestor ou servidor) em cada consulta. Todos continuam entrando
com o mesmo usuário/matrícula e a mesma senha de hoje.

## Situação em 17/12/2026

Conferido direto no banco: as partes **A, B, E e F já estão aplicadas**. Todas as
tabelas têm proteção ligada; sem login ninguém lê nada; servidores, folgas,
férias, banco de horas e solicitações já respeitam o **setor** de cada gestor,
e os demais módulos respeitam os **módulos** liberados para ele.

Falta:

| # | O que fazer | Por quê |
|---|-------------|---------|
| 1 | Rodar `C_apagar_senhas_antigas.sql` | 123 servidores e 1 gestor ainda têm a senha antiga **em texto puro** na tabela, visível para qualquer gestor do setor. Todos já têm conta no login novo (conferido: nenhum ficou sem conta). Sem volta. |
| 2 | Rodar `G_ajustes_finais.sql` | Reabrir ponto fechado passa a ser só do admin, conferido pelo banco (a senha antiga estava escrita no código). Corrige os avisos de "search_path" do verificador do Supabase. |
| 3 | (Opcional) Supabase > Authentication > Policies: ligar "Leaked password protection" | Impede senhas que já vazaram na internet. Só existe nos planos pagos do Supabase. |

Pontos conhecidos que ficaram como estão: o bucket `FOTOS` é público (logos e
13 fotos de servidores abrem para quem tiver o link exato do arquivo); a tabela
`ferias` (antiga) e o `configuracoes` ficam liberados para qualquer gestor logado.

## Ordem original — não pule etapas

| # | O que fazer | Onde | Efeito |
|---|-------------|------|--------|
| 1 | Rodar `A_contas_de_login.sql` | Supabase > SQL Editor | Cria as contas de login. Não muda nada no sistema atual. |
| 2 | Testar o sistema novo no link de prévia do Vercel | Navegador | Entrar como admin, como gestor e como servidor. |
| 3 | Aprovar (merge) o Pull Request | GitHub | O sistema novo vai ao ar. |
| 4 | Rodar `B_fechar_o_banco.sql` | Supabase > SQL Editor | Fecha o banco. A partir daqui, sem login não se lê nada. |
| 5 | Dias depois: rodar `C_apagar_senhas_antigas.sql` | Supabase > SQL Editor | Apaga as senhas antigas das tabelas. Sem volta. |

Entre as etapas 1 e 3, evite trocar senhas ou cadastrar gestores no sistema
antigo: a mudança não chegaria às contas novas. Se acontecer, redefina a
senha da pessoa pelo sistema novo.

Se, depois da etapa 4, o sistema parar e for preciso voltar a trabalhar na
hora, `Z_emergencia_reabrir.sql` reabre o banco como era antes. É um remendo:
o banco volta a ficar exposto até a Parte B ser rodada de novo.

## O que testar na etapa 2

- Entrar como **admin** com a senha atual.
- Abrir `app-atestado.html` no link de prévia (é a tela do app **Atlas Atestados**) e entrar como gestor. O app instalado no celular só muda depois da etapa 3.
- Entrar como um **gestor** e conferir se os módulos dele aparecem.
- Entrar como um **servidor** (matrícula e senha): o sistema deve pedir uma
  senha nova no primeiro acesso.
- Em **Servidores**, usar o botão 🔑 para dar uma senha provisória a alguém
  que ainda não tem acesso.
- **Trocar Senha** (rodapé do menu) e entrar de novo com a senha nova.
- **Sair do Sistema** e confirmar que a tela de login volta.

## O que muda para quem usa

- Quem estava com senha antiga em texto puro (a maioria dos servidores) será
  obrigado a criar uma senha pessoal no primeiro acesso.
- Senha nova: mínimo de 6 caracteres, e não pode ser sequência óbvia.
- A senha de um servidor é definida pela gestão no botão 🔑 da lista de
  servidores; a de um gestor, pelo admin em **Gerenciar Gestores**.
- Ao sair, os dados guardados no navegador são apagados (importante em
  computador compartilhado).
- O link `?modulo=oficios` (gerador de ofícios em tela cheia) agora pede
  login da gestão. Os links de ofício, notificação e comprovante já emitidos
  continuam abrindo sem login.
- Sem internet não é possível fazer login (quem já está dentro continua).
- O aplicativo **Atlas Atestados** (celular) passa a usar o mesmo login: depois
  da etapa 3, cada gestor entra de novo no app uma vez. Quem estiver com senha
  provisória precisa criar a senha pessoal no sistema pelo navegador antes.

## O que este trabalho não cobre

- As restrições de **setor e módulo por gestor** continuam valendo só na
  tela. No banco, qualquer gestor logado alcança os dados de gestão.
- Os arquivos já enviados (logos, fotos, PDFs de veículos) seguem acessíveis
  para quem tiver o link direto do arquivo.
- A senha de "reabrir ponto" continua escrita no código da página.

## Parte E — Portal do Servidor (`E_portal_do_servidor.sql`)

Rodar uma vez no Supabase > SQL Editor (pode repetir sem problema). Libera:

- **Primeiro acesso** no portal: o servidor confirma matrícula + CPF + data de
  nascimento e cria a própria senha. Só funciona para quem ainda não tem senha
  pessoal. Limite de 5 tentativas por matrícula por hora.
- O servidor passa a ver as **próprias autorizações de férias** no portal.
- O banco só aceita **pedido de férias de servidor efetivo** (folga, todos).

Antes de rodar, o portal já funciona para quem tem senha (login, saldos,
pedidos); só o primeiro acesso e as autorizações ficam esperando esta parte.
As tentativas de primeiro acesso ficam na tabela
`atlas_primeiro_acesso_tentativas` (a gestão pode consultar).

## Parte F — Comprovante assinado e prazos (`F_comprovantes_e_prazos.sql`)

- Solicitações ganham data de recebimento carimbada pelo banco, alertas, decisão
  (quem, quando, motivo) e o comprovante assinado. O servidor não consegue gravar
  decisão nem comprovante.
- Cria a pasta **privada** `comprovantes` no Storage: a gestão grava; cada servidor
  só baixa os dele (pasta com o id do servidor).
- Função pública `atlas_verificar_comprovante` para a página `verificar.html`.
- Prazos do decreto na configuração `prazosDecreto` (ajustáveis no Atlas, em
  Solicitações > ⏰ Prazos do decreto).
