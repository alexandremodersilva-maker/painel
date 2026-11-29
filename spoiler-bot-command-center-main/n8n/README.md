# n8n separado no Railway

Este serviço executa o n8n oficial fora do serviço principal do TigerBot, usando a imagem verificada `n8nio/n8n` do Docker Hub. Se publicar esta pasta como um repositório próprio, deixe o **Root Directory** vazio (ou `.`) no Railway. Se usar o repositório completo do TigerBot, defina o Root Directory como a pasta que contém este `Dockerfile` (neste checkout, `spoiler-bot-command-center-main/n8n`; se o repositório publicado começar diretamente na pasta da aplicação, use `n8n`).

## Persistência e variáveis

Em produção, n8n precisa de um PostgreSQL persistente. Você pode usar PostgreSQL no Railway ou um projeto Supabase dedicado ao n8n; não use o banco Supabase do TigerBot. Configure estas variáveis no serviço n8n:

- `DB_TYPE=postgresdb`
- `DB_POSTGRESDB_HOST`, `DB_POSTGRESDB_PORT`, `DB_POSTGRESDB_DATABASE`, `DB_POSTGRESDB_USER` e `DB_POSTGRESDB_PASSWORD` com os dados do PostgreSQL escolhido
- Para Supabase, abra **Connect → Session pooler** no projeto dedicado e use os parâmetros dessa conexão. Prefira o Session pooler para o serviço persistente do n8n e defina também `DB_POSTGRESDB_SSL_ENABLED=true`. Não use a chave anon/service-role nem a URL pública do Supabase como senha de banco.
- `N8N_ENCRYPTION_KEY` com uma chave aleatória forte e permanente. Guarde-a com segurança: trocar essa chave pode impedir a leitura das credenciais já salvas no n8n.
- `N8N_HOST` com o hostname público do serviço, sem `https://`
- `N8N_PROTOCOL=https`
- `N8N_PORT=5678`
- `WEBHOOK_URL=https://<hostname-publico>/`
- `N8N_EDITOR_BASE_URL=https://<hostname-publico>/`
- `N8N_PROXY_HOPS=1`
- `N8N_PUBLIC_API_DISABLED=false`
- `N8N_BLOCK_ENV_ACCESS_IN_NODE=true`

Gere uma chave de criptografia fora do repositório e cadastre-a diretamente como segredo no Railway. Não coloque credenciais no Git nem envie-as no chat.

## Conectar o TigerBot

Depois que o domínio HTTPS do n8n estiver ativo, crie uma API key na instância n8n. No serviço web do TigerBot, configure:

- `N8N_API_URL=https://<hostname-publico>`
- `N8N_API_KEY=<api-key-do-n8n>`

A API key fica somente no servidor TigerBot. Não use prefixo `VITE_` e não a coloque em fluxos exportados. O painel TigerBot exige conexão com a API do n8n para sincronizar ou ativar workflows.

## Fluxos e isolamento

No TigerBot, crie e gerencie workflows em **Configuração do bot → Automações**. Eles usam a tabela `bot_automation_flows` e são independentes das sequências de recuperação de leads. Aplique as migrações `20261129120000_bot_automation_flows.sql` e `20261129180000_bot_automation_single_active.sql` no Supabase do TigerBot; o banco do n8n continua separado. A segunda migração mantém somente um fluxo ativo por bot.

O painel integrado importa e exporta arquivos JSON sem exigir conexão imediata. Para sincronizar ou ativar, a API do n8n precisa estar conectada. O editor visual do TigerBot oferece os nós permitidos pela integração; use **Abrir painel n8n** para acessar a interface completa da instância. Para proteger uma instância n8n compartilhada, a integração só ativa nós explicitamente permitidos pelo TigerBot; importações com nós de código, credenciais externas ou chamadas HTTP arbitrárias ficam inativas até serem revisadas.

O n8n Community não oferece, por padrão, isolamento de dados entre cada conta TigerBot. Não compartilhe o login do editor n8n com clientes finais nem exponha a API key da instância. Para permitir execução irrestrita de workflows de terceiros, cada cliente precisa de uma instância n8n isolada.
