# TigerBot Marketing Dashboard

Painel em React para acompanhar Pix gerados, pagamentos confirmados e a conversão no Brasil e no mercado internacional.

## Telas

- `/`: cadastro/login e dashboard com filtros de 7, 30 e 90 dias; os resultados atualizam a cada 30 segundos.
- `/admin`: área protegida para aprovar contas, buscar uma conta pelo ID, criar e editar vendas, alterar status e horário, remover registros e consultar métricas por gateway.

Novas contas ficam pendentes e só acessam o dashboard depois que o admin aprovar a solicitação. Cada acesso ao dashboard valida novamente a aprovação no banco. Rotas antigas de interface redirecionam para o novo painel; endpoints de integração existentes são mantidos.

## Métricas

- Pix não pago = Pix gerados ainda sem confirmação.
- Conversão geral = pagamentos confirmados ÷ Pix gerados.
- Conversão Brasil e gringa = pagamentos confirmados ÷ Pix gerados em cada região.
- Lucro = valor dos pagamentos confirmados − investimento informado.
- Todos os valores são registrados e exibidos em reais (BRL).

Os dados de conta e o nome do cliente são visíveis somente no /admin; a página pública não expõe identificadores de clientes. A análise de gateway usa os valores informados manualmente por venda e não representa integração automática com provedores.

Cada dashboard de usuário mostra apenas as vendas e os investimentos vinculados à própria conta. Registros antigos sem conta vinculada não aparecem nos dashboards dos usuários; associe-os à conta correspondente pelo `/admin`.

## Configuração

1. Configure um projeto Supabase e execute, nessa ordem, as migrations `20261201190000_marketing_dashboard.sql`, `20261201193000_marketing_sales_management.sql`, `20261201194500_account_scoped_marketing_data.sql` e `20261201195000_delete_account_data_cascade.sql` no SQL Editor.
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

Configure as mesmas variáveis no `.env` local. O dashboard só terá dados depois que as migrations do Supabase forem aplicadas e os dados forem adicionados em `/admin`.

## Verificação

```sh
npm run build
npm run test -- src/lib/backend/marketing-dashboard.server.test.ts
```
