import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { privacyPolicyVersion } from "@/lib/privacy";

export const Route = createFileRoute("/privacidade")({
  head: () => ({
    meta: [
      { title: "Política de Privacidade — TigerBot" },
      {
        name: "description",
        content: "Saiba como o TigerBot utiliza dados para operar a plataforma.",
      },
      { property: "og:title", content: "Política de Privacidade — TigerBot" },
      {
        property: "og:description",
        content: "Saiba como o TigerBot utiliza dados para operar a plataforma.",
      },
      { name: "robots", content: "index,follow" },
    ],
  }),
  component: PrivacyPolicyPage,
});

function PrivacyPolicyPage() {
  return (
    <main className="min-h-dvh bg-gradient-cover px-4 py-10 text-foreground sm:px-6 sm:py-16">
      <article className="mx-auto max-w-3xl rounded-3xl border border-white/10 bg-card/90 p-5 shadow-float backdrop-blur-xl sm:p-9">
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-7">
          <Link to="/auth">
            <ArrowLeft className="size-4" /> Voltar ao acesso
          </Link>
        </Button>

        <div className="flex items-start gap-4">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <ShieldCheck className="size-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
              TigerBot · Versão {privacyPolicyVersion}
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
              Política de Privacidade
            </h1>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              Esta política explica quais dados são utilizados para fornecer a plataforma e como
              você pode exercer seus direitos.
            </p>
          </div>
        </div>

        <div className="mt-8 space-y-7 text-sm leading-7 text-muted-foreground">
          <section>
            <h2 className="text-base font-semibold text-foreground">Dados que podemos utilizar</h2>
            <p className="mt-2">
              Dados de cadastro e perfil, como nome e e-mail; identificadores e informações
              necessárias para conectar seus bots do Telegram; dados de uso, suporte e segurança,
              incluindo nome, e-mail, WhatsApp e mensagens enviados em chamados da loja; informações
              de cobranças, pagamentos e transações; e, quando o gateway exige para uma cobrança,
              CPF/CNPJ e telefone do comprador; e, quando você habilita o recurso, tokens de
              dispositivo para notificações.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold text-foreground">Como os dados são usados</h2>
            <p className="mt-2">
              Os dados são usados para criar e proteger sua conta, operar bots e lojas, processar e
              consultar pagamentos, mostrar resultados no painel, prestar suporte e cumprir
              obrigações legais. Dados necessários a uma integração podem ser compartilhados com o
              provedor escolhido por você, como Telegram, Supabase e gateways de pagamento, para
              executar a função solicitada. O WhatsApp informado em um chamado é compartilhado com o
              responsável pela loja para que ele possa responder ao cliente. CPF/CNPJ e telefone do
              comprador são enviados ao gateway apenas quando necessários para criar a cobrança.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold text-foreground">Taxas e repasses</h2>
            <p className="mt-2">
              Em cada cobrança Pix aprovada, é realizado um split fixo de R$ 0,50 para a conta de
              destino configurada. Esse split também se aplica aos pagamentos feitos pelo Bot-Taxa.
              Ele faz parte da divisão do valor pago e não é acrescentado ao valor apresentado no
              checkout. A cobrança própria do Bot-Taxa é independente e permanece inalterada.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold text-foreground">Armazenamento e segurança</h2>
            <p className="mt-2">
              Os dados são mantidos pelo tempo necessário para fornecer os recursos, proteger a
              plataforma e atender obrigações legais. São aplicadas medidas técnicas e operacionais
              de segurança; nenhum serviço conectado à internet pode garantir risco zero. Os dados
              de CPF/CNPJ e telefone informados no bot são usados durante a solicitação e não são
              gravados nas tabelas do TigerBot; o gateway e o Telegram podem manter seus próprios
              registros conforme as políticas deles. O WhatsApp e as mensagens dos chamados são
              armazenados junto ao registro de atendimento pelo tempo necessário para prestar
              suporte e manter o histórico da conversa.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold text-foreground">Seus direitos e contato</h2>
            <p className="mt-2">
              Você pode solicitar acesso, correção ou exclusão de dados pessoais, observadas as
              obrigações legais e os registros necessários para segurança e pagamentos. Para fazer
              uma solicitação, use o canal de suporte oficial divulgado no TigerBot. Excluir dados
              pode limitar ou encerrar o acesso a recursos que dependam deles.
            </p>
          </section>

          <p className="border-t border-white/10 pt-5 text-xs">
            Ao criar uma conta, o aceite registrado inclui a versão desta política e o horário da
            confirmação. Esta página deve ser revisada pelo responsável legal e atualizada para
            refletir os operadores, prazos e contatos oficiais do serviço.
          </p>
        </div>
      </article>
    </main>
  );
}
