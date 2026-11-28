import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Check, MessageCircle, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  getAdminStoreSupportConversation,
  listStoreSupportTickets,
  replyToStoreSupportTicket,
  updateStoreSupportTicketStatus,
} from "@/lib/store-support.functions";

export const Route = createFileRoute("/_authenticated/atendimento")({
  head: () => ({ meta: [{ title: "Atendimento da loja — TigerBot" }] }),
  component: StoreSupportInbox,
});

function StoreSupportInbox() {
  const queryClient = useQueryClient();
  const listFn = useServerFn(listStoreSupportTickets);
  const conversationFn = useServerFn(getAdminStoreSupportConversation);
  const statusFn = useServerFn(updateStoreSupportTicketStatus);
  const replyFn = useServerFn(replyToStoreSupportTicket);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const tickets = useQuery({
    queryKey: ["store-support-tickets"],
    queryFn: () => listFn(),
    refetchInterval: 10000,
  });
  const conversation = useQuery({
    queryKey: ["store-support-conversation", selectedId],
    queryFn: () => conversationFn({ data: { ticketId: selectedId! } }),
    enabled: Boolean(selectedId),
    refetchInterval: 3000,
  });

  useEffect(() => {
    if (!selectedId && tickets.data?.length) setSelectedId(tickets.data[0]?.id ?? null);
  }, [selectedId, tickets.data]);

  useEffect(() => {
    if (tickets.error)
      toast.error(`Não foi possível carregar os chamados: ${tickets.error.message}`);
  }, [tickets.error]);

  useEffect(() => {
    if (conversation.error)
      toast.error(`Não foi possível carregar a conversa: ${conversation.error.message}`);
  }, [conversation.error]);

  const ticket = conversation.data?.ticket;

  async function updateStatus(status: "accepted" | "closed") {
    if (!selectedId) return;
    setBusy(true);
    try {
      await statusFn({ data: { ticketId: selectedId, status } });
      await Promise.all([tickets.refetch(), conversation.refetch()]);
      toast.success(status === "accepted" ? "Chamado aceito." : "Chamado encerrado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar o chamado.");
    } finally {
      setBusy(false);
    }
  }

  async function sendReply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedId || !draft.trim()) return;
    setBusy(true);
    try {
      await replyFn({ data: { ticketId: selectedId, message: draft } });
      setDraft("");
      await Promise.all([tickets.refetch(), conversation.refetch()]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível enviar a resposta.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight">Atendimento da loja</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Aceite os chamados e converse diretamente com seus clientes.
        </p>
      </header>

      <div className="grid min-h-[min(70vh,48rem)] gap-4 lg:grid-cols-[minmax(17rem,0.8fr)_minmax(0,1.5fr)]">
        <section className="overflow-hidden rounded-2xl border bg-card">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="font-semibold">Chamados</h2>
            <span className="text-xs text-muted-foreground">{tickets.data?.length ?? 0}</span>
          </div>
          <div className="max-h-[70vh] overflow-y-auto">
            {tickets.isPending ? (
              <p className="p-5 text-sm text-muted-foreground">Carregando chamados...</p>
            ) : tickets.data?.length ? (
              tickets.data.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => setSelectedId(item.id)}
                  className={`block w-full border-b px-4 py-4 text-left transition hover:bg-muted/60 ${
                    selectedId === item.id ? "bg-muted" : ""
                  }`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{item.customer_name}</span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        item.status === "pending"
                          ? "bg-amber-100 text-amber-800"
                          : item.status === "accepted"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {item.status === "pending"
                        ? "Aguardando"
                        : item.status === "accepted"
                          ? "Em atendimento"
                          : "Encerrado"}
                    </span>
                  </span>
                  <span className="mt-1 block truncate text-xs text-muted-foreground">
                    {item.last_message}
                  </span>
                  {item.customer_whatsapp ? (
                    <span className="mt-1 flex items-center gap-1 text-xs text-emerald-700">
                      <MessageCircle className="size-3.5" />
                      {item.customer_whatsapp}
                    </span>
                  ) : null}
                  <span className="mt-2 block text-[11px] text-muted-foreground">
                    /{item.store_slug} · {new Date(item.updated_at).toLocaleString("pt-BR")}
                  </span>
                </button>
              ))
            ) : (
              <div className="p-6 text-center">
                <MessageCircle className="mx-auto size-8 text-muted-foreground/60" />
                <p className="mt-3 text-sm font-medium">Nenhum chamado ainda</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  As mensagens enviadas pela loja aparecerão aqui.
                </p>
              </div>
            )}
          </div>
        </section>

        <section className="flex min-h-[28rem] flex-col overflow-hidden rounded-2xl border bg-card">
          {ticket ? (
            <>
              <header className="flex flex-wrap items-start justify-between gap-3 border-b p-4">
                <div className="min-w-0">
                  <h2 className="truncate font-semibold">{ticket.customer_name}</h2>
                  <p className="truncate text-sm text-muted-foreground">{ticket.customer_email}</p>
                  {ticket.customer_whatsapp ? (
                    <a
                      href={`https://wa.me/${ticket.customer_whatsapp.replace(/\D/g, "")}`}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 hover:underline"
                      aria-label={`Abrir WhatsApp de ${ticket.customer_name}`}
                    >
                      <MessageCircle className="size-4" />
                      WhatsApp · {ticket.customer_whatsapp}
                    </a>
                  ) : null}
                  <p className="mt-1 text-xs text-muted-foreground">
                    Loja /{ticket.store_slug} · Idioma{" "}
                    {ticket.locale === "pt-BR"
                      ? "Português"
                      : ticket.locale === "es"
                        ? "Español"
                        : "English"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {ticket.status === "pending" && (
                    <Button disabled={busy} onClick={() => void updateStatus("accepted")}>
                      <Check className="size-4" />
                      Aceitar chamado
                    </Button>
                  )}
                  {ticket.status !== "closed" && (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => void updateStatus("closed")}
                    >
                      <X className="size-4" />
                      Encerrar
                    </Button>
                  )}
                </div>
              </header>
              <div className="flex-1 space-y-3 overflow-y-auto bg-muted/20 p-4">
                {conversation.data?.messages.map((message) => (
                  <div
                    key={message.id}
                    className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-4 py-3 ${
                      message.senderRole === "admin"
                        ? "ml-auto bg-primary text-primary-foreground"
                        : "bg-background shadow-sm"
                    }`}
                  >
                    <p className="mb-1 text-[11px] font-semibold opacity-70">
                      {message.senderRole === "admin" ? "Você" : ticket.customer_name}
                    </p>
                    <p className="text-sm">{message.body}</p>
                    <time className="mt-2 block text-right text-[10px] opacity-60">
                      {new Date(message.createdAt).toLocaleString("pt-BR")}
                    </time>
                  </div>
                ))}
              </div>
              {ticket.status === "accepted" ? (
                <form
                  onSubmit={(event) => void sendReply(event)}
                  className="flex gap-3 border-t p-4"
                >
                  <Textarea
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    maxLength={4000}
                    rows={2}
                    placeholder="Escreva sua resposta..."
                    aria-label="Resposta"
                    className="resize-none"
                  />
                  <Button type="submit" disabled={busy || !draft.trim()} className="self-end">
                    <Send className="size-4" />
                    Responder
                  </Button>
                </form>
              ) : (
                <p className="border-t p-4 text-sm text-muted-foreground">
                  {ticket.status === "pending"
                    ? "Aceite o chamado para poder responder."
                    : "Este chamado foi encerrado."}
                </p>
              )}
            </>
          ) : (
            <div className="grid flex-1 place-items-center p-8 text-center text-sm text-muted-foreground">
              {tickets.data?.length
                ? "Selecione um chamado para abrir a conversa."
                : "Quando um cliente falar com você, a conversa ficará disponível aqui."}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
