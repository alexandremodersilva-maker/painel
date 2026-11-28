import { useServerFn } from "@tanstack/react-start";
import { MessageCircle, Send, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  createStoreSupportTicket,
  getStoreSupportConversation,
  sendStoreSupportMessage,
} from "@/lib/store-support.functions";
import type { StoreLocale } from "@/lib/storefront-i18n";

type Props = {
  slug: string;
  locale: StoreLocale;
  accentClass: string;
  enabled: boolean;
};

type Credential = { ticketId: string; accessToken: string };
type Conversation = Awaited<ReturnType<typeof getStoreSupportConversation>>;

const translations = {
  "pt-BR": {
    button: "Atendimento",
    title: "Fale com a loja",
    subtitle: "Uma pessoa da equipe responderá por aqui.",
    name: "Seu nome",
    email: "Seu e-mail",
    whatsapp: "WhatsApp (DDD + número)",
    whatsappHint: "Obrigatório: DDD + número. Exemplo: (11) 99999-9999. Não precisa digitar +55.",
    whatsappPlaceholder: "(11) 99999-9999",
    firstMessage: "Como podemos ajudar?",
    message: "Escreva sua mensagem...",
    start: "Enviar mensagem",
    send: "Enviar",
    pending: "Aguardando a equipe aceitar seu chamado.",
    accepted: "Chamado aceito. Estamos acompanhando sua conversa.",
    closed: "Este chamado foi encerrado.",
    storageWarning:
      "Não foi possível salvar o acesso neste navegador. Evite fechar a página para não perder a conversa.",
    close: "Fechar atendimento",
    loadError: "Não foi possível carregar as mensagens. Tente novamente.",
    startError: "Não foi possível abrir o chamado. Verifique os dados e tente novamente.",
    sendError: "Não foi possível enviar a mensagem. Tente novamente.",
    migrationRequired:
      "O atendimento da loja está sendo atualizado. Avise a equipe e tente novamente mais tarde.",
    required: "Preencha seu nome, e-mail, WhatsApp e mensagem.",
  },
  en: {
    button: "Support",
    title: "Talk to the store",
    subtitle: "A member of our team will reply here.",
    name: "Your name",
    email: "Your email",
    whatsapp: "WhatsApp (Brazilian area code + number)",
    whatsappHint: "Required: DDD + phone number. Example: (11) 99999-9999. No country code needed.",
    whatsappPlaceholder: "(11) 99999-9999",
    firstMessage: "How can we help?",
    message: "Write your message...",
    start: "Send message",
    send: "Send",
    pending: "Waiting for the team to accept your request.",
    accepted: "Your request was accepted. We're following your conversation.",
    closed: "This request has been closed.",
    storageWarning:
      "We couldn't save access in this browser. Keep this page open so you don't lose the conversation.",
    close: "Close support",
    loadError: "We couldn't load the messages. Please try again.",
    startError: "We couldn't open the request. Check your details and try again.",
    sendError: "We couldn't send the message. Please try again.",
    migrationRequired:
      "The store's support system is being updated. Please notify the team and try again later.",
    required: "Enter your name, email, WhatsApp, and message.",
  },
  es: {
    button: "Atención",
    title: "Habla con la tienda",
    subtitle: "Una persona del equipo responderá aquí.",
    name: "Tu nombre",
    email: "Tu correo electrónico",
    whatsapp: "WhatsApp (DDD + número)",
    whatsappHint:
      "Obligatorio: DDD + número. Ejemplo: (11) 99999-9999. No hace falta escribir +55.",
    whatsappPlaceholder: "(11) 99999-9999",
    firstMessage: "¿Cómo podemos ayudarte?",
    message: "Escribe tu mensaje...",
    start: "Enviar mensaje",
    send: "Enviar",
    pending: "Esperando que el equipo acepte tu solicitud.",
    accepted: "Solicitud aceptada. Estamos siguiendo la conversación.",
    closed: "Esta solicitud se ha cerrado.",
    storageWarning:
      "No pudimos guardar el acceso en este navegador. Mantén esta página abierta para no perder la conversación.",
    close: "Cerrar atención",
    loadError: "No pudimos cargar los mensajes. Inténtalo de nuevo.",
    startError: "No pudimos abrir la solicitud. Revisa tus datos e inténtalo de nuevo.",
    sendError: "No pudimos enviar el mensaje. Inténtalo de nuevo.",
    migrationRequired:
      "El sistema de atención de la tienda se está actualizando. Avísale al equipo e inténtalo más tarde.",
    required: "Completa tu nombre, correo electrónico, WhatsApp y mensaje.",
  },
} as const;

