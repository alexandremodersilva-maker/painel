// Client-safe description of every payment provider. The server adapters in
// src/lib/backend/gateways implement the operations; this file only describes them.

export type FieldDef = {
  key: string;
  label: string;
  type?: "text" | "password" | "textarea" | "file";
  placeholder?: string;
  required?: boolean;
  help?: string;
};

export type ProviderMeta = {
  id: string;
  label: string;
  docs: string;
  color: string;
  capabilities: {
    cashin: boolean;
    cashout: boolean;
    balance: boolean;
    split: boolean;
    subaccounts: boolean;
  };
  credentialFields: FieldDef[];
  configFields: FieldDef[];
  requirements: string[];
  webhookHelp: string;
};

export const PROVIDERS: ProviderMeta[] = [
  {
    id: "nxgate",
    label: "NXGate",
    docs: "https://github.com/nxgate/nxgate-sdk-nodejs",
    color: "chart-1",
    capabilities: { cashin: true, cashout: true, balance: true, split: true, subaccounts: false },
    credentialFields: [
      {
        key: "api_key",
        label: "Chave de API (API Full)",
        type: "password",
        required: true,
        help: "Cole a chave de API que a NXGate te deu.",
      },
    ],
    configFields: [],
    requirements: ["Conta NXGate com API liberada (Chave de API)."],
    webhookHelp:
      "O endereço abaixo é enviado automaticamente em cada Pix e saque — não precisa cadastrar nada na NXGate.",
  },
  {
    id: "nexuspag",
    label: "NexusPag",
    docs: "https://nexuspag.com/docs",
    color: "chart-3",
    capabilities: { cashin: true, cashout: false, balance: false, split: true, subaccounts: false },
    credentialFields: [
      {
        key: "api_key",
        label: "Chave de API",
        type: "password",
        required: true,
        placeholder: "nxp_live_...",
        help: "Chave de API da sua conta NexusPag.",
      },
      {
        key: "webhook_secret",
        label: "Webhook secret",
        type: "password",
        required: true,
        help: "Segredo HMAC cadastrado em Integrações / Webhooks na NexusPag.",
      },
    ],
    configFields: [],
    requirements: [
      "Conta NexusPag com acesso à API PIX.",
      "Use o ambiente de produção; a chave de API e o webhook secret são validados antes do uso.",
    ],
    webhookHelp:
      "A URL de webhook é enviada automaticamente. Configure o webhook secret na NexusPag; a assinatura HMAC e a validade de 5 minutos são verificadas.",
  },
  {
    id: "omegapay",
    label: "OmegaPay",
    docs: "https://app.omegapayments.com.br/docs/v1",
    color: "chart-4",
    capabilities: { cashin: true, cashout: false, balance: false, split: true, subaccounts: false },
    credentialFields: [
      {
        key: "public_key",
        label: "Chave pública da API",
        type: "password",
        required: true,
      },
      {
        key: "secret_key",
        label: "Chave secreta da API",
        type: "password",
        required: true,
      },
    ],
    configFields: [
      {
        key: "customer_name",
        label: "Nome exigido pela API",
        placeholder: "Nome completo",
        required: true,
        help: "Enviado como client.name em todas as cobranças; o comprador não será questionado.",
      },
      {
        key: "customer_document",
        label: "CPF/CNPJ exigido pela API",
        placeholder: "CPF ou CNPJ",
        required: true,
        help: "Enviado como client.document em todas as cobranças; use um documento válido.",
      },
      {
        key: "customer_phone",
        label: "Telefone exigido pela API",
        placeholder: "DDD e número",
        required: true,
        help: "Enviado como client.phone em todas as cobranças; o comprador não será questionado.",
      },
    ],
    requirements: [
      "Use as chaves pública e secreta de Produção; a documentação não informa sandbox.",
      "Configure no Admin o e-mail padrão enviado pela API; o comprador não precisa informar e-mail.",
      "Configure no Admin os dados exigidos pela API. Esses valores serão enviados em todas as cobranças; o checkout não pergunta dados ao comprador.",
      "Se ativar split, o destinatário deve ser outro produtor; a API rejeita dividir para a própria conta.",
    ],
    webhookHelp:
      "A URL de callback segura do TigerBot é enviada automaticamente em cada Pix; o status é confirmado pela API.",
  },
  {
    id: "onixpayments",
    label: "OnixPayments",
    docs: "https://app.onixpayments.com.br/docs/v1",
    color: "chart-5",
    capabilities: { cashin: true, cashout: false, balance: false, split: true, subaccounts: false },
    credentialFields: [
      {
        key: "public_key",
        label: "Chave pública da API",
        type: "password",
        required: true,
      },
      {
        key: "secret_key",
        label: "Chave secreta da API",
        type: "password",
        required: true,
      },
    ],
    configFields: [
      {
        key: "customer_name",
        label: "Nome exigido pela API",
        placeholder: "Nome completo",
        required: true,
        help: "Enviado como client.name em todas as cobranças; o comprador não será questionado.",
      },
      {
        key: "customer_document",
        label: "CPF/CNPJ exigido pela API",
        placeholder: "CPF ou CNPJ",
        required: true,
        help: "Enviado como client.document em todas as cobranças; use um documento válido.",
      },
      {
        key: "customer_phone",
        label: "Telefone exigido pela API",
        placeholder: "DDD e número",
        required: true,
        help: "Enviado como client.phone em todas as cobranças; o comprador não será questionado.",
      },
    ],
    requirements: [
      "Use as chaves pública e secreta de Produção; a documentação não informa sandbox.",
      "Configure no Admin o e-mail padrão enviado pela API; o comprador não precisa informar e-mail.",
      "Configure no Admin os dados exigidos pela API. Esses valores serão enviados em todas as cobranças; o checkout não pergunta dados ao comprador.",
      "Se ativar split, o destinatário deve ser outro produtor; a API rejeita dividir para a própria conta.",
    ],
    webhookHelp:
      "A URL de callback segura do TigerBot é enviada automaticamente em cada Pix; o status é confirmado pela API.",
  },
  {
    id: "smokepay",
    label: "SmokePay",
    docs: "https://smokepay.com.br/docs",
    color: "chart-1",
    capabilities: { cashin: true, cashout: false, balance: false, split: true, subaccounts: false },
    credentialFields: [
      {
        key: "api_key",
        label: "Chave de API",
        type: "password",
        required: true,
      },
      {
        key: "webhook_secret",
        label: "Segredo HMAC do webhook",
        type: "password",
        required: true,
        help: "Cadastre o segredo em Dashboard → Integrações → Webhooks para que as notificações sejam assinadas.",
      },
    ],
    configFields: [],
    requirements: [
      "A documentação consultada não informa sandbox; use a chave de Produção.",
      "O destino do split SmokePay deve ser um UUID de usuário da plataforma.",
    ],
    webhookHelp:
      "A URL e o prazo de expiração são enviados em cada cobrança. Webhooks são validados com HMAC-SHA256.",
  },
  {
    id: "syncpay",
    label: "SyncPay",
    docs: "https://docs.syncpayments.com.br",
    color: "chart-4",
    capabilities: { cashin: true, cashout: false, balance: false, split: true, subaccounts: false },
    credentialFields: [
      {
        key: "client_id",
        label: "Client ID",
        type: "password",
        required: true,
        help: "Client ID da aplicação SyncPay.",
      },
      {
        key: "client_secret",
        label: "Client Secret",
        type: "password",
        required: true,
        help: "Segredo da aplicação SyncPay; nunca o exponha no front-end.",
      },
      {
        key: "webhook_token",
        label: "Token/segredo do webhook",
        type: "password",
        required: true,
        help: "Token exibido ao cadastrar o webhook. Valida o Bearer de cash-in e a assinatura HMAC de transações.",
      },
    ],
    configFields: [
      {
        key: "customer_name",
        label: "Nome padrão do pagador",
        placeholder: "Nome completo",
        required: true,
        help: "Enviado como client.name nas cobranças.",
      },
      {
        key: "customer_document",
        label: "CPF/CNPJ exigido pela API",
        placeholder: "CPF ou CNPJ válido",
        required: true,
        help: "Enviado como client.document; o checkout não solicita o documento.",
      },
      {
        key: "customer_email",
        label: "E-mail padrão do pagador",
        placeholder: "contato@exemplo.com",
        required: true,
        help: "Enviado como client.email nas cobranças.",
      },
      {
        key: "customer_phone",
        label: "Telefone exigido pela API",
        placeholder: "DDD e número",
        required: true,
        help: "Enviado como client.phone; o checkout não solicita o telefone.",
      },
    ],
    requirements: [
      "Use o ambiente de produção; a conta SyncPay precisa estar aprovada.",
      "Configure Client ID, Client Secret e o token retornado ao cadastrar o webhook. Ele valida o Bearer do cash-in e a assinatura HMAC dos eventos transaction.updated.",
      "Os dados de pagador preenchidos aqui serão enviados em todas as cobranças; o checkout não pede esses dados.",
      "O split SyncPay usa o Client ID UUID do recebedor e uma porcentagem inteira configurados no Admin.",
    ],
    webhookHelp:
      "A URL HTTPS segura do TigerBot é enviada em cada cobrança. Cash-in é validado por Bearer; transaction.updated usa HMAC-SHA256 com tolerância de 5 minutos.",
  },
  {
    id: "tichupay",
    label: "TichuPay",
    docs: "https://tichupay.com/docs",
    color: "chart-2",
    capabilities: { cashin: true, cashout: false, balance: false, split: true, subaccounts: false },
    credentialFields: [
      {
        key: "api_key",
        label: "Chave de API",
        type: "password",
        required: true,
        help: "Chave de API server-to-server em Dashboard → Integrações → API Keys.",
      },
      {
        key: "webhook_secret",
        label: "Segredo HMAC do webhook",
        type: "password",
        required: true,
        help: "Configure o segredo em Dashboard → Integrações → Webhooks para validar notificações.",
      },
    ],
    configFields: [],
    requirements: [
      "Use o ambiente de produção; a documentação não informa sandbox.",
      "O split fixo usa o UUID de usuário TichuPay configurado no Admin.",
    ],
    webhookHelp:
      "A URL de callback é enviada em cada cobrança. Webhooks payment.confirmed são validados com HMAC-SHA256.",
  },
  {
    id: "lustify",
    label: "Lustify (Internacional)",
    docs: "https://docs.lustify.dev/payments/",
    color: "chart-2",
    capabilities: { cashin: true, cashout: false, balance: true, split: false, subaccounts: false },
    credentialFields: [
      {
        key: "api_key",
        label: "API key da Lustify",
        type: "password",
        required: true,
        placeholder: "sk_test_... ou sk_live_...",
        help: "Use sk_test_ para testes; produção cobra em USD de verdade.",
      },
      {
        key: "webhook_secret",
        label: "Webhook signing secret",
        type: "password",
        required: true,
        help: "Crie um endpoint HTTPS na Lustify para payment.succeeded e payment.failed e cole o signing_secret mostrado uma única vez.",
      },
    ],
    configFields: [],
    requirements: [
      "Conta Lustify com API key do ambiente escolhido.",
      "Configure o webhook mostrado após salvar. Planos precisam de preço em USD e imagem pública.",
    ],
    webhookHelp:
      "Cadastre esta URL na Lustify para payment.succeeded e payment.failed; valide e salve o signing_secret no gateway.",
  },
];

export const providerMeta = (id: string) => PROVIDERS.find((p) => p.id === id);

export const PIX_KEY_TYPES = ["CPF", "CNPJ", "EMAIL", "PHONE", "EVP"] as const;

export const brl = (cents: number | null | undefined) =>
  ((cents ?? 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
