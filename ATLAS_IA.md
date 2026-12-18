# Atlas IA 2.0

Primeira versão do projeto "Atlas IA" (etapas 1 a 5 do plano): conversa ligada aos dados do sistema.

## Como funciona

1. No navegador, nomes e matrículas do cadastro viram códigos (S001...).
2. A função `atlas-ia` (Supabase) confere login, módulo "Central de IA" e limites, e fala com o Gemini. A chave fica só no servidor.
3. O modelo pede consultas; elas rodam no navegador com os **mesmos motores das telas** (`ferias-saldo*.js`, `cobertura.js`, `ferias.js`), sobre os dados que o banco liberou para aquele login.
4. Os códigos voltam a ser nomes. Tabelas e gráficos usam os números da consulta, não os digitados pela IA.

Nenhuma ferramenta grava, aprova ou envia nada.

| Arquivo | Papel |
|---|---|
| `atlas-ia.js`, `atlas-ia.css` | Conversa, consultas, gráficos, exportação, configurações |
| `supabase/functions/atlas-ia/index.ts` | Camada segura do servidor |
| `seguranca/K_atlas_ia.sql` | Tabelas novas (`ai_*`) e regras de acesso |
| `seguranca/K_atlas_ia_desfazer.sql` | Desfaz a parte K |
| `testes/atlas-ia.test.js` | Testes com dados fictícios |

## Para ativar

1. Aplicar `seguranca/K_atlas_ia.sql`.
2. Publicar a função `atlas-ia` com verificação de JWT ligada.
3. Cadastrar o segredo `GEMINI_API_KEY` nas Edge Functions do projeto do Atlas.
4. Testar na prévia e só então aprovar o pull request.

## Diferenças em relação ao plano

- **Gemini no lugar da OpenAI**: mantém a escolha pelo plano gratuito. O provedor está isolado na função do servidor.
- **Consultas no navegador, não no servidor**: garante saldo idêntico ao da tela. A permissão é imposta pelo banco (RLS). O monitoramento agendado (etapa 6) vai exigir consultas no servidor.
- **Sem banco de homologação separado**: a prévia lê o banco real, só para consulta.

## Pendências conhecidas

- As 13 "Ferramentas prontas" ainda usam a função antiga `atlas-ia-gestao`, em outra conta Supabase, que não exige login.
- No plano gratuito do Gemini, o Google pode usar o conteúdo enviado para melhorar os produtos dele. Nomes que não estão no cadastro, ou digitados com erro, não viram código.
- Definir por quanto tempo as conversas ficam guardadas.
- Próximas etapas: alertas e boletim, biblioteca de normas, documentos, projeções.