function credentialKey(slug: string) {
  return `tigerbot-store-support:${slug}`;
}

export function StorefrontSupportWidget({ slug, locale, accentClass, enabled }: Props) {
  const createTicketFn = useServerFn(createStoreSupportTicket);
  const getConversationFn = useServerFn(getStoreSupportConversation);
  const sendMessageFn = useServerFn(sendStoreSupportMessage);
  const copy = translations[locale];
  const [open, setOpen] = useState(false);
  const [credential, setCredential] = useState<Credential | null>(null);
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(credentialKey(slug));
      if (!saved) return;
      const parsed: unknown = JSON.parse(saved);
      if (
        parsed &&
        typeof parsed === "object" &&
        "ticketId" in parsed &&
        typeof parsed.ticketId === "string" &&
        "accessToken" in parsed &&
        typeof parsed.accessToken === "string"
      ) {
        setCredential({ ticketId: parsed.ticketId, accessToken: parsed.accessToken });
      } else {
        window.localStorage.removeItem(credentialKey(slug));
      }
    } catch {
      setError(copy.loadError);
    }
  }, [slug, copy.loadError]);

  useEffect(() => {
    if (!open || !credential) return;
    let active = true;
    const load = async () => {
      try {
        const result = await getConversationFn({ data: credential });
        if (active) {
          setConversation(result);
          setError("");
        }
      } catch {
        if (active) setError(copy.loadError);
      }
    };
    void load();
    const interval = window.setInterval(() => void load(), 4000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [open, credential, getConversationFn, copy.loadError]);

  if (!enabled) return null;

  async function startTicket(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() || !email.trim() || !whatsapp.trim() || !draft.trim()) {
      setError(copy.required);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await createTicketFn({
        data: { slug, name, email, whatsapp, locale, message: draft },
      });
      const nextCredential = {
        ticketId: result.ticketId,
        accessToken: result.accessToken,
      };
      setCredential(nextCredential);
      setConversation({
        ticketId: result.ticketId,
        status: result.status,
        messages: result.messages,
      });
      setDraft("");
      try {
        window.localStorage.setItem(credentialKey(slug), JSON.stringify(nextCredential));
      } catch {
        setError(copy.storageWarning);
      }
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message === "STORE_SUPPORT_MIGRATION_REQUIRED"
          ? copy.migrationRequired
          : copy.startError,
      );
    } finally {
      setBusy(false);
    }
  }

  async function sendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!credential || !draft.trim()) return;
    setBusy(true);
    setError("");
    try {
      const sentMessage = await sendMessageFn({ data: { ...credential, message: draft } });
      setDraft("");
      setConversation((current) =>
        current ? { ...current, messages: [...current.messages, sentMessage] } : current,
      );
    } catch {
      setError(copy.sendError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed bottom-5 right-5 z-[60]">
      {open && (
        <section
          aria-label={copy.title}
          className="mb-3 flex h-[min(34rem,75dvh)] w-[min(22rem,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl"
        >
          <header className="flex items-start justify-between gap-3 bg-slate-950 px-4 py-4 text-white">
            <div className="min-w-0">
              <h2 className="font-semibold">{copy.title}</h2>
              <p className="mt-1 text-xs text-slate-300">{copy.subtitle}</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg p-1.5 text-slate-300 transition hover:bg-white/10 hover:text-white"
              aria-label={copy.close}
            >
              <X className="size-4" />
            </button>
          </header>

          {conversation ? (
            <>
              <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-4">
                <p className="rounded-lg bg-white px-3 py-2 text-xs text-slate-500">
                  {conversation.status === "pending"
                    ? copy.pending
                    : conversation.status === "closed"
                      ? copy.closed
                      : copy.accepted}
                </p>
                {conversation.messages.map((message) => (
                  <div
                    key={message.id}
                    className={`max-w-[88%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm ${
                      message.senderRole === "customer"
                        ? "ml-auto bg-slate-200 text-slate-900"
                        : "bg-white text-slate-900 shadow-sm"
                    }`}
                  >
                    {message.body}
                  </div>
                ))}
              </div>
              {conversation.status !== "closed" && (
                <form
                  onSubmit={(event) => void sendMessage(event)}
                  className="flex gap-2 border-t p-3"
                >
                  <textarea
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    maxLength={4000}
                    rows={2}
                    placeholder={copy.message}
                    aria-label={copy.message}
                    className="min-h-10 flex-1 resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-slate-400"
                  />
                  <button
                    type="submit"
                    disabled={busy || !draft.trim()}
                    className={`self-end rounded-xl p-3 text-white disabled:opacity-50 ${accentClass}`}
                    aria-label={copy.send}
                  >
                    <Send className="size-4" />
                  </button>
                </form>
              )}
            </>
          ) : (
            <form onSubmit={(event) => void startTicket(event)} className="space-y-3 p-4">
              <label className="block space-y-1 text-sm font-medium">
                <span>{copy.name}</span>
                <input
                  required
                  maxLength={100}
                  autoComplete="name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-normal outline-none focus:border-slate-400"
                />
              </label>
              <label className="block space-y-1 text-sm font-medium">
                <span>{copy.email}</span>
                <input
                  required
                  type="email"
                  maxLength={254}
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-normal outline-none focus:border-slate-400"
                />
              </label>
              <label className="block space-y-1 text-sm font-medium">
                <span>{copy.whatsapp}</span>
                <input
                  required
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel-national"
                  maxLength={15}
                  pattern="\\([1-9][0-9]\\) [0-9]{4,5}-[0-9]{4}"
                  placeholder={copy.whatsappPlaceholder}
                  value={whatsapp}
                  onChange={(event) => {
                    let digits = event.target.value.replace(/\D/g, "");
                    if (digits.length > 11 && digits.startsWith("55")) digits = digits.slice(2);
                    digits = digits.slice(0, 11);
                    if (!digits) {
                      setWhatsapp("");
                      return;
                    }
                    const areaCode = digits.slice(0, 2);
                    const number = digits.slice(2);
                    const prefix = areaCode.length === 2 ? `(${areaCode}) ` : `(${areaCode}`;
                    if (!number) {
                      setWhatsapp(prefix);
                      return;
                    }
                    const groupLength = number.length > 8 ? 5 : 4;
                    setWhatsapp(
                      `${prefix}${number.length > groupLength ? `${number.slice(0, groupLength)}-${number.slice(groupLength)}` : number}`,
                    );
                  }}
                  aria-describedby="store-support-whatsapp-hint"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-medium outline-none placeholder:font-normal placeholder:text-slate-400 focus:border-slate-500"
                />
                <span
                  id="store-support-whatsapp-hint"
                  className="block text-xs font-semibold leading-relaxed text-slate-700"
                >
                  {copy.whatsappHint}
                </span>
              </label>
              <label className="block space-y-1 text-sm font-medium">
                <span>{copy.firstMessage}</span>
                <textarea
                  required
                  rows={4}
                  maxLength={4000}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  className="w-full resize-none rounded-xl border border-slate-200 px-3 py-2 font-normal outline-none focus:border-slate-400"
                />
              </label>
              <button
                type="submit"
                disabled={busy}
                className={`w-full rounded-xl px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50 ${accentClass}`}
              >
                {busy ? "..." : copy.start}
              </button>
            </form>
          )}

          {error && (
            <p role="alert" className="border-t bg-rose-50 px-4 py-2 text-xs text-rose-700">
              {error}
            </p>
          )}
        </section>
      )}
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={`ml-auto flex items-center gap-2 rounded-full px-4 py-3 text-sm font-semibold text-white shadow-lg transition hover:-translate-y-0.5 ${accentClass}`}
        aria-expanded={open}
        aria-label={open ? copy.close : copy.button}
      >
        {open ? <X className="size-5" /> : <MessageCircle className="size-5" />}
        <span>{copy.button}</span>
      </button>
    </div>
  );
}
