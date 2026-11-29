import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Check,
  CircleDollarSign,
  Eye,
  EyeOff,
  Lock,
  Mail,
  MailCheck,
  Snowflake,
  ShieldCheck,
  User,
  UsersRound,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_BOTS_PER_ACCOUNT } from "@/lib/limits";
import { cn } from "@/lib/utils";
import { BrandLogo } from "@/components/brand-logo";
import { publicSiteSettings } from "@/lib/admin.functions";
import { acceptedPrivacyMetadata } from "@/lib/privacy";
import { CANONICAL_SITE_ORIGIN } from "@/lib/storefront-url";

export const Route = createFileRoute("/auth")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { mode?: "signin" | "signup" | undefined } => ({
    mode:
      search["mode"] === "signin" ? "signin" : search["mode"] === "signup" ? "signup" : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Acesso — TigerBot" },
      {
        name: "description",
        content: "Acesse o TigerBot para administrar vendas, pagamentos e bots em um só lugar.",
      },
      { property: "og:title", content: "Acesso — TigerBot" },
      {
        property: "og:description",
        content: "Acesse o TigerBot para administrar vendas, pagamentos e bots em um só lugar.",
      },
      { property: "og:type", content: "website" },
      { property: "og:image", content: "/tigerbot-banner.png" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:image", content: "/tigerbot-banner.png" },
    ],
  }),
  component: AuthPage,
});

const pendingGoogleConsentKey = "tigerbot.privacy-consent-pending";

