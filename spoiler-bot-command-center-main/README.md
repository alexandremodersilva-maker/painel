# TigerBot Marketing Dashboard

Painel em React para acompanhar Pix gerados, pagamentos confirmados e a conversão no Brasil e no mercado internacional.

## Telas

- `/`: cadastro/login e dashboard com filtros de 7, 30 e 90 dias; os resultados atualizam a cada 30 segundos.
- `/admin`: área protegida para aprovar contas, registrar Pix, confirmar pagamentos e informar o investimento diário.

Novas contas ficam pendentes e só acessam o dashboard depois que o admin aprovar a solicitação. Cada acesso ao dashboard valida novamente a aprovação no banco. Rotas antigas de interface redirecionam para o novo painel; endpoints de integração existentes são mantidos.

## Métricas

- Pix não pago = Pix gerados ainda sem confirmação.
- Conversão geral = pagamentos confirmados ÷ Pix gerados.
- Conversão Brasil e gringa = pagamentos confirmados ÷ Pix gerados em cada região.
- Lucro = valor dos pagamentos confirmados − investimento informado.
- Todos os valores são registrados e exibidos em reais (BRL).

O nome do cliente é visível somente no /admin; a página pública não expõe identificadores de clientes.

## Configuração

1. Configure um projeto Supabase e execute [`supabase/migrations/20261201190000_marketing_dashboard.sql`](./supabase/migrations/20261201190000_marketing_dashboard.sql) no SQL Editor.
2. No serviço do app, configure `SUPABASE_URL` e `SUPABASE_SECRET_KEY`. A chave secreta é usada somente no servidor e não deve ter prefixo `VITE_` ou `NEXT_PUBLIC_`.
3. Configure `ADMIN_PASSWORD` como segredo do servidor. O usuário administrativo é `admin`; defina a senha solicitada pelo proprietário somente nas variáveis privadas do Railway ou no `.env` local. Ela não fica gravada no código.
4. Configure `ADMIN_SESSION_SECRET` com pelo menos 32 caracteres aleatórios. Gere uma chave com:

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
   ```

5. Em produção, configure essas variáveis no Railway antes do deploy. Não as salve no Git nem as exponha ao navegador.

## Desenvolvimento local

Na pasta do app:

```sh
npm install
npm run dev -- --host 127.0.0.1 --port 3000
```

Configure as mesmas variáveis no `.env` local. O dashboard só terá dados depois que a migration do Supabase for aplicada e os dados forem adicionados em `/admin`.

## Verificação

```sh
npm run build
npm run test -- src/lib/backend/marketing-dashboard.server.test.ts
```