function AuthPage() {
  const navigate = useNavigate();
  const { mode: requestedMode } = Route.useSearch();
  const [mode, setMode] = useState<"signup" | "signin" | "forgot" | "privacy">(
    requestedMode ?? "signup",
  );
  const siteSettingsFn = useServerFn(publicSiteSettings);
  const siteSettings = useQuery({
    queryKey: ["public-site-settings"],
    queryFn: () => siteSettingsFn(),
    staleTime: 60_000,
  });
  const signupStatus = siteSettings.isPending
    ? "loading"
    : siteSettings.error
      ? "error"
      : siteSettings.data.registration_enabled
        ? "available"
        : "paused";
  const christmasActive = siteSettings.data?.christmas_decorations_enabled ?? false;
  const authHeading =
    mode === "privacy"
      ? "Privacidade antes de continuar"
      : mode === "signup"
        ? "Crie seu acesso"
        : mode === "signin"
          ? "Entre na sua conta"
          : "Recupere seu acesso";
  const authDescription =
    mode === "privacy"
      ? "Confirme a política para entrar no painel com segurança."
      : mode === "signup"
        ? "Configure sua conta para começar a operar."
        : mode === "signin"
          ? "Continue de onde sua operação parou."
          : "Enviaremos um link seguro para redefinir sua senha.";

  useEffect(() => {
    let active = true;
    void supabase.auth
      .getSession()
      .then(async ({ data }) => {
        const session = data.session;
        if (!session) return;
        if (session.user.user_metadata["privacy_policy_accepted"] === true) {
          await navigate({ to: "/dashboard" });
          return;
        }
        let acceptedBeforeGoogleSignIn = false;
        try {
          acceptedBeforeGoogleSignIn =
            window.sessionStorage.getItem(pendingGoogleConsentKey) === "accepted";
        } catch {
          acceptedBeforeGoogleSignIn = false;
        }
        if (acceptedBeforeGoogleSignIn) {
          const { error } = await supabase.auth.updateUser({ data: acceptedPrivacyMetadata() });
          if (error) {
            toast.error(`Não foi possível registrar o aceite da política: ${error.message}`);
            if (active) setMode("privacy");
            return;
          }
          try {
            window.sessionStorage.removeItem(pendingGoogleConsentKey);
          } catch {
            console.info("The temporary Google privacy consent marker could not be removed.");
          }
          await navigate({ to: "/dashboard" });
          return;
        }
        if (active) setMode("privacy");
      })
      .catch((error: unknown) => {
        console.error("Could not check the privacy consent for the active session", error);
        if (active)
          toast.error("Não foi possível confirmar o aceite da política. Tente novamente.");
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  return (
    <div
      className={cn(
        "auth-page relative min-h-dvh overflow-x-hidden text-foreground",
        christmasActive && "auth-page--christmas",
      )}
    >
      <div aria-hidden className="auth-page__texture pointer-events-none absolute inset-0" />
      <main className="auth-layout relative z-10 mx-auto w-full max-w-[1480px]">
        <aside className="auth-aside">
          <div className="auth-aside__top">
            <Link to="/" aria-label="Voltar para o início">
              <BrandLogo />
            </Link>
            <span className="auth-aside__edition">
              {christmasActive ? "EDIÇÃO NATALINA" : "PAINEL DE OPERAÇÕES"}
            </span>
          </div>
          <div className="auth-aside__body">
            {christmasActive && (
              <p className="auth-holiday-badge">
                <Snowflake aria-hidden className="size-3.5" />
                ESPECIAL DE NATAL
              </p>
            )}
            <p className="auth-eyebrow">
              <span aria-hidden className="auth-eyebrow__rule" />
              TUDO NO RITMO DA SUA OPERAÇÃO
            </p>
            <h1 className="auth-aside__title">
              Venda pelo Telegram.
              <span>Gerencie sem complicação.</span>
            </h1>
            <p className="auth-aside__description">
              Bots, pagamentos e clientes em um painel feito para você cuidar do que realmente
              importa: vender.
            </p>
            <div className="auth-flow" aria-label="Bots, pagamentos e clientes conectados">
              <div className="auth-flow__header">
                <span>O FLUXO DA SUA OPERAÇÃO</span>
                <span>01 — 03</span>
              </div>
              <div className="auth-flow__steps">
                <div className="auth-flow__step">
                  <span className="auth-flow__icon">
                    <Bot aria-hidden className="size-[18px]" />
                  </span>
                  <span className="auth-flow__label">Bots</span>
                  <span className="auth-flow__detail">Telegram</span>
                </div>
                <span aria-hidden className="auth-flow__connector" />
                <div className="auth-flow__step">
                  <span className="auth-flow__icon">
                    <CircleDollarSign aria-hidden className="size-[18px]" />
                  </span>
                  <span className="auth-flow__label">Vendas</span>
                  <span className="auth-flow__detail">Pix e gateways</span>
                </div>
                <span aria-hidden className="auth-flow__connector" />
                <div className="auth-flow__step">
                  <span className="auth-flow__icon">
                    <UsersRound aria-hidden className="size-[18px]" />
                  </span>
                  <span className="auth-flow__label">Clientes</span>
                  <span className="auth-flow__detail">Tudo organizado</span>
                </div>
              </div>
            </div>
          </div>
          <div className="auth-aside__footer">
            <div className="auth-security">
              <ShieldCheck className="size-4 shrink-0 text-primary" />
              <span>Conexão protegida</span>
            </div>
            <span>© {new Date().getFullYear()} TigerBot</span>
          </div>
          <span aria-hidden className="auth-aside__index">
            TB<span>/01</span>
          </span>
        </aside>

        <section className="auth-main">
          <div className="auth-mobile-brand items-center justify-between">
            <Link to="/" aria-label="Voltar para o início">
              <BrandLogo />
            </Link>
            <Link
              to="/"
              className="text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              Voltar ao site
            </Link>
          </div>
          <div className="auth-card">
            <div className="auth-card__header">
              <div className="min-w-0">
                <p className="auth-card__eyebrow">ACESSO SEGURO · TIGERBOT</p>
                <h2 className="auth-card__title">{authHeading}</h2>
                <p className="auth-card__description">{authDescription}</p>
              </div>
              <div aria-hidden className="auth-card__mark">
                <Lock className="size-5" />
              </div>
            </div>
            {mode !== "forgot" && mode !== "privacy" && (
              <div
                role="group"
                aria-label="Tipo de acesso"
                className="auth-tabs relative mb-6 grid grid-cols-2 rounded-xl border border-border/70 p-1 text-sm font-medium"
              >
                <span
                  className={cn(
                    "auth-tabs__indicator absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-lg",
                    mode === "signin" && "translate-x-full",
                  )}
                />
                <button
                  type="button"
                  aria-pressed={mode === "signup"}
                  onClick={() => setMode("signup")}
                  className={cn(
                    "auth-tabs__button relative z-10 rounded-lg py-2.5 transition-colors",
                    mode === "signup"
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Criar conta
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "signin"}
                  onClick={() => setMode("signin")}
                  className={cn(
                    "auth-tabs__button relative z-10 rounded-lg py-2.5 transition-colors",
                    mode === "signin"
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Entrar
                </button>
              </div>
            )}
            <div key={mode} id="auth-form" className="auth-form-stage">
              {mode === "signup" && (
                <SignUp
                  key="up"
                  onHaveAccount={() => setMode("signin")}
                  status={signupStatus}
                  registrationMessage={siteSettings.data?.registration_message ?? ""}
                  settingsError={siteSettings.error?.message}
                />
              )}
              {mode === "signin" && <SignIn key="in" onForgot={() => setMode("forgot")} />}
              {mode === "forgot" && <Forgot key="fg" onBack={() => setMode("signin")} />}
              {mode === "privacy" && (
                <PrivacyConfirmation onAccepted={() => navigate({ to: "/dashboard" })} />
              )}
            </div>
            <div className="auth-card__footer">
              <ShieldCheck className="size-3.5 shrink-0 text-primary/80" />
              <span>Seus dados são protegidos e nunca compartilhados.</span>
            </div>
          </div>
          <p className="auth-main__caption">
            TIGERBOT <span>·</span> CONTROLE DA SUA OPERAÇÃO
          </p>
        </section>
      </main>
    </div>
  );
}

function GoogleButton({ accepted }: { accepted: boolean }) {
  const [busy, setBusy] = useState(false);
  async function go() {
    if (!accepted) {
      toast.error("Leia e aceite a política de privacidade para continuar.");
      return;
    }
    setBusy(true);
    try {
      window.sessionStorage.setItem(pendingGoogleConsentKey, "accepted");
    } catch (error) {
      console.error("Could not save privacy consent before Google sign-in", error);
    }
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: CANONICAL_SITE_ORIGIN },
    });
    if (error) {
      toast.error(error.message || "Não foi possível entrar com o Google");
      try {
        window.sessionStorage.removeItem(pendingGoogleConsentKey);
      } catch {
        console.info("The temporary Google privacy consent marker could not be removed.");
      }
      setBusy(false);
    }
  }
  return (
    <Button
      type="button"
      variant="glass"
      size="xl"
      className="w-full"
      disabled={busy || !accepted}
      onClick={go}
    >
      <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
        <path
          fill="currentColor"
          d="M21.35 11.1H12v3.2h5.35c-.23 1.4-1.66 4.1-5.35 4.1-3.22 0-5.85-2.67-5.85-5.95S8.78 6.5 12 6.5c1.83 0 3.06.78 3.76 1.45l2.56-2.47C16.7 3.96 14.56 3 12 3 6.98 3 2.9 7.03 2.9 12s4.08 9 9.1 9c5.25 0 8.73-3.69 8.73-8.89 0-.6-.07-1.05-.15-1.51Z"
        />
      </svg>
      {busy ? "Abrindo o Google…" : "Continuar com Google"}
    </Button>
  );
}

function PrivacyCheckbox({
  checked,
  onChange,
  required = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  required?: boolean;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-5 text-muted-foreground">
      <input
        type="checkbox"
        required={required}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-1 size-4 shrink-0 accent-primary"
      />
      <span>
        Li e aceito a{" "}
        <Link
          to="/privacidade"
          target="_blank"
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          Política de Privacidade
        </Link>
        .
      </span>
    </label>
  );
}

function PrivacyConfirmation({ onAccepted }: { onAccepted: () => void }) {
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!accepted) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ data: acceptedPrivacyMetadata() });
      if (error) {
        toast.error(`Não foi possível registrar o aceite da política: ${error.message}`);
        return;
      }
      onAccepted();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Não foi possível registrar o aceite da política: ${error.message}`
          : "Não foi possível registrar o aceite da política.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="flex items-start gap-3 rounded-xl border border-primary/20 bg-primary/[0.06] p-4">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" />
        <p className="text-sm leading-6 text-muted-foreground">
          O aceite fica registrado na sua conta com a versão e a data. Você pode ler a política
          completa antes de continuar.
        </p>
      </div>
      <PrivacyCheckbox checked={accepted} onChange={setAccepted} />
      <Button
        type="submit"
        variant="default"
        size="xl"
        className="auth-submit w-full"
        disabled={!accepted || busy}
      >
        {busy ? "Registrando aceite…" : "Aceitar e continuar"} <ArrowRight className="size-4" />
      </Button>
    </form>
  );
}

function Divider() {
  return (
    <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
      <span className="h-px flex-1 bg-border" />
      OU
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

function strength(pw: string) {
  const checks = [
    { ok: pw.length >= 8, label: "8+ caracteres" },
    { ok: /[A-Z]/.test(pw) && /[a-z]/.test(pw), label: "Maiúscula e minúscula" },
    { ok: /\d/.test(pw), label: "Um número" },
    { ok: /[^A-Za-z0-9]/.test(pw), label: "Um símbolo" },
  ];
  return { checks, score: checks.filter((c) => c.ok).length };
}
const strengthLabel = ["Muito fraca", "Fraca", "Razoável", "Boa", "Forte"];
const strengthTone = ["bg-destructive", "bg-destructive", "bg-warning", "bg-primary", "bg-success"];

function PasswordInput({
  value,
  onChange,
  id,
  autoComplete,
}: {
  value: string;
  onChange: (v: string) => void;
  id: string;
  autoComplete: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Lock className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        id={id}
        type={show ? "text" : "password"}
        autoComplete={autoComplete}
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-12 rounded-xl pl-10 pr-11"
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-muted-foreground hover:text-foreground"
        aria-label={show ? "Esconder senha" : "Mostrar senha"}
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

function SignUp({
  onHaveAccount,
  status,
  registrationMessage,
  settingsError,
}: {
  onHaveAccount: () => void;
  status: "loading" | "error" | "paused" | "available";
  registrationMessage: string;
  settingsError?: string | undefined;
}) {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const pw = useMemo(() => strength(password), [password]);
  const firstName = name.trim().split(/\s+/)[0];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (step === 0) {
      if (name.trim().length >= 2) setStep(1);
      return;
    }
    if (password.length < 8) {
      toast.error("A senha precisa de pelo menos 8 caracteres");
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo: window.location.origin,
        data: {
          display_name: name.trim(),
          ...acceptedPrivacyMetadata(),
        },
      },
    });
    setBusy(false);
    if (error) {
      toast.error(
        /registered|already/i.test(error.message)
          ? "Esse e-mail já tem conta. Toque em Entrar."
          : error.message,
      );
      return;
    }
    if (data.session) navigate({ to: "/dashboard" });
    else setSent(true);
  }

  if (status !== "available") {
    return (
      <div
        role={status === "error" || status === "paused" ? "alert" : undefined}
        className="rounded-2xl border border-border bg-card p-4 text-center"
      >
        <p className="text-sm font-medium text-foreground">
          {status === "paused"
            ? "Novos cadastros estão pausados"
            : status === "error"
              ? "Não foi possível verificar os cadastros"
              : "Verificando disponibilidade…"}
        </p>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {status === "paused"
            ? registrationMessage
            : status === "error"
              ? settingsError
              : "Aguarde um instante."}
        </p>
        <Button variant="ghost" className="mt-2" onClick={onHaveAccount}>
          Já tenho conta — entrar
        </Button>
      </div>
    );
  }

  if (sent) {
    return (
      <div className="py-4 text-center">
        <div className="auth-success-mark mx-auto flex size-16 items-center justify-center rounded-2xl">
          <MailCheck className="size-7" />
        </div>
        <h2 className="mt-5 text-xl font-semibold">Confirme seu e-mail, {firstName}.</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Mandamos um link para <b className="text-foreground">{email}</b>. Toque nele para ativar a
          conta e já cair no painel.
        </p>
        <Button variant="ghost" className="mt-4" onClick={onHaveAccount}>
          Já confirmei, quero entrar
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="auth-step-progress" aria-label={`Etapa ${step + 1} de 2`}>
        <span className={cn("auth-step-progress__item", step === 0 && "is-current")}>
          <strong>01</strong> Perfil
        </span>
        <span className={cn("auth-step-progress__item", step === 1 && "is-current")}>
          <strong>02</strong> Acesso
        </span>
      </div>

      {step === 0 ? (
        <div key="s0" className="auth-step-enter space-y-4">
          <div className="auth-step-heading">
            <p>SEUS DADOS</p>
            <h3>{firstName ? `Olá, ${firstName}.` : "Como podemos chamar você?"}</h3>
            <span>Informe seu nome para personalizar o painel.</span>
          </div>
          <div className="relative">
            <User className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoComplete="name"
              placeholder="Seu nome"
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-12 rounded-xl pl-10 text-base"
            />
          </div>
          <Button
            type="submit"
            variant="default"
            size="xl"
            className="auth-submit w-full"
            disabled={name.trim().length < 2 || !privacyAccepted}
          >
            Continuar <ArrowRight className="size-4" />
          </Button>
          <PrivacyCheckbox checked={privacyAccepted} onChange={setPrivacyAccepted} required />
          <Divider />
          <GoogleButton accepted={privacyAccepted} />
        </div>
      ) : (
        <div key="s1" className="auth-step-enter space-y-4">
          <button
            type="button"
            onClick={() => setStep(0)}
            className="auth-back-link flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-3" /> Editar perfil
          </button>
          <div className="auth-step-heading">
            <p>ACESSO À CONTA</p>
            <h3>Defina suas credenciais.</h3>
            <span>Use um e-mail válido e uma senha segura.</span>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="su-email">E-mail</Label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="su-email"
                type="email"
                autoFocus
                autoComplete="email"
                required
                placeholder="voce@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-12 rounded-xl pl-10"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="su-pw">Crie uma senha</Label>
            <PasswordInput
              id="su-pw"
              autoComplete="new-password"
              value={password}
              onChange={setPassword}
            />
            <div className="flex gap-1 pt-1">
              {[0, 1, 2, 3].map((i) => (
                <span
                  key={i}
                  className={cn(
                    "h-1 flex-1 rounded-full transition-colors duration-300",
                    i < pw.score ? strengthTone[pw.score] : "bg-muted",
                  )}
                />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
              {pw.checks.map((c) => (
                <span
                  key={c.label}
                  className={cn(
                    "flex items-center gap-1 transition-colors",
                    c.ok ? "text-success" : "text-muted-foreground",
                  )}
                >
                  <Check className="size-3" />
                  {c.label}
                </span>
              ))}
              {password && <span className="ml-auto font-medium">{strengthLabel[pw.score]}</span>}
            </div>
          </div>
          <Button
            type="submit"
            variant="default"
            size="xl"
            className="auth-submit w-full"
            disabled={busy || !email || password.length < 8 || !privacyAccepted}
          >
            {busy ? "Criando sua conta…" : "Criar minha conta"} <ArrowRight className="size-4" />
          </Button>
        </div>
      )}
    </form>
  );
}

function SignIn({ onForgot }: { onForgot: () => void }) {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) {
      toast.error(
        /confirm/i.test(error.message)
          ? "Confirme seu e-mail pelo link que enviamos antes de entrar."
          : "E-mail ou senha incorretos",
      );
      return;
    }
    navigate({ to: "/dashboard" });
  }
  return (
    <form onSubmit={submit} className="auth-step-enter space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="in-email">E-mail</Label>
        <div className="relative">
          <Mail className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="in-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-12 rounded-xl pl-10"
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="in-pw">Senha</Label>
          <button type="button" onClick={onForgot} className="text-xs text-primary hover:underline">
            Esqueci a senha
          </button>
        </div>
        <PasswordInput
          id="in-pw"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
        />
      </div>
      <Button
        type="submit"
        variant="default"
        size="xl"
        className="auth-submit w-full"
        disabled={busy}
      >
        {busy ? "Entrando…" : "Entrar"} <ArrowRight className="size-4" />
      </Button>
      <Divider />
      <div className="space-y-3">
        <PrivacyCheckbox checked={privacyAccepted} onChange={setPrivacyAccepted} />
        <GoogleButton accepted={privacyAccepted} />
      </div>
    </form>
  );
}

function Forgot({ onBack }: { onBack: () => void }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setBusy(false);
    if (error) toast.error(error.message);
    else setSent(true);
  }
  return (
    <form onSubmit={submit} className="auth-step-enter space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-3" /> Voltar
      </button>
      <div>
        <p className="text-lg font-semibold">Esqueceu a senha?</p>
        <p className="text-sm text-muted-foreground">
          {sent
            ? "Pronto! Veja seu e-mail e toque no link para criar uma nova."
            : "Informe seu e-mail e enviaremos um link para redefinir sua senha."}
        </p>
      </div>
      {!sent && (
        <>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="email"
              autoFocus
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="voce@email.com"
              className="h-12 rounded-xl pl-10"
            />
          </div>
          <Button
            type="submit"
            variant="default"
            size="xl"
            className="auth-submit w-full"
            disabled={busy}
          >
            {busy ? "Enviando…" : "Enviar link"}
          </Button>
        </>
      )}
    </form>
  );
}
